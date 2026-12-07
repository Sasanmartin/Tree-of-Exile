import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compute } from './calcPerform';
import type { GameData, ItemsPack, SkillsPack } from './types';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';

const REPO_ROOT = resolve(__dirname, '../../../../');
const PACKS_DIR = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5');

function loadRealGameData(): GameData {
  const tree = JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf-8')) as PassiveTreePack;
  const skills = JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf-8')) as SkillsPack;
  const items = JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf-8')) as ItemsPack;
  return { version: '0_5', tree, skills, items };
}

function makeBaseWeaponBuild(
  data: GameData,
  opts: {
    className: string;
    weaponRaw?: string;
    nodes?: number[];
    gemId: string;
    skillId: string;
    nameSpec: string;
    statSetIndex?: number;
    supportGems?: Array<{ gemId: string; skillId: string; nameSpec: string }>;
  },
): Build {
  const cls =
    Object.values(data.tree.classes).find((c) => c.name === opts.className) ??
    Object.values(data.tree.classes)[0]!;
  const build = createEmptyBuild({ name: `${opts.nameSpec} Test`, classId: cls.classId });
  build.level = 85;
  build.specs[0]!.nodes = opts.nodes ?? [cls.startNodeId];

  if (opts.weaponRaw) {
    build.items = {
      '1': { id: 1, raw: opts.weaponRaw },
    };
    build.itemSets[0]!.slots = { 'Weapon 1': 1 };
  }

  build.skillSets = [
    {
      id: 1,
      title: 'Default',
      groups: [
        {
          label: opts.nameSpec,
          enabled: true,
          mainActiveSkill: 1,
          includeInFullDPS: true,
          gems: [
            {
              gemId: opts.gemId,
              skillId: opts.skillId,
              nameSpec: opts.nameSpec,
              level: 20,
              quality: 20,
              enabled: true,
              ...(opts.statSetIndex !== undefined ? { statSetIndex: opts.statSetIndex } : {}),
            },
            ...(opts.supportGems ?? []).map((sup) => ({
              gemId: sup.gemId,
              skillId: sup.skillId,
              nameSpec: sup.nameSpec,
              level: 1,
              quality: 0,
              enabled: true,
            })),
          ],
        },
      ],
    },
  ];

  return build;
}

