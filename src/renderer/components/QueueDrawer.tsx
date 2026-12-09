import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { LmsTrack } from '@shared/types';
import { useApp } from '../context/AppContext';

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface IndexedQueueTrack {
  track: LmsTrack;
  queueIndex: number;
}

const CLOSED_BY_ANY = {
  closedby: 'any',
} as unknown as React.DialogHTMLAttributes<HTMLDialogElement>;

export function QueueDrawer(): React.JSX.Element {
  const {
    queueDrawerOpen,
    setQueueDrawerOpen,
    activePlayer,
    playerStatus,
    playbackControl,
    jumpToQueueIndex,
    removeQueueIndex,
    clearQueue,
    saveQueueAsPlaylist,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const headingId = useId();
  const saveInputId = useId();

  const [playlistName, setPlaylistName] = useState('');
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);

  // Sync native <dialog> modal visibility with queueDrawerOpen
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (queueDrawerOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [queueDrawerOpen]);

  const handleClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setQueueDrawerOpen(false);
  }, [setQueueDrawerOpen]);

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

  const queue = playerStatus?.queue ?? [];
  const curIndex = playerStatus?.playlistCurIndex ?? -1;
  const currentTrack = playerStatus?.currentTrack ?? null;
  const isPlaying = playerStatus?.mode === 'play';

  const { upNext, playedEarlier } = useMemo(() => {
    const indexed: IndexedQueueTrack[] = queue.map((track, idx) => ({
      track,
      queueIndex: track.playlistIndex !== undefined ? track.playlistIndex : idx,
    }));

    if (curIndex < 0) {
      return { upNext: indexed, playedEarlier: [] as IndexedQueueTrack[] };
    }

    const next: IndexedQueueTrack[] = [];
    const earlier: IndexedQueueTrack[] = [];

    for (const item of indexed) {
      if (item.queueIndex > curIndex) {
        next.push(item);
      } else if (item.queueIndex < curIndex) {
        earlier.push(item);
      }
    }

    return { upNext: next, playedEarlier: earlier };
  }, [queue, curIndex]);

  const totalQueueTracks = playerStatus?.playlistTracks ?? queue.length;
  const playerLabel = activePlayer?.name ?? playerStatus?.playerName ?? 'No player selected';

  const handleSavePlaylist = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = playlistName.trim();
    if (!trimmed || saving || queue.length === 0) return;

    setSaving(true);
    try {
      await saveQueueAsPlaylist(trimmed);
      setPlaylistName('');
    } finally {
      setSaving(false);
    }
  };

  const handleClearQueue = async () => {
    if (clearing || queue.length === 0) return;
    setClearing(true);
    try {
      await clearQueue();
    } finally {
      setClearing(false);
    }
  };

  const renderQueueItem = ({ track, queueIndex }: IndexedQueueTrack, dimmed = false) => (
    <li
      key={`${track.id}-${queueIndex}`}
      className={`group flex items-center gap-2 rounded-xl border border-transparent px-2 py-2 transition hover:border-white/[0.06] hover:bg-[#18181c] ${
        dimmed ? 'opacity-65 hover:opacity-100' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => void jumpToQueueIndex(queueIndex)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
        aria-label={`Jump to ${track.title} by ${track.artist}`}
      >
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10">
          {track.artworkUrl ? (
            <img
              src={track.artworkUrl}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-600">
              <Disc3 className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
          <span className="absolute inset-0 hidden items-center justify-center bg-black/60 text-white group-hover:flex group-focus-within:flex">
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-zinc-100 group-hover:text-white">
            {track.title}
          </p>
          <p className="truncate text-xs text-zinc-400">
            {track.artist || 'Unknown Artist'}
            {track.album ? ` · ${track.album}` : ''}
          </p>
        </div>

        <span className="shrink-0 text-xs tabular-nums text-zinc-500">
          {formatDuration(track.duration)}
        </span>
      </button>

      <button
        type="button"
        onClick={() => void removeQueueIndex(queueIndex)}
        title="Remove from queue"
        aria-label={`Remove ${track.title} from queue`}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 opacity-0 transition hover:bg-white/[0.1] hover:text-red-400 focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </li>
  );

  return (
    <dialog
      ref={dialogRef}
      className="avr-drawer-dialog"
      aria-labelledby={headingId}
      onClose={() => setQueueDrawerOpen(false)}
      onPointerDown={handleDialogPointerDown}
      onPointerUp={handleDialogPointerUp}
      {...CLOSED_BY_ANY}
    >
      {queueDrawerOpen ? (
        <aside
          ref={sheetRef}
          className="animate-slide-in-right ml-auto flex h-full w-full max-w-[430px] flex-col border-l border-white/[0.1] bg-[#121215] shadow-[-16px_0_48px_rgba(0,0,0,0.65)]"
        >
          {/* Header */}
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
            <div className="min-w-0">
              <h2 id={headingId} className="flex items-center gap-2 text-base font-bold text-white">
                <ListMusic className="h-4 w-4 text-[#1db954]" aria-hidden="true" />
                Play Queue
              </h2>
              <p className="mt-0.5 truncate text-xs text-zinc-400">
                <span className="font-medium text-zinc-300">{playerLabel}</span>
                <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {totalQueueTracks} {totalQueueTracks === 1 ? 'track' : 'tracks'}
                </span>
              </p>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              autoFocus
              onClick={handleClose}
              aria-label="Close play queue drawer"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.12] hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>

          {/* Body */}
          <div className="studio-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
            {/* Now Playing Pinned Card */}
            {currentTrack ? (
              <section aria-label="Now playing">
                <h3 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-400">
                  Now Playing
                </h3>
                <div className="flex items-center gap-3 rounded-xl border border-[#1db954]/30 bg-[#18181c] p-3 shadow-lg shadow-black/25">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10">
                    {currentTrack.artworkUrl ? (
                      <img
                        src={currentTrack.artworkUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#1db954]">
                        <Disc3 className="h-6 w-6" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#1ed760]">
                      {currentTrack.title}
                    </p>
                    <p className="truncate text-xs text-zinc-300">
                      {currentTrack.artist || 'Unknown Artist'}
                    </p>
                    {currentTrack.album ? (
                      <p className="truncate text-[11px] text-zinc-500">{currentTrack.album}</p>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => void playbackControl('toggle')}
                    aria-label={isPlaying ? 'Pause playback' : 'Resume playback'}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1db954] text-black transition hover:bg-[#1ed760]"
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-[0.5px] fill-current" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </section>
            ) : null}

            {/* Up Next List */}
            <section aria-label="Up next">
              <div className="mb-2 flex items-center justify-between px-1">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-400">
                  Up Next
                </h3>
                {upNext.length > 0 ? (
                  <span className="text-[11px] tabular-nums text-zinc-500">
                    {upNext.length} remaining
                  </span>
                ) : null}
              </div>

              {queue.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.02] px-6 py-12 text-center">
                  <ListMusic className="mb-3 h-9 w-9 text-zinc-600" aria-hidden="true" />
                  <p className="text-sm font-medium text-zinc-300">Your queue is empty</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Play an album, playlist, or track from your library to build a queue.
                  </p>
                </div>
              ) : upNext.length === 0 ? (
                <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-6 text-center text-xs text-zinc-400">
                  End of queue reached. Add more albums or tracks to keep the music flowing.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {upNext.map((item) => renderQueueItem(item, false))}
                </ul>
              )}
            </section>

            {/* Played Earlier Section (allows jumping back in current LMS playlist) */}
            {playedEarlier.length > 0 ? (
              <section aria-label="Earlier in queue">
                <h3 className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-500">
                  Earlier in Queue
                </h3>
                <ul className="space-y-0.5">
                  {playedEarlier.map((item) => renderQueueItem(item, true))}
                </ul>
              </section>
            ) : null}
          </div>

          {/* Footer: Save as Playlist + Clear Queue */}
          <footer className="shrink-0 space-y-3 border-t border-white/[0.08] bg-[#0d0d10] p-4">
            <form onSubmit={(e) => void handleSavePlaylist(e)} className="flex items-center gap-2">
              <label htmlFor={saveInputId} className="visually-hidden">
                Save current queue as playlist name
              </label>
              <input
                id={saveInputId}
                type="text"
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
                placeholder="Save queue as playlist..."
                disabled={queue.length === 0 || saving}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!playlistName.trim() || queue.length === 0 || saving}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#1db954] px-3.5 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-400"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Save
              </button>
            </form>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-500">
                Click any track to jump immediately
              </span>
              <button
                type="button"
                disabled={queue.length === 0 || clearing}
                onClick={() => void handleClearQueue()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 transition hover:bg-red-500/20 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {clearing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Clear Queue
              </button>
            </div>
          </footer>
        </aside>
      ) : null}
    </dialog>
  );
}

export default QueueDrawer;
