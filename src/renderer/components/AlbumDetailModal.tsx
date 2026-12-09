import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Disc3,
  ListEnd,
  ListPlus,
  Loader2,
  Mic2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { LmsTrack } from '@shared/types';
import { useApp } from '../context/AppContext';
import { useContextMenu } from './ContextMenu';

function formatTrackDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatTotalDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs} hr ${mins} min`;
  }
  if (mins > 0) {
    return `${mins} min ${secs} sec`;
  }
  return `${secs} sec`;
}

function formatAudioBadge(track: LmsTrack): string | null {
  const parts: string[] = [];
  if (track.type) {
    parts.push(track.type.toUpperCase());
  }
  if (track.sampleSize && track.sampleRate) {
    const khz = Number((track.sampleRate / 1000).toFixed(1));
    parts.push(`${track.sampleSize}/${khz}kHz`);
  } else if (track.sampleRate) {
    const khz = Number((track.sampleRate / 1000).toFixed(1));
    parts.push(`${khz}kHz`);
  } else if (track.bitrate) {
    parts.push(track.bitrate);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

const CLOSED_BY_ANY = {
  closedby: 'any',
} as unknown as React.DialogHTMLAttributes<HTMLDialogElement>;

export function AlbumDetailModal(): React.JSX.Element {
  const {
    selectedAlbum,
    setSelectedAlbum,
    getAlbumTracks,
    queueAlbum,
    playAlbumFromTrack,
    queueTrack,
    navigateToArtist,
    playerStatus,
    playbackControl,
  } = useApp();
  const { openContextMenu } = useContextMenu();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const headingId = useId();

  const [tracks, setTracks] = useState<LmsTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'load' | 'insert' | 'add' | null>(null);
  const [artFailed, setArtFailed] = useState(false);

  const loadTracks = useCallback(
    async (albumId: string) => {
      setLoading(true);
      setError(null);
      try {
        const result = await getAlbumTracks(albumId);
        setTracks(result);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load album tracks.');
        setTracks([]);
      } finally {
        setLoading(false);
      }
    },
    [getAlbumTracks]
  );

  // Sync <dialog> top-layer modal open state with selectedAlbum
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (selectedAlbum) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [selectedAlbum]);

  // Fetch tracks when selectedAlbum changes
  useEffect(() => {
    setArtFailed(false);
    if (!selectedAlbum) {
      setTracks([]);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    getAlbumTracks(selectedAlbum.id)
      .then((list) => {
        if (!cancelled) {
          setTracks(list);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load album tracks.');
          setTracks([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedAlbum, getAlbumTracks]);

  const handleClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setSelectedAlbum(null);
  }, [setSelectedAlbum]);

  const isOutsideSheet = (event: React.PointerEvent<HTMLDialogElement>): boolean => {
    const sheet = sheetRef.current;
    if (!sheet) return false;
    const rect = sheet.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  const handleDialogPointerDown = (event: React.PointerEvent<HTMLDialogElement>) => {
    pressedOutsideRef.current = isOutsideSheet(event);
  };

  const handleDialogPointerUp = (event: React.PointerEvent<HTMLDialogElement>) => {
    if (pressedOutsideRef.current && isOutsideSheet(event)) {
      pressedOutsideRef.current = false;
      handleClose();
    } else {
      pressedOutsideRef.current = false;
    }
  };

  const handleAlbumQueue = async (cmd: 'load' | 'insert' | 'add') => {
    if (!selectedAlbum || busyAction) return;
    setBusyAction(cmd);
    try {
      await queueAlbum(selectedAlbum.id, cmd);
    } finally {
      setBusyAction(null);
    }
  };

  const totalDuration = useMemo(
    () => tracks.reduce((sum, track) => sum + (Number.isFinite(track.duration) ? track.duration : 0), 0),
    [tracks]
  );

  const hasMultipleDiscs = useMemo(() => {
    const discs = new Set(tracks.map((t) => t.discNumber).filter((d): d is number => Boolean(d)));
    return discs.size > 1;
  }, [tracks]);

  const isHiRes = useMemo(
    () =>
      tracks.some(
        (t) =>
          (t.sampleRate !== undefined && t.sampleRate > 48000) ||
          (t.sampleSize !== undefined && t.sampleSize >= 24)
      ),
    [tracks]
  );

  const isLossless = useMemo(
    () =>
      tracks.some((t) => {
        const codec = t.type?.toLowerCase();
        return codec === 'flac' || codec === 'alac' || codec === 'pcm' || codec === 'wav' || codec === 'aiff';
      }),
    [tracks]
  );

  const currentTrackId = playerStatus?.currentTrack?.id;
  const currentTrackTitle = playerStatus?.currentTrack?.title;
  const isPlaying = playerStatus?.mode === 'play';

  return (
    <dialog
      ref={dialogRef}
      className="avr-drawer-dialog"
      aria-labelledby={headingId}
      onClose={() => setSelectedAlbum(null)}
      onPointerDown={handleDialogPointerDown}
      onPointerUp={handleDialogPointerUp}
      {...CLOSED_BY_ANY}
    >
      {selectedAlbum ? (
        <div className="flex h-full w-full items-center justify-center p-3 sm:p-6">
          <article
            ref={sheetRef}
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#121215] shadow-[0_28px_80px_rgba(0,0,0,0.75)]"
          >
            {/* Hero Header */}
            <header className="ambient-hero-wash relative shrink-0 border-b border-white/[0.08] px-5 pb-5 pt-4 sm:px-7 sm:pb-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <button
                  ref={closeButtonRef}
                  type="button"
                  autoFocus
                  onClick={handleClose}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-black/35 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-black/55 hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back to Library
                </button>

                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close album details"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-black/35 text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
                {/* Large Square Album Art */}
                <div className="relative h-40 w-40 shrink-0 overflow-hidden rounded-xl bg-zinc-900 shadow-[0_18px_45px_rgba(0,0,0,0.65)] ring-1 ring-white/10 sm:h-48 sm:w-48">
                  {selectedAlbum.artworkUrl && !artFailed ? (
                    <img
                      src={selectedAlbum.artworkUrl}
                      alt={`${selectedAlbum.title} cover art`}
                      onError={() => setArtFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-black text-zinc-500">
                      <Disc3 className="h-16 w-16 opacity-60" aria-hidden="true" />
                    </div>
                  )}
                </div>

                {/* Metadata + Actions */}
                <div className="min-w-0 flex-1 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-300">
                      {selectedAlbum.compilation ? 'Compilation' : 'Album'}
                    </span>
                    {isHiRes ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                        <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                        Hi-Res Audio
                      </span>
                    ) : isLossless ? (
                      <span className="inline-flex items-center rounded-full border border-[#1db954]/30 bg-[#1db954]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#1ed760]">
                        Lossless
                      </span>
                    ) : null}
                  </div>

                  <h2
                    id={headingId}
                    className="truncate text-2xl font-extrabold tracking-tight text-white sm:text-4xl"
                    title={selectedAlbum.title}
                  >
                    {selectedAlbum.title}
                  </h2>

                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-300">
                    <span className="font-semibold text-white">{selectedAlbum.artist || 'Unknown Artist'}</span>
                    {selectedAlbum.year ? (
                      <>
                        <span className="text-zinc-500" aria-hidden="true">·</span>
                        <span className="tabular-nums">{selectedAlbum.year}</span>
                      </>
                    ) : null}
                    <span className="text-zinc-500" aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {tracks.length || selectedAlbum.trackCount || 0}{' '}
                      {(tracks.length || selectedAlbum.trackCount || 0) === 1 ? 'track' : 'tracks'}
                    </span>
                    {totalDuration > 0 ? (
                      <>
                        <span className="text-zinc-500" aria-hidden="true">·</span>
                        <span className="tabular-nums text-zinc-400">{formatTotalDuration(totalDuration)}</span>
                      </>
                    ) : null}
                  </p>

                  {/* Action Bar */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleAlbumQueue('load')}
                      className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-6 py-2.5 text-sm font-bold text-black shadow-lg shadow-[#1db954]/20 transition hover:scale-[1.02] hover:bg-[#1ed760] active:scale-[0.99] disabled:opacity-60"
                    >
                      {busyAction === 'load' ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                      Play Album
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleAlbumQueue('insert')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.12] disabled:opacity-60"
                    >
                      {busyAction === 'insert' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ListEnd className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Play Next
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleAlbumQueue('add')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.12] disabled:opacity-60"
                    >
                      {busyAction === 'add' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Add to Queue
                    </button>
                  </div>
                </div>
              </div>
            </header>

            {/* Tracklist Table Body */}
            <div className="studio-scroll flex-1 overflow-y-auto px-3 py-3 sm:px-5">
              {loading ? (
                <div className="space-y-2 p-2" role="status" aria-label="Loading album tracks">
                  {Array.from({ length: 7 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-4 rounded-lg bg-white/[0.03] px-3 py-3 animate-pulse"
                    >
                      <div className="h-4 w-6 rounded bg-white/[0.08]" />
                      <div className="h-4 flex-1 rounded bg-white/[0.08]" />
                      <div className="hidden h-4 w-28 rounded bg-white/[0.06] sm:block" />
                      <div className="hidden h-4 w-20 rounded bg-white/[0.06] md:block" />
                      <div className="h-4 w-10 rounded bg-white/[0.06]" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                  <p className="text-sm font-medium text-red-400">{error}</p>
                  <button
                    type="button"
                    onClick={() => void loadTracks(selectedAlbum.id)}
                    className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry Loading Tracks
                  </button>
                </div>
              ) : tracks.length === 0 ? (
                <div className="py-14 text-center text-sm text-zinc-400">
                  No tracks found for this album.
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label={`Tracks on ${selectedAlbum.title}`}
                  className="overflow-x-auto"
                >
                  <table className="w-full border-collapse text-left text-sm">
                    <caption className="visually-hidden">
                      Tracks on {selectedAlbum.title} by {selectedAlbum.artist}
                    </caption>
                    <thead className="sticky top-0 z-10 border-b border-white/[0.08] bg-[#121215]/95 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 backdrop-blur-md">
                      <tr>
                        <th scope="col" className="w-12 py-2.5 pl-3 pr-2 text-center">
                          #
                        </th>
                        <th scope="col" className="py-2.5 pr-4">
                          Title
                        </th>
                        <th scope="col" className="hidden py-2.5 pr-4 sm:table-cell">
                          Artist
                        </th>
                        <th scope="col" className="hidden py-2.5 pr-4 md:table-cell">
                          Format
                        </th>
                        <th scope="col" className="w-20 py-2.5 pr-3 text-right">
                          <span className="inline-flex items-center justify-end gap-1">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="visually-hidden">Duration</span>
                          </span>
                        </th>
                        <th scope="col" className="w-24 py-2.5 pr-3 text-right">
                          <span className="visually-hidden">Track Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {tracks.map((track, index) => {
                        const prevDisc = index > 0 ? tracks[index - 1].discNumber : undefined;
                        const showDiscHeader =
                          hasMultipleDiscs &&
                          track.discNumber !== undefined &&
                          track.discNumber !== prevDisc;

                        const isCurrent =
                          (Boolean(currentTrackId) && currentTrackId === track.id) ||
                          (Boolean(currentTrackTitle) &&
                            currentTrackTitle === track.title &&
                            playerStatus?.currentTrack?.album === selectedAlbum.title);
                        const isPlayingRow = isCurrent && isPlaying;
                        const audioBadge = formatAudioBadge(track);

                        return (
                          <React.Fragment key={`${track.id}-${index}`}>
                            {showDiscHeader ? (
                              <tr className="bg-white/[0.02]">
                                <td
                                  colSpan={6}
                                  className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-zinc-400"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Disc {track.discNumber}
                                  </span>
                                </td>
                              </tr>
                            ) : null}

                            <tr
                              onContextMenu={(e) => {
                                const artistId = track.artistId || selectedAlbum.artistId;
                                const artistName = track.artist || selectedAlbum.artist;
                                openContextMenu(
                                  e,
                                  [
                                    {
                                      id: 'play-from-here',
                                      label: 'Play Album from Here',
                                      icon: <Play className="h-3.5 w-3.5 text-[#1ed760]" />,
                                      onSelect: () =>
                                        void playAlbumFromTrack(selectedAlbum.id, index),
                                    },
                                    {
                                      id: 'play-next',
                                      label: 'Play Next',
                                      icon: <ListEnd className="h-3.5 w-3.5" />,
                                      onSelect: () => void queueTrack(track.id, 'insert'),
                                    },
                                    {
                                      id: 'add-queue',
                                      label: 'Add to Queue',
                                      icon: <Plus className="h-3.5 w-3.5" />,
                                      onSelect: () => void queueTrack(track.id, 'add'),
                                    },
                                    ...(artistId
                                      ? [
                                          {
                                            id: 'go-artist',
                                            label: `Go to Artist (${artistName})`,
                                            icon: <Mic2 className="h-3.5 w-3.5" />,
                                            dividerBefore: true,
                                            onSelect: () => navigateToArtist(artistId, artistName),
                                          },
                                        ]
                                      : []),
                                  ],
                                  track.title,
                                );
                              }}
                              className={`group transition-colors ${
                                isCurrent ? 'bg-[#1db954]/[0.08]' : 'hover:bg-[#18181c]'
                              }`}
                            >
                              <td className="w-12 py-2.5 pl-3 pr-2 text-center tabular-nums">
                                <div className="relative flex items-center justify-center">
                                  <span
                                    className={`text-xs group-hover:hidden group-focus-within:hidden ${
                                      isCurrent ? 'font-bold text-[#1ed760]' : 'text-zinc-400'
                                    }`}
                                  >
                                    {isPlayingRow ? '▶' : track.trackNumber ?? index + 1}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      isCurrent
                                        ? void playbackControl('toggle')
                                        : void playAlbumFromTrack(selectedAlbum.id, index)
                                    }
                                    aria-label={
                                      isPlayingRow
                                        ? `Pause ${track.title}`
                                        : `Play album starting at ${track.title}`
                                    }
                                    className="hidden h-7 w-7 items-center justify-center rounded-full bg-[#1db954] text-black transition hover:bg-[#1ed760] group-hover:inline-flex group-focus-within:inline-flex"
                                  >
                                    {isPlayingRow ? (
                                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                    ) : (
                                      <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              </td>

                              <td className="max-w-[260px] py-2.5 pr-4">
                                <div className="truncate font-medium">
                                  <span className={isCurrent ? 'font-semibold text-[#1ed760]' : 'text-zinc-100'}>
                                    {track.title}
                                  </span>
                                </div>
                                <div className="truncate text-xs text-zinc-400 sm:hidden">
                                  {track.artist || selectedAlbum.artist}
                                </div>
                              </td>

                              <td className="hidden max-w-[180px] truncate py-2.5 pr-4 text-xs text-zinc-400 sm:table-cell">
                                {track.artist || selectedAlbum.artist}
                              </td>

                              <td className="hidden py-2.5 pr-4 md:table-cell">
                                {audioBadge ? (
                                  <span className="inline-flex rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-300">
                                    {audioBadge}
                                  </span>
                                ) : (
                                  <span className="text-xs text-zinc-600">—</span>
                                )}
                              </td>

                              <td className="py-2.5 pr-3 text-right text-xs tabular-nums text-zinc-400">
                                {formatTrackDuration(track.duration)}
                              </td>

                              <td className="py-2.5 pr-3 text-right">
                                <div className="inline-flex items-center justify-end gap-1 opacity-75 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                                  <button
                                    type="button"
                                    onClick={() => void playAlbumFromTrack(selectedAlbum.id, index)}
                                    title="Play album from this track"
                                    aria-label={`Play album starting at ${track.title}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 transition hover:bg-white/[0.1] hover:text-[#1ed760]"
                                  >
                                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void queueTrack(track.id, 'insert')}
                                    title="Play next"
                                    aria-label={`Play ${track.title} next`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/[0.1] hover:text-white"
                                  >
                                    <ListEnd className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void queueTrack(track.id, 'add')}
                                    title="Add to queue"
                                    aria-label={`Add ${track.title} to queue`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/[0.1] hover:text-white"
                                  >
                                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </article>
        </div>
      ) : null}
    </dialog>
  );
}

export default AlbumDetailModal;