describe('Multi-StatSet / Skill Part Selection (A1)', () => {
  const data = loadRealGameData();

  it('switches Rolling Slam between default (statSetIndex 1), First Slam (2), and Second Slam (3)', () => {
    const maceRaw = [
      'Rarity: RARE',
      'Bastion Breaker',
      'Slim Mace',
      'Quality: 20',
      'Implicits: 0',
      '110% increased Physical Damage',
      'Adds 20 to 40 Physical Damage',
    ].join('\n');

    const baseArgs = {
      className: 'Warrior',
      weaponRaw: maceRaw,
      gemId: 'Metadata/Items/Gems/SkillGemRollingSlam',
      skillId: 'RollingSlamPlayer',
      nameSpec: 'Rolling Slam',
    };

    const s1 = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 1 }), data);
    const s2 = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 2 }), data);
    const s3 = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 3 }), data);

    // Default (omitted) equals statSetIndex 1
    const sDefault = compute(makeBaseWeaponBuild(data, { ...baseArgs }), data);
    expect(sDefault.averageDamage).toBeCloseTo(s1.averageDamage, 4);

    // First Slam has baseMultiplier 2.72 vs 1.0, Second Slam has baseMultiplier 5.43
    expect(s2.averageDamage).toBeGreaterThan(s1.averageDamage * 2.5);
    expect(s3.averageDamage).toBeGreaterThan(s2.averageDamage * 1.9);
  });

  it('switches Comet between base Cold (statSetIndex 1) and Fire-Infused Cold+Fire (statSetIndex 2)', () => {
    const baseArgs = {
      className: 'Witch',
      gemId: 'Metadata/Items/Gems/SkillGemComet',
      skillId: 'CometPlayer',
      nameSpec: 'Comet',
    };

    const baseComet = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 1 }), data);
    const fireInfused = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 2 }), data);

    expect(baseComet.coldMin).toBeGreaterThan(0);
    expect(baseComet.fireMin).toBe(0);

    // Fire-Infused adds Fire spell damage alongside Cold spell damage
    expect(fireInfused.coldMin).toBeGreaterThan(0);
    expect(fireInfused.fireMin).toBeGreaterThan(0);
    expect(fireInfused.averageDamage).toBeGreaterThan(baseComet.averageDamage * 1.6);
    expect(fireInfused.combinedDps).toBeGreaterThan(baseComet.combinedDps * 1.6);
  });

  it('evaluates Poisonburst Arrow Poison Burst (statSetIndex 2) with PoisonStacksMax and poison_duration_is_skill_duration', () => {
    const bowRaw = [
      'Rarity: RARE',
      'Venomspine Bow',
      'Composite Bow',
      'Quality: 20',
      'Implicits: 0',
      '110% increased Physical Damage',
      'Adds 20 to 40 Physical Damage',
      'Adds 15 to 35 Chaos Damage',
      '20% increased Attack Speed',
      '+400 to Accuracy Rating',
    ].join('\n');

    // Find Overwhelming Toxicity notable node on the real tree to verify PoisonStacksMax MORE 100
    const toxicNode = Object.values(data.tree.nodes).find(
      (n) => n.name === 'Overwhelming Toxicity',
    );
    expect(toxicNode).toBeDefined();

    const rangerClass = Object.values(data.tree.classes).find((c) => c.name === 'Ranger')!;
    const baseArgs = {
      className: 'Ranger',
      weaponRaw: bowRaw,
      nodes: [rangerClass.startNodeId, toxicNode!.id],
      gemId: 'Metadata/Items/Gems/SkillGemPoisonBurstArrow',
      skillId: 'PoisonBurstArrowPlayer',
      nameSpec: 'Poisonburst Arrow',
      supportGems: [
        {
          gemId: 'Metadata/Items/Gems/SkillGemRapidAttacksSupport',
          skillId: 'SupportRapidAttacksPlayer',
          nameSpec: 'Rapid Attacks I',
        },
      ],
    };

    const arrowPart = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 1 }), data);
    const burstPart = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 2 }), data);

    expect(arrowPart.poisonDps).toBe(0);
    expect(burstPart.poisonDps).toBeGreaterThan(0);
    expect(burstPart.combinedDps).toBeCloseTo(burstPart.totalDps + burstPart.poisonDps, 3);

    // Removing Overwhelming Toxicity cuts poison stacks in half (MORE 100% -> 2 stacks vs 1 stack)
    const noNodeBurst = compute(
      makeBaseWeaponBuild(data, { ...baseArgs, nodes: [rangerClass.startNodeId], statSetIndex: 2 }),
      data,
    );
    expect(burstPart.poisonDps).toBeGreaterThan(noNodeBurst.poisonDps * 1.5);
  });

  it('safely falls back to statSets[0] for out-of-range statSetIndex and propagates through Full DPS', () => {
    const baseArgs = {
      className: 'Witch',
      gemId: 'Metadata/Items/Gems/SkillGemComet',
      skillId: 'CometPlayer',
      nameSpec: 'Comet',
    };

    const s1 = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 1 }), data);
    const sOutOfRange = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 99 }), data);
    expect(sOutOfRange.averageDamage).toBeCloseTo(s1.averageDamage, 4);
    expect(sOutOfRange.fireMin).toBe(0);

    const buildMulti = makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 2 });
    buildMulti.skillSets[0]!.groups.push({
      label: 'Comet Base',
      enabled: true,
      mainActiveSkill: 1,
      includeInFullDPS: true,
      gems: [
        {
          gemId: baseArgs.gemId,
          skillId: baseArgs.skillId,
          nameSpec: baseArgs.nameSpec,
          level: 20,
          quality: 20,
          enabled: true,
          statSetIndex: 1,
        },
      ],
    });

    const multiSnap = compute(buildMulti, data);
    const s2 = compute(makeBaseWeaponBuild(data, { ...baseArgs, statSetIndex: 2 }), data);
    expect(multiSnap.fullDps).toBeCloseTo(s2.combinedDps + s1.combinedDps, 1);
  });
});
