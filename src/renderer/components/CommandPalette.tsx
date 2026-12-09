import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Disc3,
  Globe,
  Layers,
  ListMusic,
  Loader2,
  Mic2,
  Minimize2,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Settings,
  SkipForward,
  Sliders,
  Speaker,
  Sparkles,
  X,
} from 'lucide-react';
import type { LmsSearchResults } from '@shared/types';
import { useApp } from '../context/AppContext';

const CLOSED_BY_ANY = {
  closedby: 'any',
} as unknown as React.DialogHTMLAttributes<HTMLDialogElement>;

interface PaletteEntry {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette(): React.JSX.Element {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    players,
    activePlayerId,
    selectPlayer,
    settings,
    applyRoomPreset,
    playerStatus,
    playbackControl,
    setActiveView,
    setWebviewSkin,
    setAvrDrawerOpen,
    setQueueDrawerOpen,
    openGroupRooms,
    openAudioPrefs,
    toggleMiniPlayer,
    triggerRescan,
    demoMode,
    setDemoMode,
    searchLibrary,
    setSelectedAlbum,
    queueTrack,
    queuePlaylist,
    navigateToArtist,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const searchSeqRef = useRef(0);

  const inputId = useId();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [liveResults, setLiveResults] = useState<LmsSearchResults | null>(null);
  const [searching, setSearching] = useState(false);

