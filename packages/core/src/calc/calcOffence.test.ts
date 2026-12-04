// Ported from src/Modules/CalcOffence.lua and src/Data/Skills/act_int.lua @ bb52d6b

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import {
  KeywordFlag,
  ModFlag,
  SkillType,
  type SkillsPack,
} from './types';
import { calculateBuild } from './calcOffence';

const REPO_ROOT = resolve(__dirname, '../../../../');
const TREE_PACK_PATH = resolve(
  REPO_ROOT,
  'apps/desktop/public/packs/0_5/tree.json',
);
const SKILLS_PACK_PATH = resolve(
  REPO_ROOT,
  'apps/desktop/public/packs/0_5/skills.json',
);

/**
 * Upstream PoB 2 @ bb52d6b ArcPlayer + Support Gems reference pack
 * (from src/Data/Skills/act_int.lua#L194-L283 and src/Data/Skills/sup_int.lua#L2138-L2213).
 * Used as a baseline and merged with apps/desktop/public/packs/0_5/skills.json when present.
 */
function createArcReferenceSkillsPack(): SkillsPack {
  return {
    version: '0.5',
    pob2Commit: 'bb52d6b',
    extractedAt: '2026-10-27T00:00:00Z',
    defaultHighPrecision: 1,
    characterConstants: {
      life_per_level: 12,
      mana_per_level: 4,
      base_critical_hit_damage_bonus: 100,
    },
    gameConstants: {
      SkillDamageBaseEffectiveness: 1,
    },
    highPrecisionMods: {},
    skillStatMap: {
      spell_minimum_base_lightning_damage: [
        { mods: [{ name: 'LightningMin', type: 'BASE', value: null }] },
      ],
      spell_maximum_base_lightning_damage: [
        { mods: [{ name: 'LightningMax', type: 'BASE', value: null }] },
      ],
      number_of_chains: [
        { mods: [{ name: 'BeamChainCountMax', type: 'BASE', value: null }] },
      ],
      'arc_damage_+%_final_from_infusion_consumption': [
        {
          mods: [
            {
              name: 'Damage',
              type: 'MORE',
              value: null,
              tags: [{ type: 'Condition', var: 'ArcLightningInfused' }],
            },
          ],
        },
      ],
      arc_chains_gained_from_infusion_consumption: [
        {
          mods: [
            {
              name: 'BeamChainCountMax',
              type: 'BASE',
              value: null,
              tags: [{ type: 'Condition', var: 'ArcLightningInfused' }],
            },
          ],
        },
      ],
      'shock_effect_+%': [
        { mods: [{ name: 'EnemyShockMagnitude', type: 'INC', value: null }] },
      ],
      'support_controlled_destruction_spell_damage_+%_final': [
        {
          mods: [
            {
              name: 'Damage',
              type: 'MORE',
              value: null,
              flags: ModFlag.Hit,
            },
          ],
        },
      ],
      global_cannot_crit: [
        { mods: [{ name: 'CannotCrit', type: 'FLAG', value: true }] },
      ],
      'support_slow_cast_cast_speed_+%_final': [
        {
          mods: [
            {
              name: 'Speed',
              type: 'MORE',
              value: null,
              flags: ModFlag.Cast,
            },
          ],
        },
      ],
      'support_slow_cast_spell_damage_+%_final': [
        { mods: [{ name: 'Damage', type: 'MORE', value: null }] },
      ],
      'supported_lightning_skill_gem_level_+': [
        {
          mods: [
            {
              name: 'GemLevel',
              type: 'BASE',
              value: null,
              tags: [{ type: 'SkillType', skillType: SkillType.Lightning }],
            },
          ],
        },
      ],
    },
    gems: {
      ArcPlayer: {
        id: 'ArcPlayer',
        name: 'Arc',
        grantedEffectId: 'ArcPlayer',
        tags: {
          intelligence: true,
          spell: true,
          chaining: true,
          lightning: true,
          grants_active_skill: true,
        },
         tagString: 'Spell, Chaining, Lightning',
        reqStr: 0,
        reqDex: 0,
        reqInt: 100,
        naturalMaxLevel: 20,
      },
      SupportControlledDestructionPlayer: {
        id: 'SupportControlledDestructionPlayer',
        name: 'Controlled Destruction',
        grantedEffectId: 'SupportControlledDestructionPlayer',
        tags: {
          intelligence: true,
          support: true,
        },
        tagString: 'Support, Spell',
        reqStr: 0,
        reqDex: 0,
        reqInt: 100,
        naturalMaxLevel: 1,
      },
      SupportConsideredCastingPlayer: {
        id: 'SupportConsideredCastingPlayer',
        name: 'Considered Casting',
        grantedEffectId: 'SupportConsideredCastingPlayer',
        tags: {
          intelligence: true,
          support: true,
        },
        tagString: 'Support, Spell',
        reqStr: 0,
        reqDex: 0,
        reqInt: 100,
        naturalMaxLevel: 1,
      },
      SupportLightningMasteryPlayer: {
        id: 'SupportLightningMasteryPlayer',
        name: 'Lightning Mastery',
        grantedEffectId: 'SupportLightningMasteryPlayer',
        tags: {
          intelligence: true,
          lightning: true,
          support: true,
        },
        tagString: 'Support, Lightning',
        reqStr: 0,
        reqDex: 0,
        reqInt: 100,
        naturalMaxLevel: 1,
      },
    },
    skills: {
      ArcPlayer: {
        id: 'ArcPlayer',
        name: 'Arc',
        support: false,
        castTime: 1.1,
        skillTypes: {
          [SkillType.Spell]: true,
          [SkillType.Damage]: true,
          [SkillType.Chains]: true,
          [SkillType.Projectile]: true,
          [SkillType.Lightning]: true,
          [SkillType.Triggerable]: true,
          [SkillType.Multicastable]: true,
          [SkillType.Unleashable]: true,
        },
        qualityStats: [['number_of_chains', 0.1]],
        levels: {
          '1': { critChance: 9, levelRequirement: 1, cost: { Mana: 8 }, values: [] },
          '10': { critChance: 9, levelRequirement: 36, cost: { Mana: 33 }, values: [] },
          '20': { critChance: 9, levelRequirement: 90, cost: { Mana: 81 }, values: [] },
          '21': { critChance: 9, levelRequirement: 92, cost: { Mana: 86 }, values: [] },
          '22': { critChance: 9, levelRequirement: 94, cost: { Mana: 91 }, values: [] },
          '23': { critChance: 9, levelRequirement: 96, cost: { Mana: 98 }, values: [] },
          '24': { critChance: 9, levelRequirement: 98, cost: { Mana: 105 }, values: [] },
          '25': { critChance: 9, levelRequirement: 100, cost: { Mana: 112 }, values: [] },
        },
        statSets: [
          {
            label: 'Arc',
            baseEffectiveness: 1.6699999570847,
            incrementalEffectiveness: 0.13500000536442,
            damageIncrementalEffectiveness: 0.0063000000081956,
            baseFlags: {
              spell: true,
              projectile: true,
              lightning: true,
            },
            constantStats: [
              ['arc_damage_+%_final_from_infusion_consumption', 200],
              ['arc_chains_gained_from_infusion_consumption', 6],
              ['shock_effect_+%', 50],
            ],
            stats: [
              'spell_minimum_base_lightning_damage',
              'spell_maximum_base_lightning_damage',
              'number_of_chains',
            ],
            levels: {
              '1': {
                levelRequirement: 1,
                actorLevel: 1,
                statInterpolation: [1, 1, 1],
                values: [1, 13, 5],
              },
              '10': {
                levelRequirement: 36,
                actorLevel: 36,
                statInterpolation: [1, 1, 1],
                values: [6, 111, 7],
              },
              '20': {
                levelRequirement: 90,
                actorLevel: 90,
                statInterpolation: [1, 1, 1],
                values: [20, 386, 9],
              },
              '21': {
                levelRequirement: 92,
                actorLevel: 92,
                statInterpolation: [1, 1, 1],
                values: [23, 440, 9],
              },
              '22': {
                levelRequirement: 94,
                actorLevel: 94,
                statInterpolation: [1, 1, 1],
                values: [26, 497, 9],
              },
              '23': {
                levelRequirement: 96,
                actorLevel: 96,
                statInterpolation: [1, 1, 1],
                values: [30, 565, 9],
              },
              '24': {
                levelRequirement: 98,
                actorLevel: 98,
                statInterpolation: [1, 1, 1],
                values: [34, 642, 10],
              },
              '25': {
                levelRequirement: 100,
                actorLevel: 100,
                statInterpolation: [1, 1, 1],
                values: [38, 729, 10],
              },
            },
          },
        ],
      },
      SupportControlledDestructionPlayer: {
        id: 'SupportControlledDestructionPlayer',
        name: 'Controlled Destruction',
        support: true,
        requireSkillTypes: [SkillType.Damage, SkillType.Spell, SkillType.AND],
        addSkillTypes: [],
        excludeSkillTypes: [],
        levels: {
          '1': { levelRequirement: 0, values: [] },
        },
        statSets: [
          {
            label: 'Controlled Destruction',
            baseFlags: {},
            constantStats: [
              ['support_controlled_destruction_spell_damage_+%_final', 25],
            ],
            stats: ['global_cannot_crit'],
            levels: {
              '1': { levelRequirement: 0, actorLevel: 1, values: [] },
            },
          },
        ],
      },
      SupportConsideredCastingPlayer: {
        id: 'SupportConsideredCastingPlayer',
        name: 'Considered Casting',
        support: true,
        requireSkillTypes: [SkillType.Spell],
        addSkillTypes: [],
        excludeSkillTypes: [],
        levels: {
          '1': {
            levelRequirement: 0,
            manaMultiplier: 15,
            values: [],
          } as unknown as import('./types').SkillLevelData,
        },
        statSets: [
          {
            label: 'Considered Casting',
            baseFlags: {},
            constantStats: [
              ['support_slow_cast_cast_speed_+%_final', -15],
              ['support_slow_cast_spell_damage_+%_final', 35],
            ],
            stats: [],
            levels: {
              '1': { levelRequirement: 0, actorLevel: 1, values: [] },
            },
          },
        ],
      },
      SupportLightningMasteryPlayer: {
        id: 'SupportLightningMasteryPlayer',
        name: 'Lightning Mastery',
        support: true,
        requireSkillTypes: [SkillType.Lightning],
        addSkillTypes: [],
        excludeSkillTypes: [],
        levels: {
          '1': { levelRequirement: 0, values: [] },
        },
        statSets: [
          {
            label: 'Lightning Mastery',
            baseFlags: {},
            constantStats: [['supported_lightning_skill_gem_level_+', 1]],
            stats: [],
            levels: {
              '1': { levelRequirement: 0, actorLevel: 1, values: [] },
            },
          },
        ],
      },
    },
  };
}

