import {
  BuildSchema,
  type Build,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';
import type { GameData, Platform, SavedBuildSummary } from '@poe2/planner';
import { createBrowserCalcEngine } from './calcWorker';

const BUILDS_INDEX_KEY = 'poe2-planner:builds-index';
const buildStorageKey = (id: string): string => `poe2-planner:build:${id}`;

const treePackCache = new Map<string, PassiveTreePack>();
const treePackInFlight = new Map<string, Promise<PassiveTreePack>>();
const skillsPackCache = new Map<string, SkillsPack>();
const skillsPackInFlight = new Map<string, Promise<SkillsPack>>();
const itemsPackCache = new Map<string, ItemsPack>();
const itemsPackInFlight = new Map<string, Promise<ItemsPack>>();
const gameDataCache = new Map<string, GameData>();
const gameDataInFlight = new Map<string, Promise<GameData>>();

function fetchCachedPack<T>(
  version: string,
  url: string,
  label: string,
  cache: Map<string, T>,
  inFlight: Map<string, Promise<T>>,
): Promise<T> {
  const cached = cache.get(version);
  if (cached) {
    return Promise.resolve(cached);
  }

  const existingPromise = inFlight.get(version);
  if (existingPromise) {
    return existingPromise;
  }

  const request = (async () => {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(
          `Failed to load ${label} "${version}": ${response.status} ${response.statusText}`,
        );
      }
      // Per §7 of the handoff doc, do NOT run Zod validation on large packs at runtime;
      // trust the build-time validated pack.
      const pack = (await response.json()) as T;
      cache.set(version, pack);
      return pack;
    } finally {
      inFlight.delete(version);
    }
  })();

  inFlight.set(version, request);
  return request;
}

let memoryClipboardFallback = '';

function readBuildsIndex(): SavedBuildSummary[] {
  try {
    const raw = localStorage.getItem(BUILDS_INDEX_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is SavedBuildSummary =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as SavedBuildSummary).id === 'string' &&
        typeof (item as SavedBuildSummary).name === 'string' &&
        typeof (item as SavedBuildSummary).classId === 'number' &&
        typeof (item as SavedBuildSummary).ascendancyId === 'string' &&
        typeof (item as SavedBuildSummary).level === 'number' &&
        typeof (item as SavedBuildSummary).updatedAt === 'string',
    );
  } catch {
    return [];
  }
}

function writeBuildsIndex(entries: SavedBuildSummary[]): void {
  localStorage.setItem(BUILDS_INDEX_KEY, JSON.stringify(entries));
}

const PACK_BASE_URL = (() => {
  const base =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as unknown as { env?: { BASE_URL?: string } }).env
      ?.BASE_URL === 'string'
      ? (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL
      : '/';
  return base.endsWith('/') ? base : `${base}/`;
})();

const ART_CDN_BASE = (() => {
  const cdn =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as unknown as { env?: { VITE_ART_CDN_BASE?: string } }).env
      ?.VITE_ART_CDN_BASE === 'string'
      ? (import.meta as unknown as { env: { VITE_ART_CDN_BASE: string } }).env
          .VITE_ART_CDN_BASE.trim()
      : '';
  return cdn ? `${cdn.replace(/\/+$/, '')}/` : '';
})();

function packAssetUrl(version: string, filename: string): string {
  return `${PACK_BASE_URL}packs/${version}/${filename}`;
}

export function extractBuildCodeFromHash(hash: string): string | null {
  const cleaned = hash.replace(/^#/, '').trim();
  if (!cleaned) return null;
  for (const part of cleaned.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === 'build' && v.length > 0) {
      return decodeURIComponent(v);
    }
  }
  return null;
}

export function buildShareableWebUrl(
  origin: string,
  pathname: string,
  shareCode: string,
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${cleanOrigin}${cleanPath}#build=${encodeURIComponent(shareCode.trim())}`;
}

export const browserGameRepository = {
  loadPack(version: string): Promise<GameData> {
    const cached = gameDataCache.get(version);
    if (cached) {
      return Promise.resolve(cached);
    }

    const existingPromise = gameDataInFlight.get(version);
    if (existingPromise) {
      return existingPromise;
    }

    const request = (async () => {
      try {
        const [tree, skills, items] = await Promise.all([
          browserGameRepository.loadTreePack(version),
          browserGameRepository.loadSkillsPack(version).catch(() => null),
          browserGameRepository.loadItemsPack(version).catch(() => null),
        ]);
        const data: GameData = { version, tree, skills, items };
        gameDataCache.set(version, data);
        return data;
      } finally {
        gameDataInFlight.delete(version);
      }
    })();

    gameDataInFlight.set(version, request);
    return request;
  },

  loadTreePack(treeVersion: string): Promise<PassiveTreePack> {
    return fetchCachedPack(
      treeVersion,
      packAssetUrl(treeVersion, 'tree.json'),
      'passive tree pack',
      treePackCache,
      treePackInFlight,
    );
  },

  loadSkillsPack(version: string): Promise<SkillsPack> {
    return fetchCachedPack(
      version,
      packAssetUrl(version, 'skills.json'),
      'skills pack',
      skillsPackCache,
      skillsPackInFlight,
    );
  },

  loadItemsPack(version: string): Promise<ItemsPack> {
    return fetchCachedPack(
      version,
      packAssetUrl(version, 'items.json'),
      'items pack',
      itemsPackCache,
      itemsPackInFlight,
    );
  },
};

