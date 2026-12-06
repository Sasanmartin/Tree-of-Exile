import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import { calculateBuild, evaluateNodeDeltasFromEnv } from './calcPerform';
import { prepareBaseEnv } from './calcSetup';
import type { ItemsPack, SkillsPack } from './types';

const REPO_ROOT = resolve(__dirname, '../../../../');
const PACKS_DIR = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5');

let tree: PassiveTreePack;
let skills: SkillsPack;
let items: ItemsPack;

function makeClassBuild(className: string, name: string, level = 80): Build {
  const cls =
    Object.values(tree.classes).find((c) => c.name === className) ??
    Object.values(tree.classes)[0]!;
  const build = createEmptyBuild({
    name,
    classId: cls.integerId,
    ascendancyId: '',
    treeVersion: '0_5',
  });
  build.level = level;
  return build;
}

describe('v0.3 Phase 2 core PoE 2 calculations', () => {
  beforeAll(() => {
    tree = JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf8')) as PassiveTreePack;
    skills = JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf8')) as SkillsPack;
    items = JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf8')) as ItemsPack;
  });

  it('applies Herald of Thunder Buff and Spirit reservation gating, plus Curses & Curse Limits', () => {
    const base = makeClassBuild('Sorceress', 'Herald + Curses', 80);
    base.config['enemyLightningResist'] = 50;
    base.skillSets = [
      {
        groups: [
          {
            label: 'Main',
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 20, quality: 0, enabled: true }],
          },
        ],
      },
    ];
    const snapBase = calculateBuild(base, tree, skills, items);

    // Add Herald of Thunder Q20 (Spirit = 100 base >= 30 cost -> Buff applies)
    const withHerald: Build = {
      ...base,
      skillSets: [
        {
          groups: [
            ...base.skillSets[0]!.groups,
            {
              label: 'Herald',
              enabled: true,
              gems: [
                {
                  gemId: 'HeraldOfThunder',
                  skillId: 'HeraldOfThunderPlayer',
                  level: 20,
                  quality: 20,
                  enabled: true,
                },
              ],
            },
          ],
        },
      ],
    };
    const snapHerald = calculateBuild(withHerald, tree, skills, items);
    expect(snapHerald.spiritReserved).toBeGreaterThanOrEqual(30);
    expect(snapHerald.activeBuffs).toContain('Herald of Thunder');

    // Add Archmage (costs 100 Spirit) -> boosts Arc DPS when Spirit allows
    const withArchmage: Build = {
      ...base,
      skillSets: [
        {
          groups: [
            ...base.skillSets[0]!.groups,
            {
              label: 'Archmage',
              enabled: true,
              gems: [
                {
                  gemId: 'Archmage',
                  skillId: 'ArchmagePlayer',
                  level: 20,
                  quality: 20,
                  enabled: true,
                },
              ],
            },
          ],
        },
      ],
    };
    const snapArchmage = calculateBuild(withArchmage, tree, skills, items);
    expect(snapArchmage.activeBuffs).toContain('Archmage');
    expect(snapArchmage.totalDps).toBeGreaterThan(snapBase.totalDps);

    // Exceed Spirit limit -> Herald Buff should NOT apply unless ignoreSpiritLimit
    const overSpirit: Build = {
      ...withHerald,
      config: { ...withHerald.config, disableCampaignQuests: true },
    };
    const snapOver = calculateBuild(overSpirit, tree, skills, items);
    expect(snapOver.spiritUnreserved).toBeLessThan(0);
    expect(snapOver.activeBuffs).not.toContain('Herald of Thunder');

    // Add Conductivity curse (-25% Lightning Resist) + Despair (blocked by EnemyCurseLimit = 1)
    const withCurses: Build = {
      ...base,
      skillSets: [
        {
          groups: [
            ...base.skillSets[0]!.groups,
            {
              label: 'Curse 1',
              enabled: true,
              gems: [
                {
                  gemId: 'Conductivity',
                  skillId: 'ConductivityPlayer',
                  level: 1,
                  quality: 0,
                  enabled: true,
                },
              ],
            },
            {
              label: 'Curse 2',
              enabled: true,
              gems: [{ gemId: 'Despair', skillId: 'DespairPlayer', level: 1, quality: 0, enabled: true }],
            },
            {
              label: 'Mark',
              enabled: true,
              gems: [
                {
                  gemId: 'SnipersMark',
                  skillId: 'SnipersMarkPlayer',
                  level: 1,
                  quality: 0,
                  enabled: true,
                },
              ],
            },
          ],
        },
      ],
    };
    const snapCursed = calculateBuild(withCurses, tree, skills, items);
    expect(snapCursed.activeCurses).toEqual(['Conductivity', "Sniper's Mark"]);
    expect(snapCursed.totalDps).toBeGreaterThan(snapBase.totalDps);

    // +1 Curse Limit via item allows Despair too
    const withExtraCurse: Build = {
      ...withCurses,
      items: {
        '1': {
          id: 1,
          raw: 'Rarity: RARE\nDoom Band\nGold Ring\nYou can apply an additional Curse',
        },
      },
      itemSets: [{ title: 'Default', slots: { 'Ring 1': 1 } }],
    };
    const snapTwoCurses = calculateBuild(withExtraCurse, tree, skills, items);
    expect(snapTwoCurses.activeCurses).toEqual(['Conductivity', 'Despair', "Sniper's Mark"]);
  });

  it('resolves Exposure scaling and Rage MORE damage multiplier', () => {
    const build = makeClassBuild('Warrior', 'Exposure & Rage', 80);
    build.skillSets = [
      {
        groups: [
          {
            label: 'Attack',
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'Sunder', skillId: 'SunderPlayer', level: 20, quality: 0, enabled: true }],
          },
        ],
      },
    ];
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Pyre Edge',
          'Expert Greatsword',
          'Adds 50 to 100 Fire Damage',
        ].join('\n'),
      },
    };
    build.itemSets = [{ title: 'Default', slots: { 'Weapon 1': 1 } }];
    build.config = { enemyFireResist: 50, useMaxRage: false };

    const snapNoBuff = calculateBuild(build, tree, skills, items);
    expect(snapNoBuff.maxRage).toBe(30);
    expect(snapNoBuff.rage).toBe(0);

    // Apply Fire Exposure (-20% base)
    const buildExp: Build = {
      ...build,
      config: { ...build.config, enemyFireExposure: true },
    };
    const snapExp = calculateBuild(buildExp, tree, skills, items);
    expect(snapExp.totalDps).toBeGreaterThan(snapNoBuff.totalDps);

    // Apply Max Rage (30 stacks = 30% MORE Attack Damage)
    const buildRage: Build = {
      ...build,
      config: { ...build.config, useMaxRage: true },
    };
    const snapRage = calculateBuild(buildRage, tree, skills, items);
    expect(snapRage.rage).toBe(30);
    expect(snapRage.totalDps).toBeCloseTo(snapNoBuff.totalDps * 1.3, 0);
  });

  it('computes Deflection Rating, Deflect Chance, Lucky Deflect, and EHP scaling', () => {
    const build = makeClassBuild('Ranger', 'Deflection Test', 80);
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Wind Shroud',
          'Expert Assassin Garb',
          'Evasion: 2000',
          'Gain Deflection Rating equal to 50% of Evasion Rating',
          '40% increased Deflection Rating',
        ].join('\n'),
      },
    };
    build.itemSets = [{ title: 'Default', slots: { 'Body Armour': 1 } }];

    const snap = calculateBuild(build, tree, skills, items);
    expect(snap.evasion).toBeGreaterThan(0);
    expect(snap.deflectionRating).toBe(Math.round(((snap.evasion * 50) / 100) * 1.4));
    expect(snap.deflectChance).toBeGreaterThan(0);
    expect(snap.deflectEffect).toBe(40);

    const buildNoDeflect: Build = {
      ...build,
      items: {
        '1': {
          id: 1,
          raw: ['Rarity: RARE', 'Wind Shroud', 'Expert Assassin Garb', 'Evasion: 2000'].join('\n'),
        },
      },
    };
    const snapNoDeflect = calculateBuild(buildNoDeflect, tree, skills, items);
    expect(snapNoDeflect.deflectionRating).toBe(0);
    expect(snap.effectiveHealthPool).toBeGreaterThan(snapNoDeflect.effectiveHealthPool);
  });

  it('computes Recovery pipeline (Life/Mana/ES Regen, Zealot Oath, Leech Rate & Cap, Recoup, MoveSpeed, Stun/Ailment Threshold)', () => {
    const build = makeClassBuild('Warrior', 'Recovery & Utility', 80);
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Iron Plate',
          'Vaal Cuirass',
          'Armour: 1000',
          '+100 to maximum Life',
          'Regenerate 50 Life per second',
          '15% of Damage taken Recouped as Life',
          '10% of Damage taken Recouped as Mana',
          'Leeches 5% of Physical Damage as Life',
        ].join('\n'),
      },
      '2': {
        id: 2,
        raw: ['Rarity: RARE', 'Wind Boots', 'Velour Boots', '30% increased Movement Speed'].join('\n'),
      },
      '3': {
        id: 3,
        raw: ['Rarity: RARE', 'Heavy Maul', 'Forge Hammer', 'Physical Damage: 250-350'].join('\n'),
      },
    };
    build.itemSets = [{ title: 'Default', slots: { 'Body Armour': 1, Boots: 2, 'Weapon 1': 3 } }];
    build.skillSets = [
      {
        groups: [
          {
            label: 'Attack',
            enabled: true,
            gems: [{ gemId: 'Sunder', skillId: 'SunderPlayer', level: 20, quality: 0, enabled: true }],
          },
        ],
      },
    ];

    const snap = calculateBuild(build, tree, skills, items);
    // Inherent 4% Mana Regen
    expect(snap.manaRegen).toBeCloseTo(snap.mana * 0.04, 1);
    expect(snap.lifeRegen).toBeCloseTo(50, 1);
    expect(snap.lifeRecoup).toBe(15);
    expect(snap.manaRecoup).toBe(10);
    expect(snap.maxLifeLeechRate).toBeCloseTo(snap.life * 0.2, 1);
    expect(snap.lifeLeechRate).toBeGreaterThan(0);
    expect(snap.lifeLeechRate).toBeLessThanOrEqual(snap.maxLifeLeechRate);
    // Movement speed: Vaal Cuirass is a Body Armour (armour MovementPenalty decimal fixed!) + 30% Boots
    expect(snap.movementSpeed).toBeGreaterThan(20);
    expect(snap.movementSpeed).toBeLessThanOrEqual(30);
    expect(snap.stunThreshold).toBe(snap.life);
    expect(snap.ailmentThreshold).toBe(Math.round(snap.life * 0.5));

    // Arcane Surge gives 20% MORE Mana Regen
    const snapSurge = calculateBuild(
      { ...build, config: { arcaneSurge: true } },
      tree,
      skills,
      items,
    );
    expect(snapSurge.manaRegen).toBeCloseTo(snap.manaRegen * 1.2, 0);
  });

  it('evaluates Dual Wielding (MH + OH harmonic speed & averaged damage)', () => {
    const build = makeClassBuild('Warrior', 'Dual Wield', 80);
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Fast Edge',
          'Dull Hatchet',
          'Adds 40 to 60 Physical Damage',
        ].join('\n'),
      },
      '2': {
        id: 2,
        raw: [
          'Rarity: RARE',
          'Heavy Edge',
          'Extended Cleaver',
          'Adds 80 to 120 Physical Damage',
        ].join('\n'),
      },
    };
    build.itemSets = [{ title: 'Default', slots: { 'Weapon 1': 1, 'Weapon 2': 2 } }];
    build.skillSets = [
      {
        groups: [
          {
            label: 'Attack',
            enabled: true,
            gems: [
              { gemId: 'RollingSlam', skillId: 'RollingSlamPlayer', level: 20, quality: 0, enabled: true },
            ],
          },
        ],
      },
    ];

    const snap = calculateBuild(build, tree, skills, items);
    expect(snap.dualWielding).toBe(true);
    expect(snap.mainHandDps).toBeGreaterThan(0);
    expect(snap.offHandDps).toBeGreaterThan(snap.mainHandDps!);
    expect(snap.totalDps).toBeGreaterThan(snap.mainHandDps!);
    expect(snap.totalDps).toBeLessThan(snap.offHandDps!);
  });

  it('evaluates Crossbow Reload DPS cycle (Explosive Shot + Makeshift Crossbow)', () => {
    const build = makeClassBuild('Mercenary', 'Crossbow Reload', 80);
    build.items = {
      '1': {
        id: 1,
        raw: ['Rarity: RARE', 'Boom Repeater', 'Makeshift Crossbow', 'Adds 80 to 120 Physical Damage'].join('\n'),
      },
    };
    build.itemSets = [{ title: 'Default', slots: { 'Weapon 1': 1 } }];
    build.skillSets = [
      {
        groups: [
          {
            label: 'Crossbow',
            enabled: true,
            gems: [
              {
                gemId: 'ExplosiveShot',
                level: 20,
                quality: 0,
                enabled: true,
              },
            ],
          },
        ],
      },
    ];

    const snapBase = calculateBuild(build, tree, skills, items);
    expect(snapBase.activeSkillId).toBe('ExplosiveShotPlayer');
    expect(snapBase.crossbowBoltCount).toBe(1);
    expect(snapBase.crossbowReloadTime).toBeGreaterThan(0.8); // -30% reload speed penalty from ExplosiveShotAmmo
    expect(snapBase.totalDps).toBeGreaterThan(0);
    expect(snapBase.combinedDps).toBeGreaterThanOrEqual(snapBase.totalDps);

    // Adding Reload Speed reduces crossbowReloadTime & increases sustained DPS
    const buildReload: Build = {
      ...build,
      items: {
        ...build.items,
        '2': {
          id: 2,
          raw: ['Rarity: RARE', 'Quick Gloves', 'Leather Gloves', '50% increased Crossbow Reload Speed'].join('\n'),
        },
      },
      itemSets: [{ title: 'Default', slots: { 'Weapon 1': 1, Gloves: 2 } }],
    };
    const snapReload = calculateBuild(buildReload, tree, skills, items);
    expect(snapReload.crossbowReloadTime!).toBeLessThan(snapBase.crossbowReloadTime!);
    expect(snapReload.totalDps).toBeGreaterThan(snapBase.totalDps);
  });

  it('calculates real Minion stats from Data/Minions.lua and monster tables', () => {
    const build = makeClassBuild('Witch', 'Arsonist Summoner', 80);
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Bone Focus',
          'Rattling Sceptre',
          'Minions deal 60% increased Damage',
          'Minions have 40% increased maximum Life',
        ].join('\n'),
      },
    };
    build.itemSets = [{ title: 'Default', slots: { 'Weapon 1': 1 } }];
    build.skillSets = [
      {
        groups: [
          {
            label: 'Arsonists',
            enabled: true,
            gems: [
              {
                gemId: 'SummonSkeletalArsonists',
                skillId: 'SummonSkeletalArsonistsPlayer',
                level: 20,
                quality: 0,
                enabled: true,
                unknown: { attrs: { count: '4' } },
              },
            ],
          },
          {
            label: 'Zombie',
            enabled: true,
            gems: [
              {
                gemId: 'RaiseZombie',
                skillId: 'RaiseZombiePlayer',
                level: 20,
                quality: 0,
                enabled: true,
                unknown: { attrs: { count: '2' } },
              },
            ],
          },
        ],
      },
    ];

    const snap = calculateBuild(build, tree, skills, items);
    expect(snap.minionSummaries).toHaveLength(2);
    const arsonist = snap.minionSummaries![0]!;
    const zombie = snap.minionSummaries![1]!;
    expect(arsonist.minionName).toBe('Skeletal Arsonist');
    expect(arsonist.maxCount).toBe(4);
    expect(arsonist.life).toBeGreaterThan(1000);
    expect(arsonist.totalDps).toBeGreaterThan(0);
    expect(zombie.minionName).toBe('Raised Zombie');
    expect(zombie.life).toBeGreaterThan(arsonist.life); // RaisedZombie has 0.7 life vs Arsonist 0.55

    // Enemy Fire Exposure increases Arsonist Fire Bomb DPS
    const snapExposed = calculateBuild(
      { ...build, config: { enemyFireExposure: true } },
      tree,
      skills,
      items,
    );
    expect(snapExposed.minionSummaries![0]!.totalDps).toBeGreaterThan(arsonist.totalDps);
  });

  it('aggregates Multi-Skill Full DPS with groupCount and skips extra FullDPS work during default node delta queries', () => {
    const build = makeClassBuild('Sorceress', 'FullDPS Test', 80);
    build.skillSets = [
      {
        groups: [
          {
            label: 'Arc',
            enabled: true,
            includeInFullDPS: true,
            groupCount: 1,
            gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 20, quality: 0, enabled: true }],
          },
          {
            label: 'Fireball x2',
            enabled: true,
            includeInFullDPS: true,
            groupCount: 2,
            gems: [{ gemId: 'Fireball', skillId: 'FireballPlayer', level: 20, quality: 0, enabled: true }],
          },
        ],
      },
    ];

    const snap = calculateBuild(build, tree, skills, items);
    expect(snap.fullDpsSkills).toHaveLength(2);
    expect(snap.fullDps).toBeGreaterThan(snap.combinedDps);
    expect(snap.fullDpsSkills![1]!.count).toBe(2);

    // evaluateNodeDeltasFromEnv skips extra Full DPS skill passes by default
    const baseEnv = prepareBaseEnv(build, tree, skills, items);
    const firstConnected = Object.values(tree.classes).find((c) => c.name === 'Sorceress')!;
    const neighborId = Object.keys(tree.nodes).find((id) => {
      const n = tree.nodes[id]!;
      return !n.isOnlyImage && !n.isAscendancyStart && n.stats && n.stats.length > 0 && Number(id) !== firstConnected.startNodeId;
    })!;
    const fastDelta = evaluateNodeDeltasFromEnv(baseEnv, snap, [
      { nodeId: Number(neighborId), action: 'add' },
    ]);
    expect(fastDelta.results[0]!.snapshot.fullDpsSkills).toBeUndefined();
  });
});