  const closePalette = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setCommandPaletteOpen(false);
  }, [setCommandPaletteOpen]);

  // Open/close native modal dialog
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      setLiveResults(null);
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [commandPaletteOpen]);

  // Debounced live LMS search
  useEffect(() => {
    if (!commandPaletteOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setLiveResults(null);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchLibrary(trimmed, 6)
        .then((res) => {
          if (searchSeqRef.current === seq) {
            setLiveResults(res);
          }
        })
        .catch(() => {
          if (searchSeqRef.current === seq) {
            setLiveResults(null);
          }
        })
        .finally(() => {
          if (searchSeqRef.current === seq) {
            setSearching(false);
          }
        });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [commandPaletteOpen, query, searchLibrary]);

  // Build unified command + room + preset + library entries
  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    // 1. Rooms / Players
    for (const player of players) {
      const isActive = player.id === activePlayerId;
      const entry: PaletteEntry = {
        id: `room-${player.id}`,
        group: 'Rooms & Players',
        label: player.name,
        subtitle: isActive
          ? 'Active Room'
          : player.isPlaying
            ? 'Playing · Click to switch'
            : player.connected
              ? 'Switch active room'
              : 'Offline',
        keywords: `room player switch ${player.name} ${player.modelName}`,
        icon: (
          <Speaker
            className={`h-4 w-4 ${isActive ? 'text-[#1ed760]' : 'text-zinc-400'}`}
            aria-hidden="true"
          />
        ),
        run: () => {
          void selectPlayer(player.id);
          closePalette();
        },
      };
      if (
        !q ||
        entry.label.toLowerCase().includes(q) ||
        entry.keywords?.toLowerCase().includes(q)
      ) {
        list.push(entry);
      }
    }

    // 2. Saved Room Presets
    for (const preset of settings.roomPresets ?? []) {
      const entry: PaletteEntry = {
        id: `preset-${preset.id}`,
        group: 'Room Presets',
        label: preset.name,
        subtitle: `Apply preset (${preset.memberIds.length} room${preset.memberIds.length === 1 ? '' : 's'})`,
        keywords: `preset group sync ${preset.name}`,
        icon: <Bookmark className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />,
        run: () => {
          void applyRoomPreset(preset);
          closePalette();
        },
      };
      if (
        !q ||
        entry.label.toLowerCase().includes(q) ||
        entry.keywords?.toLowerCase().includes(q)
      ) {
        list.push(entry);
      }
    }

    // 3. Live Library Results (Albums, Artists, Tracks, Playlists)
    if (liveResults) {
      for (const album of liveResults.albums.slice(0, 5)) {
        list.push({
          id: `album-${album.id}`,
          group: 'Albums',
          label: album.title,
          subtitle: `${album.artist}${album.year ? ` · ${album.year}` : ''}`,
          icon: <Disc3 className="h-4 w-4 text-emerald-400" aria-hidden="true" />,
          run: () => {
            setActiveView('library');
            setSelectedAlbum(album);
            closePalette();
          },
        });
      }

      for (const artist of liveResults.artists.slice(0, 4)) {
        list.push({
          id: `artist-${artist.id}`,
          group: 'Artists',
          label: artist.name,
          subtitle: 'View artist albums',
          icon: <Mic2 className="h-4 w-4 text-sky-400" aria-hidden="true" />,
          run: () => {
            navigateToArtist(artist.id, artist.name);
            closePalette();
          },
        });
      }

      for (const track of liveResults.tracks.slice(0, 5)) {
        list.push({
          id: `track-${track.id}`,
          group: 'Tracks',
          label: track.title,
          subtitle: `${track.artist}${track.album ? ` · ${track.album}` : ''} — Play now`,
          icon: <Music2 className="h-4 w-4 text-zinc-300" aria-hidden="true" />,
          run: () => {
            void queueTrack(track.id, 'load');
            closePalette();
          },
        });
      }

      for (const pl of liveResults.playlists.slice(0, 3)) {
        list.push({
          id: `playlist-${pl.id}`,
          group: 'Playlists',
          label: pl.name,
          subtitle: 'Play LMS playlist',
          icon: <ListMusic className="h-4 w-4 text-amber-400" aria-hidden="true" />,
          run: () => {
            void queuePlaylist(pl.id, 'load');
            closePalette();
          },
        });
      }
    }

    // 4. Quick Commands
    const isPlaying = playerStatus?.mode === 'play';
    const actions: PaletteEntry[] = [
      {
        id: 'act-play-pause',
        group: 'Quick Actions',
        label: isPlaying ? 'Pause Playback' : 'Resume / Play',
        subtitle: 'Space',
        keywords: 'play pause toggle transport',
        icon: isPlaying ? (
          <Pause className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
        ) : (
          <Play className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
        ),
        run: () => {
          void playbackControl('toggle');
          closePalette();
        },
      },
      {
        id: 'act-next',
        group: 'Quick Actions',
        label: 'Next Track',
        keywords: 'skip forward next song',
        icon: <SkipForward className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          void playbackControl('next');
          closePalette();
        },
      },
      {
        id: 'act-group-rooms',
        group: 'Quick Actions',
        label: 'Group Rooms (Multi-Room Sync)',
        subtitle: 'Sync or ungroup rooms',
        keywords: 'multiroom sync group rooms speakers',
        icon: <Layers className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />,
        run: () => {
          closePalette();
          openGroupRooms();
        },
      },
      {
        id: 'act-queue',
        group: 'Quick Actions',
        label: 'Open Play Queue',
        keywords: 'up next queue playlist',
        icon: <ListMusic className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          closePalette();
          setQueueDrawerOpen(true);
        },
      },
      {
        id: 'act-avr',
        group: 'Quick Actions',
        label: 'Open Denon / Marantz AVR Panel',
        subtitle: 'Ctrl+Shift+A',
        keywords: 'receiver amplifier denon marantz volume zone2',
        icon: <Radio className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          closePalette();
          setAvrDrawerOpen(true);
        },
      },
      {
        id: 'act-mini',
        group: 'Quick Actions',
        label: 'Toggle Mini-Player Mode',
        subtitle: 'Ctrl+Shift+M',
        keywords: 'compact floating always on top mini player',
        icon: <Minimize2 className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          closePalette();
          void toggleMiniPlayer();
        },
      },
      {
        id: 'act-audio-prefs',
        group: 'Quick Actions',
        label: 'Player Audio Preferences (Crossfade / ReplayGain)',
        keywords: 'crossfade replaygain transition digital volume playerpref',
        icon: <Sliders className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          closePalette();
          openAudioPrefs();
        },
      },
      {
        id: 'act-material',
        group: 'Quick Actions',
        label: 'Open Embedded Material Skin',
        subtitle: 'Ctrl+M',
        keywords: 'lms webview material skin browser',
        icon: <Globe className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          setWebviewSkin('material');
          setActiveView('webview');
          closePalette();
        },
      },
      {
        id: 'act-rescan',
        group: 'Quick Actions',
        label: 'Rescan LMS Library (New & Changed)',
        keywords: 'scan refresh music database index',
        icon: <RefreshCw className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          void triggerRescan('rescan');
          closePalette();
        },
      },
      {
        id: 'act-settings',
        group: 'Quick Actions',
        label: 'Open Settings',
        subtitle: 'F10',
        keywords: 'preferences configuration server audio',
        icon: <Settings className="h-4 w-4 text-zinc-400" aria-hidden="true" />,
        run: () => {
          setActiveView('settings');
          closePalette();
        },
      },
      {
        id: 'act-demo',
        group: 'Quick Actions',
        label: demoMode ? 'Exit Interactive Demo Mode' : 'Enter Interactive Demo Mode',
        keywords: 'demo preview mock offline',
        icon: <Sparkles className="h-4 w-4 text-amber-400" aria-hidden="true" />,
        run: () => {
          setDemoMode(!demoMode);
          closePalette();
        },
      },
    ];

    for (const act of actions) {
      if (
        !q ||
        act.label.toLowerCase().includes(q) ||
        act.subtitle?.toLowerCase().includes(q) ||
        act.keywords?.toLowerCase().includes(q)
      ) {
        list.push(act);
      }
    }

    return list;
  }, [
    query,
    players,
    activePlayerId,
    selectPlayer,
    settings.roomPresets,
    applyRoomPreset,
    liveResults,
    playerStatus?.mode,
    playbackControl,
    setActiveView,
    setWebviewSkin,
    setAvrDrawerOpen,
    setQueueDrawerOpen,
    openGroupRooms,
    openAudioPrefs,
    toggleMiniPlayer,
    triggerRescan,
    demoMode,
    setDemoMode,
    setSelectedAlbum,
    queueTrack,
    queuePlaylist,
    navigateToArtist,
    closePalette,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, entries.length]);

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (entries.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % entries.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (entries.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + entries.length) % entries.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      // IME-safe Enter handling per Modern Web Guidance
      event.preventDefault();
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      const chosen = entries[selectedIndex];
      if (chosen) {
        chosen.run();
      }
    }
  };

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

  return (
    <dialog
      ref={dialogRef}
      className="avr-drawer-dialog"
      aria-label="Command palette"
      onClose={() => setCommandPaletteOpen(false)}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutsideSheet(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutsideSheet(e)) {
          pressedOutsideRef.current = false;
          closePalette();
        } else {
          pressedOutsideRef.current = false;
        }
      }}
      {...CLOSED_BY_ANY}
    >
      {commandPaletteOpen ? (
        <div className="flex h-full w-full items-start justify-center px-4 pt-[10vh]">
          <div
            ref={sheetRef}
            className="flex max-h-[72vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.14] bg-[#121215]/98 text-zinc-100 shadow-2xl shadow-black/80 backdrop-blur-2xl"
          >
            {/* Search Input Header */}
            <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
              <label htmlFor={inputId} className="visually-hidden">
                Search rooms, presets, music, or commands
              </label>
              <input
                ref={inputRef}
                id={inputId}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Jump to room, preset, album, artist, or command..."
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
              {searching ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#1db954]" aria-hidden="true" />
              ) : null}
              <button
                type="button"
                onClick={closePalette}
                aria-label="Close command palette"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Results List */}
            <div className="studio-scroll flex-1 overflow-y-auto p-2">
              {entries.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-zinc-500">
                  No matching rooms, music, or commands for &ldquo;{query}&rdquo;.
                </div>
              ) : (
                <ul role="listbox" aria-label="Command palette results" className="space-y-0.5">
                  {entries.map((entry, idx) => {
                    const showGroupHeader = idx === 0 || entries[idx - 1]?.group !== entry.group;
                    const active = idx === selectedIndex;

                    return (
                      <React.Fragment key={entry.id}>
                        {showGroupHeader ? (
                          <li
                            role="presentation"
                            className="px-2.5 pb-1 pt-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-500 first:pt-1"
                          >
                            {entry.group}
                          </li>
                        ) : null}
                        <li role="option" aria-selected={active}>
                          <button
                            type="button"
                            onMouseEnter={() => setSelectedIndex(idx)}
                            onClick={entry.run}
                            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition cursor-pointer ${
                              active
                                ? 'bg-[#1db954]/16 text-white ring-1 ring-[#1db954]/35'
                                : 'text-zinc-200 hover:bg-white/[0.06]'
                            }`}
                          >
                            <span className="shrink-0">{entry.icon}</span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold">{entry.label}</p>
                              {entry.subtitle ? (
                                <p className="truncate text-[11px] text-zinc-400">
                                  {entry.subtitle}
                                </p>
                              ) : null}
                            </div>
                          </button>
                        </li>
                      </React.Fragment>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Footer Hints */}
            <footer className="flex items-center justify-between border-t border-white/[0.08] bg-[#0c0c0f] px-4 py-2 text-[11px] text-zinc-500">
              <span>↑↓ Navigate · Enter Run · Esc Close</span>
              <span className="font-mono text-[10px] text-zinc-400">Ctrl+K</span>
            </footer>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

export default CommandPalette;
