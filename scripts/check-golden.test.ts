import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compute,
  type Build,
  type CalcSnapshot,
  type GameData,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';
import { decodePob2Build, parsePob2Xml } from '@poe2/pob2';
import { describe, expect, it } from 'vitest';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const REPO_ROOT = resolve(__dirname, '..');
const UPSTREAM_PIN_PATH = resolve(REPO_ROOT, 'upstream/pob2.json');
const LADDER_MANIFEST_PATH = resolve(REPO_ROOT, 'oracle/corpus/ladder.json');
const GOLDEN_DIR = resolve(REPO_ROOT, 'oracle/golden');

interface GoldenCorpusEntry {
  id: string;
  name: string;
  status: string;
  xmlPath: string | null;
  code: string | null;
  expectedTolerance?: number;
  allowedToFailEarly?: boolean;
}

interface LadderManifest {
  pob2Commit: string;
  treeVersion: string;
  tolerance: number;
  metrics: string[];
  rungs: GoldenCorpusEntry[];
  communityBuilds: GoldenCorpusEntry[];
}

export interface MetricMismatch {
  metric: string;
  actual: number;
  expected: number;
  relDiff: number;
}

const GOLDEN_METRIC_TO_SNAPSHOT_FIELD: Record<string, keyof CalcSnapshot> = {
  averageHit: 'averageDamage',
  castRate: 'castRate',
  castTime: 'castTime',
  critChance: 'critChance',
  critEffect: 'critEffect',
  critMultiplier: 'critMultiplier',
  hitChance: 'hitChance',
  accuracy: 'accuracy',
  manaCost: 'manaCost',
  numberOfChains: 'numberOfChains',
  totalDps: 'totalDps',
  combinedDps: 'combinedDps',
  igniteDps: 'igniteDps',
  bleedDps: 'bleedDps',
  poisonDps: 'poisonDps',
  lightningMin: 'lightningMin',
  lightningMax: 'lightningMax',
  fireMin: 'fireMin',
  fireMax: 'fireMax',
  coldMin: 'coldMin',
  coldMax: 'coldMax',
  physicalMin: 'physicalMin',
  physicalMax: 'physicalMax',
  chaosMin: 'chaosMin',
  chaosMax: 'chaosMax',
  str: 'str',
  dex: 'dex',
  int: 'int',
  life: 'life',
  mana: 'mana',
  energyShield: 'energyShield',
  spirit: 'spirit',
  spiritReserved: 'spiritReserved',
  spiritUnreserved: 'spiritUnreserved',
  fireResist: 'fireResist',
  coldResist: 'coldResist',
  lightningResist: 'lightningResist',
  chaosResist: 'chaosResist',
  ehp: 'effectiveHealthPool',
  effectiveHealthPool: 'effectiveHealthPool',
  armour: 'armour',
  evasion: 'evasion',
  evadeChance: 'evadeChance',
  blockChance: 'blockChance',
  deflectionRating: 'deflectionRating',
  deflectChance: 'deflectChance',
  deflectEffect: 'deflectEffect',
  lifeRegen: 'lifeRegen',
  manaRegen: 'manaRegen',
  energyShieldRegen: 'energyShieldRegen',
  movementSpeed: 'movementSpeed',
  stunThreshold: 'stunThreshold',
  ailmentThreshold: 'ailmentThreshold',
  fullDps: 'fullDps',
};

