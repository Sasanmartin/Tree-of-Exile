// Ported from src/Modules/CalcSetup.lua and src/Modules/CalcOffence.lua @ bb52d6b

import {
  calculateBuild,
  type Build,
  type CalcSnapshot,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';
import type { CalcEngineAdapter } from '@poe2/planner';

export interface CalcWorkerRequest {
  id: number;
  type: 'CALC';
  build: Build;
  tree: PassiveTreePack;
  skills: SkillsPack;
  items?: ItemsPack;
}

export type CalcWorkerResponse =
  | {
      id: number;
      ok: true;
      snapshot: CalcSnapshot;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

// Detect if executing inside a dedicated Web Worker global scope
const isWorkerContext =
  typeof self !== 'undefined' &&
  typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !==
    'undefined';

if (isWorkerContext) {
  self.onmessage = (event: MessageEvent<CalcWorkerRequest>) => {
    const msg = event.data;
    if (!msg || msg.type !== 'CALC') return;

    try {
      const snapshot = calculateBuild(msg.build, msg.tree, msg.skills, msg.items);
      const response: CalcWorkerResponse = {
        id: msg.id,
        ok: true,
        snapshot,
      };
      self.postMessage(response);
    } catch (err) {
      const response: CalcWorkerResponse = {
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
      self.postMessage(response);
    }
  };
}

/**
 * Creates a browser CalcEngineAdapter backed by a Web Worker when available,
 * with automatic fallback to synchronous in-process `calculateBuild`.
 */
export function createBrowserCalcEngine(): CalcEngineAdapter {
  let worker: Worker | null = null;
  let workerFailed = false;
  let nextRequestId = 1;
  const pending = new Map<
    number,
    {
      resolve: (snap: CalcSnapshot) => void;
      reject: (err: Error) => void;
    }
  >();

  function getOrCreateWorker(): Worker | null {
    if (workerFailed || typeof Worker === 'undefined') {
      return null;
    }
    if (worker) {
      return worker;
    }

    try {
      worker = new Worker(new URL('./calcWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (event: MessageEvent<CalcWorkerResponse>) => {
        const res = event.data;
        if (!res || typeof res.id !== 'number') return;
        const entry = pending.get(res.id);
        if (!entry) return;
        pending.delete(res.id);
        if (res.ok) {
          entry.resolve(res.snapshot);
        } else {
          entry.reject(new Error(res.error));
        }
      };
      worker.onerror = () => {
        workerFailed = true;
        if (worker) {
          worker.terminate();
          worker = null;
        }
      };
      return worker;
    } catch {
      workerFailed = true;
      worker = null;
      return null;
    }
  }

  return {
    async calculateBuild(
      build: Build,
      tree: PassiveTreePack,
      skills: SkillsPack,
      items?: ItemsPack,
    ): Promise<CalcSnapshot> {
      const w = getOrCreateWorker();
      if (!w) {
        return calculateBuild(build, tree, skills, items);
      }

      return new Promise<CalcSnapshot>((resolve, reject) => {
        const id = nextRequestId++;
        pending.set(id, { resolve, reject });
        try {
          const req: CalcWorkerRequest = {
            id,
            type: 'CALC',
            build,
            tree,
            skills,
            items,
          };
          w.postMessage(req);
        } catch {
          pending.delete(id);
          workerFailed = true;
          try {
            resolve(calculateBuild(build, tree, skills, items));
          } catch (fallbackErr) {
            reject(
              fallbackErr instanceof Error
                ? fallbackErr
                : new Error(String(fallbackErr)),
            );
          }
        }
      });
    },
  };
}
