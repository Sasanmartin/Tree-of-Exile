import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { calculateBuild } from './calcPerform';
import type { ItemsPack, SkillsPack } from './types';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';

const REPO_ROOT = resolve(__dirname, '../../../../');
const PACKS_DIR = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5');

function loadRealPacks(): {
  tree: PassiveTreePack;
  skills: SkillsPack;
  items: ItemsPack;
} {
  return {
    tree: JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf-8')) as PassiveTreePack,
    skills: JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf-8')) as SkillsPack,
    items: JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf-8')) as ItemsPack,
  };
}

function makeDualWeaponBuild(tree: PassiveTreePack): {
  build: Build;
  ws1NodeId: number;
  ws2NodeId: number;
} {
  const sorceressClass = Object.values(tree.classes).find((c) => c.name === 'Witch') ?? Object.values(tree.classes)[0]!;
  const startId = sorceressClass.startNodeId;
  const startNeighbors = tree.nodes[String(startId)]!.linkedId;
  const ws1NodeId = startNeighbors[0]!;
  const ws2NodeId = startNeighbors[1] ?? startNeighbors[0]!;

  const build = createEmptyBuild({ name: 'Dual Weapon Set Test', classId: sorceressClass.classId });
  build.level = 60;
  build.activeWeaponSet = 1;
  build.specs[0]!.nodes = ws1NodeId === ws2NodeId ? [startId, ws1NodeId] : [startId, ws1NodeId, ws2NodeId];
  build.specs[0]!.weaponSet1 = [ws1NodeId];
  build.specs[0]!.weaponSet2 = ws2NodeId === ws1NodeId ? [] : [ws2NodeId];

  build.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Set1 Wand',
        'Attuned Wand',
        'Implicits: 0',
        '+2 to Level of all Spell Skills',
        '80% increased Spell Damage',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Set2 Wand',
        'Attuned Wand',
        'Implicits: 0',
        '+5 to Level of all Lightning Spell Skills',
        '150% increased Lightning Damage',
        '25% increased Cast Speed',
      ].join('\n'),
    },
  };
  build.itemSets = [
    {
      slots: {
        'Weapon 1': 1,
        'Weapon 1 Swap': 2,
      },
    },
  ];
  build.skillSets = [
    {
      groups: [
        {
          label: 'Arc',
          enabled: true,
          mainActiveSkill: 1,
          includeInFullDPS: true,
          weaponSet: 1,
          gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 10, quality: 0, enabled: true }],
        },
        {
          label: 'Spark',
          enabled: true,
          mainActiveSkill: 1,
          includeInFullDPS: true,
          weaponSet: 2,
          gems: [{ gemId: 'Spark', skillId: 'SparkPlayer', level: 10, quality: 0, enabled: true }],
        },
      ],
    },
  ];

  return { build, ws1NodeId, ws2NodeId };
}

describe('Per-skill Weapon Set binding & multi-set Full DPS evaluation', () => {
  const { tree, skills, items } = loadRealPacks();

  it('switches activeWeaponSet automatically when the main skill is explicitly bound to Set 2', () => {
    const { build } = makeDualWeaponBuild(tree);
    build.activeWeaponSet = 1;
    build.skillSets[0]!.groups[0]!.weaponSet = 2;

    const snapBoundSet2 = calculateBuild(build, tree, skills, items);
    expect(snapBoundSet2.activeWeaponSet).toBe(2);

    // Compare against Auto + toolbar Set 1 (weaker wand)
    build.skillSets[0]!.groups[0]!.weaponSet = 'auto';
    const snapAutoSet1 = calculateBuild(build, tree, skills, items);
    expect(snapAutoSet1.activeWeaponSet).toBe(1);
    expect(snapBoundSet2.totalDps).toBeGreaterThan(snapAutoSet1.totalDps);

    // When Auto follows toolbar Set 2, DPS matches explicit Set 2 binding
    build.activeWeaponSet = 2;
    const snapAutoSet2 = calculateBuild(build, tree, skills, items);
    expect(snapAutoSet2.activeWeaponSet).toBe(2);
    expect(snapBoundSet2.totalDps).toBeCloseTo(snapAutoSet2.totalDps, 4);
  });

  it('evaluates Full DPS groups independently on their bound Weapon Set 1 vs Weapon Set 2', () => {
    const { build } = makeDualWeaponBuild(tree);

    const dualSetSnap = calculateBuild(build, tree, skills, items);
    expect(dualSetSnap.activeWeaponSet).toBe(1);
    expect(dualSetSnap.fullDpsSkills).toHaveLength(2);
    expect(dualSetSnap.fullDpsSkills?.[0]?.weaponSet).toBe(1);
    expect(dualSetSnap.fullDpsSkills?.[1]?.weaponSet).toBe(2);

    // Re-run with Spark forced to weaker Weapon Set 1 and verify its Full DPS contribution drops
    const bothSet1Build: Build = structuredClone(build);
    bothSet1Build.skillSets[0]!.groups[1]!.weaponSet = 1;
    const bothSet1Snap = calculateBuild(bothSet1Build, tree, skills, items);

    expect(bothSet1Snap.fullDpsSkills?.[1]?.weaponSet).toBe(1);
    expect(dualSetSnap.fullDpsSkills![1]!.totalDps).toBeGreaterThan(
      bothSet1Snap.fullDpsSkills![1]!.totalDps,
    );
    expect(dualSetSnap.fullDps).toBeGreaterThan(bothSet1Snap.fullDps);
  });
});