const SHARE_LINK_TIMEOUT_MS = 10_000;

/**
 * Resolves supported PoB 2 share URLs (e.g., `pobb.in`, `pastebin.com`) into
 * raw code download endpoints while rejecting unsafe protocols.
 */
export function resolveShareLinkRawUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid share URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported share URL protocol "${parsed.protocol}". Expected http(s).`);
  }

  const host = parsed.hostname.toLowerCase();
  const cleanPath = parsed.pathname.replace(/\/+$/, '');

  if (host === 'pobb.in' || host === 'www.pobb.in') {
    if (!cleanPath || cleanPath === '/') {
      throw new Error('Incomplete pobb.in link (missing build ID).');
    }
    const base = `https://pobb.in${cleanPath.startsWith('/pob/') ? cleanPath.slice(4) : cleanPath}`;
    return base.endsWith('/raw') ? base : `${base}/raw`;
  }

  if (host === 'pastebin.com' || host === 'www.pastebin.com') {
    if (!cleanPath || cleanPath === '/') {
      throw new Error('Incomplete pastebin.com link (missing paste ID).');
    }
    if (cleanPath.startsWith('/raw/')) {
      return `https://pastebin.com${cleanPath}`;
    }
    return `https://pastebin.com/raw${cleanPath}`;
  }

  return parsed.toString();
}

export const browserDevPlatform = {
  repo: browserGameRepository,

  builds: {
    async list(): Promise<SavedBuildSummary[]> {
      const entries = readBuildsIndex();
      return entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async load(id: string): Promise<Build | null> {
      const raw = localStorage.getItem(buildStorageKey(id));
      if (!raw) {
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      return BuildSchema.parse(parsed);
    },

    async save(id: string, build: Build): Promise<SavedBuildSummary> {
      const validated = BuildSchema.parse(build);
      localStorage.setItem(buildStorageKey(id), JSON.stringify(validated));

      const activeSpec = validated.specs[validated.activeSpec] ?? validated.specs[0];
      const summary: SavedBuildSummary = {
        id,
        name: validated.name,
        classId: activeSpec?.classId ?? 0,
        ascendancyId: activeSpec?.ascendancyId ?? '',
        level: validated.level,
        updatedAt: new Date().toISOString(),
      };

      const existing = readBuildsIndex().filter((entry) => entry.id !== id);
      const updated = [summary, ...existing].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
      writeBuildsIndex(updated);

      return summary;
    },

    async remove(id: string): Promise<void> {
      localStorage.removeItem(buildStorageKey(id));
      const remaining = readBuildsIndex().filter((entry) => entry.id !== id);
      writeBuildsIndex(remaining);
    },
  },

  clipboard: {
    async readText(): Promise<string> {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        try {
          return await navigator.clipboard.readText();
        } catch {
          return memoryClipboardFallback;
        }
      }
      return memoryClipboardFallback;
    },

    async writeText(text: string): Promise<void> {
      memoryClipboardFallback = text;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return;
        } catch {
          // Fall through to legacy textarea copy fallback
        }
      }

      if (typeof document !== 'undefined') {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        document.body.appendChild(textarea);
        try {
          textarea.select();
          document.execCommand('copy');
        } finally {
          document.body.removeChild(textarea);
        }
      }
    },
  },

  calc: createBrowserCalcEngine(),

  getAssetUrl(relativePath: string): string {
    const clean = relativePath.replace(/^\/+/, '');
    if (ART_CDN_BASE && /^packs\/[^/]+\/art\//.test(clean)) {
      return `${ART_CDN_BASE}${clean}`;
    }
    return `${PACK_BASE_URL}${clean}`;
  },

  openExternal(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
  },

  getShareableWebUrl(shareCode: string): string {
    if (typeof window === 'undefined') {
      return `#build=${encodeURIComponent(shareCode.trim())}`;
    }
    return buildShareableWebUrl(
      window.location.origin,
      window.location.pathname,
      shareCode,
    );
  },

  async fetchShareLink(url: string): Promise<string> {
    const rawUrl = resolveShareLinkRawUrl(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SHARE_LINK_TIMEOUT_MS);

    try {
      const response = await fetch(rawUrl, {
        signal: controller.signal,
        headers: { Accept: 'text/plain, application/xml, */*' },
      });
      if (!response.ok) {
        throw new Error(
          `Share link returned HTTP ${response.status} (${response.statusText || 'request failed'})`,
        );
      }
      const text = (await response.text()).trim();
      if (!text) {
        throw new Error('Share link returned an empty response.');
      }
      return text;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Timed out fetching build share link.');
      }
      if (err instanceof Error) {
        throw new Error(
          err.message.includes('Failed to fetch')
            ? `Unable to fetch ${rawUrl} (network or CORS blocked in browser; paste the raw code instead).`
            : err.message,
        );
      }
      throw new Error('Failed to fetch share link.');
    } finally {
      clearTimeout(timer);
    }
  },
} satisfies Platform;
