import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createEmptyBuild,
  type Build,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';
import { isCalcSupersededError } from '@poe2/planner';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createBrowserCalcEngine,
  createCalcWorkerMessageHandler,
  getCalcWorkerPoolSize,
  type CalcWorkerRequest,
  type CalcWorkerResponse,
} from './calcWorker';

const REPO_ROOT = resolve(__dirname, '../../..');
const TREE_PACK_PATH = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5/tree.json');
const SKILLS_PACK_PATH = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5/skills.json');

interface MockWorkerOptions {
  manual?: boolean;
}

class MockWorker {
  static instances: MockWorker[] = [];
  static nextOptions: MockWorkerOptions = {};

  onmessage: ((event: MessageEvent<CalcWorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  readonly sentMessages: CalcWorkerRequest[] = [];
  terminated = false;

  private readonly manual: boolean;
  private readonly pendingManualQueue: CalcWorkerRequest[] = [];
  private readonly handleWorkerMsg: (msg: CalcWorkerRequest) => void;

  constructor(_url?: string | URL, _options?: WorkerOptions) {
    this.manual = MockWorker.nextOptions.manual ?? false;
    MockWorker.instances.push(this);
    this.handleWorkerMsg = createCalcWorkerMessageHandler((response) => {
      if (this.terminated) return;
      this.onmessage?.({ data: response } as MessageEvent<CalcWorkerResponse>);
    });
  }

  postMessage(message: CalcWorkerRequest): void {
    if (this.terminated) {
      throw new Error('Worker has been terminated');
    }
    this.sentMessages.push(message);
    if (this.manual) {
      this.pendingManualQueue.push(message);
      return;
    }
    queueMicrotask(() => {
      if (!this.terminated) {
        this.handleWorkerMsg(message);
      }
    });
  }

  hasPending(): boolean {
    return this.pendingManualQueue.length > 0;
  }

  flushNext(): boolean {
    const next = this.pendingManualQueue.shift();
    if (!next || this.terminated) return false;
    this.handleWorkerMsg(next);
    return true;
  }

  flushAll(): void {
    while (this.flushNext()) {
      // Drain all queued manual messages
    }
  }

  static async drainAll(): Promise<void> {
    for (let i = 0; i < 10; i++) {
      let flushed = false;
      for (const w of MockWorker.instances) {
        if (w.hasPending()) {
          w.flushAll();
          flushed = true;
        }
      }
      await new Promise((r) => setTimeout(r, 0));
      if (!flushed && MockWorker.instances.every((w) => !w.hasPending())) {
        return;
      }
    }
  }

  triggerError(message = 'Mock worker crash'): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  triggerMessageError(): void {
    this.onmessageerror?.({} as MessageEvent);
  }

  terminate(): void {
    this.terminated = true;
    this.pendingManualQueue.length = 0;
  }
}

let tree: PassiveTreePack;
let skills: SkillsPack;

function makeBuild(level: number, name = `Build Lv${level}`): Build {
  const build = createEmptyBuild({
    name,
    classId: 7,
    ascendancyId: 'Stormweaver',
    treeVersion: '0_5',
  });
  build.level = level;
  return build;
}

describe('calcWorker pool', () => {
  const originalWorker = globalThis.Worker;
  const originalNavigator = globalThis.navigator;

  beforeAll(() => {
    tree = JSON.parse(readFileSync(TREE_PACK_PATH, 'utf-8')) as PassiveTreePack;
    skills = JSON.parse(readFileSync(SKILLS_PACK_PATH, 'utf-8')) as SkillsPack;
  });

  beforeEach(() => {
    MockWorker.instances = [];
    MockWorker.nextOptions = {};
    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      writable: true,
      value: MockWorker,
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 4 },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      writable: true,
      value: originalWorker,
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: originalNavigator,
    });
  });

