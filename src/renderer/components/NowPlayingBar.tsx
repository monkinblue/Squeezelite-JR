import React, { useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Layers,
  ListMusic,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Speaker,
  Square,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { LmsTrack } from '@shared/types';
import { useApp } from '../context/AppContext';
import { getSyncedMemberIds } from '../utils/roomGrouping';

function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatAudioBadge(track: LmsTrack | null): string | null {
  if (!track) return null;
  const codec = track.type ? track.type.toUpperCase() : '';
  if (track.sampleSize && track.sampleRate) {
    const khzRaw = track.sampleRate / 1000;
    const khz = Number.isInteger(khzRaw) ? `${khzRaw}kHz` : `${khzRaw.toFixed(1)}kHz`;
    return codec ? `${codec} · ${track.sampleSize}/${khz}` : `${track.sampleSize}/${khz}`;
  }
  if (codec && track.bitrate) {
    return `${codec} · ${track.bitrate}`;
  }
  if (codec) return codec;
  return track.bitrate ?? null;
}

export const NowPlayingBar: React.FC = () => {
  const {
    players,
    activePlayer,
    playerStatus,
    interpolatedTime,
    playbackControl,
    seek,
    setVolume,
    setMute,
    setShuffle,
    setRepeat,
    setSleepTimer,
    setActiveView,
    queueDrawerOpen,
    setQueueDrawerOpen,
    groupDrawerOpen,
    openGroupRooms,
    avrState,
    avrDrawerOpen,
    setAvrDrawerOpen,
  } = useApp();

  const currentTrack = playerStatus?.currentTrack ?? null;
  const isPlaying = playerStatus?.mode === 'play';
  const duration = playerStatus?.duration ?? currentTrack?.duration ?? 0;
  const shuffle = playerStatus?.shuffle ?? 0;
  const repeat = playerStatus?.repeat ?? 0;
  const queueCount = playerStatus?.playlistTracks ?? playerStatus?.queue.length ?? 0;
  const muted = playerStatus?.muted ?? activePlayer?.muted ?? false;
  const serverVolume = playerStatus?.volume ?? activePlayer?.volume ?? 0;
  const sleepRemainingSec = playerStatus?.sleepRemainingSec ?? 0;

  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const sleepMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sleepMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (sleepMenuRef.current && !sleepMenuRef.current.contains(e.target as Node)) {
        setSleepMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSleepMenuOpen(false);
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [sleepMenuOpen]);

  // Album art fallback if URL fails to load
  const [artFailed, setArtFailed] = useState(false);
  useEffect(() => {
    setArtFailed(false);
  }, [currentTrack?.artworkUrl]);

  // Smooth scrub state (commit seek only on release / keyboard change)
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const isScrubbingRef = useRef(false);
  const scrubLatestRef = useRef<number | null>(null);

  useEffect(() => {
    const commitScrub = (): void => {
      if (!isScrubbingRef.current) return;
      isScrubbingRef.current = false;
      const target = scrubLatestRef.current;
      scrubLatestRef.current = null;
      setScrubTime(null);
      if (target !== null) {
        void seek(target);
      }
    };

    window.addEventListener('pointerup', commitScrub);
    window.addEventListener('pointercancel', commitScrub);
    return () => {
      window.removeEventListener('pointerup', commitScrub);
      window.removeEventListener('pointercancel', commitScrub);
    };
  }, [seek]);

  // Smooth volume dragging state
  const [localVolume, setLocalVolume] = useState<number | null>(null);
  const isDraggingVolRef = useRef(false);
  const volThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const endVolumeDrag = (): void => {
      if (!isDraggingVolRef.current) return;
      isDraggingVolRef.current = false;
      setLocalVolume(null);
    };
    window.addEventListener('pointerup', endVolumeDrag);
    window.addEventListener('pointercancel', endVolumeDrag);
    return () => {
      window.removeEventListener('pointerup', endVolumeDrag);
      window.removeEventListener('pointercancel', endVolumeDrag);
      if (volThrottleRef.current) clearTimeout(volThrottleRef.current);
    };
  }, []);

  const displayTime = scrubTime !== null ? scrubTime : Math.min(interpolatedTime, duration || interpolatedTime);
  const maxDuration = Math.max(1, duration);
  const clampedDisplayTime = Math.min(
    maxDuration,
    Math.max(0, Math.round(displayTime * 4) / 4),
  );

  const displayVolume = muted ? 0 : (localVolume ?? serverVolume);
  const audioBadge = formatAudioBadge(currentTrack);

  const handleShuffleCycle = (): void => {
    const next = ((shuffle + 1) % 3) as 0 | 1 | 2;
    void setShuffle(next);
  };

  const handleRepeatCycle = (): void => {
    const next = ((repeat + 1) % 3) as 0 | 1 | 2;
    void setRepeat(next);
  };

  const shuffleLabel =
    shuffle === 0
      ? 'Shuffle off. Click to shuffle songs'
      : shuffle === 1
        ? 'Shuffle songs active. Click to shuffle albums'
        : 'Shuffle albums active. Click to disable shuffle';

  const repeatLabel =
    repeat === 0
      ? 'Repeat off. Click to repeat current track'
      : repeat === 1
        ? 'Repeat current track active. Click to repeat queue'
        : 'Repeat queue active. Click to disable repeat';

  const handleSeekChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const nextVal = Number(event.target.value);
    if (isScrubbingRef.current) {
      scrubLatestRef.current = nextVal;
      setScrubTime(nextVal);
    } else {
      // Keyboard arrow / click jump outside pointer drag
      void seek(nextVal);
    }
  };

  const handleVolumeChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const nextVal = Number(event.target.value);
    setLocalVolume(nextVal);
    if (volThrottleRef.current) {
      clearTimeout(volThrottleRef.current);
    }
    volThrottleRef.current = setTimeout(() => {
      void setVolume(nextVal);
    }, 35);
  };

  const VolumeIcon =
    muted || displayVolume === 0 ? VolumeX : displayVolume < 50 ? Volume1 : Volume2;

  return (
    <footer
      aria-label="Now playing controls"
      className="h-[88px] shrink-0 ambient-now-playing px-4 grid grid-cols-[minmax(0,30%)_minmax(0,40%)_minmax(0,30%)] items-center gap-4 select-none z-20"
    >
      {/* Left (30%): Artwork + Track Metadata + Codec Pill */}
      <div className="flex items-center gap-3.5 min-w-0">
        <button
          type="button"
          onClick={() => setQueueDrawerOpen(!queueDrawerOpen)}
          aria-label="Toggle playback queue"
          className="h-14 w-14 rounded-lg bg-[#18181c] border border-white/[0.12] shadow-lg overflow-hidden shrink-0 flex items-center justify-center group cursor-pointer"
        >
          {currentTrack?.artworkUrl && !artFailed ? (
            <img
              src={currentTrack.artworkUrl}
              alt={`${currentTrack.album || currentTrack.title} cover art`}
              onError={() => setArtFailed(true)}
              className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <Disc3
              className={`h-7 w-7 text-zinc-500 ${isPlaying ? 'animate-spin' : ''}`}
              style={isPlaying ? { animationDuration: '6s' } : undefined}
              aria-hidden="true"
            />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <p
              className={`text-sm font-semibold truncate ${
                currentTrack ? 'text-white' : 'text-zinc-500'
              }`}
              title={currentTrack?.title ?? 'Nothing playing'}
            >
              {currentTrack?.title ?? 'Nothing playing'}
            </p>
            {audioBadge && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/[0.1] text-[10px] font-mono uppercase tracking-wider text-[#1ed760] shrink-0">
                {audioBadge}
              </span>
            )}
          </div>

          <p
            className="text-xs text-zinc-400 truncate"
            title={
              currentTrack
                ? `${currentTrack.artist}${currentTrack.album ? ` · ${currentTrack.album}` : ''}`
                : 'Select a track from your library'
            }
          >
            {currentTrack
              ? `${currentTrack.artist}${currentTrack.album ? ` · ${currentTrack.album}` : ''}`
              : 'Select a track from your library'}
          </p>
        </div>
      </div>

      {/* Center (40%): Transport Controls + Seek Slider */}
      <div className="flex flex-col items-center justify-center gap-1.5 min-w-0">
        <div className="flex items-center justify-center gap-2.5">
          {/* Shuffle */}
          <button
            type="button"
            onClick={handleShuffleCycle}
            aria-label={shuffleLabel}
            aria-pressed={shuffle > 0}
            title={
              shuffle === 0
                ? 'Shuffle: Off'
                : shuffle === 1
                  ? 'Shuffle: Songs'
                  : 'Shuffle: Albums'
            }
            className={`relative h-8 w-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              shuffle > 0
                ? 'text-[#1ed760] hover:bg-white/[0.06]'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
            {shuffle === 2 && (
              <span className="absolute top-0.5 right-0.5 text-[8px] font-bold leading-none text-[#1ed760]">
                A
              </span>
            )}
            {shuffle > 0 && (
              <span
                className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[#1ed760]"
                aria-hidden="true"
              />
            )}
          </button>

          {/* Previous */}
          <button
            type="button"
            onClick={() => void playbackControl('prev')}
            aria-label="Previous track"
            title="Previous"
            className="h-8 w-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <SkipBack className="h-4 w-4 fill-current" aria-hidden="true" />
          </button>

          {/* Play / Pause */}
          <button
            type="button"
            onClick={() => void playbackControl('toggle')}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            className="h-9 w-9 rounded-full bg-white hover:bg-[#1ed760] text-black flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 fill-current translate-x-[1px]" aria-hidden="true" />
            )}
          </button>

          {/* Stop */}
          <button
            type="button"
            onClick={() => void playbackControl('stop')}
            aria-label="Stop playback"
            title="Stop"
            className="h-8 w-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          </button>

          {/* Next */}
          <button
            type="button"
            onClick={() => void playbackControl('next')}
            aria-label="Next track"
            title="Next"
            className="h-8 w-8 rounded-full flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <SkipForward className="h-4 w-4 fill-current" aria-hidden="true" />
          </button>

          {/* Repeat */}
          <button
            type="button"
            onClick={handleRepeatCycle}
            aria-label={repeatLabel}
            aria-pressed={repeat > 0}
            title={
              repeat === 0
                ? 'Repeat: Off'
                : repeat === 1
                  ? 'Repeat: One Track'
                  : 'Repeat: Queue'
            }
            className={`relative h-8 w-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              repeat > 0
                ? 'text-[#1ed760] hover:bg-white/[0.06]'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {repeat === 1 ? (
              <Repeat1 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Repeat className="h-4 w-4" aria-hidden="true" />
            )}
            {repeat > 0 && (
              <span
                className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[#1ed760]"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        {/* Seek Bar */}
        <div className="w-full max-w-[520px] flex items-center gap-2.5">
          <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-10 text-right shrink-0">
            {formatTime(displayTime)}
          </span>
          <input
            type="range"
            className="studio-slider"
            min={0}
            max={maxDuration}
            step={0.25}
            value={clampedDisplayTime}
            disabled={!currentTrack || duration <= 0}
            aria-label="Track playback position"
            aria-valuetext={`${formatTime(displayTime)} of ${formatTime(duration)}`}
            onPointerDown={() => {
              isScrubbingRef.current = true;
            }}
            onChange={handleSeekChange}
            style={
              {
                '--attr-min': 0,
                '--attr-max': maxDuration,
                '--control-value': clampedDisplayTime,
              } as React.CSSProperties
            }
          />
          <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-10 shrink-0">
            {formatTime(duration)}
          </span>
        </div>
      </div>

      {/* Right (30%): Active Player + Queue + AVR + Volume */}
      <div className="flex items-center justify-end gap-2 min-w-0">
        {/* Active Player Quick Badge + Group Rooms Trigger (Responsive: compact icons below 768px) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setActiveView('rooms')}
            title={
              activePlayer
                ? `Active player: ${activePlayer.name} — open Rooms & Players`
                : 'Select an LMS player'
            }
            aria-label={`Active player: ${activePlayer?.name ?? 'None'}. Open Rooms and Players`}
            className="flex items-center gap-1.5 h-7 px-2 md:px-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-zinc-200 max-w-[165px] transition-colors cursor-pointer"
          >
            <Speaker className="h-3.5 w-3.5 text-[#1ed760] shrink-0" aria-hidden="true" />
            <span className="hidden md:inline truncate">{activePlayer?.name ?? 'No Player'}</span>
          </button>

          {players.length > 0 && (() => {
            const syncedCount = activePlayer
              ? Math.max(0, getSyncedMemberIds(players, activePlayer.id).size - 1)
              : 0;
            return (
              <button
                type="button"
                onClick={() => openGroupRooms(activePlayer?.id)}
                aria-expanded={groupDrawerOpen}
                aria-label={
                  syncedCount > 0
                    ? `Group Rooms (${syncedCount + 1} rooms synced)`
                    : 'Group Rooms'
                }
                title={
                  syncedCount > 0
                    ? `Group Rooms (${syncedCount + 1} synced)`
                    : 'Group Rooms (Multi-Room Sync)'
                }
                className={`h-7 px-2 rounded-full flex items-center gap-1 text-xs font-semibold transition-colors cursor-pointer ${
                  groupDrawerOpen || syncedCount > 0
                    ? 'bg-[#1db954]/20 text-[#1ed760] border border-[#1db954]/40 hover:bg-[#1db954]/30'
                    : 'bg-white/[0.05] text-zinc-300 border border-white/[0.08] hover:bg-white/[0.1] hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {syncedCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums">+{syncedCount}</span>
                )}
              </button>
            );
          })()}
        </div>

        {/* Sleep Timer Popover */}
        <div ref={sleepMenuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setSleepMenuOpen((prev) => !prev)}
            aria-expanded={sleepMenuOpen}
            aria-haspopup="menu"
            aria-label={
              sleepRemainingSec > 0
                ? `Sleep timer active: ${Math.ceil(sleepRemainingSec / 60)} minutes remaining`
                : 'Set sleep timer'
            }
            title={
              sleepRemainingSec > 0
                ? `Sleep Timer: ${Math.ceil(sleepRemainingSec / 60)}m remaining`
                : 'Sleep Timer'
            }
            className={`h-8 px-2 rounded-lg flex items-center gap-1 text-xs transition-colors cursor-pointer ${
              sleepRemainingSec > 0
                ? 'bg-[#1db954]/20 text-[#1ed760] border border-[#1db954]/40'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
            }`}
          >
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            {sleepRemainingSec > 0 && (
              <span className="font-mono text-[10px] tabular-nums">
                {Math.max(1, Math.ceil(sleepRemainingSec / 60))}m
              </span>
            )}
          </button>

          {sleepMenuOpen && (
            <div
              role="menu"
              aria-label="Sleep timer presets"
              className="absolute bottom-10 right-0 z-50 w-44 rounded-xl border border-white/[0.12] bg-[#18181c]/95 p-1.5 shadow-2xl shadow-black/75 backdrop-blur-xl"
            >
              <div className="border-b border-white/[0.08] px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Sleep Timer
              </div>
              {[
                { label: 'Off', seconds: 0 },
                { label: '15 minutes', seconds: 15 * 60 },
                { label: '30 minutes', seconds: 30 * 60 },
                { label: '45 minutes', seconds: 45 * 60 },
                { label: '60 minutes', seconds: 60 * 60 },
                { label: '90 minutes', seconds: 90 * 60 },
              ].map((opt) => (
                <button
                  key={opt.seconds}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSleepMenuOpen(false);
                    void setSleepTimer(opt.seconds);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-white/[0.1] hover:text-white cursor-pointer ${
                    opt.seconds === 0 && sleepRemainingSec === 0
                      ? 'font-semibold text-[#1ed760]'
                      : 'text-zinc-200'
                  }`}
                >
                  <span>{opt.label}</span>
                  {opt.seconds === 0 && sleepRemainingSec > 0 ? (
                    <span className="text-[10px] text-rose-400">Cancel</span>
                  ) : null}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Queue Drawer Toggle */}
        <button
          type="button"
          onClick={() => setQueueDrawerOpen(!queueDrawerOpen)}
          aria-expanded={queueDrawerOpen}
          aria-label={`Toggle playback queue (${queueCount} tracks)`}
          title="Playback Queue"
          className={`relative h-8 px-2 rounded-lg flex items-center gap-1 text-xs transition-colors cursor-pointer shrink-0 ${
            queueDrawerOpen
              ? 'bg-[#1db954]/20 text-[#1ed760] border border-[#1db954]/40'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
          }`}
        >
          <ListMusic className="h-4 w-4" aria-hidden="true" />
          {queueCount > 0 && (
            <span className="font-mono text-[11px] tabular-nums">{queueCount}</span>
          )}
        </button>

        {/* AVR Quick Toggle */}
        <button
          type="button"
          onClick={() => setAvrDrawerOpen(!avrDrawerOpen)}
          aria-expanded={avrDrawerOpen}
          aria-label="Toggle Denon/Marantz AVR drawer"
          title="Denon / Marantz AVR Control (Ctrl+Shift+A)"
          className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            avrDrawerOpen
              ? 'bg-[#1db954]/20 text-[#1ed760] border border-[#1db954]/40'
              : avrState.connected && avrState.power === 'ON'
                ? 'text-[#1ed760] hover:bg-white/[0.06] border border-transparent'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Mute Button + Volume Slider */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void setMute('toggle')}
            aria-label={muted ? 'Unmute player' : 'Mute player'}
            aria-pressed={muted}
            title={muted ? 'Unmute' : 'Mute'}
            className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              muted
                ? 'text-rose-400 hover:bg-white/[0.06]'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <VolumeIcon className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="w-24">
            <input
              type="range"
              className="studio-slider"
              min={0}
              max={100}
              step={1}
              value={displayVolume}
              aria-label="Player volume"
              aria-valuetext={muted ? 'Muted' : `${displayVolume} percent`}
              onPointerDown={() => {
                isDraggingVolRef.current = true;
              }}
              onChange={handleVolumeChange}
              style={
                {
                  '--attr-min': 0,
                  '--attr-max': 100,
                  '--control-value': displayVolume,
                } as React.CSSProperties
              }
            />
          </div>

          <span className="text-[11px] font-mono tabular-nums text-zinc-400 w-9 text-right">
            {muted ? 'MUTE' : `${displayVolume}%`}
          </span>
        </div>
      </div>
    </footer>
  );
};
