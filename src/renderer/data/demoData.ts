import type {
  AvrState,
  LmsAlbum,
  LmsArtist,
  LmsConnectionState,
  LmsFavorite,
  LmsGenre,
  LmsPlayer,
  LmsPlayerStatus,
  LmsPlaylist,
  LmsTrack,
  SqueezeliteStatus,
} from '@shared/types';

// ----------------------------------------------------------------------------
// Procedural Hi-Fi Album Artwork Generator (CORS-safe SVG Data URIs)
// Distinct dominant color palettes so Dynamic Ambient Glow visibly shifts!
// ----------------------------------------------------------------------------

interface CoverPalette {
  bg1: string;
  bg2: string;
  bg3: string;
  accent: string;
  highlight: string;
  motif: 'vinyl' | 'synth' | 'arcs' | 'rings' | 'orbit' | 'prism' | 'cone' | 'reels';
  label: string;
  sublabel: string;
}

function buildAlbumSvgDataUri(p: CoverPalette): string {
  let motifSvg = '';

  switch (p.motif) {
    case 'vinyl':
      motifSvg = `
        <circle cx="200" cy="186" r="118" fill="rgba(0,0,0,0.42)" stroke="${p.highlight}" stroke-opacity="0.35" stroke-width="2"/>
        <circle cx="200" cy="186" r="96" fill="none" stroke="${p.accent}" stroke-opacity="0.45" stroke-width="1.5"/>
        <circle cx="200" cy="186" r="76" fill="none" stroke="${p.highlight}" stroke-opacity="0.32" stroke-width="1.5"/>
        <circle cx="200" cy="186" r="56" fill="none" stroke="${p.accent}" stroke-opacity="0.45" stroke-width="1.5"/>
        <circle cx="200" cy="186" r="36" fill="${p.accent}"/>
        <circle cx="200" cy="186" r="11" fill="#09090b"/>
      `;
      break;
    case 'synth':
      motifSvg = `
        <circle cx="200" cy="160" r="88" fill="url(#accentGrad)"/>
        <rect x="40" y="168" width="320" height="8" fill="${p.bg3}" fill-opacity="0.65"/>
        <rect x="40" y="186" width="320" height="10" fill="${p.bg3}" fill-opacity="0.72"/>
        <rect x="40" y="206" width="320" height="12" fill="${p.bg3}" fill-opacity="0.82"/>
        <path d="M20 250 L380 250 M60 250 L10 340 M130 250 L100 340 M200 250 L200 340 M270 250 L300 340 M340 250 L390 340" stroke="${p.highlight}" stroke-opacity="0.55" stroke-width="2"/>
      `;
      break;
    case 'arcs':
      motifSvg = `
        <path d="M50 280 A150 150 0 0 1 350 280" fill="none" stroke="${p.highlight}" stroke-width="14" stroke-linecap="round" stroke-opacity="0.85"/>
        <path d="M88 280 A112 112 0 0 1 312 280" fill="none" stroke="${p.accent}" stroke-width="10" stroke-linecap="round" stroke-opacity="0.75"/>
        <path d="M126 280 A74 74 0 0 1 274 280" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round" stroke-opacity="0.55"/>
        <circle cx="200" cy="240" r="18" fill="${p.highlight}"/>
      `;
      break;
    case 'rings':
      motifSvg = `
        <circle cx="200" cy="190" r="126" fill="none" stroke="${p.accent}" stroke-width="22" stroke-opacity="0.32"/>
        <circle cx="200" cy="190" r="92" fill="none" stroke="${p.highlight}" stroke-width="14" stroke-opacity="0.58"/>
        <circle cx="200" cy="190" r="56" fill="url(#accentGrad)" fill-opacity="0.9"/>
        <path d="M90 190 Q145 140 200 190 T310 190" fill="none" stroke="#ffffff" stroke-width="3.5" stroke-opacity="0.85"/>
      `;
      break;
    case 'orbit':
      motifSvg = `
        <ellipse cx="200" cy="190" rx="142" ry="52" transform="rotate(-24 200 190)" fill="none" stroke="${p.highlight}" stroke-width="3" stroke-opacity="0.85"/>
        <ellipse cx="200" cy="190" rx="124" ry="44" transform="rotate(32 200 190)" fill="none" stroke="${p.accent}" stroke-width="2.5" stroke-opacity="0.75"/>
        <circle cx="200" cy="190" r="48" fill="url(#accentGrad)"/>
        <circle cx="312" cy="140" r="12" fill="#ffffff" fill-opacity="0.9"/>
      `;
      break;
    case 'prism':
      motifSvg = `
        <polygon points="200,56 324,274 76,274" fill="url(#accentGrad)" fill-opacity="0.82" stroke="${p.highlight}" stroke-width="3"/>
        <polygon points="200,104 284,252 116,252" fill="rgba(9,9,11,0.45)" stroke="#ffffff" stroke-opacity="0.55" stroke-width="2"/>
        <rect x="112" y="294" width="22" height="28" rx="4" fill="${p.highlight}"/>
        <rect x="148" y="276" width="22" height="46" rx="4" fill="${p.accent}"/>
        <rect x="184" y="260" width="22" height="62" rx="4" fill="#ffffff" fill-opacity="0.85"/>
        <rect x="220" y="280" width="22" height="42" rx="4" fill="${p.accent}"/>
        <rect x="256" y="298" width="22" height="24" rx="4" fill="${p.highlight}"/>
      `;
      break;
    case 'cone':
      motifSvg = `
        <polygon points="0,330 400,70 400,150 0,400" fill="${p.accent}" fill-opacity="0.35"/>
        <circle cx="200" cy="190" r="110" fill="rgba(0,0,0,0.42)" stroke="${p.highlight}" stroke-width="6"/>
        <circle cx="200" cy="190" r="72" fill="url(#accentGrad)" fill-opacity="0.88"/>
        <circle cx="200" cy="190" r="28" fill="#09090b" stroke="${p.highlight}" stroke-width="4"/>
      `;
      break;
    case 'reels':
      motifSvg = `
        <circle cx="136" cy="182" r="64" fill="rgba(0,0,0,0.34)" stroke="${p.highlight}" stroke-width="5"/>
        <circle cx="264" cy="182" r="64" fill="rgba(0,0,0,0.34)" stroke="${p.highlight}" stroke-width="5"/>
        <circle cx="136" cy="182" r="22" fill="${p.accent}"/>
        <circle cx="264" cy="182" r="22" fill="${p.accent}"/>
        <line x1="136" y1="246" x2="264" y2="246" stroke="#ffffff" stroke-width="4" stroke-opacity="0.7"/>
      `;
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${p.bg1}"/>
        <stop offset="52%" stop-color="${p.bg2}"/>
        <stop offset="100%" stop-color="${p.bg3}"/>
      </linearGradient>
      <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${p.highlight}"/>
        <stop offset="100%" stop-color="${p.accent}"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="42%" r="55%">
        <stop offset="0%" stop-color="${p.highlight}" stop-opacity="0.38"/>
        <stop offset="100%" stop-color="${p.bg3}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="400" height="400" fill="url(#bgGrad)"/>
    <rect width="400" height="400" fill="url(#glow)"/>
    ${motifSvg}
    <rect x="0" y="324" width="400" height="76" fill="rgba(9,9,11,0.52)"/>
    <text x="26" y="356" fill="#ffffff" font-family="Segoe UI, Inter, sans-serif" font-size="20" font-weight="700" letter-spacing="0.4">${p.label}</text>
    <text x="26" y="380" fill="rgba(255,255,255,0.72)" font-family="Segoe UI, Inter, sans-serif" font-size="13" font-weight="500" letter-spacing="1.2">${p.sublabel}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// ----------------------------------------------------------------------------
// Demo Albums (8 Genres, 8 Distinct Vivid Palettes)
// ----------------------------------------------------------------------------

const ALBUM_ARTWORK = {
  jazz: buildAlbumSvgDataUri({
    bg1: '#1d4ed8',
    bg2: '#2563eb',
    bg3: '#0b1533',
    accent: '#38bdf8',
    highlight: '#7dd3fc',
    motif: 'vinyl',
    label: 'MIDNIGHT BLUE NOTE',
    sublabel: '24-BIT / 96KHZ STUDIO MASTER',
  }),
  synthwave: buildAlbumSvgDataUri({
    bg1: '#db2777',
    bg2: '#9333ea',
    bg3: '#1d0b33',
    accent: '#f472b6',
    highlight: '#fde047',
    motif: 'synth',
    label: 'NEON OVERDRIVE 1984',
    sublabel: 'ANALOG TAPE TRANSFER',
  }),
  classical: buildAlbumSvgDataUri({
    bg1: '#d97706',
    bg2: '#b45309',
    bg3: '#211306',
    accent: '#f59e0b',
    highlight: '#fde68a',
    motif: 'arcs',
    label: 'NOCTURNES IN GOLD',
    sublabel: 'DSD TO FLAC 192KHZ',
  }),
  acoustic: buildAlbumSvgDataUri({
    bg1: '#059669',
    bg2: '#10b981',
    bg3: '#062118',
    accent: '#1db954',
    highlight: '#6ee7b7',
    motif: 'rings',
    label: 'CEDAR &amp; RAIN',
    sublabel: 'INTIMATE STUDIO SESSION',
  }),
  ambient: buildAlbumSvgDataUri({
    bg1: '#0891b2',
    bg2: '#0284c7',
    bg3: '#061a29',
    accent: '#22d3ee',
    highlight: '#a5f3fc',
    motif: 'orbit',
    label: 'ORBITAL DRIFT',
    sublabel: 'SPATIAL HI-RES AUDIO',
  }),
  electronic: buildAlbumSvgDataUri({
    bg1: '#7c3aed',
    bg2: '#4f46e5',
    bg3: '#130c2e',
    accent: '#a78bfa',
    highlight: '#c4b5fd',
    motif: 'prism',
    label: 'SUBHARMONIC',
    sublabel: 'CLUB REFERENCE FLAC',
  }),
  rock: buildAlbumSvgDataUri({
    bg1: '#dc2626',
    bg2: '#ea580c',
    bg3: '#260909',
    accent: '#f97316',
    highlight: '#fca5a5',
    motif: 'cone',
    label: 'CRIMSON AMPLIFIER',
    sublabel: 'TUBE STAGE RECORDING',
  }),
  soul: buildAlbumSvgDataUri({
    bg1: '#e11d48',
    bg2: '#fb7185',
    bg3: '#2b0a17',
    accent: '#fb7185',
    highlight: '#fecdd3',
    motif: 'reels',
    label: 'VELVET HORIZON',
    sublabel: 'WARM MASTERING EDITION',
  }),
};

export const DEMO_ARTISTS: LmsArtist[] = [
  { id: 'demo-art-1', name: 'Marcus Vance Quartet', albumCount: 1 },
  { id: 'demo-art-2', name: 'Kurogane & The Pulse', albumCount: 1 },
  { id: 'demo-art-3', name: 'Vienna Chamber Ensemble', albumCount: 1 },
  { id: 'demo-art-4', name: 'Elena Solis', albumCount: 1 },
  { id: 'demo-art-5', name: 'Aether Collective', albumCount: 1 },
  { id: 'demo-art-6', name: 'NODE // 909', albumCount: 1 },
  { id: 'demo-art-7', name: 'The Velvet Static', albumCount: 1 },
  { id: 'demo-art-8', name: 'Soraia Brooks', albumCount: 1 },
];

export const DEMO_GENRES: LmsGenre[] = [
  { id: 'demo-gen-1', name: 'Jazz', albumCount: 1 },
  { id: 'demo-gen-2', name: 'Synthwave', albumCount: 1 },
  { id: 'demo-gen-3', name: 'Classical', albumCount: 1 },
  { id: 'demo-gen-4', name: 'Acoustic', albumCount: 1 },
  { id: 'demo-gen-5', name: 'Ambient', albumCount: 1 },
  { id: 'demo-gen-6', name: 'Electronic', albumCount: 1 },
  { id: 'demo-gen-7', name: 'Rock', albumCount: 1 },
  { id: 'demo-gen-8', name: 'Soul', albumCount: 1 },
];

export const DEMO_ALBUMS: LmsAlbum[] = [
  {
    id: 'demo-alb-1',
    title: 'Midnight Blue Note',
    artist: 'Marcus Vance Quartet',
    artistId: 'demo-art-1',
    year: 2024,
    artworkUrl: ALBUM_ARTWORK.jazz,
    trackCount: 4,
  },
  {
    id: 'demo-alb-2',
    title: 'Neon Overdrive 1984',
    artist: 'Kurogane & The Pulse',
    artistId: 'demo-art-2',
    year: 2023,
    artworkUrl: ALBUM_ARTWORK.synthwave,
    trackCount: 4,
  },
  {
    id: 'demo-alb-3',
    title: 'Nocturnes in Gold',
    artist: 'Vienna Chamber Ensemble',
    artistId: 'demo-art-3',
    year: 2022,
    artworkUrl: ALBUM_ARTWORK.classical,
    trackCount: 4,
  },
  {
    id: 'demo-alb-4',
    title: 'Cedar & Rain',
    artist: 'Elena Solis',
    artistId: 'demo-art-4',
    year: 2024,
    artworkUrl: ALBUM_ARTWORK.acoustic,
    trackCount: 4,
  },
  {
    id: 'demo-alb-5',
    title: 'Orbital Drift',
    artist: 'Aether Collective',
    artistId: 'demo-art-5',
    year: 2025,
    artworkUrl: ALBUM_ARTWORK.ambient,
    trackCount: 4,
  },
  {
    id: 'demo-alb-6',
    title: 'Subharmonic Architecture',
    artist: 'NODE // 909',
    artistId: 'demo-art-6',
    year: 2024,
    artworkUrl: ALBUM_ARTWORK.electronic,
    trackCount: 4,
  },
  {
    id: 'demo-alb-7',
    title: 'Crimson Amplifier',
    artist: 'The Velvet Static',
    artistId: 'demo-art-7',
    year: 2021,
    artworkUrl: ALBUM_ARTWORK.rock,
    trackCount: 4,
  },
  {
    id: 'demo-alb-8',
    title: 'Velvet Horizon',
    artist: 'Soraia Brooks',
    artistId: 'demo-art-8',
    year: 2023,
    artworkUrl: ALBUM_ARTWORK.soul,
    trackCount: 4,
  },
];

// ----------------------------------------------------------------------------
// Demo Tracks (32 Hi-Res Studio Tracks across 8 Albums)
// ----------------------------------------------------------------------------

export const DEMO_TRACKS: LmsTrack[] = [
  // Album 1 — Jazz (24-bit / 96kHz FLAC)
  {
    id: 'demo-trk-101',
    title: 'Blue Velvet Brass',
    artist: 'Marcus Vance Quartet',
    album: 'Midnight Blue Note',
    albumId: 'demo-alb-1',
    artistId: 'demo-art-1',
    genre: 'Jazz',
    year: 2024,
    trackNumber: 1,
    duration: 318,
    artworkUrl: ALBUM_ARTWORK.jazz,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2840 kbps',
  },
  {
    id: 'demo-trk-102',
    title: 'Rain on 52nd Street',
    artist: 'Marcus Vance Quartet',
    album: 'Midnight Blue Note',
    albumId: 'demo-alb-1',
    artistId: 'demo-art-1',
    genre: 'Jazz',
    year: 2024,
    trackNumber: 2,
    duration: 284,
    artworkUrl: ALBUM_ARTWORK.jazz,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2790 kbps',
  },
  {
    id: 'demo-trk-103',
    title: 'Upright Soliloquy',
    artist: 'Marcus Vance Quartet',
    album: 'Midnight Blue Note',
    albumId: 'demo-alb-1',
    artistId: 'demo-art-1',
    genre: 'Jazz',
    year: 2024,
    trackNumber: 3,
    duration: 356,
    artworkUrl: ALBUM_ARTWORK.jazz,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2912 kbps',
  },
  {
    id: 'demo-trk-104',
    title: 'Last Call at Vanguard',
    artist: 'Marcus Vance Quartet',
    album: 'Midnight Blue Note',
    albumId: 'demo-alb-1',
    artistId: 'demo-art-1',
    genre: 'Jazz',
    year: 2024,
    trackNumber: 4,
    duration: 262,
    artworkUrl: ALBUM_ARTWORK.jazz,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2710 kbps',
  },

  // Album 2 — Synthwave (24-bit / 48kHz FLAC)
  {
    id: 'demo-trk-201',
    title: 'Chrome Expressway',
    artist: 'Kurogane & The Pulse',
    album: 'Neon Overdrive 1984',
    albumId: 'demo-alb-2',
    artistId: 'demo-art-2',
    genre: 'Synthwave',
    year: 2023,
    trackNumber: 1,
    duration: 246,
    artworkUrl: ALBUM_ARTWORK.synthwave,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 48000,
    bitrate: '1760 kbps',
  },
  {
    id: 'demo-trk-202',
    title: 'Tokyo Laser Grid',
    artist: 'Kurogane & The Pulse',
    album: 'Neon Overdrive 1984',
    albumId: 'demo-alb-2',
    artistId: 'demo-art-2',
    genre: 'Synthwave',
    year: 2023,
    trackNumber: 2,
    duration: 231,
    artworkUrl: ALBUM_ARTWORK.synthwave,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 48000,
    bitrate: '1824 kbps',
  },
  {
    id: 'demo-trk-203',
    title: 'VHS Twilight',
    artist: 'Kurogane & The Pulse',
    album: 'Neon Overdrive 1984',
    albumId: 'demo-alb-2',
    artistId: 'demo-art-2',
    genre: 'Synthwave',
    year: 2023,
    trackNumber: 3,
    duration: 274,
    artworkUrl: ALBUM_ARTWORK.synthwave,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 48000,
    bitrate: '1795 kbps',
  },
  {
    id: 'demo-trk-204',
    title: 'Outrun the Dawn',
    artist: 'Kurogane & The Pulse',
    album: 'Neon Overdrive 1984',
    albumId: 'demo-alb-2',
    artistId: 'demo-art-2',
    genre: 'Synthwave',
    year: 2023,
    trackNumber: 4,
    duration: 298,
    artworkUrl: ALBUM_ARTWORK.synthwave,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 48000,
    bitrate: '1842 kbps',
  },

  // Album 3 — Classical (24-bit / 192kHz FLAC)
  {
    id: 'demo-trk-301',
    title: 'Nocturne No. 1 in D Minor',
    artist: 'Vienna Chamber Ensemble',
    album: 'Nocturnes in Gold',
    albumId: 'demo-alb-3',
    artistId: 'demo-art-3',
    genre: 'Classical',
    year: 2022,
    trackNumber: 1,
    duration: 382,
    artworkUrl: ALBUM_ARTWORK.classical,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 192000,
    bitrate: '4608 kbps',
  },
  {
    id: 'demo-trk-302',
    title: 'Adagio for Cello & Harp',
    artist: 'Vienna Chamber Ensemble',
    album: 'Nocturnes in Gold',
    albumId: 'demo-alb-3',
    artistId: 'demo-art-3',
    genre: 'Classical',
    year: 2022,
    trackNumber: 2,
    duration: 412,
    artworkUrl: ALBUM_ARTWORK.classical,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 192000,
    bitrate: '4490 kbps',
  },
  {
    id: 'demo-trk-303',
    title: 'Autumnal Prelude',
    artist: 'Vienna Chamber Ensemble',
    album: 'Nocturnes in Gold',
    albumId: 'demo-alb-3',
    artistId: 'demo-art-3',
    genre: 'Classical',
    year: 2022,
    trackNumber: 3,
    duration: 314,
    artworkUrl: ALBUM_ARTWORK.classical,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 192000,
    bitrate: '4520 kbps',
  },
  {
    id: 'demo-trk-304',
    title: 'Finale: Golden Hall',
    artist: 'Vienna Chamber Ensemble',
    album: 'Nocturnes in Gold',
    albumId: 'demo-alb-3',
    artistId: 'demo-art-3',
    genre: 'Classical',
    year: 2022,
    trackNumber: 4,
    duration: 348,
    artworkUrl: ALBUM_ARTWORK.classical,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 192000,
    bitrate: '4780 kbps',
  },

  // Album 4 — Acoustic (24-bit / 96kHz FLAC)
  {
    id: 'demo-trk-401',
    title: 'Cedar Porch Morning',
    artist: 'Elena Solis',
    album: 'Cedar & Rain',
    albumId: 'demo-alb-4',
    artistId: 'demo-art-4',
    genre: 'Acoustic',
    year: 2024,
    trackNumber: 1,
    duration: 228,
    artworkUrl: ALBUM_ARTWORK.acoustic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2640 kbps',
  },
  {
    id: 'demo-trk-402',
    title: 'Paper Lanterns',
    artist: 'Elena Solis',
    album: 'Cedar & Rain',
    albumId: 'demo-alb-4',
    artistId: 'demo-art-4',
    genre: 'Acoustic',
    year: 2024,
    trackNumber: 2,
    duration: 254,
    artworkUrl: ALBUM_ARTWORK.acoustic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2685 kbps',
  },
  {
    id: 'demo-trk-403',
    title: 'Glass River',
    artist: 'Elena Solis',
    album: 'Cedar & Rain',
    albumId: 'demo-alb-4',
    artistId: 'demo-art-4',
    genre: 'Acoustic',
    year: 2024,
    trackNumber: 3,
    duration: 215,
    artworkUrl: ALBUM_ARTWORK.acoustic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2590 kbps',
  },
  {
    id: 'demo-trk-404',
    title: 'Evergreen Lullaby',
    artist: 'Elena Solis',
    album: 'Cedar & Rain',
    albumId: 'demo-alb-4',
    artistId: 'demo-art-4',
    genre: 'Acoustic',
    year: 2024,
    trackNumber: 4,
    duration: 279,
    artworkUrl: ALBUM_ARTWORK.acoustic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2715 kbps',
  },

  // Album 5 — Ambient (24-bit / 96kHz FLAC)
  {
    id: 'demo-trk-501',
    title: 'Lagrange Point IV',
    artist: 'Aether Collective',
    album: 'Orbital Drift',
    albumId: 'demo-alb-5',
    artistId: 'demo-art-5',
    genre: 'Ambient',
    year: 2025,
    trackNumber: 1,
    duration: 396,
    artworkUrl: ALBUM_ARTWORK.ambient,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2520 kbps',
  },
  {
    id: 'demo-trk-502',
    title: 'Solar Wind Harmonics',
    artist: 'Aether Collective',
    album: 'Orbital Drift',
    albumId: 'demo-alb-5',
    artistId: 'demo-art-5',
    genre: 'Ambient',
    year: 2025,
    trackNumber: 2,
    duration: 364,
    artworkUrl: ALBUM_ARTWORK.ambient,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2480 kbps',
  },
  {
    id: 'demo-trk-503',
    title: 'Deep Telemetry',
    artist: 'Aether Collective',
    album: 'Orbital Drift',
    albumId: 'demo-alb-5',
    artistId: 'demo-art-5',
    genre: 'Ambient',
    year: 2025,
    trackNumber: 3,
    duration: 332,
    artworkUrl: ALBUM_ARTWORK.ambient,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2560 kbps',
  },
  {
    id: 'demo-trk-504',
    title: 'Quiet Re-Entry',
    artist: 'Aether Collective',
    album: 'Orbital Drift',
    albumId: 'demo-alb-5',
    artistId: 'demo-art-5',
    genre: 'Ambient',
    year: 2025,
    trackNumber: 4,
    duration: 405,
    artworkUrl: ALBUM_ARTWORK.ambient,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2610 kbps',
  },

  // Album 6 — Electronic (24-bit / 96kHz FLAC)
  {
    id: 'demo-trk-601',
    title: 'Modular Pulse 01',
    artist: 'NODE // 909',
    album: 'Subharmonic Architecture',
    albumId: 'demo-alb-6',
    artistId: 'demo-art-6',
    genre: 'Electronic',
    year: 2024,
    trackNumber: 1,
    duration: 292,
    artworkUrl: ALBUM_ARTWORK.electronic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2960 kbps',
  },
  {
    id: 'demo-trk-602',
    title: 'Phase Lock Loop',
    artist: 'NODE // 909',
    album: 'Subharmonic Architecture',
    albumId: 'demo-alb-6',
    artistId: 'demo-art-6',
    genre: 'Electronic',
    year: 2024,
    trackNumber: 2,
    duration: 268,
    artworkUrl: ALBUM_ARTWORK.electronic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '3010 kbps',
  },
  {
    id: 'demo-trk-603',
    title: 'Glass Resonance',
    artist: 'NODE // 909',
    album: 'Subharmonic Architecture',
    albumId: 'demo-alb-6',
    artistId: 'demo-art-6',
    genre: 'Electronic',
    year: 2024,
    trackNumber: 3,
    duration: 315,
    artworkUrl: ALBUM_ARTWORK.electronic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2890 kbps',
  },
  {
    id: 'demo-trk-604',
    title: 'Zero Crossing',
    artist: 'NODE // 909',
    album: 'Subharmonic Architecture',
    albumId: 'demo-alb-6',
    artistId: 'demo-art-6',
    genre: 'Electronic',
    year: 2024,
    trackNumber: 4,
    duration: 281,
    artworkUrl: ALBUM_ARTWORK.electronic,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2945 kbps',
  },

  // Album 7 — Rock (24-bit / 88.2kHz FLAC)
  {
    id: 'demo-trk-701',
    title: 'High Voltage Overdrive',
    artist: 'The Velvet Static',
    album: 'Crimson Amplifier',
    albumId: 'demo-alb-7',
    artistId: 'demo-art-7',
    genre: 'Rock',
    year: 2021,
    trackNumber: 1,
    duration: 238,
    artworkUrl: ALBUM_ARTWORK.rock,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 88200,
    bitrate: '2720 kbps',
  },
  {
    id: 'demo-trk-702',
    title: 'Redline Feedback',
    artist: 'The Velvet Static',
    album: 'Crimson Amplifier',
    albumId: 'demo-alb-7',
    artistId: 'demo-art-7',
    genre: 'Rock',
    year: 2021,
    trackNumber: 2,
    duration: 214,
    artworkUrl: ALBUM_ARTWORK.rock,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 88200,
    bitrate: '2690 kbps',
  },
  {
    id: 'demo-trk-703',
    title: 'Desert Highway Riff',
    artist: 'The Velvet Static',
    album: 'Crimson Amplifier',
    albumId: 'demo-alb-7',
    artistId: 'demo-art-7',
    genre: 'Rock',
    year: 2021,
    trackNumber: 3,
    duration: 267,
    artworkUrl: ALBUM_ARTWORK.rock,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 88200,
    bitrate: '2755 kbps',
  },
  {
    id: 'demo-trk-704',
    title: 'Encore at Sunset',
    artist: 'The Velvet Static',
    album: 'Crimson Amplifier',
    albumId: 'demo-alb-7',
    artistId: 'demo-art-7',
    genre: 'Rock',
    year: 2021,
    trackNumber: 4,
    duration: 304,
    artworkUrl: ALBUM_ARTWORK.rock,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 88200,
    bitrate: '2810 kbps',
  },

  // Album 8 — Soul (24-bit / 96kHz FLAC)
  {
    id: 'demo-trk-801',
    title: 'Golden Hour Groove',
    artist: 'Soraia Brooks',
    album: 'Velvet Horizon',
    albumId: 'demo-alb-8',
    artistId: 'demo-art-8',
    genre: 'Soul',
    year: 2023,
    trackNumber: 1,
    duration: 252,
    artworkUrl: ALBUM_ARTWORK.soul,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2815 kbps',
  },
  {
    id: 'demo-trk-802',
    title: 'Warm Rhodes & Honey',
    artist: 'Soraia Brooks',
    album: 'Velvet Horizon',
    albumId: 'demo-alb-8',
    artistId: 'demo-art-8',
    genre: 'Soul',
    year: 2023,
    trackNumber: 2,
    duration: 269,
    artworkUrl: ALBUM_ARTWORK.soul,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2860 kbps',
  },
  {
    id: 'demo-trk-803',
    title: 'Silk & Vinyl',
    artist: 'Soraia Brooks',
    album: 'Velvet Horizon',
    albumId: 'demo-alb-8',
    artistId: 'demo-art-8',
    genre: 'Soul',
    year: 2023,
    trackNumber: 3,
    duration: 241,
    artworkUrl: ALBUM_ARTWORK.soul,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2775 kbps',
  },
  {
    id: 'demo-trk-804',
    title: 'Stay Until Sunrise',
    artist: 'Soraia Brooks',
    album: 'Velvet Horizon',
    albumId: 'demo-alb-8',
    artistId: 'demo-art-8',
    genre: 'Soul',
    year: 2023,
    trackNumber: 4,
    duration: 295,
    artworkUrl: ALBUM_ARTWORK.soul,
    type: 'flac',
    sampleSize: 24,
    sampleRate: 96000,
    bitrate: '2890 kbps',
  },
];

// ----------------------------------------------------------------------------
// Demo Playlists & Favorites
// ----------------------------------------------------------------------------

export interface DemoPlaylistRecord extends LmsPlaylist {
  trackIds: string[];
}

export const INITIAL_DEMO_PLAYLISTS: DemoPlaylistRecord[] = [
  {
    id: 'demo-pl-1',
    name: 'Audiophile Reference Showcase',
    trackCount: 6,
    trackIds: [
      'demo-trk-101',
      'demo-trk-301',
      'demo-trk-401',
      'demo-trk-801',
      'demo-trk-201',
      'demo-trk-601',
    ],
  },
  {
    id: 'demo-pl-2',
    name: 'Late Night Vinyl & Analog',
    trackCount: 5,
    trackIds: [
      'demo-trk-102',
      'demo-trk-802',
      'demo-trk-402',
      'demo-trk-501',
      'demo-trk-104',
    ],
  },
  {
    id: 'demo-pl-3',
    name: 'High Energy Studio Check',
    trackCount: 5,
    trackIds: [
      'demo-trk-202',
      'demo-trk-602',
      'demo-trk-701',
      'demo-trk-703',
      'demo-trk-204',
    ],
  },
];

export const DEMO_FAVORITES: LmsFavorite[] = [
  {
    id: 'demo-fav-1',
    name: 'Midnight Blue Note — Reference Mix',
    type: 'playlist',
    image: ALBUM_ARTWORK.jazz,
    hasItems: false,
    isAudio: true,
    url: 'demo://album/demo-alb-1',
  },
  {
    id: 'demo-fav-2',
    name: 'Neon Overdrive — Synthwave Radio',
    type: 'audio',
    image: ALBUM_ARTWORK.synthwave,
    hasItems: false,
    isAudio: true,
    url: 'demo://album/demo-alb-2',
  },
  {
    id: 'demo-fav-3',
    name: 'Radio Paradise — FLAC Studio Stream',
    type: 'audio',
    image: ALBUM_ARTWORK.ambient,
    hasItems: false,
    isAudio: true,
    url: 'demo://album/demo-alb-5',
  },
  {
    id: 'demo-fav-4',
    name: 'Vienna Chamber — 24/192 Master',
    type: 'audio',
    image: ALBUM_ARTWORK.classical,
    hasItems: false,
    isAudio: true,
    url: 'demo://album/demo-alb-3',
  },
  {
    id: 'demo-fav-5',
    name: 'Velvet Horizon — Late Night Soul',
    type: 'audio',
    image: ALBUM_ARTWORK.soul,
    hasItems: false,
    isAudio: true,
    url: 'demo://album/demo-alb-8',
  },
];

export const DEMO_FAVORITE_ALBUM_MAP: Record<string, string> = {
  'demo-fav-1': 'demo-alb-1',
  'demo-fav-2': 'demo-alb-2',
  'demo-fav-3': 'demo-alb-5',
  'demo-fav-4': 'demo-alb-3',
  'demo-fav-5': 'demo-alb-8',
};

// ----------------------------------------------------------------------------
// Demo Players, Statuses, Connection, Squeezelite & AVR States
// ----------------------------------------------------------------------------

export const INITIAL_DEMO_PLAYERS: LmsPlayer[] = [
  {
    id: 'aa:bb:cc:11:22:01',
    name: 'Squeezelite-JR (This PC)',
    model: 'squeezelite',
    modelName: 'Squeezelite-Win',
    ip: '127.0.0.1',
    connected: true,
    power: true,
    isPlaying: true,
    mode: 'play',
    volume: 74,
    muted: false,
    syncMaster: null,
    syncSlaves: [],
    isLocal: true,
    canPowerOff: true,
  },
  {
    id: 'aa:bb:cc:11:22:02',
    name: 'Living Room — Denon AVR',
    model: 'squeezelite',
    modelName: 'piCorePlayer Endpoint',
    ip: '192.168.1.42',
    connected: true,
    power: true,
    isPlaying: false,
    mode: 'pause',
    volume: 62,
    muted: false,
    syncMaster: null,
    syncSlaves: [],
    isLocal: false,
    canPowerOff: true,
  },
  {
    id: 'aa:bb:cc:11:22:03',
    name: 'Studio Monitors',
    model: 'squeezeplay',
    modelName: 'Squeezebox Touch',
    ip: '192.168.1.58',
    connected: true,
    power: true,
    isPlaying: false,
    mode: 'stop',
    volume: 55,
    muted: false,
    syncMaster: null,
    syncSlaves: [],
    isLocal: false,
    canPowerOff: true,
  },
];

function buildQueueWithIndexes(tracks: LmsTrack[]): LmsTrack[] {
  return tracks.map((t, index) => ({ ...t, playlistIndex: index }));
}

export function createInitialDemoPlayerStatuses(): Record<string, LmsPlayerStatus> {
  const now = Date.now();
  const localQueue = buildQueueWithIndexes([
    DEMO_TRACKS[0],
    DEMO_TRACKS[4],
    DEMO_TRACKS[8],
    DEMO_TRACKS[12],
    DEMO_TRACKS[16],
    DEMO_TRACKS[20],
    DEMO_TRACKS[24],
    DEMO_TRACKS[28],
  ]);
  const livingRoomQueue = buildQueueWithIndexes(
    DEMO_TRACKS.filter((t) => t.albumId === 'demo-alb-8'),
  );
  const studioQueue = buildQueueWithIndexes(
    DEMO_TRACKS.filter((t) => t.albumId === 'demo-alb-3'),
  );

  return {
    'aa:bb:cc:11:22:01': {
      playerId: 'aa:bb:cc:11:22:01',
      playerName: 'Squeezelite-JR (This PC)',
      power: true,
      mode: 'play',
      time: 42,
      duration: localQueue[0].duration,
      volume: 74,
      muted: false,
      shuffle: 0,
      repeat: 2,
      playlistTracks: localQueue.length,
      playlistCurIndex: 0,
      currentTrack: localQueue[0],
      queue: localQueue,
      syncedWith: [],
      rate: 1,
      updatedAt: now,
    },
    'aa:bb:cc:11:22:02': {
      playerId: 'aa:bb:cc:11:22:02',
      playerName: 'Living Room — Denon AVR',
      power: true,
      mode: 'pause',
      time: 86,
      duration: livingRoomQueue[0].duration,
      volume: 62,
      muted: false,
      shuffle: 0,
      repeat: 0,
      playlistTracks: livingRoomQueue.length,
      playlistCurIndex: 0,
      currentTrack: livingRoomQueue[0],
      queue: livingRoomQueue,
      syncedWith: [],
      rate: 1,
      updatedAt: now,
    },
    'aa:bb:cc:11:22:03': {
      playerId: 'aa:bb:cc:11:22:03',
      playerName: 'Studio Monitors',
      power: true,
      mode: 'stop',
      time: 0,
      duration: studioQueue[0].duration,
      volume: 55,
      muted: false,
      shuffle: 0,
      repeat: 0,
      playlistTracks: studioQueue.length,
      playlistCurIndex: 0,
      currentTrack: studioQueue[0],
      queue: studioQueue,
      syncedWith: [],
      rate: 1,
      updatedAt: now,
    },
  };
}

export function createInitialDemoConnection(): LmsConnectionState {
  const totalDuration = DEMO_TRACKS.reduce((acc, t) => acc + t.duration, 0);
  return {
    status: 'connected',
    host: '192.168.1.10',
    httpPort: 9000,
    cliPort: 9090,
    useHttps: false,
    serverName: 'Lyrion Studio Server (Demo)',
    serverVersion: '9.0.2',
    serverUuid: 'demo-lms-studio-9000',
    telnetConnected: true,
    error: null,
    lastUpdated: Date.now(),
    libraryStats: {
      totalTracks: DEMO_TRACKS.length,
      totalAlbums: DEMO_ALBUMS.length,
      totalArtists: DEMO_ARTISTS.length,
      totalGenres: DEMO_GENRES.length,
      totalDuration,
      scanning: false,
    },
  };
}

export function createInitialDemoAvrState(): AvrState {
  return {
    connected: true,
    host: '192.168.1.40',
    port: 23,
    brand: 'denon',
    power: 'ON',
    mainZonePower: 'ON',
    volume: 47.5, // Denon scale 0..98 -> -32.5 dB
    volumeDb: -32.5,
    maxVolume: 75,
    muted: false,
    inputSource: 'MPLAY',
    soundMode: 'PURE DIRECT',
    zone2Power: 'STANDBY',
    zone2Volume: 38,
    zone2VolumeDb: -42,
    zone2Muted: false,
    zone2InputSource: 'NET',
    lastError: null,
    lastUpdated: Date.now(),
  };
}

export function createInitialDemoSqueezeliteStatus(): SqueezeliteStatus {
  return {
    state: 'running',
    pid: 14820,
    binaryPath: 'bin\\squeezelite-win.exe',
    binaryExists: true,
    commandLine: [
      'squeezelite-win.exe',
      '-n',
      'Squeezelite-JR',
      '-m',
      'aa:bb:cc:11:22:01',
      '-b',
      '2048:3445',
      '-C',
      '5',
    ],
    startedAt: Date.now() - 1800_000,
    restartCount: 0,
    lastError: null,
    logs: [
      '[demo] Squeezelite-Win v2.0.0 ready (WASAPI Shared 24-bit/96kHz)',
      '[demo] Connected to Lyrion Studio Server (192.168.1.10:3483)',
    ],
  };
}
