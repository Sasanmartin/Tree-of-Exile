export interface TreeArtSpriteRect {
  sheet: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TreeArtSheetMeta {
  file: string;
  width: number;
  height: number;
  tier: 'core' | 'icons' | 'masteries';
}

export interface TreeArtSplashMeta {
  file: string;
  width: number;
  height: number;
}

export interface TreeArtManifest {
  version: string;
  pob2Commit: string;
  generatedAt: string;
  sheets: Record<string, TreeArtSheetMeta>;
  splashes: Record<string, TreeArtSplashMeta>;
  sprites: Record<string, TreeArtSpriteRect>;
}

export interface ResolvedTreeSprite {
  bitmap: ImageBitmap;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TreeArtStore {
  start: () => void;
  ensureSplash: (assetName: string) => void;
  getSprite: (name: string) => ResolvedTreeSprite | null;
  getSplash: (name: string) => ImageBitmap | null;
  isReady: () => boolean;
  subscribe: (listener: () => void) => () => void;
  dispose: () => void;
}

async function yieldToMain(): Promise<void> {
  const g = globalThis as { scheduler?: { yield?: () => Promise<void> } };
  if (g.scheduler && typeof g.scheduler.yield === 'function') {
    try {
      await g.scheduler.yield();
      return;
    } catch {
      // fall through
    }
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function scheduleIdleWork(fn: () => void): number {
  const g = globalThis as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof g.requestIdleCallback === 'function') {
    return g.requestIdleCallback(fn, { timeout: 300 });
  }
  return setTimeout(fn, 60) as unknown as number;
}

function cancelIdleWork(handle: number): void {
  const g = globalThis as { cancelIdleCallback?: (id: number) => void };
  if (typeof g.cancelIdleCallback === 'function') {
    g.cancelIdleCallback(handle);
  } else {
    clearTimeout(handle);
  }
}

export function createTreeArtStore(
  treeVersion: string,
  resolveAssetUrl: (relativePath: string) => string,
): TreeArtStore {
  const abortController = new AbortController();
  const listeners = new Set<() => void>();
  const sheetBitmaps = new Map<string, ImageBitmap>();
  const sheetInFlight = new Set<string>();
  const splashBitmaps = new Map<string, ImageBitmap>();
  const splashInFlight = new Set<string>();
  const pendingSplashes = new Set<string>();
  const failedAssets = new Set<string>();

  let manifest: TreeArtManifest | null = null;
  let spriteLowerMap = new Map<string, TreeArtSpriteRect>();
  let splashLowerMap = new Map<string, { key: string; meta: TreeArtSplashMeta }>();
  let started = false;
  let disposed = false;
  let idleHandle: number | null = null;

  const notify = () => {
    if (disposed) return;
    for (const listener of listeners) {
      listener();
    }
  };

  const fetchBitmap = async (relativeArtFile: string): Promise<ImageBitmap | null> => {
    if (disposed || typeof fetch !== 'function' || typeof createImageBitmap !== 'function') {
      return null;
    }
    const url = resolveAssetUrl(`packs/${treeVersion}/art/${relativeArtFile}`);
    const response = await fetch(url, { signal: abortController.signal });
    if (!response.ok) {
      return null;
    }
    const blob = await response.blob();
    if (disposed) return null;
    return createImageBitmap(blob);
  };

  const loadSheet = async (sheetKey: string, meta: TreeArtSheetMeta): Promise<void> => {
    if (
      disposed ||
      sheetBitmaps.has(sheetKey) ||
      sheetInFlight.has(sheetKey) ||
      failedAssets.has(sheetKey)
    ) {
      return;
    }
    sheetInFlight.add(sheetKey);
    try {
      const bitmap = await fetchBitmap(meta.file);
      if (disposed) {
        bitmap?.close();
        return;
      }
      if (bitmap) {
        sheetBitmaps.set(sheetKey, bitmap);
        notify();
      } else {
        failedAssets.add(sheetKey);
      }
    } catch {
      failedAssets.add(sheetKey);
    } finally {
      sheetInFlight.delete(sheetKey);
    }
  };

  const loadSecondaryTiers = async (m: TreeArtManifest) => {
    const ordered = Object.entries(m.sheets)
      .filter(([, meta]) => meta.tier !== 'core')
      .sort((a, b) => {
        const rank = (t: TreeArtSheetMeta['tier']) => (t === 'icons' ? 0 : 1);
        return rank(a[1].tier) - rank(b[1].tier);
      });

    for (const [sheetKey, meta] of ordered) {
      if (disposed) return;
      await loadSheet(sheetKey, meta);
      if (disposed) return;
      await yieldToMain();
    }
  };

  const start = () => {
    if (started || disposed) return;
    started = true;
    if (typeof fetch !== 'function') return;

    const manifestUrl = resolveAssetUrl(`packs/${treeVersion}/art/art-manifest.json`);
    void (async () => {
      try {
        const res = await fetch(manifestUrl, { signal: abortController.signal });
        if (!res.ok || disposed) return;
        const parsed = (await res.json()) as TreeArtManifest;
        if (!parsed || !parsed.sheets || !parsed.sprites || disposed) return;

        manifest = parsed;
        spriteLowerMap = new Map(
          Object.entries(parsed.sprites).map(([k, v]) => [k.toLowerCase(), v]),
        );
        splashLowerMap = new Map(
          Object.entries(parsed.splashes ?? {}).map(([k, v]) => [
            k.toLowerCase(),
            { key: k, meta: v },
          ]),
        );

        // Tier 1: Core sheets (frames, center compass, jewels, groups) immediately
        const queuedSplashes = [...pendingSplashes];
        pendingSplashes.clear();
        for (const splashName of queuedSplashes) {
          ensureSplash(splashName);
        }

        const coreEntries = Object.entries(parsed.sheets).filter(
          ([, meta]) => meta.tier === 'core',
        );
        await Promise.all(coreEntries.map(([key, meta]) => loadSheet(key, meta)));
        if (disposed) return;
        notify();

        // Tier 2: Passive icons & masteries lazily on idle
        idleHandle = scheduleIdleWork(() => {
          idleHandle = null;
          void loadSecondaryTiers(parsed);
        });
      } catch {
        // Silent graceful fallback to vector mode when art manifest is absent
      }
    })();
  };

  const resolveSplashEntry = (
    assetName: string,
  ): { key: string; meta: TreeArtSplashMeta } | undefined => {
    if (!manifest) return undefined;
    const direct = manifest.splashes[assetName];
    if (direct) return { key: assetName, meta: direct };
    return splashLowerMap.get(assetName.toLowerCase());
  };

  const ensureSplash = (assetName: string) => {
    if (disposed || !assetName) return;
    if (!manifest) {
      pendingSplashes.add(assetName);
      return;
    }
    const entry = resolveSplashEntry(assetName);
    if (!entry) return;
    if (
      splashBitmaps.has(entry.key) ||
      splashInFlight.has(entry.key) ||
      failedAssets.has(`splash:${entry.key}`)
    ) {
      return;
    }

    splashInFlight.add(entry.key);
    void (async () => {
      try {
        const bitmap = await fetchBitmap(entry.meta.file);
        if (disposed) {
          bitmap?.close();
          return;
        }
        if (bitmap) {
          splashBitmaps.set(entry.key, bitmap);
          notify();
        } else {
          failedAssets.add(`splash:${entry.key}`);
        }
      } catch {
        failedAssets.add(`splash:${entry.key}`);
      } finally {
        splashInFlight.delete(entry.key);
      }
    })();
  };

  const getSprite = (name: string): ResolvedTreeSprite | null => {
    if (!manifest || !name) return null;
    const rect = manifest.sprites[name] ?? spriteLowerMap.get(name.toLowerCase());
    if (!rect) return null;
    const bitmap = sheetBitmaps.get(rect.sheet);
    if (!bitmap) return null;
    return { bitmap, x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  };

  const getSplash = (name: string): ImageBitmap | null => {
    if (!manifest || !name) return null;
    const entry = resolveSplashEntry(name);
    if (!entry) return null;
    const cached = splashBitmaps.get(entry.key);
    if (cached) return cached;
    ensureSplash(entry.key);
    return null;
  };

  return {
    start,
    ensureSplash,
    getSprite,
    getSplash,
    isReady: () => manifest !== null,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (idleHandle !== null) {
        cancelIdleWork(idleHandle);
        idleHandle = null;
      }
      abortController.abort();
      listeners.clear();
      pendingSplashes.clear();
      for (const bmp of sheetBitmaps.values()) {
        bmp.close?.();
      }
      sheetBitmaps.clear();
      for (const bmp of splashBitmaps.values()) {
        bmp.close?.();
      }
      splashBitmaps.clear();
    },
  };
}
