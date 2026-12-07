import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTreeArtStore, type TreeArtManifest } from './treeArtLoader';

const SAMPLE_MANIFEST: TreeArtManifest = {
  version: '0_5',
  pob2Commit: 'bb52d6b',
  generatedAt: '2026-12-06T00:00:00Z',
  sheets: {
    frames: { file: 'atlases/frames.abc.webp', width: 512, height: 512, tier: 'core' },
    skills: { file: 'atlases/skills.def.webp', width: 512, height: 512, tier: 'icons' },
  },
  splashes: {
    ClassesDeadeye: { file: 'splashes/classesdeadeye.123.webp', width: 512, height: 512 },
    ClassesRanger: { file: 'splashes/classesranger.456.webp', width: 512, height: 512 },
  },
  sprites: {
    PSSkillFrame: { sheet: 'frames', x: 0, y: 0, w: 103, h: 103 },
    'Art/2DArt/SkillIcons/passives/LightningDamagenode.dds': {
      sheet: 'skills',
      x: 64,
      y: 0,
      w: 64,
      h: 64,
    },
  },
};

describe('treeArtLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('loads core sheets immediately, schedules icon sheets, deduplicates splashes, and closes bitmaps on dispose', async () => {
    const requestedUrls: string[] = [];
    const createdBitmaps: Array<{ close: ReturnType<typeof vi.fn>; url: string }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requestedUrls.push(url);
        if (url.endsWith('art-manifest.json')) {
          return {
            ok: true,
            json: async () => SAMPLE_MANIFEST,
          };
        }
        return {
          ok: true,
          blob: async () => ({ url }),
        };
      }),
    );

    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async (blob: { url?: string }) => {
        const bmp = { close: vi.fn(), url: blob?.url ?? '' };
        createdBitmaps.push(bmp);
        return bmp;
      }),
    );

    const store = createTreeArtStore('0_5', (rel) => `/${rel}`);
    let notifications = 0;
    store.subscribe(() => {
      notifications++;
    });

    store.start();
    // Flush microtasks for manifest + core sheet load
    await vi.waitFor(() => {
      expect(store.getSprite('PSSkillFrame')).not.toBeNull();
    });
    expect(store.isReady()).toBe(true);
    expect(notifications).toBeGreaterThanOrEqual(1);

    // Case-insensitive splash lookup + in-flight deduplication
    expect(store.getSplash('classesdeadeye')).toBeNull();
    store.ensureSplash('ClassesDeadeye');
    await vi.waitFor(() => {
      expect(store.getSplash('ClassesDeadeye')).not.toBeNull();
    });
    expect(
      requestedUrls.filter((u) => u.includes('classesdeadeye.123.webp')).length,
    ).toBe(1);

    // Wait for scheduled secondary icon sheet
    await vi.waitFor(() => {
      expect(
        store.getSprite('art/2dart/skillicons/passives/lightningdamagenode.dds'),
      ).not.toBeNull();
    });

    store.dispose();
    expect(createdBitmaps.length).toBeGreaterThanOrEqual(3);
    for (const bmp of createdBitmaps) {
      expect(bmp.close).toHaveBeenCalledTimes(1);
    }
  });

  it('falls back silently to vector mode when art-manifest.json is missing (404)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
      })),
    );
    vi.stubGlobal('createImageBitmap', vi.fn());

    const store = createTreeArtStore('0_5', (rel) => `/${rel}`);
    store.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(store.isReady()).toBe(false);
    expect(store.getSprite('PSSkillFrame')).toBeNull();
    store.dispose();
  });

  it('queues ensureSplash calls made before manifest resolves and loads them alongside core sheets', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requestedUrls.push(url);
        if (url.endsWith('art-manifest.json')) {
          return { ok: true, json: async () => SAMPLE_MANIFEST };
        }
        return { ok: true, blob: async () => ({ url }) };
      }),
    );
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ close: vi.fn() })),
    );

    const store = createTreeArtStore('0_5', (rel) => `/${rel}`);
    store.ensureSplash('ClassesRanger');
    store.start();

    await vi.waitFor(() => {
      expect(store.getSplash('ClassesRanger')).not.toBeNull();
    });
    expect(requestedUrls.some((u) => u.includes('classesranger.456.webp'))).toBe(true);
    store.dispose();
  });
});
