import { createEmptyBuild } from '@poe2/core';
import { describe, expect, it, vi } from 'vitest';
import {
  createTauriPlatform,
  isTauriRuntime,
  type TauriInvokeFn,
} from './tauriPlatform';

describe('tauriPlatform', () => {
  it('detects Tauri 2 runtime globals safely', () => {
    expect(isTauriRuntime(undefined)).toBe(false);
    expect(isTauriRuntime({})).toBe(false);
    expect(isTauriRuntime({ __TAURI_INTERNALS__: {} })).toBe(false);
    expect(
      isTauriRuntime({
        __TAURI_INTERNALS__: {
          invoke: async () => null,
        },
      }),
    ).toBe(true);
  });

  it('routes builds, clipboard, external links, and share links through Tauri IPC commands', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const build = createEmptyBuild({
      name: 'Desktop Stormweaver',
      classId: 3,
      ascendancyId: 'Stormweaver',
      treeVersion: '0_5',
    });

    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case 'list_builds':
          return [
            {
              id: 'b1',
              name: 'Older',
              classId: 3,
              ascendancyId: 'Stormweaver',
              level: 10,
              updatedAt: '2026-10-01T00:00:00Z',
            },
            {
              id: 'b2',
              name: 'Newer',
              classId: 3,
              ascendancyId: 'Stormweaver',
              level: 85,
              updatedAt: '2026-11-24T00:00:00Z',
            },
          ];
        case 'save_build':
          return args?.summary;
        case 'load_build':
          return args?.id === 'b2' ? JSON.stringify(build) : null;
        case 'read_clipboard':
          return 'eNrtTestCode';
        case 'fetch_share_link':
          return '  eNrtFetchedBuild  ';
        default:
          return undefined;
      }
    }) as unknown as TauriInvokeFn;

    const platform = createTauriPlatform(invoke);

    const listed = await platform.builds.list();
    expect(listed.map((b) => b.id)).toEqual(['b2', 'b1']);

    const savedSummary = await platform.builds.save('b2', build);
    expect(savedSummary.name).toBe('Desktop Stormweaver');
    expect(savedSummary.ascendancyId).toBe('Stormweaver');
    expect(
      calls.find((c) => c.cmd === 'save_build')?.args?.buildJson,
    ).toBe(JSON.stringify(build));

    const loaded = await platform.builds.load('b2');
    expect(loaded).toEqual(build);
    expect(await platform.builds.load('missing')).toBeNull();

    await platform.builds.remove('b2');
    expect(calls.some((c) => c.cmd === 'remove_build' && c.args?.id === 'b2')).toBe(
      true,
    );

    expect(await platform.clipboard.readText()).toBe('eNrtTestCode');
    await platform.clipboard.writeText('hello-clipboard');
    expect(
      calls.some(
        (c) => c.cmd === 'write_clipboard' && c.args?.text === 'hello-clipboard',
      ),
    ).toBe(true);

    platform.openExternal('https://pathofbuilding.community/');
    expect(
      calls.some(
        (c) =>
          c.cmd === 'open_external' &&
          c.args?.url === 'https://pathofbuilding.community/',
      ),
    ).toBe(true);
    expect(() => platform.openExternal('javascript:alert(1)')).toThrow(
      /unsafe URL protocol/i,
    );

    const fetched = await platform.fetchShareLink!('https://pobb.in/AbCd1234');
    expect(fetched).toBe('eNrtFetchedBuild');
    expect(
      calls.some(
        (c) =>
          c.cmd === 'fetch_share_link' &&
          c.args?.url === 'https://pobb.in/AbCd1234/raw',
      ),
    ).toBe(true);

    platform.calc?.dispose?.();
  });
});
