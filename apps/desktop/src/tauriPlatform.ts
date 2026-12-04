import {
  BuildSchema,
  type Build,
} from '@poe2/core';
import type { Platform, SavedBuildSummary } from '@poe2/planner';
import {
  browserGameRepository,
  resolveShareLinkRawUrl,
} from './browserDevPlatform';
import { createBrowserCalcEngine } from './calcWorker';

export type TauriInvokeFn = <T>(
  cmd: string,
  args?: Record<string, unknown>,
) => Promise<T>;

interface TauriInternalsWindow {
  __TAURI_INTERNALS__?: {
    invoke?: TauriInvokeFn;
  };
}

/**
 * Returns true when executing inside a Tauri 2 native desktop WebView.
 */
export function isTauriRuntime(win: unknown = typeof window !== 'undefined' ? window : undefined): boolean {
  if (!win || typeof win !== 'object') return false;
  const tauri = (win as TauriInternalsWindow).__TAURI_INTERNALS__;
  return typeof tauri?.invoke === 'function';
}

function getDefaultTauriInvoke(): TauriInvokeFn {
  if (typeof window !== 'undefined') {
    const fn = (window as unknown as TauriInternalsWindow).__TAURI_INTERNALS__?.invoke;
    if (typeof fn === 'function') {
      return fn;
    }
  }
  throw new Error('Tauri runtime IPC (__TAURI_INTERNALS__.invoke) is unavailable.');
}

function assertSafeExternalUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Refusing to open unsafe URL protocol "${parsed.protocol}".`);
  }
  return parsed.toString();
}

/**
 * Desktop `Platform` adapter backed by Tauri 2 Rust IPC commands (`src-tauri/src/lib.rs`)
 * and WebView2's Web Worker pool (`createBrowserCalcEngine`).
 */
export function createTauriPlatform(invokeFn?: TauriInvokeFn): Platform {
  const invoke = invokeFn ?? getDefaultTauriInvoke();

  return {
    repo: browserGameRepository,

    builds: {
      async list(): Promise<SavedBuildSummary[]> {
        const list = await invoke<SavedBuildSummary[]>('list_builds');
        return Array.isArray(list)
          ? [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          : [];
      },

      async load(id: string): Promise<Build | null> {
        const rawJson = await invoke<string | null>('load_build', { id });
        if (!rawJson) return null;
        const parsed: unknown = JSON.parse(rawJson);
        return BuildSchema.parse(parsed);
      },

      async save(id: string, build: Build): Promise<SavedBuildSummary> {
        const validated = BuildSchema.parse(build);
        const activeSpec =
          validated.specs[validated.activeSpec] ?? validated.specs[0];
        const summary: SavedBuildSummary = {
          id,
          name: validated.name,
          classId: activeSpec?.classId ?? 0,
          ascendancyId: activeSpec?.ascendancyId ?? '',
          level: validated.level,
          updatedAt: new Date().toISOString(),
        };

        return invoke<SavedBuildSummary>('save_build', {
          id,
          buildJson: JSON.stringify(validated),
          summary,
        });
      },

      async remove(id: string): Promise<void> {
        await invoke<void>('remove_build', { id });
      },
    },

    clipboard: {
      async readText(): Promise<string> {
        return invoke<string>('read_clipboard');
      },

      async writeText(text: string): Promise<void> {
        await invoke<void>('write_clipboard', { text });
      },
    },

    calc: createBrowserCalcEngine(),

    getAssetUrl(relativePath: string): string {
      return `/${relativePath.replace(/^\/+/, '')}`;
    },

    openExternal(url: string): void {
      const safe = assertSafeExternalUrl(url);
      void invoke<void>('open_external', { url: safe }).catch(() => {
        if (typeof window !== 'undefined') {
          window.open(safe, '_blank', 'noopener,noreferrer');
        }
      });
    },

    async fetchShareLink(url: string): Promise<string> {
      const rawUrl = resolveShareLinkRawUrl(url);
      const text = await invoke<string>('fetch_share_link', { url: rawUrl });
      const trimmed = text.trim();
      if (!trimmed) {
        throw new Error('Share link returned an empty response.');
      }
      return trimmed;
    },
  };
}