function resolveActualMetricValue(
  actual: CalcSnapshot,
  metric: string,
): number | undefined {
  if (metric === 'minionTotalDps') {
    return actual.minionSummary?.totalDps ?? 0;
  }
  if (metric === 'minionLife') {
    return actual.minionSummary?.life ?? 0;
  }
  const field = GOLDEN_METRIC_TO_SNAPSHOT_FIELD[metric];
  if (!field) return undefined;
  const val = actual[field];
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

/**
 * Compares a TypeScript `CalcSnapshot` against a PoB 2 golden JSON snapshot
 * using relative tolerance (with a `1e-6` floor guard for zero-valued stats).
 */
export function compareSnapshotToGolden(
  actual: CalcSnapshot,
  golden: Record<string, unknown>,
  tolerance: number,
  metrics: string[],
): { ok: boolean; mismatches: MetricMismatch[] } {
  const mismatches: MetricMismatch[] = [];

  for (const metric of metrics) {
    const expectedRaw = golden[metric];
    if (typeof expectedRaw !== 'number' || !Number.isFinite(expectedRaw)) {
      continue;
    }
    if ((metric === 'minionTotalDps' || metric === 'minionLife') && expectedRaw === 0) {
      continue;
    }

    const actualRaw = resolveActualMetricValue(actual, metric);
    if (actualRaw === undefined) {
      mismatches.push({
        metric,
        actual: Number.NaN,
        expected: expectedRaw,
        relDiff: Number.POSITIVE_INFINITY,
      });
      continue;
    }

    const absDiff = Math.abs(actualRaw - expectedRaw);
    if (absDiff <= 1e-6) {
      continue;
    }

    const relDiff = absDiff / Math.max(Math.abs(expectedRaw), 1e-6);
    if (relDiff > tolerance) {
      mismatches.push({
        metric,
        actual: actualRaw,
        expected: expectedRaw,
        relDiff,
      });
    }
  }

  return { ok: mismatches.length === 0, mismatches };
}

function loadPackBundle(treeVersion: string): GameData {
  const baseDir = resolve(REPO_ROOT, 'apps/desktop/public/packs', treeVersion);
  const tree = JSON.parse(
    readFileSync(resolve(baseDir, 'tree.json'), 'utf-8'),
  ) as PassiveTreePack;
  const skillsPath = resolve(baseDir, 'skills.json');
  const itemsPath = resolve(baseDir, 'items.json');
  return {
    version: treeVersion,
    tree,
    skills: existsSync(skillsPath)
      ? (JSON.parse(readFileSync(skillsPath, 'utf-8')) as SkillsPack)
      : null,
    items: existsSync(itemsPath)
      ? (JSON.parse(readFileSync(itemsPath, 'utf-8')) as ItemsPack)
      : null,
  };
}

function resolveCorpusXmlPath(xmlPath: string): string {
  const manifestRelative = resolve(dirname(LADDER_MANIFEST_PATH), xmlPath);
  if (existsSync(manifestRelative)) {
    return manifestRelative;
  }
  return resolve(REPO_ROOT, xmlPath);
}

/**
 * Mirrors PoB 2's `PassiveSpec:BuildAllDependsAndPaths()` pruning of disconnected
 * passive/ascendancy nodes when comparing imported XML specs against headless golden outputs.
 */
function pruneDisconnectedNodesForGoldenParity(
  build: Build,
  tree: PassiveTreePack,
): Build {
  const specIdx = Math.min(
    Math.max(0, build.activeSpec ?? 0),
    Math.max(0, build.specs.length - 1),
  );
  const spec = build.specs[specIdx];
  if (!spec) return build;

  const cls = Object.values(tree.classes).find((c) => c.integerId === spec.classId);
  if (!cls) return build;

  const roots = [cls.startNodeId];
  if (spec.ascendancyId) {
    const asc = cls.ascendancies.find(
      (a) => a.id === spec.ascendancyId || a.name === spec.ascendancyId,
    );
    if (asc?.startNodeId !== undefined) {
      roots.push(asc.startNodeId);
    }
  }

  const rawSet = new Set(spec.nodes);
  const visited = new Set<number>();
  const queue: number[] = [];
  for (const rootId of roots) {
    if (rawSet.has(rootId) || rootId === cls.startNodeId) {
      visited.add(rootId);
      queue.push(rootId);
    }
  }
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const node = tree.nodes[String(currentId)];
    if (!node) continue;
    for (const neighborId of node.linkedId ?? []) {
      if (rawSet.has(neighborId) && !visited.has(neighborId)) {
        visited.add(neighborId);
        queue.push(neighborId);
      }
    }
  }

  const connectedNodes = spec.nodes.filter((id) => visited.has(id));
  if (connectedNodes.length === spec.nodes.length) {
    return build;
  }

  return {
    ...build,
    specs: build.specs.map((s, idx) =>
      idx === specIdx ? { ...s, nodes: connectedNodes } : s,
    ),
  };
}

const EXTENDED_V02_GOLDEN_METRICS = [
  'combinedDps',
  'igniteDps',
  'bleedDps',
  'poisonDps',
  'evasion',
  'evadeChance',
  'armour',
  'manaCost',
  'hitChance',
  'accuracy',
  'spiritReserved',
  'spiritUnreserved',
  'deflectionRating',
  'deflectChance',
  'deflectEffect',
  'lifeRegen',
  'manaRegen',
  'energyShieldRegen',
  'movementSpeed',
  'stunThreshold',
  'ailmentThreshold',
  'fullDps',
  'minionTotalDps',
  'minionLife',
] as const;