function collectConnectedTreeNodes(
  tree: PassiveTreePack,
  startNodeId: number,
  count: number,
): number[] {
  const visited = new Set<number>([startNodeId]);
  const queue: number[] = [startNodeId];
  const collected: number[] = [];

  while (queue.length > 0 && collected.length < count) {
    const curr = queue.shift()!;
    const rawNode = tree.nodes[String(curr)];
    if (!rawNode) continue;

    if (curr !== startNodeId) {
      collected.push(curr);
    }

    const neighbors = (rawNode as unknown as { linkedId?: number[] }).linkedId ?? [];
    for (const nb of neighbors) {
      if (visited.has(nb)) continue;
      const nbNode = tree.nodes[String(nb)];
      if (
        !nbNode ||
        nbNode.ascendancyName ||
        nbNode.type === 'ClassStart' ||
        nbNode.type === 'AscendClassStart' ||
        nbNode.isOnlyImage ||
        nbNode.type === 'OnlyImage'
      ) {
        continue;
      }
      visited.add(nb);
      queue.push(nb);
    }
  }

  return collected;
}

describe('CalcOffence — 6-Rung Arc Difficulty Ladder (PoB 2 @ bb52d6b)', () => {
  let tree: PassiveTreePack;
  let skills: SkillsPack;
  let sorceressClassId: number;
  let sorceressStartNodeId: number;

  beforeAll(() => {
    const rawTree = readFileSync(TREE_PACK_PATH, 'utf-8');
    tree = JSON.parse(rawTree) as PassiveTreePack;

    const refPack = createArcReferenceSkillsPack();
    if (existsSync(SKILLS_PACK_PATH)) {
      const diskPack = JSON.parse(
        readFileSync(SKILLS_PACK_PATH, 'utf-8'),
      ) as SkillsPack;
      skills = {
        ...refPack,
        ...diskPack,
        characterConstants: {
          ...refPack.characterConstants,
          ...diskPack.characterConstants,
        },
        gameConstants: {
          ...refPack.gameConstants,
          ...diskPack.gameConstants,
        },
        skillStatMap: {
          ...refPack.skillStatMap,
          ...diskPack.skillStatMap,
        },
        gems: {
          ...refPack.gems,
          ...diskPack.gems,
        },
        skills: {
          ...refPack.skills,
          ...diskPack.skills,
        },
      };
    } else {
      skills = refPack;
    }

    // Locate Sorceress in 0_5/tree.json (classId 7, startNodeId 54447)
    const sorcEntry = Object.entries(tree.classes).find(
      ([, c]) => c.name === 'Sorceress',
    );
    expect(sorcEntry).toBeDefined();
    sorceressClassId = Number(sorcEntry![0]);
    sorceressStartNodeId = sorcEntry![1].startNodeId;
  });

  function createSorceressArcBuild(level = 1): Build {
    const build = createEmptyBuild({
      name: 'Sorceress Arc Ladder',
      classId: sorceressClassId,
      ascendancyId: '',
    });
    build.level = level;
    build.specs[0]!.nodes = [sorceressStartNodeId];
    build.skillSets[0]!.groups = [
      {
        label: 'Main Arc Link',
        enabled: true,
        mainActiveSkill: 1,
        gems: [
          {
            nameSpec: 'Arc',
            skillId: 'ArcPlayer',
            gemId: 'ArcPlayer',
            level: 1,
            quality: 0,
            enabled: true,
          },
        ],
      },
    ];
    build.mainSocketGroup = 1;
    build.config = { disableCampaignQuests: true, enemyElementalResist: 0 };
    return build;
  }

  it('Rung 1: Naked Level 1 Sorceress + Arc Level 1 matches PoB 2 base constants and damage', () => {
    const build = createSorceressArcBuild(1);
    const snap = calculateBuild(build, tree, skills);

    // Base attributes for Sorceress: 7 Str, 7 Dex, 15 Int
    expect(snap.str).toBe(7);
    expect(snap.dex).toBe(7);
    expect(snap.int).toBe(15);

    // Base pools:
    // Life = 16 + 12 * 1 + 2 * 7 = 42
    // Mana = 30 + 4 * 1 + 2 * 15 = 64
    expect(snap.life).toBe(42);
    expect(snap.mana).toBe(64);
    expect(snap.energyShield).toBe(0);

    // Arc Level 1: 1 to 13 Lightning Damage, 5 Chains, 8 Mana Cost, 1.1s Cast Time, 9% Crit Chance, 2.0x Crit Multi
    expect(snap.activeSkillId).toBe('ArcPlayer');
    expect(snap.activeSkillName).toBe('Arc');
    expect(snap.lightningMin).toBe(1);
    expect(snap.lightningMax).toBe(13);
    expect(snap.numberOfChains).toBe(5);
    expect(snap.manaCost).toBe(8);
    expect(snap.castTime).toBe(1.1);
    expect(snap.castRate).toBeCloseTo(0.91, 2);
    expect(snap.critChance).toBe(9);
    expect(snap.critMultiplier).toBe(2);

    // Average Hit = 7 * (1 - 0.09 + 0.09 * 2.0) = 7 * 1.09 = 7.63
    // Total DPS = 7.63 * (1 / 1.1) = 6.94
    expect(snap.averageHit).toBeCloseTo(7.63, 2);
    expect(snap.totalDps).toBeCloseTo(6.94, 2);
  });

  it('Rung 2: Arc Level 20 + 20% Quality scales base Lightning damage, Mana cost, and adds +2 Chains from quality', () => {
    const build = createSorceressArcBuild(90);
    const arcGem = build.skillSets[0]!.groups[0]!.gems[0]!;
    arcGem.level = 20;
    arcGem.quality = 20;

    const snap = calculateBuild(build, tree, skills);

    // Level 90 Sorceress base Life & Mana
    expect(snap.life).toBe(16 + 12 * 90 + 2 * 7); // 1110
    expect(snap.mana).toBe(30 + 4 * 90 + 2 * 15); // 420

    // Arc Level 20: 20 to 386 Lightning Damage (avg 203), 9 base chains + 2 quality chains = 11 chains, 81 Mana cost
    expect(snap.lightningMin).toBe(20);
    expect(snap.lightningMax).toBe(386);
    expect(snap.numberOfChains).toBe(11);
    expect(snap.manaCost).toBe(81);

    // Average Hit = 203 * 1.09 = 221.27
    // Total DPS = 221.27 / 1.1 = 201.16
    expect(snap.averageHit).toBeCloseTo(221.27, 2);
    expect(snap.totalDps).toBeCloseTo(201.16, 1);
  });

  it('Rung 3: Arc Level 20 + Support Gems (Controlled Destruction, Considered Casting, Lightning Mastery)', () => {
    const build = createSorceressArcBuild(90);
    const group = build.skillSets[0]!.groups[0]!;
    group.gems[0]!.level = 20;
    group.gems[0]!.quality = 20;

    group.gems.push(
      {
        nameSpec: 'Controlled Destruction',
        skillId: 'SupportControlledDestructionPlayer',
        gemId: 'SupportControlledDestructionPlayer',
        level: 1,
        quality: 0,
        enabled: true,
      },
      {
        nameSpec: 'Considered Casting',
        skillId: 'SupportConsideredCastingPlayer',
        gemId: 'SupportConsideredCastingPlayer',
        level: 1,
        quality: 0,
        enabled: true,
      },
      {
        nameSpec: 'Lightning Mastery',
        skillId: 'SupportLightningMasteryPlayer',
        gemId: 'SupportLightningMasteryPlayer',
        level: 1,
        quality: 0,
        enabled: true,
      },
    );

    const snap = calculateBuild(build, tree, skills);

    expect(snap.supportedGems).toEqual([
      'Controlled Destruction',
      'Considered Casting',
      'Lightning Mastery',
    ]);

    // Controlled Destruction sets CannotCrit -> critChance = 0%
    expect(snap.critChance).toBe(0);

    // Considered Casting applies 15% less cast speed: 1 / 1.1 * 0.85 = 0.7727 -> 0.77 casts/sec
    expect(snap.castRate).toBeCloseTo(0.77, 2);

    // Lightning Mastery raises Arc from Level 20 (20..386) to Level 21 (23..440)
    // Multiplied by Controlled Destruction (1.25x MORE) * Considered Casting (1.35x MORE) = 1.6875x MORE
    // Min = round(23 * 1.6875) = 39, Max = round(440 * 1.6875) = 742 -> Avg = (39 + 742) / 2 = 390.5
    expect(snap.lightningMin).toBe(39);
    expect(snap.lightningMax).toBe(742);
    expect(snap.averageHit).toBeCloseTo(390.5, 1);
    expect(snap.totalDps).toBeGreaterThan(299);
  });

  it('Rung 4: 30 allocated passive nodes on real 0_5/tree.json increase Intelligence, Mana, Energy Shield, and DPS', () => {
    const baseBuild = createSorceressArcBuild(50);
    baseBuild.skillSets[0]!.groups[0]!.gems[0]!.level = 20;
    const baseSnap = calculateBuild(baseBuild, tree, skills);

    const treeBuild = createSorceressArcBuild(50);
    treeBuild.skillSets[0]!.groups[0]!.gems[0]!.level = 20;

    // Allocate 30 connected passive nodes from Sorceress startNodeId (54447)
    const connected30 = collectConnectedTreeNodes(tree, sorceressStartNodeId, 30);
    expect(connected30.length).toBe(30);
    treeBuild.specs[0]!.nodes = [sorceressStartNodeId, ...connected30];
    treeBuild.specs[0]!.attributeOverrides.int = connected30.filter(
      (id) => tree.nodes[String(id)]?.isAttribute,
    );

    const treeSnap = calculateBuild(treeBuild, tree, skills);

    // Allocated travel nodes grant Intelligence (+5 per attribute node), increasing Int and Mana
    expect(treeSnap.int).toBeGreaterThan(baseSnap.int);
    expect(treeSnap.mana).toBeGreaterThan(baseSnap.mana);
    expect(treeSnap.totalDps).toBeGreaterThan(baseSnap.totalDps);

    // Verify Tree sources appear in StatBreakdowns
    const intTreeRows = treeSnap.breakdowns['Int']!.rows.filter((r) =>
      r.source.startsWith('Tree:'),
    );
    expect(intTreeRows.length).toBeGreaterThan(0);

    const dpsTreeRows = treeSnap.breakdowns['TotalDPS']!.rows.filter((r) =>
      r.source.startsWith('Tree:'),
    );
    expect(dpsTreeRows.length).toBeGreaterThan(0);
  });

  it('Rung 5: Stormweaver Ascendancy + Config toggles (ArcLightningInfused, enemyIsShocked, arcaneSurge)', () => {
    const build = createSorceressArcBuild(75);
    build.skillSets[0]!.groups[0]!.gems[0]!.level = 20;
    build.skillSets[0]!.groups[0]!.gems[0]!.quality = 20;

    // Baseline without Stormweaver or Config toggles
    const unbuffed = calculateBuild(build, tree, skills);
    expect(unbuffed.numberOfChains).toBe(11);

    // Allocate Stormweaver ascendancy nodes:
    // 40721 (Stormweaver start), 25618 (+12% Spell Crit), 65413 (+12% Spell Crit), 8867 (Constant Gale: You have Arcane Surge)
    build.specs[0]!.ascendancyId = 'Stormweaver';
    build.specs[0]!.nodes.push(40721, 25618, 65413, 8867);

    // Enable ArcLightningInfused (+6 chains, 200% MORE damage) and enemyIsShocked (20% increased Lightning Damage taken)
    build.config = {
      disableCampaignQuests: true,
      enemyElementalResist: 0,
      ArcLightningInfused: true,
      enemyIsShocked: true,
      arcaneSurge: true,
    };

    const buffed = calculateBuild(build, tree, skills);

    // +6 chains from Lightning Infusion: 11 + 6 = 17 chains
    expect(buffed.numberOfChains).toBe(17);

    // +24% increased Spell Crit Chance from Stormweaver nodes: 9 * 1.24 = 11.16%
    expect(buffed.critChance).toBeCloseTo(11.16, 2);

    // Arcane Surge grants 15% increased Cast Speed: (1 / 1.1) * 1.15 = 1.045455 casts/sec
    expect(buffed.castRate).toBeCloseTo(1.0455, 3);

    // 200% MORE damage (3.0x) * 1.2x Shocked enemy = 3.6x hit damage!
    expect(buffed.averageHit).toBeGreaterThan(unbuffed.averageHit * 3.5);
    expect(buffed.totalDps).toBeGreaterThan(unbuffed.totalDps * 3.9);
  });

  it('Rung 6: Full 80-point Level 85 Stormweaver build + equipped Wand & Focus items + full 13-stat Breakdown Inspector verification', () => {
    const build = createSorceressArcBuild(85);
    const connected76 = collectConnectedTreeNodes(tree, sorceressStartNodeId, 76);
    expect(connected76.length).toBe(76);

    // 76 main tree nodes + 4 Stormweaver ascendancy nodes = 80 allocated passives
    build.specs[0]!.ascendancyId = 'Stormweaver';
    build.specs[0]!.nodes = [
      sorceressStartNodeId,
      ...connected76,
      40721,
      25618,
      65413,
      8867,
      39640,
    ];
    build.specs[0]!.attributeOverrides.int = connected76.filter(
      (id) => tree.nodes[String(id)]?.isAttribute,
    );

    const group = build.skillSets[0]!.groups[0]!;
    group.gems[0]!.level = 20;
    group.gems[0]!.quality = 20;
    group.gems.push({
      nameSpec: 'Considered Casting',
      skillId: 'SupportConsideredCastingPlayer',
      gemId: 'SupportConsideredCastingPlayer',
      level: 1,
      quality: 0,
      enabled: true,
    });

    build.config = {
      disableCampaignQuests: true,
      enemyElementalResist: 0,
      ArcLightningInfused: true,
      enemyIsShocked: true,
      usePowerCharges: true,
    };

    // Equip a high-end Caster Wand in Weapon 1 and an Energy Shield Focus in Weapon 2
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Tempest Spire',
          'Attuned Wand',
          'Implicits: 1',
          '35% increased Spell Damage',
          '+3 to Level of all Lightning Spell Skills',
          '60% increased Lightning Damage',
          '25% increased Cast Speed',
          '+35 to Intelligence',
          '+120 to maximum Mana',
          'Enemies you Shock have 15% reduced Movement Speed while Blinded',
        ].join('\n'),
      },
      '2': {
        id: 2,
        raw: [
          'Rarity: RARE',
          'Mind Ward',
          'Crystal Focus',
          'Energy Shield: 150',
          'Implicits: 0',
          '40% increased Spell Damage',
          '30% increased Critical Hit Chance for Spells',
          '25% increased Critical Damage Bonus',
          '+25 to Intelligence',
          '+50 to maximum Life',
        ].join('\n'),
      },
    };
    build.itemSets[0]!.slots = {
      'Weapon 1': 1,
      'Weapon 2': 2,
    };

    const snap = calculateBuild(build, tree, skills);

    // Verify item + tree scaling
    expect(snap.int).toBeGreaterThan(200);
    expect(snap.life).toBeGreaterThan(1050);
    expect(snap.mana).toBeGreaterThan(850);
    expect(snap.energyShield).toBeGreaterThanOrEqual(150);
    expect(snap.numberOfChains).toBe(17);
    expect(snap.totalDps).toBeGreaterThan(2500);

    // Verify unsupported line tracking caught the custom unrecognized line on the Wand
    expect(snap.unsupportedLineCount).toBeGreaterThanOrEqual(1);
    expect(
      snap.unsupportedMods.some((u) =>
        u.line.includes('reduced Movement Speed while Blinded'),
      ),
    ).toBe(true);

    // Verify all 13 Breakdown Inspector entries are populated with formulaLines and contributor rows
    const expectedBreakdownKeys = [
      'TotalDPS',
      'LightningDamage',
      'CastSpeed',
      'CritChance',
      'CritMultiplier',
      'Chains',
      'ManaCost',
      'Life',
      'Mana',
      'EnergyShield',
      'Int',
      'Dex',
      'Str',
    ];
    for (const key of expectedBreakdownKeys) {
      const bd = snap.breakdowns[key];
      expect(bd, `Breakdown "${key}" should exist`).toBeDefined();
      expect(bd!.formulaLines.length).toBeGreaterThan(0);
      expect(bd!.rows.length).toBeGreaterThan(0);
    }

    // Verify Item sources appear in LightningDamage and Mana breakdowns
    expect(
      snap.breakdowns['LightningDamage']!.rows.some((r) =>
        r.source.includes('Tempest Spire'),
      ),
    ).toBe(true);
    expect(
      snap.breakdowns['Mana']!.rows.some((r) =>
        r.source.includes('Tempest Spire'),
      ),
    ).toBe(true);
    expect(
      snap.breakdowns['EnergyShield']!.rows.some((r) =>
        r.source.includes('Mind Ward'),
      ),
    ).toBe(true);
  });
});
