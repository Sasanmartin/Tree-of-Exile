import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import { calculateBuild, calculateNodeDeltas } from './calcPerform';
import type { CalcSnapshot, ItemsPack, SkillsPack } from './types';

const REPO_ROOT = resolve(__dirname, '../../../../');
const PACKS_DIR = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5');

function loadRealPacks(): {
  tree: PassiveTreePack;
  skills: SkillsPack;
  items: ItemsPack;
} {
  const tree = JSON.parse(
    readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf-8'),
  ) as PassiveTreePack;
  const skills = JSON.parse(
    readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf-8'),
  ) as SkillsPack;
  const items = JSON.parse(
    readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf-8'),
  ) as ItemsPack;
  return { tree, skills, items };
}

function collectConnectedNodes(
  tree: PassiveTreePack,
  startNodeId: number,
  count: number,
): number[] {
  const visited = new Set<number>([startNodeId]);
  const queue: number[] = [startNodeId];
  const ordered: number[] = [];

  while (queue.length > 0 && ordered.length < count) {
    const currentId = queue.shift()!;
    const current = tree.nodes[String(currentId)];
    if (!current) continue;

    for (const neighborId of current.linkedId) {
      if (visited.has(neighborId)) continue;
      visited.add(neighborId);
      const neighbor = tree.nodes[String(neighborId)];
      if (
        !neighbor ||
        neighbor.isOnlyImage ||
        neighbor.type === 'OnlyImage' ||
        neighbor.type === 'ClassStart' ||
        neighbor.type === 'AscendClassStart' ||
        Boolean(neighbor.ascendancyName)
      ) {
        continue;
      }
      ordered.push(neighborId);
      queue.push(neighborId);
      if (ordered.length >= count) break;
    }
  }

  return ordered;
}

function expectSnapshotParity(actual: CalcSnapshot, expected: CalcSnapshot): void {
  expect(actual.totalDps).toBe(expected.totalDps);
  expect(actual.life).toBe(expected.life);
  expect(actual.mana).toBe(expected.mana);
  expect(actual.energyShield).toBe(expected.energyShield);
  expect(actual.effectiveHealthPool).toBe(expected.effectiveHealthPool);
  expect(actual.int).toBe(expected.int);
  expect(actual.str).toBe(expected.str);
  expect(actual.dex).toBe(expected.dex);
}

function withSpecNodes(build: Build, nextNodes: number[]): Build {
  const spec = build.specs[build.activeSpec]!;
  return {
    ...build,
    specs: build.specs.map((s, idx) =>
      idx === build.activeSpec ? { ...spec, nodes: nextNodes } : s,
    ),
  };
}

describe('calcPerform — calculateNodeDeltas cloneCalcEnv fast path', () => {
  it('matches full calculateBuild bit-for-bit across add, multi-hop path add, and cascade remove with items', () => {
    const { tree, skills, items } = loadRealPacks();

    const sorceressClass =
      Object.values(tree.classes).find((c) => c.name === 'Sorceress') ??
      Object.values(tree.classes)[0]!;
    const connected = collectConnectedNodes(tree, sorceressClass.startNodeId, 6);
    expect(connected.length).toBeGreaterThanOrEqual(5);

    const [alloc1, alloc2, addSingle, addPathMid, addPathEnd] = connected as [
      number,
      number,
      number,
      number,
      number,
    ];

    const baseBuild = createEmptyBuild({
      name: 'Node Delta Parity Build',
      classId: sorceressClass.integerId,
      ascendancyId: sorceressClass.ascendancies[0]?.id ?? 'Stormweaver',
      treeVersion: '0_5',
    });
    baseBuild.level = 70;
    baseBuild.specs[0]!.nodes = [alloc1, alloc2];
    baseBuild.skillSets = [
      {
        groups: [
          {
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'ArcPlayer', level: 20, quality: 20, enabled: true }],
          },
        ],
      },
    ];
    baseBuild.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Storm Wand',
          'Withered Wand',
          'Implicits: 0',
          '40% increased Spell Damage',
          '+30 to maximum Mana',
        ].join('\n'),
      },
      '2': {
        id: 2,
        raw: [
          'Rarity: RARE',
          'Aegis Vest',
          'Hermit Garb',
          'Implicits: 0',
          '+60 to maximum Energy Shield',
          '+30% to Fire Resistance',
        ].join('\n'),
      },
    };
    baseBuild.itemSets = [
      {
        slots: {
          'Weapon 1': 1,
          'Body Armour': 2,
        },
      },
    ];

    const fullBaseline = calculateBuild(baseBuild, tree, skills, items);
    const fullAddSingle = calculateBuild(
      withSpecNodes(baseBuild, [alloc1, alloc2, addSingle]),
      tree,
      skills,
      items,
    );
    const fullAddPath = calculateBuild(
      withSpecNodes(baseBuild, [alloc1, alloc2, addPathMid, addPathEnd]),
      tree,
      skills,
      items,
    );
    const fullRemoveCascade = calculateBuild(
      withSpecNodes(baseBuild, []),
      tree,
      skills,
      items,
    );

    const report = calculateNodeDeltas(
      baseBuild,
      [
        { nodeId: addSingle, action: 'add' },
        // Intentionally include already-allocated `alloc2` in pathNodeIds to ensure no double-counting
        {
          nodeId: addPathEnd,
          action: 'add',
          pathNodeIds: [alloc2, addPathMid, addPathEnd],
        },
        {
          nodeId: alloc1,
          action: 'remove',
          pathNodeIds: [alloc1, alloc2],
        },
      ],
      tree,
      skills,
      items,
    );

    expectSnapshotParity(report.baseline, fullBaseline);
    expect(report.results).toHaveLength(3);

    const [resSingle, resPath, resRemove] = report.results as [
      (typeof report.results)[number],
      (typeof report.results)[number],
      (typeof report.results)[number],
    ];

    expectSnapshotParity(resSingle.snapshot, fullAddSingle);
    expect(resSingle.dpsDelta).toBe(fullAddSingle.totalDps - fullBaseline.totalDps);
    expect(resSingle.lifeDelta).toBe(fullAddSingle.life - fullBaseline.life);
    expect(resSingle.manaDelta).toBe(fullAddSingle.mana - fullBaseline.mana);
    expect(resSingle.esDelta).toBe(
      fullAddSingle.energyShield - fullBaseline.energyShield,
    );
    expect(resSingle.ehpDelta).toBe(
      fullAddSingle.effectiveHealthPool - fullBaseline.effectiveHealthPool,
    );

    expectSnapshotParity(resPath.snapshot, fullAddPath);
    expectSnapshotParity(resRemove.snapshot, fullRemoveCascade);
    expect(resRemove.ehpDelta).toBe(
      fullRemoveCascade.effectiveHealthPool - fullBaseline.effectiveHealthPool,
    );
  });
});
