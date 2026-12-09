import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ChevronRight,
  Clock,
  Disc3,
  FileAudio,
  Folder,
  FolderOpen,
  Globe,
  Heart,
  ListEnd,
  ListMusic,
  ListPlus,
  Loader2,
  Mic2,
  Music2,
  Play,
  Plus,
  Radar,
  Radio,
  Search,
  Server,
  Settings,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AlbumSortOption,
  DiscoveredServer,
  LmsAlbum,
  LmsArtist,
  LmsFavorite,
  LmsFolderItem,
  LmsGenre,
  LmsRadioOrApp,
  LmsSearchResults,
  LmsTrack,
} from '@shared/types';
import { useApp } from '../context/AppContext';
import { useContextMenu } from '../components/ContextMenu';

type LibrarySubTab = 'albums' | 'artists' | 'genres' | 'favorites' | 'folders' | 'radios';

type DecadeFilter = 'all' | '2020s' | '2010s' | '2000s' | '1990s' | '1980s' | '1970s' | 'classic';

const DECADE_OPTIONS: ReadonlyArray<{ value: DecadeFilter; label: string }> = [
  { value: 'all', label: 'All Years' },
  { value: '2020s', label: '2020s' },
  { value: '2010s', label: '2010s' },
  { value: '2000s', label: '2000s' },
  { value: '1990s', label: '1990s' },
  { value: '1980s', label: '1980s' },
  { value: '1970s', label: '1970s' },
  { value: 'classic', label: 'Pre-1970' },
];

const ALPHA_LETTERS = [
  'ALL',
  '#',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
] as const;

function matchesDecade(year: number | undefined, decade: DecadeFilter): boolean {
  if (decade === 'all') return true;
  if (!year || year <= 0) return false;
  switch (decade) {
    case '2020s':
      return year >= 2020 && year <= 2029;
    case '2010s':
      return year >= 2010 && year <= 2019;
    case '2000s':
      return year >= 2000 && year <= 2009;
    case '1990s':
      return year >= 1990 && year <= 1999;
    case '1980s':
      return year >= 1980 && year <= 1989;
    case '1970s':
      return year >= 1970 && year <= 1979;
    case 'classic':
      return year < 1970;
    default:
      return true;
  }
}

function getAlphaBucket(text: string): string {
  const cleaned = text.trim().replace(/^(the|a|an)\s+/i, '');
  const ch = (cleaned[0] || '').toUpperCase();
  return ch >= 'A' && ch <= 'Z' ? ch : '#';
}

interface ActiveFilter {
  type: 'artist' | 'genre';
  id: string;
  name: string;
}

interface FavoriteBreadcrumb {
  id: string | undefined;
  name: string;
}

const ALBUM_PAGE_SIZE = 48;
const ARTIST_PAGE_SIZE = 60;

const SORT_OPTIONS: ReadonlyArray<{ value: AlbumSortOption; label: string }> = [
  { value: 'album', label: 'Title A–Z' },
  { value: 'artflow', label: 'Artist' },
  { value: 'new', label: 'Recently Added' },
  { value: 'yearalbum', label: 'Year' },
  { value: 'random', label: 'Random' },
];

const GENRE_GRADIENTS = [
  'from-emerald-600 to-teal-900',
  'from-indigo-600 to-violet-950',
  'from-rose-600 to-pink-950',
  'from-amber-600 to-orange-950',
  'from-sky-600 to-blue-950',
  'from-fuchsia-600 to-purple-950',
  'from-cyan-600 to-slate-900',
  'from-lime-600 to-emerald-950',
  'from-red-600 to-rose-950',
  'from-violet-600 to-indigo-950',
] as const;

const AVATAR_GRADIENTS = [
  'from-emerald-500/80 to-teal-900',
  'from-blue-500/80 to-indigo-900',
  'from-purple-500/80 to-fuchsia-900',
  'from-amber-500/80 to-orange-900',
  'from-rose-500/80 to-pink-900',
  'from-cyan-500/80 to-sky-900',
] as const;

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function getArtistInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface AlbumCardProps {
  album: LmsAlbum;
  index: number;
  onOpen: (album: LmsAlbum) => void;
  onPlay: (albumId: string) => void;
  onQueue: (albumId: string) => void;
  onContextMenu?: (event: React.MouseEvent, album: LmsAlbum) => void;
}

function AlbumCard({
  album,
  index,
  onOpen,
  onPlay,
  onQueue,
  onContextMenu,
}: AlbumCardProps): React.JSX.Element {
  const [imgError, setImgError] = useState(false);
  const deferredClass = index >= 16 ? 'album-card-deferred' : '';

  return (
    <article
      onContextMenu={onContextMenu ? (e) => onContextMenu(e, album) : undefined}
      className={`${deferredClass} group relative flex flex-col rounded-xl border border-white/[0.06] bg-[#121215] p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/[0.14] hover:bg-[#18181c] hover:shadow-xl hover:shadow-black/40`}
    >
      <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-lg bg-zinc-900 shadow-lg ring-1 ring-white/[0.06]">
        {album.artworkUrl && !imgError ? (
          <img
            src={album.artworkUrl}
            alt={`${album.title} cover`}
            loading={index >= 16 ? 'lazy' : 'eager'}
            decoding="async"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-black text-zinc-600">
            <Disc3 className="h-12 w-12 opacity-60" aria-hidden="true" />
          </div>
        )}

        {/* Floating Action Buttons (above stretched card button) */}
        <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex items-center justify-end gap-1.5 opacity-0 translate-y-1 transition-all duration-200 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQueue(album.id);
            }}
            title={`Add ${album.title} to queue`}
            aria-label={`Add ${album.title} to queue`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/75 text-zinc-100 backdrop-blur-md transition hover:scale-105 hover:bg-black hover:text-white"
          >
            <ListPlus className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlay(album.id);
            }}
            title={`Play ${album.title}`}
            aria-label={`Play ${album.title}`}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#1db954] text-black shadow-lg shadow-black/50 transition hover:scale-105 hover:bg-[#1ed760]"
          >
            <Play className="h-4 w-4 translate-x-[0.5px] fill-current" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Stretched accessible activation button covers the card safely without nesting buttons */}
      <h3 className="truncate text-sm font-semibold text-zinc-100 group-hover:text-white">
        <button
          type="button"
          onClick={() => onOpen(album)}
          className="w-full truncate text-left before:absolute before:inset-0 before:z-10 before:rounded-xl focus-visible:outline-none"
        >
          {album.title}
        </button>
      </h3>

      <p className="mt-1 truncate text-xs text-zinc-400">
        {album.artist || 'Unknown Artist'}
        {album.year ? <span className="tabular-nums text-zinc-500"> · {album.year}</span> : null}
      </p>
    </article>
  );
}