describe('oracle golden corpus parity suite', () => {
  it('validates oracle/corpus/ladder.json against upstream/pob2.json', () => {
    const upstreamPin = JSON.parse(readFileSync(UPSTREAM_PIN_PATH, 'utf-8')) as {
      commit: string;
      treeVersion: string;
    };
    const manifest = JSON.parse(
      readFileSync(LADDER_MANIFEST_PATH, 'utf-8'),
    ) as LadderManifest;

    expect(manifest.pob2Commit).toBe(upstreamPin.commit);
    expect(manifest.treeVersion).toBe(upstreamPin.treeVersion);
    expect(manifest.tolerance).toBeGreaterThan(0);
    expect(manifest.metrics.length).toBeGreaterThan(0);

    const allIds = [...manifest.rungs, ...manifest.communityBuilds].map((e) => e.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const metric of manifest.metrics) {
      expect(GOLDEN_METRIC_TO_SNAPSHOT_FIELD[metric]).toBeDefined();
    }
  });

  it('compares CalcSnapshot metrics against golden JSON within relative tolerance', () => {
    const baseActual = {
      totalDps: 10000,
      averageHit: 5000,
      castRate: 2.0,
      critChance: 12.5,
      critMultiplier: 200,
      life: 1200,
      mana: 1500,
      energyShield: 800,
      spirit: 100,
      fireResist: 75,
      coldResist: 75,
      lightningResist: 75,
      chaosResist: 0,
      effectiveHealthPool: 18400,
    } as CalcSnapshot;

    const metrics = ['totalDps', 'life', 'ehp', 'chaosResist'];
    expect(
      compareSnapshotToGolden(
        baseActual,
        { totalDps: 10005, life: 1200, ehp: 18400, chaosResist: 0 },
        0.001,
        metrics,
      ),
    ).toEqual({ ok: true, mismatches: [] });

    const failing = compareSnapshotToGolden(
      baseActual,
      { totalDps: 9800, life: 1200, ehp: 20000, chaosResist: 0 },
      0.001,
      metrics,
    );
    expect(failing.ok).toBe(false);
    expect(failing.mismatches.map((m) => m.metric)).toEqual(['totalDps', 'ehp']);
  });

  it('verifies all 12 populated ladder rungs decode and compute cleanly', () => {
    const manifest = JSON.parse(
      readFileSync(LADDER_MANIFEST_PATH, 'utf-8'),
    ) as LadderManifest;

    expect(manifest.rungs.length).toBe(12);
    const gameData = loadPackBundle(manifest.treeVersion);

    for (const entry of manifest.rungs) {
      expect(entry.status).toBe('ready-for-oracle');
      expect(entry.xmlPath).toBeTruthy();
      expect(entry.code).toBeTruthy();

      const resolvedXmlPath = resolveCorpusXmlPath(entry.xmlPath!);
      expect(
        existsSync(resolvedXmlPath),
        `Missing XML file for "${entry.id}" at ${resolvedXmlPath}`,
      ).toBe(true);

      const xmlBuild = parsePob2Xml(readFileSync(resolvedXmlPath, 'utf-8'));
      const codeBuild = decodePob2Build(entry.code!);

      expect(codeBuild.level).toBe(xmlBuild.level);
      expect(codeBuild.activeSpec).toBe(xmlBuild.activeSpec);
      expect(codeBuild.mainSocketGroup).toBe(xmlBuild.mainSocketGroup);

      const pruned = pruneDisconnectedNodesForGoldenParity(codeBuild, gameData.tree);
      expect(
        pruned.specs[pruned.activeSpec]!.nodes.length,
        `Disconnected passive nodes found in "${entry.id}"`,
      ).toBe(codeBuild.specs[codeBuild.activeSpec]!.nodes.length);

      const snap = compute(codeBuild, gameData);
      expect(Number.isFinite(snap.totalDps) && snap.totalDps > 0).toBe(true);
      expect(Number.isFinite(snap.life) && snap.life > 0).toBe(true);
      expect(Number.isFinite(snap.mana) && snap.mana > 0).toBe(true);

      if (entry.id === 'rung-06-items-defences') {
        expect(snap.energyShield).toBeGreaterThan(0);
      }
      if (entry.id === 'rung-07-spark-orb-archmage') {
        expect(snap.spirit).toBeGreaterThanOrEqual(100);
      }
      if (entry.id === 'rung-11-ci-mom-eb-defences') {
        expect(snap.life).toBe(1);
        expect(snap.chaosResist).toBe(0);
        expect(snap.maxHitTaken.chaos).toBe(999999);
        expect(snap.energyShield).toBe(0);
      }
    }
  });

  it('verifies all 8 populated community builds decode with zero disconnected nodes', () => {
    const manifest = JSON.parse(
      readFileSync(LADDER_MANIFEST_PATH, 'utf-8'),
    ) as LadderManifest;

    expect(manifest.communityBuilds.length).toBe(8);
    const gameData = loadPackBundle(manifest.treeVersion);

    for (const entry of manifest.communityBuilds) {
      expect(entry.status).toBe('ready-for-oracle');
      expect(entry.xmlPath).toBeTruthy();
      expect(entry.code).toBeTruthy();

      const resolvedXmlPath = resolveCorpusXmlPath(entry.xmlPath!);
      expect(
        existsSync(resolvedXmlPath),
        `Missing XML file for "${entry.id}" at ${resolvedXmlPath}`,
      ).toBe(true);

      const xmlBuild = parsePob2Xml(readFileSync(resolvedXmlPath, 'utf-8'));
      const codeBuild = decodePob2Build(entry.code!);
      expect(codeBuild.level).toBe(xmlBuild.level);
      expect(codeBuild.activeSpec).toBe(xmlBuild.activeSpec);
      expect(codeBuild.mainSocketGroup).toBe(xmlBuild.mainSocketGroup);

      const pruned = pruneDisconnectedNodesForGoldenParity(codeBuild, gameData.tree);
      expect(
        pruned.specs[pruned.activeSpec]!.nodes.length,
        `Disconnected passive nodes found in "${entry.id}"`,
      ).toBe(codeBuild.specs[codeBuild.activeSpec]!.nodes.length);

      const snap = compute(codeBuild, gameData);
      const effDps = Math.max(
        snap.totalDps,
        snap.fullDps,
        snap.minionSummary?.totalDps ?? 0,
      );
      expect(Number.isFinite(effDps) && effDps > 0).toBe(true);
      expect(Number.isFinite(snap.life) && snap.life > 0).toBe(true);
    }
  });

  it('asserts numeric parity for all populated golden corpus entries', () => {
    const manifest = JSON.parse(
      readFileSync(LADDER_MANIFEST_PATH, 'utf-8'),
    ) as LadderManifest;

    const entries = [...manifest.rungs, ...manifest.communityBuilds];
    const activeEntries = entries.filter((entry) => {
      const goldenPath = resolve(GOLDEN_DIR, `${entry.id}.json`);
      const hasBuildSource = Boolean(entry.code || entry.xmlPath);
      return hasBuildSource && existsSync(goldenPath);
    });

    // All 12 ladder rungs + 8 community builds must have committed PoB 2 golden snapshots.
    expect(activeEntries.length).toBe(20);

    const gameData = loadPackBundle(manifest.treeVersion);

    for (const entry of activeEntries) {
      const rawInput = entry.code
        ? entry.code
        : readFileSync(resolveCorpusXmlPath(entry.xmlPath!), 'utf-8');
      const golden = JSON.parse(
        readFileSync(resolve(GOLDEN_DIR, `${entry.id}.json`), 'utf-8'),
      ) as Record<string, unknown>;

      const decodedBuild = decodePob2Build(rawInput);
      const build = pruneDisconnectedNodesForGoldenParity(decodedBuild, gameData.tree);
      const actual = compute(build, gameData);
      const tolerance = entry.expectedTolerance ?? manifest.tolerance;
      const metricsToCheck = Array.from(
        new Set([...manifest.metrics, ...EXTENDED_V02_GOLDEN_METRICS]),
      );
      const comparison = compareSnapshotToGolden(
        actual,
        golden,
        tolerance,
        metricsToCheck,
      );

      if (!entry.allowedToFailEarly) {
        expect(
          comparison.mismatches,
          `Golden parity failed for "${entry.id}"`,
        ).toEqual([]);
      }
    }
  });
});
