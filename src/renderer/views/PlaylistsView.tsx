import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Disc3,
  ListEnd,
  ListMusic,
  ListPlus,
  Loader2,
  Mic2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import type { LmsPlaylist, LmsTrack } from '@shared/types';
import { useApp } from '../context/AppContext';
import { useContextMenu } from '../components/ContextMenu';

function formatTrackDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatTotalDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  if (hrs > 0) return `${hrs} hr ${mins} min`;
  return `${mins} min`;
}

export function PlaylistsView(): React.JSX.Element {
  const {
    connection,
    demoMode,
    setDemoMode,
    librarySessionKey,
    setActiveView,
    getPlaylists,
    getPlaylistTracks,
    queuePlaylist,
    queueTrack,
    navigateToArtist,
    saveQueueAsPlaylist,
    setShuffle,
    playerStatus,
  } = useApp();
  const { openContextMenu } = useContextMenu();

  const quickSaveInputId = useId();
  const isReady = connection.status === 'connected' || demoMode;

  const [playlists, setPlaylists] = useState<LmsPlaylist[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [tracks, setTracks] = useState<LmsTrack[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);

  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [savingQueue, setSavingQueue] = useState(false);
  const [busyAction, setBusyAction] = useState<'play' | 'shuffle' | 'add' | null>(null);
  const listSeqRef = useRef(0);

  const loadPlaylists = useCallback(async () => {
    if (!isReady) return;
    const seq = ++listSeqRef.current;
    setLoadingList(true);
    try {
      const res = await getPlaylists(0, 150);
      if (listSeqRef.current !== seq) return;
      setPlaylists(res.items);
      setSelectedId((prev) => {
        if (prev && res.items.some((p) => p.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch {
      if (listSeqRef.current !== seq) return;
      setPlaylists([]);
      setSelectedId(null);
    } finally {
      if (listSeqRef.current === seq) {
        setLoadingList(false);
      }
    }
  }, [isReady, getPlaylists]);

  useEffect(() => {
    listSeqRef.current += 1;
    setPlaylists([]);
    setSelectedId(null);
    setTracks([]);
    if (isReady) {
      void loadPlaylists();
    }
  }, [librarySessionKey, isReady, loadPlaylists]);

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedId) ?? null,
    [playlists, selectedId]
  );

  // Load tracks for selected playlist
  useEffect(() => {
    if (!isReady || !selectedId) {
      setTracks([]);
      return;
    }

    let cancelled = false;
    setLoadingTracks(true);
    getPlaylistTracks(selectedId)
      .then((list) => {
        if (!cancelled) setTracks(list);
      })
      .catch(() => {
        if (!cancelled) setTracks([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingTracks(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isReady, selectedId, getPlaylistTracks]);

  const mosaicArtworks = useMemo(() => {
    const unique: string[] = [];
    for (const track of tracks) {
      if (track.artworkUrl && !unique.includes(track.artworkUrl)) {
        unique.push(track.artworkUrl);
      }
      if (unique.length >= 4) break;
    }
    return unique;
  }, [tracks]);

  const totalDuration = useMemo(
    () => tracks.reduce((acc, t) => acc + (Number.isFinite(t.duration) ? t.duration : 0), 0),
    [tracks]
  );

  const queueCount = playerStatus?.queue.length ?? 0;
  const currentTrackId = playerStatus?.currentTrack?.id;

  const handleSaveCurrentQueue = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newPlaylistName.trim();
    if (!name || savingQueue || queueCount === 0) return;

    setSavingQueue(true);
    try {
      await saveQueueAsPlaylist(name);
      setNewPlaylistName('');
      await loadPlaylists();
    } finally {
      setSavingQueue(false);
    }
  };

  const handlePlayPlaylist = async (mode: 'play' | 'shuffle' | 'add') => {
    if (!selectedPlaylist || busyAction) return;
    setBusyAction(mode);
    try {
      if (mode === 'shuffle') {
        await setShuffle(1);
        await queuePlaylist(selectedPlaylist.id, 'load');
      } else if (mode === 'play') {
        await queuePlaylist(selectedPlaylist.id, 'load');
      } else {
        await queuePlaylist(selectedPlaylist.id, 'add');
      }
    } finally {
      setBusyAction(null);
    }
  };

  if (!isReady) {
    return (
      <section className="flex h-full flex-col items-center justify-center bg-[#09090b] p-8 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#121215] text-[#1db954]">
          <ListMusic className="h-8 w-8" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-white">Saved Playlists</h1>
        <p className="mt-2 max-w-md text-sm text-zinc-400">
          Connect to your Lyrion Music Server to browse and manage saved playlists, or preview them
          in Interactive Demo Mode.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setActiveView('library')}
            className="rounded-full bg-[#1db954] px-5 py-2.5 text-xs font-bold text-black hover:bg-[#1ed760]"
          >
            Connect to LMS
          </button>
          <button
            type="button"
            onClick={() => setDemoMode(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-5 py-2.5 text-xs font-semibold text-white hover:bg-white/[0.12]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
            Try Demo Mode
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col bg-[#09090b] md:flex-row">
      {/* Left Master Pane: Quick-Save Queue + Saved Playlists */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/[0.08] bg-[#0e0e11] md:w-80 md:border-b-0 md:border-r lg:w-88">
        <header className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-5 py-4">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-white">Playlists</h1>
            <p className="text-xs tabular-nums text-zinc-400">
              {playlists.length} saved {playlists.length === 1 ? 'playlist' : 'playlists'}
            </p>
          </div>
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadPlaylists()}
            aria-label="Refresh saved playlists"
            title="Refresh playlists"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.1] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </header>

        {/* Current Playback Queue Quick-Save Form */}
        <div className="border-b border-white/[0.08] bg-[#121215] p-4">
          <div className="mb-2 flex items-center justify-between">
            <label
              htmlFor={quickSaveInputId}
              className="text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-300"
            >
              Current Playback Queue
            </label>
            <span className="text-[11px] tabular-nums text-zinc-500">
              {queueCount} {queueCount === 1 ? 'track' : 'tracks'}
            </span>
          </div>
          <form onSubmit={(e) => void handleSaveCurrentQueue(e)} className="flex items-center gap-2">
            <input
              id={quickSaveInputId}
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder={queueCount > 0 ? 'Name current queue...' : 'Queue is empty'}
              disabled={queueCount === 0 || savingQueue}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!newPlaylistName.trim() || queueCount === 0 || savingQueue}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1db954] px-3 py-1.5 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-400"
            >
              {savingQueue ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Save
            </button>
          </form>
        </div>

        {/* Saved Playlists List */}
        <div className="studio-scroll max-h-56 flex-1 overflow-y-auto p-2 md:max-h-none">
          {loadingList && playlists.length === 0 ? (
            <div className="space-y-1.5 p-2" role="status" aria-label="Loading playlists">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-12 rounded-xl bg-white/[0.04] animate-pulse" />
              ))}
            </div>
          ) : playlists.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <ListMusic className="mx-auto mb-2 h-8 w-8 text-zinc-600" aria-hidden="true" />
              <p className="text-xs font-medium text-zinc-300">No saved playlists yet</p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Save your current playback queue above to create your first LMS playlist.
              </p>
            </div>
          ) : (
            <ul className="space-y-1">
              {playlists.map((playlist) => {
                const isSelected = playlist.id === selectedId;
                return (
                  <li key={playlist.id} className="group relative flex items-center">
                    <button
                      type="button"
                      onClick={() => setSelectedId(playlist.id)}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 pr-11 text-left transition ${
                        isSelected
                          ? 'bg-[#18181c] text-white ring-1 ring-[#1db954]/40'
                          : 'text-zinc-300 hover:bg-[#16161a] hover:text-white'
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          isSelected
                            ? 'bg-[#1db954] text-black'
                            : 'bg-white/[0.06] text-zinc-400 group-hover:text-white'
                        }`}
                      >
                        <ListMusic className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{playlist.name}</p>
                        {playlist.trackCount !== undefined ? (
                          <p className="text-[11px] tabular-nums text-zinc-500">
                            {playlist.trackCount} {playlist.trackCount === 1 ? 'track' : 'tracks'}
                          </p>
                        ) : null}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void queuePlaylist(playlist.id, 'load')}
                      title={`Play ${playlist.name}`}
                      aria-label={`Play ${playlist.name}`}
                      className="absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#1db954] text-black opacity-0 transition hover:bg-[#1ed760] focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Right Detail Pane */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!selectedPlaylist ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <ListMusic className="mb-3 h-12 w-12 text-zinc-700" aria-hidden="true" />
            <h2 className="text-lg font-bold text-zinc-200">Select a Playlist</h2>
            <p className="mt-1 max-w-sm text-xs text-zinc-500">
              Choose any saved playlist from the left sidebar to inspect tracks, shuffle play, or
              add to your queue.
            </p>
          </div>
        ) : (
          <>
            {/* Selected Playlist Hero Header */}
            <header className="ambient-hero-wash shrink-0 border-b border-white/[0.08] px-6 py-6 sm:px-8">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
                {/* 2x2 Cover Mosaic or Gradient Fallback */}
                <div className="h-36 w-36 shrink-0 overflow-hidden rounded-xl bg-zinc-900 shadow-2xl ring-1 ring-white/10 sm:h-44 sm:w-44">
                  {mosaicArtworks.length >= 4 ? (
                    <div className="grid h-full w-full grid-cols-2 grid-rows-2">
                      {mosaicArtworks.slice(0, 4).map((url, idx) => (
                        <img
                          key={`${url}-${idx}`}
                          src={url}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ))}
                    </div>
                  ) : mosaicArtworks.length >= 1 ? (
                    <img
                      src={mosaicArtworks[0]}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#1db954]/45 via-emerald-950 to-zinc-950 text-[#1ed760]">
                      <ListMusic className="h-14 w-14 opacity-85" aria-hidden="true" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2.5">
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-300">
                    Playlist
                  </span>
                  <h2 className="break-words text-2xl font-extrabold tracking-tight text-white sm:text-3xl lg:text-4xl">
                    {selectedPlaylist.name}
                  </h2>
                  <p className="text-xs tabular-nums text-zinc-300">
                    {tracks.length || selectedPlaylist.trackCount || 0}{' '}
                    {(tracks.length || selectedPlaylist.trackCount || 0) === 1 ? 'track' : 'tracks'}
                    {totalDuration > 0 ? (
                      <>
                        <span className="mx-1.5 text-zinc-500" aria-hidden="true">·</span>
                        <span className="text-zinc-400">{formatTotalDuration(totalDuration)}</span>
                      </>
                    ) : null}
                  </p>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handlePlayPlaylist('play')}
                      className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-6 py-2.5 text-sm font-bold text-black shadow-lg shadow-[#1db954]/20 transition hover:scale-[1.02] hover:bg-[#1ed760] disabled:opacity-60"
                    >
                      {busyAction === 'play' ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                      Play
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handlePlayPlaylist('shuffle')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.12] disabled:opacity-60"
                    >
                      {busyAction === 'shuffle' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Shuffle Play
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handlePlayPlaylist('add')}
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

            {/* Semantic Playlist Track Table */}
            <div className="studio-scroll flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              {loadingTracks ? (
                <div className="space-y-2 p-2" role="status" aria-label="Loading playlist tracks">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-11 rounded-lg bg-white/[0.04] animate-pulse"
                    />
                  ))}
                </div>
              ) : tracks.length === 0 ? (
                <div className="py-16 text-center text-sm text-zinc-400">
                  This playlist currently has no tracks.
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label={`Tracks in ${selectedPlaylist.name}`}
                  className="overflow-x-auto"
                >
                  <table className="w-full border-collapse text-left text-sm">
                    <caption className="visually-hidden">
                      Tracks in playlist {selectedPlaylist.name}
                    </caption>
                    <thead className="sticky top-0 z-10 border-b border-white/[0.08] bg-[#09090b]/95 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 backdrop-blur-md">
                      <tr>
                        <th scope="col" className="w-12 py-2.5 pl-3 pr-3 text-right">
                          #
                        </th>
                        <th scope="col" className="py-2.5 pl-1 pr-4">
                          Title
                        </th>
                        <th scope="col" className="hidden py-2.5 pr-4 sm:table-cell">
                          Artist
                        </th>
                        <th scope="col" className="hidden py-2.5 pr-4 lg:table-cell">
                          Album
                        </th>
                        <th scope="col" className="w-20 py-2.5 pr-3 text-right">
                          <span className="inline-flex items-center justify-end">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="visually-hidden">Duration</span>
                          </span>
                        </th>
                        <th scope="col" className="w-20 py-2.5 pr-3 text-right">
                          <span className="visually-hidden">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {tracks.map((track, idx) => {
                        const isCurrent = Boolean(currentTrackId) && currentTrackId === track.id;
                        return (
                          <tr
                            key={`${track.id}-${idx}`}
                            onContextMenu={(e) => {
                              openContextMenu(
                                e,
                                [
                                  {
                                    id: 'play-now',
                                    label: 'Play Now',
                                    icon: <Play className="h-3.5 w-3.5 text-[#1ed760]" />,
                                    onSelect: () => void queueTrack(track.id, 'load'),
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
                                  ...(track.artistId
                                    ? [
                                        {
                                          id: 'go-artist',
                                          label: `Go to Artist (${track.artist})`,
                                          icon: <Mic2 className="h-3.5 w-3.5" />,
                                          dividerBefore: true,
                                          onSelect: () =>
                                            navigateToArtist(track.artistId!, track.artist),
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
                            <td className="w-12 py-2.5 pl-3 pr-3 text-right text-xs tabular-nums text-zinc-500">
                              {idx + 1}
                            </td>

                            <td className="max-w-[260px] py-2.5 pl-1 pr-4">
                              <div className="flex items-center gap-3">
                                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md bg-zinc-900 ring-1 ring-white/10">
                                  {track.artworkUrl ? (
                                    <img
                                      src={track.artworkUrl}
                                      alt=""
                                      loading="lazy"
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                      <Disc3 className="h-4 w-4" aria-hidden="true" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p
                                    className={`truncate font-medium ${
                                      isCurrent ? 'font-semibold text-[#1ed760]' : 'text-zinc-100'
                                    }`}
                                  >
                                    {track.title}
                                  </p>
                                  <p className="truncate text-xs text-zinc-400 sm:hidden">
                                    {track.artist}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="hidden max-w-[180px] truncate py-2.5 pr-4 text-xs text-zinc-400 sm:table-cell">
                              {track.artist || 'Unknown Artist'}
                            </td>

                            <td className="hidden max-w-[180px] truncate py-2.5 pr-4 text-xs text-zinc-400 lg:table-cell">
                              {track.album || '—'}
                            </td>

                            <td className="py-2.5 pr-3 text-right text-xs tabular-nums text-zinc-400">
                              {formatTrackDuration(track.duration)}
                            </td>

                            <td className="py-2.5 pr-3 text-right">
                              <div className="inline-flex items-center gap-1 opacity-75 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                                <button
                                  type="button"
                                  onClick={() => void queueTrack(track.id, 'load')}
                                  aria-label={`Play ${track.title}`}
                                  title="Play track now"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 transition hover:bg-white/[0.1] hover:text-[#1ed760]"
                                >
                                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void queueTrack(track.id, 'add')}
                                  aria-label={`Add ${track.title} to queue`}
                                  title="Add to queue"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 transition hover:bg-white/[0.1] hover:text-white"
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export default PlaylistsView;
