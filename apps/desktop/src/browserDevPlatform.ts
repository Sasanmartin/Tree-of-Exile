import {
  BuildSchema,
  type Build,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';
import type { Platform, SavedBuildSummary } from '@poe2/planner';
import { createBrowserCalcEngine } from './calcWorker';

const BUILDS_INDEX_KEY = 'poe2-planner:builds-index';
const buildStorageKey = (id: string): string => `poe2-planner:build:${id}`;

const treePackCache = new Map<string, PassiveTreePack>();
const treePackInFlight = new Map<string, Promise<PassiveTreePack>>();
const skillsPackCache = new Map<string, SkillsPack>();
const skillsPackInFlight = new Map<string, Promise<SkillsPack>>();
const itemsPackCache = new Map<string, ItemsPack>();
const itemsPackInFlight = new Map<string, Promise<ItemsPack>>();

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

export const browserDevPlatform: Platform = {
  repo: {
    async loadTreePack(treeVersion: string): Promise<PassiveTreePack> {
      const cached = treePackCache.get(treeVersion);
      if (cached) {
        return cached;
      }

      const existingPromise = treePackInFlight.get(treeVersion);
      if (existingPromise) {
        return existingPromise;
      }

      const request = (async () => {
        try {
          const response = await fetch(`/packs/${treeVersion}/tree.json`);
          if (!response.ok) {
            throw new Error(
              `Failed to load passive tree pack "${treeVersion}": ${response.status} ${response.statusText}`,
            );
          }
          // Per §7 of the handoff doc, do NOT run Zod validation on the 2.2 MB pack at runtime;
          // trust the build-time validated pack.
          const pack = (await response.json()) as PassiveTreePack;
          treePackCache.set(treeVersion, pack);
          return pack;
        } finally {
          treePackInFlight.delete(treeVersion);
        }
      })();

      treePackInFlight.set(treeVersion, request);
      return request;
    },

    async loadSkillsPack(version: string): Promise<SkillsPack> {
      const cached = skillsPackCache.get(version);
      if (cached) {
        return cached;
      }

      const existingPromise = skillsPackInFlight.get(version);
      if (existingPromise) {
        return existingPromise;
      }

      const request = (async () => {
        try {
          const response = await fetch(`/packs/${version}/skills.json`);
          if (!response.ok) {
            throw new Error(
              `Failed to load skills pack "${version}": ${response.status} ${response.statusText}`,
            );
          }
          const pack = (await response.json()) as SkillsPack;
          skillsPackCache.set(version, pack);
          return pack;
        } finally {
          skillsPackInFlight.delete(version);
        }
      })();

      skillsPackInFlight.set(version, request);
      return request;
    },

    async loadItemsPack(version: string): Promise<ItemsPack> {
      const cached = itemsPackCache.get(version);
      if (cached) {
        return cached;
      }

      const existingPromise = itemsPackInFlight.get(version);
      if (existingPromise) {
        return existingPromise;
      }

      const request = (async () => {
        try {
          const response = await fetch(`/packs/${version}/items.json`);
          if (!response.ok) {
            throw new Error(
              `Failed to load items pack "${version}": ${response.status} ${response.statusText}`,
            );
          }
          const pack = (await response.json()) as ItemsPack;
          itemsPackCache.set(version, pack);
          return pack;
        } finally {
          itemsPackInFlight.delete(version);
        }
      })();

      itemsPackInFlight.set(version, request);
      return request;
    },
  },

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
    return `/${relativePath.replace(/^\/+/, '')}`;
  },

  openExternal(url: string): void {
    window.open(url, '_blank', 'noopener,noreferrer');
  },
};
