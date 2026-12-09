import React, { useMemo, useState } from 'react';
import {
  Disc3,
  Layers,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getSyncedMemberIds } from '../utils/roomGrouping';

export function MiniPlayerView(): React.JSX.Element {
  const {
    players,
    activePlayer,
    activePlayerId,
    playerStatus,
    interpolatedTime,
    playbackControl,
    setVolume,
    setMute,
    toggleMiniPlayer,
    openGroupRooms,
  } = useApp();

  const [volOpen, setVolOpen] = useState(false);

  const track = playerStatus?.currentTrack ?? null;
  const isPlaying = playerStatus?.mode === 'play';
  const duration = playerStatus?.duration ?? track?.duration ?? 0;
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (interpolatedTime / duration) * 100)) : 0;

  const volume = playerStatus?.volume ?? activePlayer?.volume ?? 50;
  const muted = playerStatus?.muted ?? activePlayer?.muted ?? false;

  const syncedCount = useMemo(() => {
    if (!activePlayerId) return 1;
    return getSyncedMemberIds(players, activePlayerId).size;
  }, [players, activePlayerId]);

  const handleOpenGroups = () => {
    void toggleMiniPlayer(false).then(() => {
      openGroupRooms(activePlayerId ?? undefined);
    });
  };

  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden border border-white/[0.12] bg-[#0e0e11] text-zinc-100 select-none">
      {/* Subtle Ambient Accent Tint */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          background:
            'radial-gradient(circle at 14% 50%, rgba(var(--ambient-rgb, 29, 185, 84), 0.35), transparent 60%)',
        }}
      />

      {/* Main Draggable Strip */}
      <div className="app-drag relative z-10 flex flex-1 items-center gap-3 px-3 py-2">
        {/* Album Artwork */}
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-zinc-900 shadow-lg ring-1 ring-white/10">
          {track?.artworkUrl ? (
            <img src={track.artworkUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-600">
              <Disc3 className="h-7 w-7" aria-hidden="true" />
            </div>
          )}
        </div>

        {/* Track Info + Room Pill */}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-white">
            {track ? track.title : 'Not Playing'}
          </p>
          <p className="truncate text-xs text-zinc-400">
            {track ? track.artist || 'Unknown Artist' : activePlayer?.name || 'Squeezelite-JR'}
          </p>
          <p className="mt-1 truncate text-[10px] font-medium text-zinc-500">
            {activePlayer?.name ?? 'No player'}
            {syncedCount > 1 ? ` + ${syncedCount - 1}` : ''}
          </p>
        </div>

        {/* Transport & Quick Controls */}
        <div className="app-no-drag flex shrink-0 flex-col items-end gap-1.5">
          {/* Top-right window controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleOpenGroups}
              title="Expand & Group Rooms"
              aria-label="Expand and open Group Rooms"
              className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-semibold transition cursor-pointer ${
                syncedCount > 1
                  ? 'bg-[#1db954]/20 text-[#1ed760]'
                  : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Layers className="h-3 w-3" aria-hidden="true" />
              {syncedCount > 1 ? syncedCount : null}
            </button>

            <button
              type="button"
              onClick={() => setVolOpen((v) => !v)}
              title={`Volume ${muted ? 'Muted' : `${Math.round(volume)}%`}`}
              aria-label="Toggle mini-player volume slider"
              aria-expanded={volOpen}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void toggleMiniPlayer(false)}
              title="Expand to full window (Ctrl+Shift+M)"
              aria-label="Expand to full window"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => void window.squeezeliteJr?.window.close()}
              title="Close"
              aria-label="Close window"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition hover:bg-red-600 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Transport or Compact Volume Bar */}
          {volOpen ? (
            <div className="flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#18181c] px-2 py-1">
              <button
                type="button"
                onClick={() => void setMute('toggle')}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="text-zinc-300 hover:text-white cursor-pointer"
              >
                {muted ? (
                  <VolumeX className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : Math.round(volume)}
                onChange={(e) => void setVolume(Number(e.target.value))}
                aria-label="Player volume"
                className="studio-slider w-20"
                style={
                  {
                    '--attr-min': 0,
                    '--attr-max': 100,
                    '--control-value': muted ? 0 : Math.round(volume),
                  } as React.CSSProperties
                }
              />
              <span className="w-6 text-right text-[10px] tabular-nums text-zinc-300">
                {muted ? '0' : Math.round(volume)}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void playbackControl('prev')}
                aria-label="Previous track"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <SkipBack className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void playbackControl('toggle')}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#1db954] text-black shadow-md transition hover:scale-105 hover:bg-[#1ed760] cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 translate-x-[0.5px] fill-current" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void playbackControl('next')}
                aria-label="Next track"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <SkipForward className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom 2.5px Live Progress Strip */}
      <div className="relative z-10 h-1 w-full bg-white/[0.08]" aria-hidden="true">
        <div
          className="h-full bg-[#1db954] transition-[width] duration-200 ease-linear"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}

export default MiniPlayerView;
