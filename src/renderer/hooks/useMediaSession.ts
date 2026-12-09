import { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';

/**
 * Integrates playback state, metadata, album art, and transport actions with
 * Chromium / Windows 11 System Media Transport Controls (SMTC) via navigator.mediaSession.
 */
export function useMediaSession(): void {
  const { playerStatus, interpolatedTime, playbackControl, seek } = useApp();

  const artworkCacheRef = useRef<Map<string, string>>(new Map());
  const latestActionsRef = useRef({ playbackControl, seek });
  latestActionsRef.current = { playbackControl, seek };

  const currentTrack = playerStatus?.currentTrack ?? null;
  const mode = playerStatus?.mode ?? 'stop';
  const duration = playerStatus?.duration ?? 0;
  const rate = playerStatus?.rate ?? 1;

  // Register SMTC action handlers once
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const ms = navigator.mediaSession;
    const safeSet = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Some Chromium builds don't support every optional action
      }
    };

    safeSet('play', () => {
      void latestActionsRef.current.playbackControl('play');
    });
    safeSet('pause', () => {
      void latestActionsRef.current.playbackControl('pause');
    });
    safeSet('stop', () => {
      void latestActionsRef.current.playbackControl('stop');
    });
    safeSet('previoustrack', () => {
      void latestActionsRef.current.playbackControl('prev');
    });
    safeSet('nexttrack', () => {
      void latestActionsRef.current.playbackControl('next');
    });
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        void latestActionsRef.current.seek(Math.max(0, details.seekTime));
      }
    });

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('stop', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
      safeSet('seekto', null);
    };
  }, []);

  // Update metadata + artwork whenever current track changes
  const trackId = currentTrack?.id ?? '';
  const trackTitle = currentTrack?.title ?? '';
  const trackArtist = currentTrack?.artist ?? '';
  const trackAlbum = currentTrack?.album ?? '';
  const rawArtUrl = currentTrack?.artworkUrl ?? '';

  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof MediaMetadata === 'undefined'
    ) {
      return;
    }

    if (!trackTitle) {
      navigator.mediaSession.metadata = null;
      return;
    }

    let cancelled = false;

    const applyMetadata = (artSrc: string | null) => {
      if (cancelled) return;
      const artwork: MediaImage[] = artSrc
        ? [
            { src: artSrc, sizes: '256x256' },
            { src: artSrc, sizes: '512x512' },
          ]
        : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: trackTitle,
        artist: trackArtist || 'Unknown Artist',
        album: trackAlbum || '',
        artwork,
      });
    };

    // Apply immediately with direct/cached art so overlay updates with zero latency
    const cached = rawArtUrl ? artworkCacheRef.current.get(rawArtUrl) : undefined;
    if (cached) {
      applyMetadata(cached);
      return;
    }

    if (!rawArtUrl) {
      applyMetadata(null);
      return;
    }

    if (rawArtUrl.startsWith('data:')) {
      applyMetadata(rawArtUrl);
      return;
    }

    // Set initial URL if HTTP/HTTPS, then upgrade to base64 data URL via main process
    // so Windows SMTC can render authenticated/proxied LMS artwork reliably.
    if (rawArtUrl.startsWith('http://') || rawArtUrl.startsWith('https://')) {
      applyMetadata(rawArtUrl);
    } else {
      applyMetadata(null);
    }

    const api = window.squeezeliteJr;
    if (!api) return;

    void api.lms
      .fetchArtworkDataUrl(rawArtUrl)
      .then((dataUrl) => {
        if (!dataUrl || cancelled) return;
        const cache = artworkCacheRef.current;
        if (cache.size > 40) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(rawArtUrl, dataUrl);
        applyMetadata(dataUrl);
      })
      .catch(() => {
        // Keep fallback metadata on artwork fetch failure
      });

    return () => {
      cancelled = true;
    };
  }, [trackId, trackTitle, trackArtist, trackAlbum, rawArtUrl]);

  // Keep SMTC playbackState synced
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    navigator.mediaSession.playbackState =
      mode === 'play' ? 'playing' : mode === 'pause' ? 'paused' : 'none';
  }, [mode]);

  // Keep SMTC timeline position synced (throttled naturally by integer second changes)
  const roundedPosition = Math.floor(Math.max(0, interpolatedTime));
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    if (!currentTrack || !Number.isFinite(duration) || duration <= 0) {
      try {
        navigator.mediaSession.setPositionState();
      } catch {
        // ignore
      }
      return;
    }

    const safePosition = Math.min(duration, Math.max(0, roundedPosition));
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: mode === 'play' && rate > 0 ? rate : 1,
        position: safePosition,
      });
    } catch {
      // ignore unsupported range errors
    }
  }, [currentTrack, duration, roundedPosition, mode, rate]);
}
