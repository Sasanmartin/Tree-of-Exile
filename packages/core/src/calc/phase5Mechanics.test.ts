import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import { calculateBuild } from './calcPerform';
import type { ItemsPack, SkillsPack } from './types';

const REPO_ROOT = resolve(__dirname, '../../../../');
const PACKS_DIR = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5');

let tree: PassiveTreePack;
let skills: SkillsPack;
let items: ItemsPack;

function makeSorceressBuild(name: string, level = 80): Build {
  const sorc = Object.values(tree.classes).find((c) => c.name === 'Sorceress')!;
  const build = createEmptyBuild({
    name,
    classId: sorc.integerId,
    ascendancyId: 'Stormweaver',
    treeVersion: '0_5',
  });
  build.level = level;
  return build;
}

describe('Phase 5 mechanics — Spark, Orb of Storms, Ailments, Flasks/Charms, and Jewel Sockets', () => {
  beforeAll(() => {
    tree = JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf8')) as PassiveTreePack;
    skills = JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf8')) as SkillsPack;
    items = JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf8')) as ItemsPack;
  });

  it('scales Spark projectileCount and hits-per-cast (sparkHitsPerCast)', () => {
    const build1Hit = makeSorceressBuild('Spark 1 Hit', 85);
    build1Hit.skillSets = [
      {
        groups: [
          {
            label: 'Spark',
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'Spark', skillId: 'SparkPlayer', level: 20, quality: 20, enabled: true }],
          },
        ],
      },
    ];
    build1Hit.config['sparkHitsPerCast'] = 1;

    const snap1 = calculateBuild(build1Hit, tree, skills, items);
    expect(snap1.activeSkillName).toBe('Spark');
    expect(snap1.projectileCount).toBeGreaterThan(1);
    expect(snap1.hitsPerCast).toBe(1);
    expect(snap1.totalDps).toBeGreaterThan(0);

    const build3Hits: Build = {
      ...build1Hit,
      config: { sparkHitsPerCast: 3 },
    };
    const snap3 = calculateBuild(build3Hits, tree, skills, items);
    expect(snap3.hitsPerCast).toBe(3);
    expect(snap3.totalDps).toBeCloseTo(snap1.totalDps * 3, 1);

    // Clamps sparkHitsPerCast to actual projectileCount
    const buildOverCap: Build = {
      ...build1Hit,
      config: { sparkHitsPerCast: 99 },
    };
    const snapClamped = calculateBuild(buildOverCap, tree, skills, items);
    expect(snapClamped.hitsPerCast).toBe(snapClamped.projectileCount);
  });

  it('scales Orb of Storms DPS when orbOfStormsTriggerRate exceeds base castRate', () => {
    const buildBase = makeSorceressBuild('Orb Base', 80);
    buildBase.skillSets = [
      {
        groups: [
          {
            label: 'Orb of Storms',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'OrbOfStorms',
                skillId: 'OrbOfStormsPlayer',
                level: 20,
                quality: 0,
                enabled: true,
              },
            ],
          },
        ],
      },
    ];

    const snapBase = calculateBuild(buildBase, tree, skills, items);
    expect(snapBase.activeSkillName).toBe('Orb of Storms');
    expect(snapBase.totalDps).toBeGreaterThan(0);

    const fastTriggerRate = 6;
    const snapTriggered = calculateBuild(
      {
        ...buildBase,
        config: { orbOfStormsTriggerRate: fastTriggerRate },
      },
      tree,
      skills,
      items,
    );
    expect(snapTriggered.totalDps).toBeCloseTo(
      snapTriggered.averageDamage * fastTriggerRate,
      1,
    );
    expect(snapTriggered.totalDps).toBeGreaterThan(snapBase.totalDps * 3);
  });

  it('computes Ignite, Poison, Shock magnitude, and combinedDps cleanly', () => {
    const build = makeSorceressBuild('Ailments Test', 85);
    build.skillSets = [
      {
        groups: [
          {
            label: 'Arc Ailment',
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 20, quality: 20, enabled: true }],
          },
        ],
      },
    ];
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Ailment Wand',
          'Attuned Wand',
          'Implicits: 0',
          'All damage with hits contributes to Ignite',
          '50% increased Shock effect',
          '40% increased Ignite magnitude',
          'Adds 10 to 20 Chaos Damage to Spells',
          '100% chance to Poison on hit',
          '100% increased Poison magnitude',
        ].join('\n'),
      },
    };
    build.itemSets = [{ slots: { 'Weapon 1': 1 } }];

    const snap = calculateBuild(build, tree, skills, items);
    // 20 base * (1 + 0.50 Arc Q20 quality + 0.50 Wand) = 40%
    expect(snap.shockMagnitude).toBe(40);
    expect(snap.igniteDps).toBeGreaterThan(0);
    expect(snap.poisonDps).toBeGreaterThan(0);
    expect(snap.combinedDps).toBeCloseTo(
      snap.totalDps + snap.igniteDps + snap.bleedDps + snap.poisonDps,
      2,
    );
    expect(snap.breakdowns['Ailments']).toBeDefined();
    expect(snap.breakdowns['Ailments']!.rows.length).toBeGreaterThanOrEqual(4);
  });

  it('applies Charm buff resistances & Flask mods only when toggled active in build.config', () => {
    const build = makeSorceressBuild('Flask Charm Test', 50);
    build.skillSets = [
      {
        groups: [
          {
            label: 'Arc',
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 1, quality: 0, enabled: true }],
          },
        ],
      },
    ];
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: NORMAL',
          'Ruby Charm',
          'Implicits: 0',
          '+10% to Cold Resistance',
        ].join('\n'),
      },
    };
    build.itemSets = [{ slots: { 'Charm 1': 1 } }];

    const inactiveSnap = calculateBuild(build, tree, skills, items);
    expect(inactiveSnap.fireResist).toBe(-60);
    expect(inactiveSnap.coldResist).toBe(-60);

    const activeSnap = calculateBuild(
      {
        ...build,
        config: { charm1Active: true },
      },
      tree,
      skills,
      items,
    );
    // Ruby Charm intrinsic buff grants +25% Fire Res and explicit grants +10% Cold Res
    expect(activeSnap.fireResist).toBe(-35);
    expect(activeSnap.coldResist).toBe(-50);
  });

  it('applies socketed Jewel modifiers when allocated & socketed in activeSpec.sockets', () => {
    const jewelSocketNode = Object.values(tree.nodes).find(
      (n) => n.type === 'Socket' || n.isJewelSocket,
    )!;
    expect(jewelSocketNode).toBeDefined();

    const base = makeSorceressBuild('Jewel Socket Test', 50);
    base.specs[0]!.nodes = [jewelSocketNode.id];
    base.skillSets = [
      {
        groups: [
          {
            label: 'Arc',
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 10, quality: 0, enabled: true }],
          },
        ],
      },
    ];
    base.items = {
      '5': {
        id: 5,
        raw: [
          'Rarity: RARE',
          'Luminous Jewel',
          'Sapphire',
          'Implicits: 0',
          '+40 to maximum Energy Shield',
          '25% increased Lightning Damage',
        ].join('\n'),
      },
    };

    const unsocketed = calculateBuild(base, tree, skills, items);
    const socketedBuild: Build = {
      ...base,
      specs: [
        {
          ...base.specs[0]!,
          sockets: { [String(jewelSocketNode.id)]: 5 },
        },
      ],
    };
    const socketed = calculateBuild(socketedBuild, tree, skills, items);
    expect(socketed.energyShield).toBe(unsocketed.energyShield + 40);
    expect(socketed.totalDps).toBeGreaterThan(unsocketed.totalDps);
  });
});
