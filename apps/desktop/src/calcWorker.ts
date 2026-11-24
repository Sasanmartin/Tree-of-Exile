// Ported from src/Modules/CalcSetup.lua and src/Modules/CalcOffence.lua @ bb52d6b

import {
  calculateBuild,
  type Build,
  type CalcSnapshot,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';
import {
  CalcSupersededError,
  type CalcEngineAdapter,
} from '@poe2/planner';

export type CalcWorkerRequest =
  | {
      id: number;
      type: 'INIT';
      packKey: string;
      packVersion: string;
      tree: PassiveTreePack;
      skills: SkillsPack;
      items?: ItemsPack;
    }
  | {
      id: number;
      type: 'CALC';
      build: Build;
    }
  | {
      id: number;
      type: 'BATCH_CALC';
      builds: Build[];
    };

export type CalcWorkerResponse =
  | {
      id: number;
      type: 'INIT_ACK';
      ok: true;
      packKey: string;
    }
  | {
      id: number;
      type: 'CALC_RESULT';
      ok: true;
      snapshot: CalcSnapshot;
    }
  | {
      id: number;
      type: 'BATCH_RESULT';
      ok: true;
      snapshots: CalcSnapshot[];
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

export interface BrowserCalcEngineOptions {
  poolSize?: number;
  createWorker?: () => Worker;
}

/**
 * Computes the Web Worker pool size:
 * `min(4, max(1, (navigator?.hardwareConcurrency || 2) - 1))`.
 */
export function getCalcWorkerPoolSize(): number {
  const concurrency =
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    navigator.hardwareConcurrency > 0
      ? navigator.hardwareConcurrency
      : 2;
  return Math.min(4, Math.max(1, concurrency - 1));
}

/**
 * Creates a message handler for a calc Web Worker instance that caches
 * game packs across `CALC` and `BATCH_CALC` requests.
 */
export function createCalcWorkerMessageHandler(
  postResponse: (response: CalcWorkerResponse) => void,
): (msg: CalcWorkerRequest | null | undefined) => void {
  let cachedPackKey: string | null = null;
  let cachedTree: PassiveTreePack | null = null;
  let cachedSkills: SkillsPack | null = null;
  let cachedItems: ItemsPack | undefined = undefined;

  return (msg) => {
    if (!msg || typeof msg !== 'object') return;

    try {
      if (msg.type === 'INIT') {
        cachedPackKey = msg.packKey;
        cachedTree = msg.tree;
        cachedSkills = msg.skills;
        cachedItems = msg.items;
        postResponse({
          id: msg.id,
          type: 'INIT_ACK',
          ok: true,
          packKey: cachedPackKey,
        });
        return;
      }

      if (!cachedTree || !cachedSkills) {
        postResponse({
          id: msg.id,
          ok: false,
          error: 'Calc worker has not been initialized with game packs',
        });
        return;
      }

      if (msg.type === 'CALC') {
        const snapshot = calculateBuild(
          msg.build,
          cachedTree,
          cachedSkills,
          cachedItems,
        );
        postResponse({
          id: msg.id,
          type: 'CALC_RESULT',
          ok: true,
          snapshot,
        });
        return;
      }

      if (msg.type === 'BATCH_CALC') {
        const snapshots = msg.builds.map((b) =>
          calculateBuild(b, cachedTree!, cachedSkills!, cachedItems),
        );
        postResponse({
          id: msg.id,
          type: 'BATCH_RESULT',
          ok: true,
          snapshots,
        });
      }
    } catch (err) {
      postResponse({
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };
}

// Detect if executing inside a dedicated Web Worker global scope
const isWorkerContext =
  typeof self !== 'undefined' &&
  typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !==
    'undefined';

if (isWorkerContext) {
  const handleMessage = createCalcWorkerMessageHandler((response) => {
    self.postMessage(response);
  });
  self.onmessage = (event: MessageEvent<CalcWorkerRequest>) => {
    handleMessage(event.data);
  };
}

interface PendingRequest {
  kind: 'INIT' | 'CALC' | 'BATCH_CALC';
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  fallback?: () => unknown;
}

interface WorkerSlot {
  index: number;
  worker: Worker;
  packKey: string | null;
  initInFlight: { packKey: string; promise: Promise<void> } | null;
  pending: Map<number, PendingRequest>;
  busy: boolean;
  failed: boolean;
  terminated: boolean;
}

interface InteractiveJob {
  build: Build;
  tree: PassiveTreePack;
  skills: SkillsPack;
  items?: ItemsPack;
  superseded: boolean;
  settled: boolean;
  resolve: (snap: CalcSnapshot) => void;
  reject: (err: Error) => void;
}

interface BatchChunkJob {
  builds: Build[];
  tree: PassiveTreePack;
  skills: SkillsPack;
  items?: ItemsPack;
  resolve: (snaps: CalcSnapshot[]) => void;
  reject: (err: Error) => void;
}

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

function getObjectId(obj: object): number {
  let id = objectIds.get(obj);
  if (id === undefined) {
    id = nextObjectId++;
    objectIds.set(obj, id);
  }
  return id;
}

function getPackIdentity(
  tree: PassiveTreePack,
  skills: SkillsPack,
  items?: ItemsPack,
): { packKey: string; packVersion: string } {
  const packVersion = tree.treeVersion ?? skills.version ?? 'unknown';
  const treePart = `${tree.treeVersion ?? ''}:${getObjectId(tree)}`;
  const skillsPart = `${skills.version ?? ''}:${getObjectId(skills)}`;
  const itemsPart = items
    ? `${items.version ?? ''}:${getObjectId(items)}`
    : 'none';
  return {
    packKey: `${treePart}|${skillsPart}|${itemsPart}`,
    packVersion,
  };
}

/**
 * Creates a browser CalcEngineAdapter backed by a pack-caching Web Worker pool
 * with latest-wins interactive superseding, batch fan-out, and automatic
 * fallback to synchronous in-process `calculateBuild`.
 */
export function createBrowserCalcEngine(
  options: BrowserCalcEngineOptions = {},
): CalcEngineAdapter {
  const poolSize = Math.max(1, options.poolSize ?? getCalcWorkerPoolSize());
  const createWorker =
    options.createWorker ??
    (() =>
      new Worker(new URL('./calcWorker.ts', import.meta.url), {
        type: 'module',
      }));

  const slots: Array<WorkerSlot | undefined> = new Array(poolSize);
  const slotSpawnFailed: boolean[] = new Array(poolSize).fill(false);
  let nextSlotIndex = 0;
  let nextRequestId = 1;
  let disposed = false;

  let activeInteractiveJob: InteractiveJob | null = null;
  let queuedInteractiveJob: InteractiveJob | null = null;
  const queuedBatchChunks: BatchChunkJob[] = [];

  function canUseWorkers(): boolean {
    if (disposed) return false;
    return options.createWorker !== undefined || typeof Worker !== 'undefined';
  }

  function handleWorkerFailure(slot: WorkerSlot, reason: string): void {
    if (slot.terminated || slot.failed) return;
    slot.failed = true;
    slot.busy = false;
    slot.initInFlight = null;
    try {
      slot.worker.terminate();
    } catch {
      // Ignore terminate errors
    }

    const entries = Array.from(slot.pending.values());
    slot.pending.clear();
    for (const entry of entries) {
      if (entry.fallback) {
        try {
          entry.resolve(entry.fallback());
        } catch (fallbackErr) {
          entry.reject(
            fallbackErr instanceof Error
              ? fallbackErr
              : new Error(String(fallbackErr)),
          );
        }
      } else {
        entry.reject(new Error(reason));
      }
    }

    drainQueues();
  }

  function getOrCreateSlot(index: number): WorkerSlot | null {
    if (!canUseWorkers() || slotSpawnFailed[index]) {
      return null;
    }
    const existing = slots[index];
    if (existing) {
      return existing.failed || existing.terminated ? null : existing;
    }

    try {
      const worker = createWorker();
      const slot: WorkerSlot = {
        index,
        worker,
        packKey: null,
        initInFlight: null,
        pending: new Map(),
        busy: false,
        failed: false,
        terminated: false,
      };

      worker.onmessage = (event: MessageEvent<CalcWorkerResponse>) => {
        const res = event.data;
        if (!res || typeof res.id !== 'number') return;
        const entry = slot.pending.get(res.id);
        if (!entry) return;
        slot.pending.delete(res.id);
        if (!res.ok) {
          entry.reject(new Error(res.error));
          return;
        }
        if (res.type === 'INIT_ACK') {
          entry.resolve(undefined);
        } else if (res.type === 'CALC_RESULT') {
          entry.resolve(res.snapshot);
        } else if (res.type === 'BATCH_RESULT') {
          entry.resolve(res.snapshots);
        }
      };

      worker.onerror = (event: ErrorEvent) => {
        const message =
          event?.message || 'Calculation worker encountered an error';
        handleWorkerFailure(slot, message);
      };

      worker.onmessageerror = () => {
        handleWorkerFailure(slot, 'Calculation worker message error');
      };

      slots[index] = slot;
      return slot;
    } catch {
      slotSpawnFailed[index] = true;
      return null;
    }
  }

  function hasHealthySlot(): boolean {
    if (!canUseWorkers()) return false;
    for (let i = 0; i < poolSize; i++) {
      const slot = slots[i];
      if (slot) {
        if (!slot.failed && !slot.terminated) return true;
      } else if (!slotSpawnFailed[i]) {
        return true;
      }
    }
    return false;
  }

  function pickIdleHealthySlot(): WorkerSlot | null {
    if (!canUseWorkers()) return null;
    for (let offset = 0; offset < poolSize; offset++) {
      const idx = (nextSlotIndex + offset) % poolSize;
      const existing = slots[idx];
      if (existing && (existing.busy || existing.failed || existing.terminated)) {
        continue;
      }
      const slot = getOrCreateSlot(idx);
      if (slot && !slot.busy) {
        nextSlotIndex = (idx + 1) % poolSize;
        return slot;
      }
    }
    return null;
  }

  function ensureHealthySlotCount(targetCount: number): number {
    if (!canUseWorkers()) return 0;
    let healthy = 0;
    for (let i = 0; i < poolSize && healthy < targetCount; i++) {
      const slot = getOrCreateSlot(i);
      if (slot) {
        healthy++;
      }
    }
    return healthy;
  }

  async function ensureWorkerInitialized(
    slot: WorkerSlot,
    packKey: string,
    packVersion: string,
    tree: PassiveTreePack,
    skills: SkillsPack,
    items?: ItemsPack,
  ): Promise<void> {
    while (slot.packKey !== packKey) {
      if (slot.terminated || slot.failed || disposed) {
        throw new Error('Calc worker unavailable');
      }

      if (slot.initInFlight) {
        if (slot.initInFlight.packKey === packKey) {
          return slot.initInFlight.promise;
        }
        try {
          await slot.initInFlight.promise;
        } catch {
          // Previous init failed; loop will re-check worker health and retry with new packKey
        }
        continue;
      }

      const initPromise = new Promise<void>((resolve, reject) => {
        const id = nextRequestId++;
        slot.pending.set(id, {
          kind: 'INIT',
          resolve: () => {
            slot.packKey = packKey;
            resolve();
          },
          reject,
        });

        try {
          const req: CalcWorkerRequest = {
            id,
            type: 'INIT',
            packKey,
            packVersion,
            tree,
            skills,
            items,
          };
          slot.worker.postMessage(req);
        } catch (err) {
          slot.pending.delete(id);
          const message = err instanceof Error ? err.message : String(err);
          handleWorkerFailure(slot, message);
          reject(err instanceof Error ? err : new Error(message));
        }
      }).finally(() => {
        if (slot.initInFlight?.packKey === packKey) {
          slot.initInFlight = null;
        }
      });

      slot.initInFlight = { packKey, promise: initPromise };
      return initPromise;
    }
  }

  function postCalcToSlot(
    slot: WorkerSlot,
    job: InteractiveJob,
  ): Promise<CalcSnapshot> {
    return new Promise<CalcSnapshot>((resolve, reject) => {
      const id = nextRequestId++;
      slot.pending.set(id, {
        kind: 'CALC',
        resolve: (value) => resolve(value as CalcSnapshot),
        reject,
        fallback: () => {
          if (job.superseded || job.settled || disposed) {
            throw new CalcSupersededError();
          }
          return calculateBuild(job.build, job.tree, job.skills, job.items);
        },
      });

      try {
        const req: CalcWorkerRequest = {
          id,
          type: 'CALC',
          build: job.build,
        };
        slot.worker.postMessage(req);
      } catch (err) {
        slot.pending.delete(id);
        const message = err instanceof Error ? err.message : String(err);
        handleWorkerFailure(slot, message);
        reject(err instanceof Error ? err : new Error(message));
      }
    });
  }

  function postBatchToSlot(
    slot: WorkerSlot,
    chunk: BatchChunkJob,
  ): Promise<CalcSnapshot[]> {
    return new Promise<CalcSnapshot[]>((resolve, reject) => {
      const id = nextRequestId++;
      slot.pending.set(id, {
        kind: 'BATCH_CALC',
        resolve: (value) => resolve(value as CalcSnapshot[]),
        reject,
        fallback: () => {
          if (disposed) {
            throw new Error('CalcEngine has been disposed');
          }
          return chunk.builds.map((b) =>
            calculateBuild(b, chunk.tree, chunk.skills, chunk.items),
          );
        },
      });

      try {
        const req: CalcWorkerRequest = {
          id,
          type: 'BATCH_CALC',
          builds: chunk.builds,
        };
        slot.worker.postMessage(req);
      } catch (err) {
        slot.pending.delete(id);
        const message = err instanceof Error ? err.message : String(err);
        handleWorkerFailure(slot, message);
        reject(err instanceof Error ? err : new Error(message));
      }
    });
  }

  function runInteractiveFallback(job: InteractiveJob): void {
    if (job.superseded || job.settled) return;
    try {
      const snap = calculateBuild(job.build, job.tree, job.skills, job.items);
      if (!job.superseded && !job.settled) {
        job.settled = true;
        job.resolve(snap);
      }
    } catch (err) {
      if (!job.superseded && !job.settled) {
        job.settled = true;
        job.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  function runBatchChunkFallback(chunk: BatchChunkJob): void {
    try {
      const snaps = chunk.builds.map((b) =>
        calculateBuild(b, chunk.tree, chunk.skills, chunk.items),
      );
      chunk.resolve(snaps);
    } catch (err) {
      chunk.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  function dispatchInteractiveToSlot(slot: WorkerSlot, job: InteractiveJob): void {
    slot.busy = true;
    void (async () => {
      try {
        const { packKey, packVersion } = getPackIdentity(
          job.tree,
          job.skills,
          job.items,
        );
        await ensureWorkerInitialized(
          slot,
          packKey,
          packVersion,
          job.tree,
          job.skills,
          job.items,
        );
        if (job.superseded || job.settled || disposed) {
          return;
        }
        const snapshot = await postCalcToSlot(slot, job);
        if (!job.superseded && !job.settled) {
          job.settled = true;
          job.resolve(snapshot);
        }
      } catch (err) {
        if (job.superseded || job.settled) {
          return;
        }
        if (disposed) {
          job.settled = true;
          job.reject(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        if (slot.failed) {
          runInteractiveFallback(job);
          return;
        }
        job.settled = true;
        job.reject(err instanceof Error ? err : new Error(String(err)));
      } finally {
        slot.busy = false;
        drainQueues();
      }
    })();
  }

  function dispatchBatchChunkToSlot(slot: WorkerSlot, chunk: BatchChunkJob): void {
    slot.busy = true;
    void (async () => {
      try {
        const { packKey, packVersion } = getPackIdentity(
          chunk.tree,
          chunk.skills,
          chunk.items,
        );
        await ensureWorkerInitialized(
          slot,
          packKey,
          packVersion,
          chunk.tree,
          chunk.skills,
          chunk.items,
        );
        if (disposed) {
          chunk.reject(new Error('CalcEngine has been disposed'));
          return;
        }
        const snapshots = await postBatchToSlot(slot, chunk);
        chunk.resolve(snapshots);
      } catch (err) {
        if (disposed) {
          chunk.reject(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        if (slot.failed) {
          runBatchChunkFallback(chunk);
          return;
        }
        chunk.reject(err instanceof Error ? err : new Error(String(err)));
      } finally {
        slot.busy = false;
        drainQueues();
      }
    })();
  }

  function drainQueues(): void {
    if (disposed) return;

    if (queuedInteractiveJob) {
      if (queuedInteractiveJob.superseded || queuedInteractiveJob.settled) {
        queuedInteractiveJob = null;
      } else {
        const slot = pickIdleHealthySlot();
        if (slot) {
          const job = queuedInteractiveJob;
          queuedInteractiveJob = null;
          dispatchInteractiveToSlot(slot, job);
        } else if (!hasHealthySlot()) {
          const job = queuedInteractiveJob;
          queuedInteractiveJob = null;
          runInteractiveFallback(job);
        }
      }
    }

    while (queuedBatchChunks.length > 0) {
      const slot = pickIdleHealthySlot();
      if (!slot) {
        if (!hasHealthySlot()) {
          const remaining = queuedBatchChunks.splice(0);
          for (const chunk of remaining) {
            runBatchChunkFallback(chunk);
          }
        }
        break;
      }
      const chunk = queuedBatchChunks.shift()!;
      dispatchBatchChunkToSlot(slot, chunk);
    }
  }

  return {
    calculateBuild(
      build: Build,
      tree: PassiveTreePack,
      skills: SkillsPack,
      items?: ItemsPack,
    ): Promise<CalcSnapshot> {
      if (disposed) {
        return Promise.reject(new Error('CalcEngine has been disposed'));
      }

      if (activeInteractiveJob && !activeInteractiveJob.settled) {
        activeInteractiveJob.superseded = true;
        activeInteractiveJob.settled = true;
        activeInteractiveJob.reject(new CalcSupersededError());
      }

      if (queuedInteractiveJob && !queuedInteractiveJob.settled) {
        queuedInteractiveJob.superseded = true;
        queuedInteractiveJob.settled = true;
        queuedInteractiveJob.reject(new CalcSupersededError());
        queuedInteractiveJob = null;
      }

      return new Promise<CalcSnapshot>((resolve, reject) => {
        const job: InteractiveJob = {
          build,
          tree,
          skills,
          items,
          superseded: false,
          settled: false,
          resolve,
          reject,
        };
        activeInteractiveJob = job;

        const slot = pickIdleHealthySlot();
        if (slot) {
          dispatchInteractiveToSlot(slot, job);
          return;
        }

        if (hasHealthySlot()) {
          queuedInteractiveJob = job;
          return;
        }

        runInteractiveFallback(job);
      });
    },

    async calculateBatch(
      builds: Build[],
      tree: PassiveTreePack,
      skills: SkillsPack,
      items?: ItemsPack,
    ): Promise<CalcSnapshot[]> {
      if (disposed) {
        throw new Error('CalcEngine has been disposed');
      }
      if (builds.length === 0) {
        return [];
      }

      const healthyCount = ensureHealthySlotCount(
        Math.min(poolSize, builds.length),
      );
      if (healthyCount === 0) {
        return builds.map((b) => calculateBuild(b, tree, skills, items));
      }

      const chunkCount = Math.min(healthyCount, builds.length);
      const chunkSize = Math.ceil(builds.length / chunkCount);
      const chunkPromises: Array<Promise<CalcSnapshot[]>> = [];

      for (let i = 0; i < builds.length; i += chunkSize) {
        const slice = builds.slice(i, i + chunkSize);
        chunkPromises.push(
          new Promise<CalcSnapshot[]>((resolve, reject) => {
            queuedBatchChunks.push({
              builds: slice,
              tree,
              skills,
              items,
              resolve,
              reject,
            });
          }),
        );
      }

      drainQueues();
      const results = await Promise.all(chunkPromises);
      return results.flat();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      const disposeErr = new Error('CalcEngine has been disposed');

      if (activeInteractiveJob && !activeInteractiveJob.settled) {
        activeInteractiveJob.superseded = true;
        activeInteractiveJob.settled = true;
        activeInteractiveJob.reject(disposeErr);
      }
      activeInteractiveJob = null;

      if (queuedInteractiveJob && !queuedInteractiveJob.settled) {
        queuedInteractiveJob.superseded = true;
        queuedInteractiveJob.settled = true;
        queuedInteractiveJob.reject(disposeErr);
      }
      queuedInteractiveJob = null;

      const chunks = queuedBatchChunks.splice(0);
      for (const chunk of chunks) {
        chunk.reject(disposeErr);
      }

      for (const slot of slots) {
        if (!slot) continue;
        slot.terminated = true;
        slot.busy = false;
        slot.initInFlight = null;
        const pendingEntries = Array.from(slot.pending.values());
        slot.pending.clear();
        for (const entry of pendingEntries) {
          entry.reject(disposeErr);
        }
        try {
          slot.worker.terminate();
        } catch {
          // Ignore terminate errors
        }
      }
    },
  };
}