export function LibraryView(): React.JSX.Element {
  const {
    connection,
    demoMode,
    setDemoMode,
    librarySessionKey,
    discoveredServers,
    isDiscovering,
    discoverServers,
    connectLms,
    settings,
    setActiveView,
    setSelectedAlbum,
    pendingArtistFilter,
    clearPendingArtistFilter,
    getAlbums,
    getArtists,
    getGenres,
    getFavorites,
    getMusicFolder,
    playFolderItem,
    getRadiosAndApps,
    getBrowseItems,
    playBrowseItem,
    searchLibrary,
    queueAlbum,
    queueArtist,
    queueTrack,
    queuePlaylist,
    playFavorite,
    playerStatus,
  } = useApp();

  const searchInputId = useId();
  const sortSelectId = useId();
  const decadeSelectId = useId();
  const artistFilterId = useId();
  const genreFilterId = useId();
  const manualHostId = useId();
  const manualHttpPortId = useId();
  const manualCliPortId = useId();
  const { openContextMenu } = useContextMenu();

  // Manual connect onboarding form
  const [manualHost, setManualHost] = useState(settings.lms.host || '');
  const [manualHttpPort, setManualHttpPort] = useState(String(settings.lms.httpPort || 9000));
  const [manualCliPort, setManualCliPort] = useState(String(settings.lms.cliPort || 9090));
  const [connectingServerKey, setConnectingServerKey] = useState<string | null>(null);

  useEffect(() => {
    if (!manualHost && settings.lms.host) {
      setManualHost(settings.lms.host);
    }
  }, [settings.lms.host, manualHost]);

  // Connected / Demo library state
  const isReady = connection.status === 'connected' || demoMode;
  const [subTab, setSubTab] = useState<LibrarySubTab>('albums');
  const [albumSort, setAlbumSort] = useState<AlbumSortOption>('album');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter | null>(null);

  // Albums data + discovery filters
  const [albums, setAlbums] = useState<LmsAlbum[]>([]);
  const [albumTotal, setAlbumTotal] = useState(0);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [albumsLoadingMore, setAlbumsLoadingMore] = useState(false);
  const [newMusicAlbums, setNewMusicAlbums] = useState<LmsAlbum[]>([]);
  const [decadeFilter, setDecadeFilter] = useState<DecadeFilter>('all');
  const [alphaFilter, setAlphaFilter] = useState<string>('ALL');

  // Artists data + local instant filter
  const [artists, setArtists] = useState<LmsArtist[]>([]);
  const [artistTotal, setArtistTotal] = useState(0);
  const [artistsLoading, setArtistsLoading] = useState(false);
  const [artistsLoadingMore, setArtistsLoadingMore] = useState(false);
  const [artistFilterInput, setArtistFilterInput] = useState('');

  // Genres data + local instant filter
  const [genres, setGenres] = useState<LmsGenre[]>([]);
  const [genresLoading, setGenresLoading] = useState(false);
  const [genreFilterInput, setGenreFilterInput] = useState('');

  // Favorites data & folder stack
  const [favorites, setFavorites] = useState<LmsFavorite[]>([]);
  const [favoritesLoading, setFavoritesLoading] = useState(false);
  const [favoriteBreadcrumbs, setFavoriteBreadcrumbs] = useState<FavoriteBreadcrumb[]>([
    { id: undefined, name: 'Favorites' },
  ]);

  // Music Folders browser state
  const [folderItems, setFolderItems] = useState<LmsFolderItem[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [folderBreadcrumbs, setFolderBreadcrumbs] = useState<FavoriteBreadcrumb[]>([
    { id: undefined, name: 'Music Folder' },
  ]);

  // Internet Radio & LMS Apps browser state
  const [radiosAndApps, setRadiosAndApps] = useState<LmsRadioOrApp[]>([]);
  const [activeBrowseApp, setActiveBrowseApp] = useState<LmsRadioOrApp | null>(null);
  const [browseItems, setBrowseItems] = useState<LmsRadioOrApp[]>([]);
  const [radiosLoading, setRadiosLoading] = useState(false);
  const [browseBreadcrumbs, setBrowseBreadcrumbs] = useState<FavoriteBreadcrumb[]>([]);

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<LmsSearchResults | null>(null);
  const [searching, setSearching] = useState(false);

  // Monotonic sequence counters prevent stale Demo/previous-server responses from overwriting live data
  const albumsSeqRef = useRef(0);
  const newMusicSeqRef = useRef(0);
  const artistsSeqRef = useRef(0);
  const genresSeqRef = useRef(0);
  const favoritesSeqRef = useRef(0);
  const foldersSeqRef = useRef(0);
  const radiosSeqRef = useRef(0);
  const searchSeqRef = useRef(0);

  const greeting = useMemo(() => getTimeGreeting(), []);

  // Load Albums (first page or pagination)
  const fetchAlbumsPage = useCallback(
    async (
      start: number,
      append: boolean,
      overrideFilter?: ActiveFilter | null,
    ) => {
      if (!isReady) return;
      const filterToUse = overrideFilter !== undefined ? overrideFilter : activeFilter;
      const seq = ++albumsSeqRef.current;

      if (append) {
        setAlbumsLoadingMore(true);
      } else {
        setAlbumsLoading(true);
      }
      try {
        const res = await getAlbums({
          start,
          limit: ALBUM_PAGE_SIZE,
          sort: albumSort,
          artistId: filterToUse?.type === 'artist' ? filterToUse.id : undefined,
          genreId: filterToUse?.type === 'genre' ? filterToUse.id : undefined,
        });
        if (albumsSeqRef.current !== seq) return;
        setAlbumTotal(res.total);
        setAlbums((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch {
        if (albumsSeqRef.current !== seq) return;
        if (!append) {
          setAlbums([]);
          setAlbumTotal(0);
        }
      } finally {
        if (albumsSeqRef.current === seq) {
          setAlbumsLoading(false);
          setAlbumsLoadingMore(false);
        }
      }
    },
    [isReady, getAlbums, albumSort, activeFilter]
  );

  // Load Artists
  const fetchArtistsPage = useCallback(
    async (start: number, append: boolean) => {
      if (!isReady) return;
      const seq = ++artistsSeqRef.current;

      if (append) {
        setArtistsLoadingMore(true);
      } else {
        setArtistsLoading(true);
      }
      try {
        const res = await getArtists(start, ARTIST_PAGE_SIZE);
        if (artistsSeqRef.current !== seq) return;
        setArtistTotal(res.total);
        setArtists((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch {
        if (artistsSeqRef.current !== seq) return;
        if (!append) {
          setArtists([]);
          setArtistTotal(0);
        }
      } finally {
        if (artistsSeqRef.current === seq) {
          setArtistsLoading(false);
          setArtistsLoadingMore(false);
        }
      }
    },
    [isReady, getArtists]
  );

  const fetchGenresList = useCallback(async () => {
    if (!isReady) return;
    const seq = ++genresSeqRef.current;
    setGenresLoading(true);
    try {
      const res = await getGenres(0, 120);
      if (genresSeqRef.current !== seq) return;
      setGenres(res.items);
    } catch {
      if (genresSeqRef.current !== seq) return;
      setGenres([]);
    } finally {
      if (genresSeqRef.current === seq) {
        setGenresLoading(false);
      }
    }
  }, [isReady, getGenres]);

  const fetchFavoritesList = useCallback(
    async (folderId?: string) => {
      if (!isReady) return;
      const seq = ++favoritesSeqRef.current;
      setFavoritesLoading(true);
      try {
        const items = await getFavorites(folderId);
        if (favoritesSeqRef.current !== seq) return;
        setFavorites(items);
      } catch {
        if (favoritesSeqRef.current !== seq) return;
        setFavorites([]);
      } finally {
        if (favoritesSeqRef.current === seq) {
          setFavoritesLoading(false);
        }
      }
    },
    [isReady, getFavorites]
  );

  const fetchNewMusicShelf = useCallback(async () => {
    if (!isReady) return;
    const seq = ++newMusicSeqRef.current;
    try {
      const res = await getAlbums({ start: 0, limit: 8, sort: 'new' });
      if (newMusicSeqRef.current === seq) {
        setNewMusicAlbums(res.items);
      }
    } catch {
      if (newMusicSeqRef.current === seq) {
        setNewMusicAlbums([]);
      }
    }
  }, [isReady, getAlbums]);

  const fetchMusicFolderList = useCallback(
    async (folderId?: string) => {
      if (!isReady) return;
      const seq = ++foldersSeqRef.current;
      setFoldersLoading(true);
      try {
        const items = await getMusicFolder(folderId);
        if (foldersSeqRef.current !== seq) return;
        setFolderItems(items);
      } catch {
        if (foldersSeqRef.current !== seq) return;
        setFolderItems([]);
      } finally {
        if (foldersSeqRef.current === seq) {
          setFoldersLoading(false);
        }
      }
    },
    [isReady, getMusicFolder],
  );

  const fetchRadiosRoot = useCallback(async () => {
    if (!isReady) return;
    const seq = ++radiosSeqRef.current;
    setRadiosLoading(true);
    try {
      const items = await getRadiosAndApps();
      if (radiosSeqRef.current !== seq) return;
      setRadiosAndApps(items);
    } catch {
      if (radiosSeqRef.current !== seq) return;
      setRadiosAndApps([]);
    } finally {
      if (radiosSeqRef.current === seq) {
        setRadiosLoading(false);
      }
    }
  }, [isReady, getRadiosAndApps]);

  const fetchRadioBrowseItems = useCallback(
    async (cmd: string, itemId?: string) => {
      if (!isReady) return;
      const seq = ++radiosSeqRef.current;
      setRadiosLoading(true);
      try {
        const items = await getBrowseItems(cmd, itemId);
        if (radiosSeqRef.current !== seq) return;
        setBrowseItems(items);
      } catch {
        if (radiosSeqRef.current !== seq) return;
        setBrowseItems([]);
      } finally {
        if (radiosSeqRef.current === seq) {
          setRadiosLoading(false);
        }
      }
    },
    [isReady, getBrowseItems],
  );

  // Reset stale demo/previous-server filters & caches whenever Demo Mode or LMS server session changes,
  // then immediately re-trigger all library fetches when connected/ready.
  const prevSessionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const sessionChanged = prevSessionKeyRef.current !== librarySessionKey;
    prevSessionKeyRef.current = librarySessionKey;

    if (!sessionChanged) return;

    // Invalidate all in-flight requests from the previous mode/server
    albumsSeqRef.current += 1;
    newMusicSeqRef.current += 1;
    artistsSeqRef.current += 1;
    genresSeqRef.current += 1;
    favoritesSeqRef.current += 1;
    foldersSeqRef.current += 1;
    radiosSeqRef.current += 1;
    searchSeqRef.current += 1;

    setActiveFilter(null);
    setDecadeFilter('all');
    setAlphaFilter('ALL');
    setArtistFilterInput('');
    setGenreFilterInput('');
    setFavoriteBreadcrumbs([{ id: undefined, name: 'Favorites' }]);
    setFolderBreadcrumbs([{ id: undefined, name: 'Music Folder' }]);
    setActiveBrowseApp(null);
    setBrowseBreadcrumbs([]);
    setBrowseItems([]);
    setSearchInput('');
    setSearchResults(null);
    setSearching(false);
    setAlbums([]);
    setNewMusicAlbums([]);
    setAlbumTotal(0);
    setArtists([]);
    setArtistTotal(0);
    setGenres([]);
    setFavorites([]);
    setFolderItems([]);
    setRadiosAndApps([]);

    if (isReady) {
      // Re-fetch all core library datasets with cleared demo filters
      void fetchAlbumsPage(0, false, null);
      void fetchNewMusicShelf();
      void fetchArtistsPage(0, false);
      void fetchGenresList();
      void fetchFavoritesList(undefined);
    }
  }, [
    librarySessionKey,
    isReady,
    fetchAlbumsPage,
    fetchNewMusicShelf,
    fetchArtistsPage,
    fetchGenresList,
    fetchFavoritesList,
  ]);

  // Refetch albums when sort, artist/genre filter, or switching back to albums tab changes
  useEffect(() => {
    if (isReady && subTab === 'albums') {
      void fetchAlbumsPage(0, false);
    }
  }, [isReady, subTab, albumSort, activeFilter, fetchAlbumsPage]);

  // Refetch artists when switching to artists tab if empty
  useEffect(() => {
    if (isReady && subTab === 'artists') {
      void fetchArtistsPage(0, false);
    }
  }, [isReady, subTab, fetchArtistsPage]);

  // Refetch genres when viewing genres tab
  useEffect(() => {
    if (isReady && subTab === 'genres') {
      void fetchGenresList();
    }
  }, [isReady, subTab, fetchGenresList]);

  // Load Favorites for current folder breadcrumb
  const currentFavFolderId = favoriteBreadcrumbs[favoriteBreadcrumbs.length - 1]?.id;

  useEffect(() => {
    if (isReady && subTab === 'favorites') {
      void fetchFavoritesList(currentFavFolderId);
    }
  }, [isReady, subTab, currentFavFolderId, fetchFavoritesList]);

  // Load Music Folder for current breadcrumb
  const currentMusicFolderId = folderBreadcrumbs[folderBreadcrumbs.length - 1]?.id;

  useEffect(() => {
    if (isReady && subTab === 'folders') {
      void fetchMusicFolderList(currentMusicFolderId);
    }
  }, [isReady, subTab, currentMusicFolderId, fetchMusicFolderList]);

  // Load Radios & Apps root or active drill-down
  const currentBrowseItemId = browseBreadcrumbs[browseBreadcrumbs.length - 1]?.id;

  useEffect(() => {
    if (!isReady || subTab !== 'radios') return;
    if (!activeBrowseApp) {
      void fetchRadiosRoot();
    } else {
      void fetchRadioBrowseItems(activeBrowseApp.cmd, currentBrowseItemId);
    }
  }, [
    isReady,
    subTab,
    activeBrowseApp,
    currentBrowseItemId,
    fetchRadiosRoot,
    fetchRadioBrowseItems,
  ]);

  // Filtered views for Albums (decade + A-Z), Artists, and Genres
  const showAlphaStrip = albumSort === 'album' || albumSort === 'artflow';

  const visibleAlbums = useMemo(() => {
    return albums.filter((album) => {
      if (!matchesDecade(album.year, decadeFilter)) return false;
      if (showAlphaStrip && alphaFilter !== 'ALL') {
        const key = albumSort === 'artflow' ? album.artist || album.title : album.title;
        if (getAlphaBucket(key) !== alphaFilter) return false;
      }
      return true;
    });
  }, [albums, decadeFilter, showAlphaStrip, alphaFilter, albumSort]);

  const visibleArtists = useMemo(() => {
    const q = artistFilterInput.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(q));
  }, [artists, artistFilterInput]);

  const visibleGenres = useMemo(() => {
    const q = genreFilterInput.trim().toLowerCase();
    if (!q) return genres;
    return genres.filter((g) => g.name.toLowerCase().includes(q));
  }, [genres, genreFilterInput]);

  // Debounced unified search
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!isReady || trimmed.length === 0) {
      setSearchResults(null);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchLibrary(trimmed, 24)
        .then((res) => {
          if (searchSeqRef.current === seq) {
            setSearchResults(res);
          }
        })
        .catch(() => {
          if (searchSeqRef.current === seq) {
            setSearchResults({ albums: [], artists: [], tracks: [], playlists: [] });
          }
        })
        .finally(() => {
          if (searchSeqRef.current === seq) {
            setSearching(false);
          }
        });
    }, 240);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isReady, searchInput, searchLibrary]);

  // Handlers for Onboarding
  const handleConnectDiscovered = async (server: DiscoveredServer) => {
    const key = `${server.ip}:${server.httpPort}`;
    setConnectingServerKey(key);
    try {
      await connectLms({
        host: server.ip,
        httpPort: server.httpPort,
        cliPort: server.cliPort,
      });
    } finally {
      setConnectingServerKey(null);
    }
  };

  const handleManualConnect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const host = manualHost.trim();
    if (!host) return;
    setConnectingServerKey('manual');
    try {
      await connectLms({
        host,
        httpPort: Number.parseInt(manualHttpPort, 10) || 9000,
        cliPort: Number.parseInt(manualCliPort, 10) || 9090,
      });
    } finally {
      setConnectingServerKey(null);
    }
  };

  const drillIntoArtist = useCallback((artist: LmsArtist) => {
    setSearchInput('');
    setDecadeFilter('all');
    setAlphaFilter('ALL');
    setActiveFilter({ type: 'artist', id: artist.id, name: artist.name });
    setSubTab('albums');
  }, []);

  const drillIntoGenre = useCallback((genre: LmsGenre) => {
    setSearchInput('');
    setDecadeFilter('all');
    setAlphaFilter('ALL');
    setActiveFilter({ type: 'genre', id: genre.id, name: genre.name });
    setSubTab('albums');
  }, []);

  // Honor cross-view "Go to Artist" navigation from AlbumDetailModal, PlaylistsView, or CommandPalette
  useEffect(() => {
    if (!pendingArtistFilter) return;
    drillIntoArtist({ id: pendingArtistFilter.id, name: pendingArtistFilter.name });
    clearPendingArtistFilter();
  }, [pendingArtistFilter, drillIntoArtist, clearPendingArtistFilter]);

  const handleAlbumContextMenu = useCallback(
    (event: React.MouseEvent, album: LmsAlbum) => {
      openContextMenu(
        event,
        [
          {
            id: 'open-album',
            label: 'Open Album',
            icon: <Disc3 className="h-3.5 w-3.5" />,
            onSelect: () => setSelectedAlbum(album),
          },
          {
            id: 'play-now',
            label: 'Play Now',
            icon: <Play className="h-3.5 w-3.5 text-[#1ed760]" />,
            onSelect: () => void queueAlbum(album.id, 'load'),
          },
          {
            id: 'play-next',
            label: 'Play Next',
            icon: <ListEnd className="h-3.5 w-3.5" />,
            onSelect: () => void queueAlbum(album.id, 'insert'),
          },
          {
            id: 'add-queue',
            label: 'Add to Queue',
            icon: <ListPlus className="h-3.5 w-3.5" />,
            onSelect: () => void queueAlbum(album.id, 'add'),
          },
          ...(album.artistId
            ? [
                {
                  id: 'go-artist',
                  label: `Go to Artist (${album.artist})`,
                  icon: <Mic2 className="h-3.5 w-3.5" />,
                  dividerBefore: true,
                  onSelect: () => drillIntoArtist({ id: album.artistId!, name: album.artist }),
                },
              ]
            : []),
        ],
        album.title,
      );
    },
    [openContextMenu, setSelectedAlbum, queueAlbum, drillIntoArtist],
  );

  const handleArtistContextMenu = useCallback(
    (event: React.MouseEvent, artist: LmsArtist) => {
      openContextMenu(
        event,
        [
          {
            id: 'view-albums',
            label: 'View Albums',
            icon: <Disc3 className="h-3.5 w-3.5" />,
            onSelect: () => drillIntoArtist(artist),
          },
          {
            id: 'play-artist',
            label: 'Play All Tracks',
            icon: <Play className="h-3.5 w-3.5 text-[#1ed760]" />,
            onSelect: () => void queueArtist(artist.id, 'load'),
          },
          {
            id: 'play-artist-next',
            label: 'Play Next',
            icon: <ListEnd className="h-3.5 w-3.5" />,
            onSelect: () => void queueArtist(artist.id, 'insert'),
          },
          {
            id: 'add-artist-queue',
            label: 'Add to Queue',
            icon: <ListPlus className="h-3.5 w-3.5" />,
            onSelect: () => void queueArtist(artist.id, 'add'),
          },
        ],
        artist.name,
      );
    },
    [openContextMenu, drillIntoArtist, queueArtist],
  );

  const handleTrackContextMenu = useCallback(
    (event: React.MouseEvent, track: LmsTrack) => {
      openContextMenu(
        event,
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
                  onSelect: () => drillIntoArtist({ id: track.artistId!, name: track.artist }),
                },
              ]
            : []),
        ],
        track.title,
      );
    },
    [openContextMenu, queueTrack, drillIntoArtist],
  );

  // ============================================================================
  // DISCONNECTED ONBOARDING HERO
  // ============================================================================
  if (!isReady) {
    const isConnecting = connection.status === 'connecting' || connectingServerKey !== null;

    return (
      <section className="studio-scroll h-full overflow-y-auto bg-[#09090b]">
        <div className="ambient-hero-wash px-6 pb-10 pt-10 sm:px-10">
          <div className="mx-auto max-w-4xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#1db954]/30 bg-[#1db954]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#1ed760]">
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              Lyrion Music Server · SlimProto
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
              Connect to Lyrion Music Server
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-400 sm:text-base">
              Discover Lyrion / Logitech Media Servers on your local network automatically over
              SlimProto UDP, connect directly by IP address, or jump straight into Interactive Demo
              Mode to experience Squeezelite-JR right away.
            </p>

            {connection.error ? (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
              >
                <strong className="font-semibold text-red-100">Connection failed: </strong>
                {connection.error}
              </div>
            ) : null}

            {/* Primary CTA Row: Auto-Discover + Demo Mode */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isDiscovering}
                onClick={() => void discoverServers()}
                className="inline-flex items-center gap-2.5 rounded-full bg-[#1db954] px-6 py-3 text-sm font-bold text-black shadow-lg shadow-[#1db954]/20 transition hover:scale-[1.01] hover:bg-[#1ed760] disabled:opacity-70"
              >
                {isDiscovering ? (
                  <Radar className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Wifi className="h-4 w-4" aria-hidden="true" />
                )}
                {isDiscovering
                  ? 'Scanning LAN (UDP 3483)...'
                  : 'Auto-Discover LMS Servers (UDP 3483)'}
              </button>

              <button
                type="button"
                onClick={() => setDemoMode(true)}
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.06] px-5 py-3 text-sm font-semibold text-white transition hover:border-[#1db954]/40 hover:bg-white/[0.11]"
              >
                <Sparkles className="h-4 w-4 text-[#1ed760]" aria-hidden="true" />
                Explore in Interactive Demo Mode
              </button>
            </div>
          </div>
        </div>

        <div className="mx-auto max-w-4xl space-y-6 px-6 pb-12 sm:px-10">
          {/* Discovered Servers Cards */}
          <section aria-labelledby="discovered-servers-heading">
            <div className="mb-3 flex items-center justify-between">
              <h2
                id="discovered-servers-heading"
                className="text-sm font-bold uppercase tracking-wider text-zinc-400"
              >
                Discovered Servers
              </h2>
              {isDiscovering ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#1ed760]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Listening for SlimProto beacons...
                </span>
              ) : null}
            </div>

            {discoveredServers.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {discoveredServers.map((srv) => {
                  const key = `${srv.ip}:${srv.httpPort}`;
                  const busy = connectingServerKey === key;
                  return (
                    <article
                      key={key}
                      className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#121215] p-4 transition hover:border-[#1db954]/40 hover:bg-[#18181c]"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1db954]/15 text-[#1ed760]">
                          <Server className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-white">
                            {srv.name || 'Lyrion Music Server'}
                          </h3>
                          <p className="truncate text-xs tabular-nums text-zinc-300">{srv.ip}</p>
                          <p className="mt-0.5 truncate text-[11px] tabular-nums text-zinc-500">
                            HTTP :{srv.httpPort} · CLI :{srv.cliPort}
                            {srv.version ? ` · v${srv.version}` : ''}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isConnecting}
                        onClick={() => void handleConnectDiscovered(srv)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : null}
                        Connect
                      </button>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-white/[0.08] bg-[#121215]/60 px-5 py-6 text-center text-xs text-zinc-400">
                {isDiscovering
                  ? 'Broadcasting discovery packets on UDP port 3483...'
                  : 'No servers discovered yet. Click Auto-Discover above or enter your server IP below.'}
              </div>
            )}
          </section>

          {/* Inline Manual Connection Quick Form */}
          <section
            aria-labelledby="manual-connect-heading"
            className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="manual-connect-heading" className="text-base font-bold text-white">
                  Manual Connection
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Connect directly by hostname or IP address on your LAN or VPN.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('settings')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.09] hover:text-white"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                Full Server Settings
              </button>
            </div>

            <form
              onSubmit={(e) => void handleManualConnect(e)}
              className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end"
            >
              <div className="sm:col-span-6">
                <label
                  htmlFor={manualHostId}
                  className="mb-1.5 block text-xs font-semibold text-zinc-300"
                >
                  LMS Host / IP Address
                </label>
                <input
                  id={manualHostId}
                  type="text"
                  required
                  value={manualHost}
                  onChange={(e) => setManualHost(e.target.value)}
                  placeholder="192.168.1.10 or lms.local"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor={manualHttpPortId}
                  className="mb-1.5 block text-xs font-semibold text-zinc-300"
                >
                  HTTP Port
                </label>
                <input
                  id={manualHttpPortId}
                  type="number"
                  min={1}
                  max={65535}
                  value={manualHttpPort}
                  onChange={(e) => setManualHttpPort(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2.5 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor={manualCliPortId}
                  className="mb-1.5 block text-xs font-semibold text-zinc-300"
                >
                  CLI Port
                </label>
                <input
                  id={manualCliPortId}
                  type="number"
                  min={1}
                  max={65535}
                  value={manualCliPort}
                  onChange={(e) => setManualCliPort(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2.5 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={!manualHost.trim() || isConnecting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#1db954] px-4 py-2.5 text-sm font-bold text-black transition hover:bg-[#1ed760] disabled:opacity-50"
                >
                  {connectingServerKey === 'manual' ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  Connect
                </button>
              </div>
            </form>
          </section>
        </div>
      </section>
    );
  }

  // ============================================================================
  // CONNECTED / DEMO MODE LIBRARY VIEW
  // ============================================================================
  const stats = connection.libraryStats;
  const isSearchingMode = searchInput.trim().length > 0;
  const hasAnySearchResult =
    searchResults !== null &&
    (searchResults.albums.length > 0 ||
      searchResults.artists.length > 0 ||
      searchResults.tracks.length > 0 ||
      searchResults.playlists.length > 0);
  const currentTrackId = playerStatus?.currentTrack?.id;

  return (
    <section className="studio-scroll flex h-full flex-col overflow-y-auto bg-[#09090b]">
      {/* Ambient Hero Header */}
      <header className="ambient-hero-wash shrink-0 px-6 pb-5 pt-6 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              {demoMode ? (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1db954]/35 bg-[#1db954]/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#1ed760]">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Interactive Demo Library
                  </span>
                  <button
                    type="button"
                    onClick={() => setDemoMode(false)}
                    className="text-xs font-medium text-zinc-400 underline-offset-4 transition hover:text-white hover:underline"
                  >
                    Connect real LMS server
                  </button>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                  <span className="h-2 w-2 rounded-full bg-[#1db954]" aria-hidden="true" />
                  {connection.serverName || connection.host}
                  {connection.serverVersion ? ` · LMS ${connection.serverVersion}` : ''}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {greeting}
            </h1>

            {stats ? (
              <p className="mt-1 text-xs tabular-nums text-zinc-400">
                {stats.totalAlbums.toLocaleString()} Albums
                <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                {stats.totalTracks.toLocaleString()} Tracks
                <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                {stats.totalArtists.toLocaleString()} Artists
                {stats.scanning ? (
                  <span className="ml-2 inline-flex items-center gap-1 text-[#1ed760]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    Scanning{stats.scanProgress ? ` (${stats.scanProgress})` : '...'}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
        </div>
      </header>

      {/* Sticky Search + Sub-Navigation Bar */}
      <div className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#09090b]/92 px-6 py-3 backdrop-blur-xl sm:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Sub-navigation Pills */}
          <nav aria-label="Library categories" className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'albums', label: 'Albums', icon: Disc3 },
                { id: 'artists', label: 'Artists', icon: Mic2 },
                { id: 'genres', label: 'Genres', icon: Music2 },
                { id: 'favorites', label: 'Favorites', icon: Heart },
                { id: 'folders', label: 'Folders', icon: FolderOpen },
                { id: 'radios', label: 'Radio & Apps', icon: Globe },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = !isSearchingMode && subTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setSubTab(id);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-white text-black shadow-sm'
                      : 'border border-white/[0.08] bg-[#18181c] text-zinc-300 hover:bg-[#242429] hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Sticky Search Input */}
          <div className="relative w-full md:w-80 lg:w-96">
            <label htmlFor={searchInputId} className="visually-hidden">
              Search albums, artists, tracks, and playlists
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search albums, artists, tracks..."
              className="w-full rounded-full border border-white/[0.1] bg-[#18181c] py-2 pl-10 pr-9 text-xs text-white placeholder:text-zinc-500 transition focus:border-[#1db954] focus:bg-[#1e1e24] focus:outline-none"
            />
            {searching ? (
              <Loader2
                className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#1db954]"
                aria-hidden="true"
              />
            ) : searchInput ? (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search query"
                className="absolute right-2.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 px-6 py-6 sm:px-8">
        {/* ================================================================ */}
        {/* UNIFIED SEARCH RESULTS                                           */}
        {/* ================================================================ */}
        {isSearchingMode ? (
          <div className="space-y-8">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">
                Search results for <span className="text-[#1ed760]">“{searchInput.trim()}”</span>
              </h2>
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="text-xs font-medium text-zinc-400 hover:text-white"
              >
                Clear search
              </button>
            </div>

            {searching && !searchResults ? (
              <div className="flex items-center gap-2 py-12 text-sm text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-[#1db954]" aria-hidden="true" />
                Searching library...
              </div>
            ) : !hasAnySearchResult ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#121215] px-6 py-14 text-center">
                <Search className="mx-auto mb-3 h-8 w-8 text-zinc-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-zinc-200">No matches found</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Try searching with a different album, artist, or track keyword.
                </p>
              </div>
            ) : (
              <>
                {/* Top Albums */}
                {searchResults.albums.length > 0 ? (
                  <section aria-labelledby="search-albums-heading">
                    <h3
                      id="search-albums-heading"
                      className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-400"
                    >
                      Top Albums
                    </h3>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-5">
                      {searchResults.albums.map((album, idx) => (
                        <AlbumCard
                          key={album.id}
                          album={album}
                          index={idx}
                          onOpen={setSelectedAlbum}
                          onPlay={(id) => void queueAlbum(id, 'load')}
                          onQueue={(id) => void queueAlbum(id, 'add')}
                          onContextMenu={handleAlbumContextMenu}
                        />
                      ))}
                    </div>
                  </section>
                ) : null}

                {/* Matching Artists Chips */}
                {searchResults.artists.length > 0 ? (
                  <section aria-labelledby="search-artists-heading">
                    <h3
                      id="search-artists-heading"
                      className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-400"
                    >
                      Artists
                    </h3>
                    <div className="flex flex-wrap gap-2.5">
                      {searchResults.artists.map((artist) => {
                        const grad =
                          AVATAR_GRADIENTS[hashString(artist.name) % AVATAR_GRADIENTS.length];
                        return (
                          <div
                            key={artist.id}
                            onContextMenu={(e) => handleArtistContextMenu(e, artist)}
                            className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#121215] py-1.5 pl-2 pr-2.5 transition hover:border-white/[0.18] hover:bg-[#18181c]"
                          >
                            <button
                              type="button"
                              onClick={() => drillIntoArtist(artist)}
                              className="inline-flex items-center gap-2 text-left"
                            >
                              <span
                                className={`flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br text-[11px] font-bold text-white ${grad}`}
                              >
                                {getArtistInitials(artist.name)}
                              </span>
                              <span className="text-xs font-semibold text-zinc-100">
                                {artist.name}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void queueArtist(artist.id, 'load')}
                              aria-label={`Play ${artist.name}`}
                              title={`Play ${artist.name}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#1db954]/20 text-[#1ed760] transition hover:bg-[#1db954] hover:text-black"
                            >
                              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {/* Matching Tracks Table */}
                {searchResults.tracks.length > 0 ? (
                  <section aria-labelledby="search-tracks-heading">
                    <h3
                      id="search-tracks-heading"
                      className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-400"
                    >
                      Matching Tracks
                    </h3>
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="search-tracks-heading"
                      className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#121215]"
                    >
                      <table className="w-full border-collapse text-left text-sm">
                        <thead className="border-b border-white/[0.08] text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          <tr>
                            <th scope="col" className="w-12 py-2.5 pl-3 text-center">
                              #
                            </th>
                            <th scope="col" className="py-2.5 pr-4">
                              Title
                            </th>
                            <th scope="col" className="hidden py-2.5 pr-4 sm:table-cell">
                              Artist
                            </th>
                            <th scope="col" className="hidden py-2.5 pr-4 md:table-cell">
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
                          {searchResults.tracks.map((track, idx) => {
                            const isCurrent = Boolean(currentTrackId) && currentTrackId === track.id;
                            return (
                              <tr
                                key={`${track.id}-${idx}`}
                                onContextMenu={(e) => handleTrackContextMenu(e, track)}
                                className={`group transition-colors ${
                                  isCurrent ? 'bg-[#1db954]/[0.08]' : 'hover:bg-[#18181c]'
                                }`}
                              >
                                <td className="py-2.5 pl-3 text-center text-xs tabular-nums text-zinc-500">
                                  {idx + 1}
                                </td>
                                <td className="max-w-[240px] truncate py-2.5 pr-4 font-medium">
                                  <span className={isCurrent ? 'text-[#1ed760]' : 'text-zinc-100'}>
                                    {track.title}
                                  </span>
                                </td>
                                <td className="hidden max-w-[180px] truncate py-2.5 pr-4 text-xs text-zinc-400 sm:table-cell">
                                  {track.artist}
                                </td>
                                <td className="hidden max-w-[180px] truncate py-2.5 pr-4 text-xs text-zinc-400 md:table-cell">
                                  {track.album}
                                </td>
                                <td className="py-2.5 pr-3 text-right text-xs tabular-nums text-zinc-400">
                                  {formatDuration(track.duration)}
                                </td>
                                <td className="py-2.5 pr-3 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void queueTrack(track.id, 'load')}
                                      aria-label={`Play ${track.title}`}
                                      title="Play track"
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
                  </section>
                ) : null}

                {/* Matching Playlists */}
                {searchResults.playlists.length > 0 ? (
                  <section aria-labelledby="search-playlists-heading">
                    <h3
                      id="search-playlists-heading"
                      className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-400"
                    >
                      Playlists
                    </h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {searchResults.playlists.map((pl) => (
                        <div
                          key={pl.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#121215] p-3.5 hover:bg-[#18181c]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#1db954]/15 text-[#1ed760]">
                              <ListMusic className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-white">{pl.name}</p>
                              {pl.trackCount !== undefined ? (
                                <p className="text-xs tabular-nums text-zinc-400">
                                  {pl.trackCount} tracks
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void queuePlaylist(pl.id, 'load')}
                              aria-label={`Play playlist ${pl.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#1db954] text-black hover:bg-[#1ed760]"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void queuePlaylist(pl.id, 'add')}
                              aria-label={`Add playlist ${pl.name} to queue`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.1] text-zinc-300 hover:bg-white/[0.1] hover:text-white"
                            >
                              <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* ALBUMS TAB                                                       */}
        {/* ================================================================ */}
        {!isSearchingMode && subTab === 'albums' ? (
          <div className="space-y-6">
            {/* New Music / Recently Added Shelf */}
            {!activeFilter &&
            decadeFilter === 'all' &&
            alphaFilter === 'ALL' &&
            newMusicAlbums.length > 0 ? (
              <section aria-label="Recently added albums" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.12em] text-zinc-300">
                    <Sparkles className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
                    Recently Added &amp; New Music
                  </h2>
                  {albumSort !== 'new' ? (
                    <button
                      type="button"
                      onClick={() => setAlbumSort('new')}
                      className="text-xs font-semibold text-zinc-400 transition hover:text-[#1ed760]"
                    >
                      View all newest
                    </button>
                  ) : null}
                </div>
                <div className="studio-scroll flex gap-3.5 overflow-x-auto pb-2">
                  {newMusicAlbums.map((album) => (
                    <div
                      key={`new-${album.id}`}
                      onContextMenu={(e) => handleAlbumContextMenu(e, album)}
                      className="group relative flex w-40 shrink-0 flex-col rounded-xl border border-white/[0.06] bg-[#121215] p-2.5 transition hover:border-white/[0.15] hover:bg-[#18181c]"
                    >
                      <div className="relative mb-2 aspect-square w-full overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/[0.06]">
                        {album.artworkUrl ? (
                          <img
                            src={album.artworkUrl}
                            alt={`${album.title} cover`}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-600">
                            <Disc3 className="h-9 w-9 opacity-60" aria-hidden="true" />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void queueAlbum(album.id, 'load');
                          }}
                          aria-label={`Play ${album.title}`}
                          className="absolute bottom-2 right-2 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#1db954] text-black opacity-0 shadow-lg transition hover:scale-105 hover:bg-[#1ed760] focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" aria-hidden="true" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedAlbum(album)}
                        className="truncate text-left text-xs font-semibold text-zinc-100 before:absolute before:inset-0 before:z-10 before:rounded-xl group-hover:text-white"
                      >
                        {album.title}
                      </button>
                      <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {album.artist || 'Unknown Artist'}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Toolbar: Active Filter Breadcrumb + Decade Filter + Sort Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {activeFilter ? (
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#1db954]/35 bg-[#1db954]/10 py-1 pl-3 pr-1.5 text-xs text-zinc-100">
                    <span className="font-medium text-zinc-400">
                      {activeFilter.type === 'artist' ? 'Artist:' : 'Genre:'}
                    </span>
                    <span className="font-bold text-white">{activeFilter.name}</span>
                    {activeFilter.type === 'artist' ? (
                      <button
                        type="button"
                        onClick={() => void queueArtist(activeFilter.id, 'load')}
                        className="inline-flex items-center gap-1 rounded-full bg-[#1db954] px-2.5 py-0.5 text-[11px] font-bold text-black hover:bg-[#1ed760]"
                      >
                        <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                        Play Artist
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setActiveFilter(null)}
                      className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-zinc-200 hover:bg-white/20 hover:text-white"
                    >
                      Clear filter
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <h2 className="text-base font-bold text-white">
                    Albums
                    {albumTotal > 0 ? (
                      <span className="ml-2 text-xs font-normal tabular-nums text-zinc-400">
                        {decadeFilter !== 'all' || (showAlphaStrip && alphaFilter !== 'ALL')
                          ? `(${visibleAlbums.length.toLocaleString()} shown · ${albums.length.toLocaleString()} of ${albumTotal.toLocaleString()} loaded)`
                          : `(${albums.length.toLocaleString()} of ${albumTotal.toLocaleString()})`}
                      </span>
                    ) : null}
                  </h2>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                  <label htmlFor={decadeSelectId} className="visually-hidden">
                    Filter by decade
                  </label>
                  <select
                    id={decadeSelectId}
                    value={decadeFilter}
                    onChange={(e) => setDecadeFilter(e.target.value as DecadeFilter)}
                    className="rounded-lg border border-white/[0.1] bg-[#18181c] px-2.5 py-1.5 text-xs font-medium text-zinc-100 focus:border-[#1db954] focus:outline-none"
                  >
                    {DECADE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <label htmlFor={sortSelectId} className="text-xs font-medium text-zinc-400">
                    Sort by
                  </label>
                  <select
                    id={sortSelectId}
                    value={albumSort}
                    onChange={(e) => {
                      setAlbumSort(e.target.value as AlbumSortOption);
                      setAlphaFilter('ALL');
                    }}
                    className="rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-1.5 text-xs font-medium text-zinc-100 focus:border-[#1db954] focus:outline-none"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* A–Z Quick-Jump Index */}
            {showAlphaStrip && albums.length > 0 ? (
              <nav
                aria-label="Filter albums alphabetically"
                className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.06] bg-[#121215] px-2.5 py-1.5"
              >
                {ALPHA_LETTERS.map((letter) => {
                  const active = alphaFilter === letter;
                  return (
                    <button
                      key={letter}
                      type="button"
                      onClick={() => setAlphaFilter(letter)}
                      aria-pressed={active}
                      className={`min-w-[24px] rounded-md px-1.5 py-0.5 text-[11px] font-bold transition ${
                        active
                          ? 'bg-[#1db954] text-black shadow-sm'
                          : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
                      }`}
                    >
                      {letter === 'ALL' ? 'All' : letter}
                    </button>
                  );
                })}
              </nav>
            ) : null}

            {albumsLoading ? (
              <div
                className="grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-5"
                role="status"
                aria-label="Loading albums"
              >
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-white/[0.06] bg-[#121215] p-3.5 animate-pulse"
                  >
                    <div className="mb-3 aspect-square w-full rounded-lg bg-white/[0.06]" />
                    <div className="h-4 w-3/4 rounded bg-white/[0.08]" />
                    <div className="mt-2 h-3 w-1/2 rounded bg-white/[0.05]" />
                  </div>
                ))}
              </div>
            ) : visibleAlbums.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#121215] px-6 py-16 text-center">
                <Disc3 className="mx-auto mb-3 h-10 w-10 text-zinc-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-zinc-200">No albums found</p>
                <p className="mt-1 text-xs text-zinc-500">
                  {activeFilter || decadeFilter !== 'all' || alphaFilter !== 'ALL'
                    ? 'Try clearing the decade, letter, or artist/genre filter — or load more albums.'
                    : 'Ensure your Lyrion Music Server library scan has completed.'}
                </p>
                {decadeFilter !== 'all' || alphaFilter !== 'ALL' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDecadeFilter('all');
                      setAlphaFilter('ALL');
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-1.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12]"
                  >
                    Reset Decade &amp; Letter Filters
                  </button>
                ) : null}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(175px,1fr))] gap-5">
                  {visibleAlbums.map((album, idx) => (
                    <AlbumCard
                      key={album.id}
                      album={album}
                      index={idx}
                      onOpen={setSelectedAlbum}
                      onPlay={(id) => void queueAlbum(id, 'load')}
                      onQueue={(id) => void queueAlbum(id, 'add')}
                      onContextMenu={handleAlbumContextMenu}
                    />
                  ))}
                </div>

                {albumTotal > albums.length ? (
                  <div className="flex justify-center pt-4">
                    <button
                      type="button"
                      disabled={albumsLoadingMore}
                      onClick={() => void fetchAlbumsPage(albums.length, true)}
                      className="inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#18181c] px-6 py-2.5 text-xs font-semibold text-zinc-100 transition hover:border-white/[0.25] hover:bg-[#242429] disabled:opacity-50"
                    >
                      {albumsLoadingMore ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : null}
                      Load More Albums ({(albumTotal - albums.length).toLocaleString()} remaining)
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* ARTISTS TAB                                                      */}
        {/* ================================================================ */}
        {!isSearchingMode && subTab === 'artists' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-white">
                Artists
                {artistTotal > 0 ? (
                  <span className="ml-2 text-xs font-normal tabular-nums text-zinc-400">
                    {artistFilterInput.trim()
                      ? `(${visibleArtists.length.toLocaleString()} matching · ${artists.length.toLocaleString()} of ${artistTotal.toLocaleString()})`
                      : `(${artists.length.toLocaleString()} of ${artistTotal.toLocaleString()})`}
                  </span>
                ) : null}
              </h2>

              <div className="relative w-full sm:w-64">
                <label htmlFor={artistFilterId} className="visually-hidden">
                  Filter artists by name
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                  aria-hidden="true"
                />
                <input
                  id={artistFilterId}
                  type="search"
                  value={artistFilterInput}
                  onChange={(e) => setArtistFilterInput(e.target.value)}
                  placeholder="Filter artists..."
                  className="w-full rounded-full border border-white/[0.1] bg-[#18181c] py-1.5 pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                />
                {artistFilterInput ? (
                  <button
                    type="button"
                    onClick={() => setArtistFilterInput('')}
                    aria-label="Clear artist filter"
                    className="absolute right-2 top-1/2 inline-flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full text-zinc-400 hover:text-white"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>

            {artistsLoading ? (
              <div
                className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-4"
                role="status"
                aria-label="Loading artists"
              >
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col items-center rounded-xl border border-white/[0.06] bg-[#121215] p-5 animate-pulse"
                  >
                    <div className="mb-3 h-24 w-24 rounded-full bg-white/[0.06]" />
                    <div className="h-4 w-24 rounded bg-white/[0.08]" />
                  </div>
                ))}
              </div>
            ) : visibleArtists.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#121215] py-16 text-center text-sm text-zinc-400">
                {artistFilterInput.trim()
                  ? `No loaded artists match "${artistFilterInput.trim()}".`
                  : 'No artists available.'}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-4">
                  {visibleArtists.map((artist, idx) => {
                    const grad = AVATAR_GRADIENTS[hashString(artist.name) % AVATAR_GRADIENTS.length];
                    return (
                      <article
                        key={artist.id}
                        onContextMenu={(e) => handleArtistContextMenu(e, artist)}
                        className={`${
                          idx >= 16 ? 'album-card-deferred' : ''
                        } group relative flex flex-col items-center rounded-xl border border-white/[0.06] bg-[#121215] p-4 text-center transition hover:-translate-y-0.5 hover:border-white/[0.14] hover:bg-[#18181c]`}
                      >
                        <div className="relative mb-3">
                          <div
                            className={`flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br text-2xl font-extrabold tracking-tight text-white shadow-lg ring-1 ring-white/10 ${grad}`}
                          >
                            {getArtistInitials(artist.name)}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void queueArtist(artist.id, 'load');
                            }}
                            aria-label={`Play ${artist.name}`}
                            title={`Play ${artist.name}`}
                            className="absolute bottom-0 right-0 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#1db954] text-black opacity-0 shadow-lg transition hover:scale-105 hover:bg-[#1ed760] focus-visible:opacity-100 group-hover:opacity-100"
                          >
                            <Play className="h-4 w-4 translate-x-[0.5px] fill-current" aria-hidden="true" />
                          </button>
                        </div>

                        <h3 className="w-full truncate text-sm font-semibold text-zinc-100 group-hover:text-white">
                          <button
                            type="button"
                            onClick={() => drillIntoArtist(artist)}
                            className="w-full truncate before:absolute before:inset-0 before:z-10 before:rounded-xl focus-visible:outline-none"
                          >
                            {artist.name}
                          </button>
                        </h3>
                        <p className="mt-0.5 text-xs tabular-nums text-zinc-400">
                          {artist.albumCount !== undefined
                            ? `${artist.albumCount} ${artist.albumCount === 1 ? 'album' : 'albums'}`
                            : 'Artist'}
                        </p>
                      </article>
                    );
                  })}
                </div>

                {artistTotal > artists.length ? (
                  <div className="flex justify-center pt-4">
                    <button
                      type="button"
                      disabled={artistsLoadingMore}
                      onClick={() => void fetchArtistsPage(artists.length, true)}
                      className="inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#18181c] px-6 py-2.5 text-xs font-semibold text-zinc-100 hover:bg-[#242429] disabled:opacity-50"
                    >
                      {artistsLoadingMore ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : null}
                      Load More Artists
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* GENRES TAB                                                       */}
        {/* ================================================================ */}
        {!isSearchingMode && subTab === 'genres' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-white">
                Browse by Genre
                {genres.length > 0 ? (
                  <span className="ml-2 text-xs font-normal tabular-nums text-zinc-400">
                    ({visibleGenres.length} of {genres.length})
                  </span>
                ) : null}
              </h2>

              <div className="relative w-full sm:w-64">
                <label htmlFor={genreFilterId} className="visually-hidden">
                  Filter genres by name
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                  aria-hidden="true"
                />
                <input
                  id={genreFilterId}
                  type="search"
                  value={genreFilterInput}
                  onChange={(e) => setGenreFilterInput(e.target.value)}
                  placeholder="Filter genres..."
                  className="w-full rounded-full border border-white/[0.1] bg-[#18181c] py-1.5 pl-8 pr-7 text-xs text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                />
                {genreFilterInput ? (
                  <button
                    type="button"
                    onClick={() => setGenreFilterInput('')}
                    aria-label="Clear genre filter"
                    className="absolute right-2 top-1/2 inline-flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full text-zinc-400 hover:text-white"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>

            {genresLoading ? (
              <div
                className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4"
                role="status"
                aria-label="Loading genres"
              >
                {Array.from({ length: 10 }).map((_, idx) => (
                  <div key={idx} className="h-28 rounded-xl bg-white/[0.06] animate-pulse" />
                ))}
              </div>
            ) : visibleGenres.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#121215] py-16 text-center text-sm text-zinc-400">
                {genreFilterInput.trim()
                  ? `No genres match "${genreFilterInput.trim()}".`
                  : 'No genres found in this library.'}
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4">
                {visibleGenres.map((genre) => {
                  const gradient =
                    GENRE_GRADIENTS[hashString(genre.name) % GENRE_GRADIENTS.length];
                  return (
                    <button
                      key={genre.id}
                      type="button"
                      onClick={() => drillIntoGenre(genre)}
                      className={`group relative flex h-28 flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br p-4 text-left shadow-lg ring-1 ring-white/10 transition hover:-translate-y-0.5 hover:ring-white/25 ${gradient}`}
                    >
                      <span className="relative z-10 line-clamp-2 text-base font-extrabold tracking-tight text-white drop-shadow-sm">
                        {genre.name}
                      </span>
                      {genre.albumCount !== undefined ? (
                        <span className="relative z-10 text-[11px] font-semibold tabular-nums text-white/80">
                          {genre.albumCount} {genre.albumCount === 1 ? 'album' : 'albums'}
                        </span>
                      ) : null}
                      <Disc3
                        className="pointer-events-none absolute -bottom-4 -right-4 h-20 w-20 rotate-12 text-white/15 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-45"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* FAVORITES TAB                                                    */}
        {/* ================================================================ */}
        {!isSearchingMode && subTab === 'favorites' ? (
          <div className="space-y-4">
            {/* Folder Breadcrumb Navigation */}
            <div className="flex flex-wrap items-center gap-2">
              {favoriteBreadcrumbs.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setFavoriteBreadcrumbs((prev) => prev.slice(0, -1))}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#18181c] px-3 py-1 text-xs font-semibold text-zinc-200 hover:bg-[#242429] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back
                </button>
              ) : null}

              <nav aria-label="Favorites folder path" className="flex flex-wrap items-center gap-1 text-sm">
                {favoriteBreadcrumbs.map((crumb, idx) => {
                  const isLast = idx === favoriteBreadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb.id ?? 'root'}-${idx}`}>
                      {idx > 0 ? (
                        <ChevronRight className="h-4 w-4 text-zinc-600" aria-hidden="true" />
                      ) : null}
                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => setFavoriteBreadcrumbs((prev) => prev.slice(0, idx + 1))}
                        className={`rounded px-1.5 py-0.5 text-sm font-bold transition ${
                          isLast
                            ? 'cursor-default text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  );
                })}
              </nav>
            </div>

            {favoritesLoading ? (
              <div className="space-y-2" role="status" aria-label="Loading favorites">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 rounded-xl border border-white/[0.06] bg-[#121215] animate-pulse"
                  />
                ))}
              </div>
            ) : favorites.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#121215] px-6 py-14 text-center">
                <Heart className="mx-auto mb-3 h-9 w-9 text-zinc-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-zinc-200">No LMS Favorites here</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Add radio stations, streams, or folders to Favorites in Lyrion Music Server.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121215]">
                {favorites.map((fav) => (
                  <li
                    key={fav.id}
                    className="flex items-center justify-between gap-4 px-4 py-3 transition hover:bg-[#18181c]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10">
                        {fav.image ? (
                          <img
                            src={fav.image}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : fav.hasItems ? (
                          <Folder className="h-5 w-5 text-amber-400" aria-hidden="true" />
                        ) : (
                          <Radio className="h-5 w-5 text-[#1db954]" aria-hidden="true" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        {fav.hasItems ? (
                          <button
                            type="button"
                            onClick={() =>
                              setFavoriteBreadcrumbs((prev) => [
                                ...prev,
                                { id: fav.id, name: fav.name },
                              ])
                            }
                            className="group inline-flex max-w-full items-center gap-1.5 text-left"
                          >
                            <span className="truncate text-sm font-semibold text-zinc-100 group-hover:text-[#1ed760]">
                              {fav.name}
                            </span>
                            <ChevronRight
                              className="h-4 w-4 shrink-0 text-zinc-500 group-hover:text-[#1ed760]"
                              aria-hidden="true"
                            />
                          </button>
                        ) : (
                          <p className="truncate text-sm font-semibold text-zinc-100">{fav.name}</p>
                        )}
                        <p className="truncate text-xs capitalize text-zinc-500">
                          {fav.hasItems ? 'Folder' : fav.type || 'Audio Favorite'}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {fav.hasItems ? (
                        <button
                          type="button"
                          onClick={() =>
                            setFavoriteBreadcrumbs((prev) => [
                              ...prev,
                              { id: fav.id, name: fav.name },
                            ])
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.1] hover:text-white"
                        >
                          Open
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}

                      {fav.isAudio ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void playFavorite(fav.id, 'load')}
                            aria-label={`Play ${fav.name}`}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#1db954] px-3.5 py-1.5 text-xs font-bold text-black transition hover:bg-[#1ed760]"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            Play
                          </button>
                          <button
                            type="button"
                            onClick={() => void playFavorite(fav.id, 'add')}
                            aria-label={`Add ${fav.name} to queue`}
                            title="Add to queue"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.1] text-zinc-300 transition hover:bg-white/[0.1] hover:text-white"
                          >
                            <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* MUSIC FOLDERS TAB                                                */}
        {/* ================================================================ */}
        {!isSearchingMode && subTab === 'folders' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {folderBreadcrumbs.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setFolderBreadcrumbs((prev) => prev.slice(0, -1))}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#18181c] px-3 py-1 text-xs font-semibold text-zinc-200 hover:bg-[#242429] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back
                </button>
              ) : null}

              <nav aria-label="Music folder path" className="flex flex-wrap items-center gap-1 text-sm">
                {folderBreadcrumbs.map((crumb, idx) => {
                  const isLast = idx === folderBreadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb.id ?? 'root'}-${idx}`}>
                      {idx > 0 ? (
                        <ChevronRight className="h-4 w-4 text-zinc-600" aria-hidden="true" />
                      ) : null}
                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => setFolderBreadcrumbs((prev) => prev.slice(0, idx + 1))}
                        className={`rounded px-1.5 py-0.5 text-sm font-bold transition ${
                          isLast
                            ? 'cursor-default text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  );
                })}
              </nav>
            </div>

            {foldersLoading ? (
              <div className="space-y-2" role="status" aria-label="Loading music folders">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 rounded-xl border border-white/[0.06] bg-[#121215] animate-pulse"
                  />
                ))}
              </div>
            ) : folderItems.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#121215] px-6 py-14 text-center">
                <FolderOpen className="mx-auto mb-3 h-9 w-9 text-zinc-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-zinc-200">Folder is empty</p>
                <p className="mt-1 text-xs text-zinc-500">
                  No subdirectories or playable audio files were returned by LMS.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121215]">
                {folderItems.map((item) => {
                  const isFolder = item.type === 'folder';
                  return (
                    <li
                      key={`${item.type}-${item.id}`}
                      className="flex items-center justify-between gap-4 px-4 py-3 transition hover:bg-[#18181c]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-zinc-900 ring-1 ring-white/10">
                          {isFolder ? (
                            <Folder className="h-5 w-5 text-amber-400" aria-hidden="true" />
                          ) : (
                            <FileAudio className="h-5 w-5 text-[#1db954]" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          {isFolder ? (
                            <button
                              type="button"
                              onClick={() =>
                                setFolderBreadcrumbs((prev) => [
                                  ...prev,
                                  { id: item.id, name: item.name },
                                ])
                              }
                              className="group inline-flex max-w-full items-center gap-1.5 text-left"
                            >
                              <span className="truncate text-sm font-semibold text-zinc-100 group-hover:text-[#1ed760]">
                                {item.name}
                              </span>
                              <ChevronRight
                                className="h-4 w-4 shrink-0 text-zinc-500 group-hover:text-[#1ed760]"
                                aria-hidden="true"
                              />
                            </button>
                          ) : (
                            <p className="truncate text-sm font-medium text-zinc-100">{item.name}</p>
                          )}
                          <p className="truncate text-xs capitalize text-zinc-500">
                            {isFolder ? 'Directory' : item.type}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {isFolder ? (
                          <button
                            type="button"
                            onClick={() =>
                              setFolderBreadcrumbs((prev) => [
                                ...prev,
                                { id: item.id, name: item.name },
                              ])
                            }
                            className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.1] hover:text-white"
                          >
                            Open
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => void playFolderItem(item, 'load')}
                          aria-label={`Play ${item.name}`}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#1db954] px-3.5 py-1.5 text-xs font-bold text-black transition hover:bg-[#1ed760]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          Play
                        </button>
                        <button
                          type="button"
                          onClick={() => void playFolderItem(item, 'add')}
                          aria-label={`Add ${item.name} to queue`}
                          title="Add to queue"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.1] text-zinc-300 transition hover:bg-white/[0.1] hover:text-white"
                        >
                          <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* INTERNET RADIO & LMS APPS TAB                                    */}
        {/* ================================================================ */}
        {!isSearchingMode && subTab === 'radios' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {activeBrowseApp ? (
                <button
                  type="button"
                  onClick={() => {
                    if (browseBreadcrumbs.length > 1) {
                      setBrowseBreadcrumbs((prev) => prev.slice(0, -1));
                    } else {
                      setActiveBrowseApp(null);
                      setBrowseBreadcrumbs([]);
                      setBrowseItems([]);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#18181c] px-3 py-1 text-xs font-semibold text-zinc-200 hover:bg-[#242429] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back
                </button>
              ) : null}

              <nav aria-label="Radio and Apps path" className="flex flex-wrap items-center gap-1 text-sm">
                <button
                  type="button"
                  disabled={!activeBrowseApp}
                  onClick={() => {
                    setActiveBrowseApp(null);
                    setBrowseBreadcrumbs([]);
                    setBrowseItems([]);
                  }}
                  className={`rounded px-1.5 py-0.5 text-sm font-bold transition ${
                    !activeBrowseApp
                      ? 'cursor-default text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Radio &amp; Apps
                </button>
                {browseBreadcrumbs.map((crumb, idx) => {
                  const isLast = idx === browseBreadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb.id ?? 'app-root'}-${idx}`}>
                      <ChevronRight className="h-4 w-4 text-zinc-600" aria-hidden="true" />
                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => setBrowseBreadcrumbs((prev) => prev.slice(0, idx + 1))}
                        className={`rounded px-1.5 py-0.5 text-sm font-bold transition ${
                          isLast
                            ? 'cursor-default text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  );
                })}
              </nav>
            </div>

            {radiosLoading ? (
              <div className="space-y-2" role="status" aria-label="Loading radio and apps">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 rounded-xl border border-white/[0.06] bg-[#121215] animate-pulse"
                  />
                ))}
              </div>
            ) : !activeBrowseApp ? (
              radiosAndApps.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.08] bg-[#121215] px-6 py-14 text-center">
                  <Globe className="mx-auto mb-3 h-9 w-9 text-zinc-600" aria-hidden="true" />
                  <p className="text-sm font-semibold text-zinc-200">No Radio or LMS Apps found</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Install Radio plugins or Music Service apps in Lyrion Music Server Settings.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {radiosAndApps.map((entry) => (
                    <button
                      key={`${entry.kind}-${entry.cmd}`}
                      type="button"
                      onClick={() => {
                        setActiveBrowseApp(entry);
                        setBrowseBreadcrumbs([{ id: undefined, name: entry.name }]);
                      }}
                      className="group flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-[#121215] p-4 text-left transition hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-[#18181c]"
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-900 ring-1 ring-white/10">
                        {entry.icon ? (
                          <img
                            src={entry.icon}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : entry.kind === 'radio' ? (
                          <Radio className="h-5 w-5 text-[#1ed760]" aria-hidden="true" />
                        ) : (
                          <Globe className="h-5 w-5 text-sky-400" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-white group-hover:text-[#1ed760]">
                          {entry.name}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                          {entry.kind === 'radio' ? 'Internet Radio' : 'LMS App / Plugin'}
                        </p>
                      </div>
                      <ChevronRight
                        className="h-4 w-4 shrink-0 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:text-white"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              )
            ) : browseItems.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#121215] px-6 py-14 text-center">
                <Radio className="mx-auto mb-3 h-9 w-9 text-zinc-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-zinc-200">No items available</p>
                <p className="mt-1 text-xs text-zinc-500">
                  This section returned no playable streams or subfolders.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121215]">
                {browseItems.map((item) => (
                  <li
                    key={`${activeBrowseApp.cmd}-${item.id}`}
                    className="flex items-center justify-between gap-4 px-4 py-3 transition hover:bg-[#18181c]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10">
                        {item.icon ? (
                          <img
                            src={item.icon}
                            alt=""
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : item.hasItems ? (
                          <Folder className="h-5 w-5 text-amber-400" aria-hidden="true" />
                        ) : (
                          <Radio className="h-5 w-5 text-[#1db954]" aria-hidden="true" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        {item.hasItems ? (
                          <button
                            type="button"
                            onClick={() =>
                              setBrowseBreadcrumbs((prev) => [
                                ...prev,
                                { id: item.id, name: item.name },
                              ])
                            }
                            className="group inline-flex max-w-full items-center gap-1.5 text-left"
                          >
                            <span className="truncate text-sm font-semibold text-zinc-100 group-hover:text-[#1ed760]">
                              {item.name}
                            </span>
                            <ChevronRight
                              className="h-4 w-4 shrink-0 text-zinc-500 group-hover:text-[#1ed760]"
                              aria-hidden="true"
                            />
                          </button>
                        ) : (
                          <p className="truncate text-sm font-semibold text-zinc-100">{item.name}</p>
                        )}
                        <p className="truncate text-xs capitalize text-zinc-500">
                          {item.hasItems
                            ? 'Category'
                            : item.kind === 'radio'
                              ? 'Internet Radio'
                              : 'Stream'}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {item.hasItems ? (
                        <button
                          type="button"
                          onClick={() =>
                            setBrowseBreadcrumbs((prev) => [
                              ...prev,
                              { id: item.id, name: item.name },
                            ])
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.1] hover:text-white"
                        >
                          Open
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}

                      {item.isAudio ? (
                        <button
                          type="button"
                          onClick={() => void playBrowseItem(activeBrowseApp.cmd, item.id)}
                          aria-label={`Play ${item.name}`}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#1db954] px-3.5 py-1.5 text-xs font-bold text-black transition hover:bg-[#1ed760]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          Play
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default LibraryView;