  it('computes pool size clamped between 1 and 4 from hardwareConcurrency', () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 1 },
    });
    expect(getCalcWorkerPoolSize()).toBe(1);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 2 },
    });
    expect(getCalcWorkerPoolSize()).toBe(1);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 4 },
    });
    expect(getCalcWorkerPoolSize()).toBe(3);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 16 },
    });
    expect(getCalcWorkerPoolSize()).toBe(4);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    expect(getCalcWorkerPoolSize()).toBe(1);
  });

  it('sends INIT once per worker and omits large packs on 2nd+ CALC messages', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 2 }, // pool size = 1
    });

    const engine = createBrowserCalcEngine();
    const b1 = makeBuild(10);
    const b2 = makeBuild(25);
    const b3 = makeBuild(50);

    const s1 = await engine.calculateBuild(b1, tree, skills);
    const s2 = await engine.calculateBuild(b2, tree, skills);
    const s3 = await engine.calculateBuild(b3, tree, skills);

    expect(s1.life).toBeGreaterThan(0);
    expect(s2.life).toBeGreaterThan(s1.life);
    expect(s3.life).toBeGreaterThan(s2.life);

    expect(MockWorker.instances).toHaveLength(1);
    const worker = MockWorker.instances[0]!;
    const initMsgs = worker.sentMessages.filter((m) => m.type === 'INIT');
    const calcMsgs = worker.sentMessages.filter((m) => m.type === 'CALC');

    expect(initMsgs).toHaveLength(1);
    expect(initMsgs[0]).toMatchObject({
      type: 'INIT',
      packVersion: tree.treeVersion,
    });
    expect(calcMsgs).toHaveLength(3);
    for (const calcMsg of calcMsgs) {
      expect(Object.keys(calcMsg).sort()).toEqual(['build', 'id', 'type']);
    }

    // Changing items pack triggers a fresh INIT with the new packKey
    const mockItems = {
      version: '0_5_custom',
      pob2Commit: 'bb52d6b',
      extractedAt: '2026-11-24T00:00:00Z',
      itemBases: {},
      runes: {},
      monsterAccuracyTable: [0],
      monsterDamageTable: [0],
      monsterArmourTable: [0],
      monsterEvasionTable: [0],
      miscConstants: {
        AccuracyPerDexBase: 6,
        ArmourRatio: 5,
        MaxResistCap: 90,
        ResistFloor: -200,
        BlockChanceCap: 75,
        EvadeChanceCap: 95,
        DeflectionChanceCap: 95,
        DeflectEffect: 40,
        EnergyShieldRechargeBase: 12.5,
        EnergyShieldRechargeDelay: 4,
        DamageReductionCap: 90,
      },
    } satisfies ItemsPack;

    await engine.calculateBuild(b3, tree, skills, mockItems);
    expect(worker.sentMessages.filter((m) => m.type === 'INIT')).toHaveLength(2);

    engine.dispose?.();
  });

  it('dispatches round-robin across pool workers and fans out calculateBatch', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 4 }, // pool size = 3
    });

    const engine = createBrowserCalcEngine();

    // 6 sequential calculations should rotate across all 3 workers (2 CALCs each, 1 INIT each)
    for (let i = 1; i <= 6; i++) {
      await engine.calculateBuild(makeBuild(i * 10), tree, skills);
    }

    expect(MockWorker.instances).toHaveLength(3);
    for (const w of MockWorker.instances) {
      expect(w.sentMessages.filter((m) => m.type === 'INIT')).toHaveLength(1);
      expect(w.sentMessages.filter((m) => m.type === 'CALC')).toHaveLength(2);
    }

    // Batch of 7 builds fans out across all 3 workers without re-sending INIT
    const batchBuilds = Array.from({ length: 7 }, (_, i) => makeBuild(i + 1));
    const snapshots = await engine.calculateBatch!(batchBuilds, tree, skills);

    expect(snapshots).toHaveLength(7);
    for (let i = 1; i < snapshots.length; i++) {
      expect(snapshots[i]!.life).toBeGreaterThan(snapshots[i - 1]!.life);
    }

    for (const w of MockWorker.instances) {
      expect(w.sentMessages.filter((m) => m.type === 'INIT')).toHaveLength(1);
      expect(w.sentMessages.filter((m) => m.type === 'BATCH_CALC')).toHaveLength(1);
    }

    expect(await engine.calculateBatch!([], tree, skills)).toEqual([]);
    engine.dispose?.();
  });

  it('recovers from worker onerror and onmessageerror without hanging promises', async () => {
    MockWorker.nextOptions = { manual: true };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 2 }, // pool size = 1
    });

    const engine = createBrowserCalcEngine();
    const b1 = makeBuild(30);

    // 1. Fail via onerror while CALC is in flight -> falls back synchronously
    const p1 = engine.calculateBuild(b1, tree, skills);
    const worker1 = MockWorker.instances[0]!;
    // Flush INIT so CALC is in-flight
    expect(worker1.flushNext()).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(worker1.sentMessages.some((m) => m.type === 'CALC')).toBe(true);

    worker1.triggerError('Simulated worker crash');
    const snap1 = await p1;
    expect(snap1.life).toBeGreaterThan(0);
    expect(worker1.terminated).toBe(true);

    // Subsequent call after all workers failed also runs synchronously without hanging
    const snap2 = await engine.calculateBuild(makeBuild(40), tree, skills);
    expect(snap2.life).toBeGreaterThan(snap1.life);

    // 2. Fail via onmessageerror during INIT -> also falls back cleanly
    const engine2 = createBrowserCalcEngine();
    const p3 = engine2.calculateBuild(makeBuild(20), tree, skills);
    const worker2 = MockWorker.instances[1]!;
    worker2.triggerMessageError();
    const snap3 = await p3;
    expect(snap3.life).toBeGreaterThan(0);
    expect(worker2.terminated).toBe(true);

    engine.dispose?.();
    engine2.dispose?.();
  });

  it('supersedes stale interactive calculateBuild jobs and terminates workers on dispose()', async () => {
    MockWorker.nextOptions = { manual: true };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 4 }, // pool size = 3
    });

    const engine = createBrowserCalcEngine();

    const p1 = engine.calculateBuild(makeBuild(10), tree, skills);
    const p2 = engine.calculateBuild(makeBuild(20), tree, skills);
    const p3 = engine.calculateBuild(makeBuild(80), tree, skills);

    await expect(p1).rejects.toSatisfy((err: unknown) =>
      isCalcSupersededError(err),
    );
    await expect(p2).rejects.toSatisfy((err: unknown) =>
      isCalcSupersededError(err),
    );

    // Workers should NOT be terminated when superseded
    for (const w of MockWorker.instances) {
      expect(w.terminated).toBe(false);
    }

    // Drain INIT and CALC messages across all spawned workers
    await MockWorker.drainAll();

    const latestSnap = await p3;
    expect(latestSnap.life).toBeGreaterThan(0);

    // In-flight request is rejected and all workers terminated when dispose() is called
    const pInFlight = engine.calculateBuild(makeBuild(90), tree, skills);
    engine.dispose?.();

    await expect(pInFlight).rejects.toThrow(/disposed/i);
    for (const w of MockWorker.instances) {
      expect(w.terminated).toBe(true);
    }
    await expect(
      engine.calculateBuild(makeBuild(95), tree, skills),
    ).rejects.toThrow(/disposed/i);
  });

  it('falls back to synchronous calculateBuild when Worker is undefined', async () => {
    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    const engine = createBrowserCalcEngine();
    const b1 = makeBuild(15);
    const b2 = makeBuild(45);

    const snap1 = await engine.calculateBuild(b1, tree, skills);
    const batch = await engine.calculateBatch!([b1, b2], tree, skills);

    expect(MockWorker.instances).toHaveLength(0);
    expect(snap1.life).toBeGreaterThan(0);
    expect(batch).toHaveLength(2);
    expect(batch[0]!.life).toBe(snap1.life);
    expect(batch[1]!.life).toBeGreaterThan(batch[0]!.life);

    const sampleNodes = Object.values(tree.nodes)
      .filter(
        (n) =>
          !n.isOnlyImage &&
          n.type !== 'OnlyImage' &&
          n.type !== 'ClassStart' &&
          n.type !== 'AscendClassStart' &&
          n.stats.length > 0,
      )
      .slice(0, 2);
    expect(sampleNodes).toHaveLength(2);

    const deltaReport = await engine.calculateNodeDeltas!(
      b1,
      sampleNodes.map((n) => ({ nodeId: n.id, action: 'add' as const })),
      tree,
      skills,
    );
    expect(deltaReport.baseline.life).toBe(snap1.life);
    expect(deltaReport.results).toHaveLength(2);

    engine.dispose?.();
  });

  it('reuses cached baseEnv per worker for single NODE_DELTAS hover queries and fans out multi-node reports', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { hardwareConcurrency: 4 }, // pool size = 3
    });

    const statNodes = Object.values(tree.nodes)
      .filter(
        (n) =>
          !n.isOnlyImage &&
          n.type !== 'OnlyImage' &&
          n.type !== 'ClassStart' &&
          n.type !== 'AscendClassStart' &&
          n.stats.length > 0,
      )
      .slice(0, 6);
    expect(statNodes).toHaveLength(6);

    const build = makeBuild(40);
    const engine = createBrowserCalcEngine({ poolSize: 1 });

    // Two sequential single-node queries on a 1-worker pool share 1 INIT + 1 baseEnv prep
    const hover1 = await engine.calculateNodeDeltas!(
      build,
      [{ nodeId: statNodes[0]!.id, action: 'add' }],
      tree,
      skills,
    );
    const hover2 = await engine.calculateNodeDeltas!(
      build,
      [{ nodeId: statNodes[1]!.id, action: 'add' }],
      tree,
      skills,
    );

    expect(hover1.baseline).toEqual(hover2.baseline);
    expect(hover1.results).toHaveLength(1);
    expect(hover2.results).toHaveLength(1);
    expect(MockWorker.instances).toHaveLength(1);
    expect(
      MockWorker.instances[0]!.sentMessages.filter((m) => m.type === 'INIT'),
    ).toHaveLength(1);
    expect(
      MockWorker.instances[0]!.sentMessages.filter(
        (m) => m.type === 'NODE_DELTAS',
      ),
    ).toHaveLength(2);
    engine.dispose?.();

    // Multi-worker pool fans out multi-candidate reports preserving candidate order
    MockWorker.instances = [];
    const poolEngine = createBrowserCalcEngine({ poolSize: 3 });
    const candidates = statNodes.map((n) => ({
      nodeId: n.id,
      action: 'add' as const,
    }));
    const fullReport = await poolEngine.calculateNodeDeltas!(
      build,
      candidates,
      tree,
      skills,
    );

    expect(fullReport.results.map((r) => r.nodeId)).toEqual(
      candidates.map((c) => c.nodeId),
    );
    expect(MockWorker.instances).toHaveLength(3);
    for (const w of MockWorker.instances) {
      expect(w.sentMessages.filter((m) => m.type === 'INIT')).toHaveLength(1);
      expect(
        w.sentMessages.filter((m) => m.type === 'NODE_DELTAS'),
      ).toHaveLength(1);
    }

    // Recovers synchronously when a worker crashes during NODE_DELTAS
    MockWorker.nextOptions = { manual: true };
    MockWorker.instances = [];
    const crashEngine = createBrowserCalcEngine({ poolSize: 1 });
    const pCrash = crashEngine.calculateNodeDeltas!(
      build,
      candidates.slice(0, 3),
      tree,
      skills,
    );
    const crashingWorker = MockWorker.instances[0]!;
    expect(crashingWorker.flushNext()).toBe(true); // flush INIT
    await new Promise((r) => setTimeout(r, 0));
    expect(
      crashingWorker.sentMessages.some((m) => m.type === 'NODE_DELTAS'),
    ).toBe(true);
    crashingWorker.triggerError('Simulated NODE_DELTAS crash');

    const fallbackReport = await pCrash;
    expect(fallbackReport.results.map((r) => r.nodeId)).toEqual(
      candidates.slice(0, 3).map((c) => c.nodeId),
    );
    expect(fallbackReport.results.map((r) => r.snapshot.life)).toEqual(
      fullReport.results.slice(0, 3).map((r) => r.snapshot.life),
    );

    poolEngine.dispose?.();
    crashEngine.dispose?.();
  });
});
