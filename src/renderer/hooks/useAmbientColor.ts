import { useEffect, useState } from 'react';

export type RgbTuple = [number, number, number];

const DEFAULT_EMERALD: RgbTuple = [29, 185, 84];

const CURATED_FALLBACK_PALETTE: readonly RgbTuple[] = [
  [29, 185, 84], // Spotify Emerald
  [56, 132, 246], // Sapphire Blue
  [232, 72, 154], // Neon Magenta
  [245, 158, 11], // Warm Amber
  [14, 184, 212], // Aurora Cyan
  [139, 92, 246], // Electric Violet
  [239, 68, 68], // Studio Crimson
  [251, 113, 133], // Velvet Coral
];

const colorCache = new Map<string, RgbTuple>();
const MAX_CACHE_ENTRIES = 120;

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function getFallbackColor(seed?: string): RgbTuple {
  if (!seed) return DEFAULT_EMERALD;
  const idx = hashString(seed) % CURATED_FALLBACK_PALETTE.length;
  return CURATED_FALLBACK_PALETTE[idx];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;

  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }

  return [h / 6, s, l];
}

function hueToRgb(p: number, q: number, tInput: number): number {
  let t = tInput;
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): RgbTuple {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  return [
    Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
    Math.round(hueToRgb(p, q, h) * 255),
    Math.round(hueToRgb(p, q, h - 1 / 3) * 255),
  ];
}

function clampForAmbientGlow(rgb: RgbTuple): RgbTuple {
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  if (s < 0.08) {
    return DEFAULT_EMERALD;
  }
  const lushS = Math.min(0.9, Math.max(0.5, s));
  const lushL = Math.min(0.58, Math.max(0.42, l));
  return hslToRgb(h, lushS, lushL);
}

function sampleDominantColorFromImage(img: HTMLImageElement): RgbTuple | null {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  // 12 hue buckets (30 degrees each) prevent opposite album colors from cancelling to muddy gray
  const bucketCount = 12;
  const buckets = Array.from({ length: bucketCount }, () => ({
    r: 0,
    g: 0,
    b: 0,
    weight: 0,
  }));

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const [h, s, l] = rgbToHsl(r, g, b);

    // Ignore deep blacks, near-whites, and washed-out grays
    if (l < 0.08 || l > 0.92 || s < 0.12) continue;

    const lumScore = Math.max(0.1, 1 - Math.abs(l - 0.5) * 1.5);
    const weight = (s * s + 0.08) * lumScore;
    const bucketIndex = Math.min(bucketCount - 1, Math.floor(h * bucketCount));
    const bucket = buckets[bucketIndex];

    bucket.r += r * weight;
    bucket.g += g * weight;
    bucket.b += b * weight;
    bucket.weight += weight;
  }

  let best = buckets[0];
  for (let i = 1; i < buckets.length; i += 1) {
    if (buckets[i].weight > best.weight) {
      best = buckets[i];
    }
  }

  if (best.weight <= 0) {
    return null;
  }

  return clampForAmbientGlow([
    Math.round(best.r / best.weight),
    Math.round(best.g / best.weight),
    Math.round(best.b / best.weight),
  ]);
}

function loadImage(src: string, crossOrigin: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load artwork'));
    img.src = src;
  });
}

function applyAmbientCssVariables(rgb: RgbTuple): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--ambient-r', String(rgb[0]));
  root.style.setProperty('--ambient-g', String(rgb[1]));
  root.style.setProperty('--ambient-b', String(rgb[2]));
}

function cacheColor(key: string, rgb: RgbTuple): void {
  if (colorCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = colorCache.keys().next().value;
    if (oldestKey) {
      colorCache.delete(oldestKey);
    }
  }
  colorCache.set(key, rgb);
}

export function useAmbientColor(
  artworkUrl?: string,
  fallbackSeed?: string,
): { rgb: RgbTuple } {
  const [rgb, setRgb] = useState<RgbTuple>(() => {
    if (artworkUrl && colorCache.has(artworkUrl)) {
      return colorCache.get(artworkUrl)!;
    }
    return getFallbackColor(fallbackSeed);
  });

  useEffect(() => {
    applyAmbientCssVariables(rgb);
  }, [rgb]);

  useEffect(() => {
    let cancelled = false;
    const fallback = getFallbackColor(fallbackSeed);

    if (!artworkUrl) {
      setRgb(fallback);
      return;
    }

    const cached = colorCache.get(artworkUrl);
    if (cached) {
      setRgb(cached);
      return;
    }

    async function extract(): Promise<void> {
      try {
        let sampleSrc = artworkUrl as string;
        const isHttp = /^https?:\/\//i.test(sampleSrc);

        // Fetch via Electron main process first for CORS-free pixel sampling
        if (isHttp && window.squeezeliteJr?.lms.fetchArtworkDataUrl) {
          try {
            const dataUrl = await window.squeezeliteJr.lms.fetchArtworkDataUrl(sampleSrc);
            if (cancelled) return;
            if (dataUrl) {
              sampleSrc = dataUrl;
            }
          } catch {
            // Fall through to anonymous cross-origin image load
          }
        }

        const isData = sampleSrc.startsWith('data:');
        const img = await loadImage(sampleSrc, !isData);
        if (cancelled) return;

        const extracted = sampleDominantColorFromImage(img);
        if (cancelled) return;

        const finalRgb = extracted ?? fallback;
        cacheColor(artworkUrl as string, finalRgb);
        setRgb(finalRgb);
      } catch {
        if (!cancelled) {
          setRgb(fallback);
        }
      }
    }

    void extract();

    return () => {
      cancelled = true;
    };
  }, [artworkUrl, fallbackSeed]);

  return { rgb };
}
