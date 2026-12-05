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

function makeClassBuild(className: string, ascendancyId: string, level = 85): Build {
  const cls = Object.values(tree.classes).find((c) => c.name === className)!;
  const build = createEmptyBuild({
    name: `${className} ${ascendancyId} Test`,
    classId: cls.integerId,
    ascendancyId,
    treeVersion: '0_5',
  });
  build.level = level;
  build.specs[0]!.nodes = [cls.startNodeId];
  return build;
}

describe('v0.2 Weapon Attacks, Ailments, Defence Keystones, and Minion Spirit', () => {
  beforeAll(() => {
    tree = JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf8')) as PassiveTreePack;
    skills = JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf8')) as SkillsPack;
    items = JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf8')) as ItemsPack;
  });

  it('computes Bow attack conversion, accuracy hitChance, and Deadeye +1 projectile for Lightning Arrow', () => {
    const build = makeClassBuild('Ranger', 'Deadeye', 85);
    build.specs[0]!.nodes.push(12033); // Endless Munitions: Skills fire an additional Projectile
    build.skillSets = [
      {
        groups: [
          {
            label: 'Lightning Arrow',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Metadata/Items/Gems/SkillGemLightningArrow',
                skillId: 'LightningArrowPlayer',
                level: 20,
                quality: 20,
                enabled: true,
              },
              {
                gemId: 'Metadata/Items/Gems/SkillGemRapidAttacksSupport',
                skillId: 'SupportRapidAttacksPlayer',
                level: 1,
                quality: 0,
                enabled: true,
              },
            ],
          },
        ],
      },
    ];
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Stormstring Bow',
          'Dualstring Bow',
          'Quality: 20',
          'Implicits: 0',
          '100% increased Physical Damage',
          'Adds 15 to 30 Physical Damage',
          '20% increased Attack Speed',
          '+200 to Accuracy Rating',
        ].join('\n'),
      },
      '2': {
        id: 2,
        raw: [
          'Rarity: RARE',
          'Volt Quiver',
          'Broadhead Quiver',
          'Implicits: 0',
          'Adds 10 to 40 Lightning Damage to Attacks',
          '30% increased Projectile Damage',
        ].join('\n'),
      },
    };
    build.itemSets = [{ id: '1', slots: { 'Weapon 1': 1, 'Weapon 2': 2 } }];

    const snap = calculateBuild(build, tree, skills, items);
    expect(snap.activeSkillName).toBe('Lightning Arrow');
    expect(snap.projectileCount).toBe(2);
    expect(snap.lightningMax).toBeGreaterThan(snap.physicalMax);
    expect(snap.hitChance).toBeGreaterThanOrEqual(5);
    expect(snap.hitChance).toBeLessThanOrEqual(100);
    expect(snap.totalDps).toBeGreaterThan(100);
  });

  it('computes 2H Mace Sunder melee hit, Bleeding DPS, and Titan Armour/Life scaling', () => {
    const build = makeClassBuild('Warrior', 'Titan', 85);
    build.specs[0]!.nodes.push(12000, 24807); // Mysterious Lineage (15% more Life), Stone Skin (50% more Body Armour)
    build.skillSets = [
      {
        groups: [
          {
            label: 'Sunder',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Metadata/Items/Gems/SkillGemSunder',
                skillId: 'SunderPlayer',
                level: 20,
                quality: 20,
                enabled: true,
              },
              {
                gemId: 'Metadata/Items/Gems/SkillGemMeleePhysicalDamageSupport',
                skillId: 'SupportMeleePhysicalDamagePlayer',
                level: 1,
                quality: 0,
                enabled: true,
              },
              {
                gemId: 'Metadata/Items/Gems/SkillGemBleedSupport',
                skillId: 'SupportBleedPlayer',
                level: 1,
                quality: 0,
                enabled: true,
              },
            ],
          },
        ],
      },
    ];
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Earthsplitter',
          'Greatmace',
          'Quality: 20',
          'Implicits: 0',
          '120% increased Physical Damage',
          'Adds 25 to 50 Physical Damage',
          '+400 to Accuracy Rating',
        ].join('\n'),
      },
      '2': {
        id: 2,
        raw: [
          'Rarity: RARE',
          'Titan Carapace',
          'Full Plate',
          'Armour: 600',
          'Implicits: 0',
          '+100 to maximum Life',
          '30% increased Magnitude of Bleeding you inflict',
        ].join('\n'),
      },
    };
    build.itemSets = [{ id: '1', slots: { 'Weapon 1': 1, 'Body Armour': 2 } }];

    const withoutTitan = {
      ...build,
      specs: [{ ...build.specs[0]!, nodes: [build.specs[0]!.nodes[0]!] }],
    };
    const baseSnap = calculateBuild(withoutTitan, tree, skills, items);
    const titanSnap = calculateBuild(build, tree, skills, items);

    expect(titanSnap.activeSkillName).toBe('Sunder');
    expect(titanSnap.life).toBeGreaterThan(baseSnap.life);
    expect(titanSnap.armour).toBeGreaterThan(baseSnap.armour);
    expect(titanSnap.bleedDps).toBeGreaterThan(0);
    expect(titanSnap.combinedDps).toBeGreaterThan(titanSnap.totalDps);
  });

  it('computes Quarterstaff Ice Strike Cold conversion and Invoker Extra Lightning/Cold damage', () => {
    const build = makeClassBuild('Monk', 'Invoker', 85);
    build.specs[0]!.nodes.push(7621, 23587); // I am the Thunder... & I am the Blizzard...
    build.skillSets = [
      {
        groups: [
          {
            label: 'Ice Strike',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Metadata/Items/Gems/SkillGemIceStrike',
                skillId: 'IceStrikePlayer',
                level: 20,
                quality: 20,
                enabled: true,
              },
              {
                gemId: 'Metadata/Items/Gems/SkillGemRapidAttacksSupport',
                skillId: 'SupportRapidAttacksPlayer',
                level: 1,
                quality: 0,
                enabled: true,
              },
            ],
          },
        ],
      },
    ];
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Glacial Reach',
          'Warding Quarterstaff',
          'Quality: 20',
          'Implicits: 0',
          '100% increased Physical Damage',
          '+3% to Critical Hit Chance',
          '+500 to Accuracy Rating',
        ].join('\n'),
      },
    };
    build.itemSets = [{ id: '1', slots: { 'Weapon 1': 1 } }];

    const snap = calculateBuild(build, tree, skills, items);
    expect(snap.activeSkillName).toBe('Ice Strike');
    expect(snap.coldMax).toBeGreaterThan(snap.physicalMax);
    expect(snap.lightningMax).toBeGreaterThan(0);
    expect(snap.castRate).toBeGreaterThan(1.8);
    expect(snap.totalDps).toBeGreaterThan(100);
  });

  it('handles CI + MoM + EB, Iron Reflexes, and Resolute Technique keystones accurately', () => {
    const ciBuild = makeClassBuild('Sorceress', 'Stormweaver', 85);
    ciBuild.specs[0]!.nodes.push(56349, 45918, 57513); // CI + MoM + EB
    ciBuild.skillSets = [
      {
        groups: [
          {
            label: 'Arc',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Metadata/Items/Gems/SkillGemArc',
                skillId: 'ArcPlayer',
                level: 20,
                quality: 0,
                enabled: true,
              },
            ],
          },
        ],
      },
    ];
    ciBuild.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Astral Regalia',
          'Silk Robe',
          'Quality: 20',
          'Implicits: 0',
          '150% increased Energy Shield',
          '+150 to maximum Energy Shield',
          '+150 to maximum Mana',
        ].join('\n'),
      },
    };
    ciBuild.itemSets = [{ id: '1', slots: { 'Body Armour': 1 } }];

    const baselineArc = calculateBuild(
      { ...ciBuild, specs: [{ ...ciBuild.specs[0]!, nodes: [ciBuild.specs[0]!.nodes[0]!] }] },
      tree,
      skills,
      items,
    );
    const keystoneSnap = calculateBuild(ciBuild, tree, skills, items);

    expect(keystoneSnap.life).toBe(1);
    expect(keystoneSnap.chaosResist).toBe(100);
    expect(keystoneSnap.maxHitTaken.chaos).toBe(999999);
    expect(keystoneSnap.energyShield).toBe(0);
    expect(keystoneSnap.mana).toBeGreaterThan(baselineArc.mana + 400);
    expect(keystoneSnap.manaCost).toBeGreaterThan(baselineArc.manaCost * 1.5);
    expect(keystoneSnap.maxHitTaken.physical).toBeGreaterThan(100);
    expect(keystoneSnap.effectiveHealthPool).toBeGreaterThan(100);

    // Iron Reflexes + Resolute Technique on Ranger
    const irRtBuild = makeClassBuild('Ranger', 'Deadeye', 85);
    irRtBuild.specs[0]!.nodes.push(28492, 44017); // Iron Reflexes + Resolute Technique
    irRtBuild.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Falcon Vest',
          'Smuggler Coat',
          'Evasion Rating: 400',
          'Implicits: 0',
          '+300 to Accuracy Rating',
        ].join('\n'),
      },
    };
    irRtBuild.itemSets = [{ id: '1', slots: { 'Body Armour': 1 } }];
    const baseRanger = calculateBuild(
      { ...irRtBuild, specs: [{ ...irRtBuild.specs[0]!, nodes: [irRtBuild.specs[0]!.nodes[0]!] }] },
      tree,
      skills,
      items,
    );
    const irRtSnap = calculateBuild(irRtBuild, tree, skills, items);
    expect(irRtSnap.evasion).toBe(0);
    expect(irRtSnap.armour).toBe(baseRanger.evasion);
    expect(irRtSnap.armour).toBeGreaterThan(300);
    expect(irRtSnap.critChance).toBe(0);
    expect(irRtSnap.accuracy).toBe(baseRanger.accuracy * 2);
  });

  it('tracks Fireball Ignite DPS and persistent Minion Spirit reservation + minionSummary', () => {
    const build = makeClassBuild('Witch', 'Infernalist', 85);
    build.skillSets = [
      {
        groups: [
          {
            label: 'Fireball',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Metadata/Items/Gems/SkillGemFireball',
                skillId: 'FireballPlayer',
                level: 20,
                quality: 20,
                enabled: true,
              },
            ],
          },
          {
            label: 'Arsonists',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Metadata/Items/Gems/SkillGemSkeletalArsonist',
                skillId: 'SummonSkeletalArsonistsPlayer',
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
    build.items = {
      '1': {
        id: 1,
        raw: [
          'Rarity: RARE',
          'Infernal Baton',
          'Attuned Wand',
          'Implicits: 0',
          '60% increased Fire Damage',
          '25% chance to Ignite',
          '40% increased Ignite Magnitude',
        ].join('\n'),
      },
      '2': {
        id: 2,
        raw: [
          'Rarity: RARE',
          'Commander Pendant',
          'Solar Amulet',
          'Implicits: 1',
          '+15 to Spirit',
          '+30 to Spirit',
          'Minions deal 40% increased Damage',
          'Minions have 25% increased Maximum Life',
        ].join('\n'),
      },
    };
    build.itemSets = [{ id: '1', slots: { 'Weapon 1': 1, Amulet: 2 } }];

    const snap = calculateBuild(build, tree, skills, items);
    expect(snap.activeSkillName).toBe('Fireball');
    expect(snap.totalDps).toBeGreaterThan(100);
    expect(snap.igniteDps).toBeGreaterThan(0);
    expect(snap.spiritReserved).toBe(78); // 2 x 39 Spirit at gem Lv20
    expect(snap.spiritUnreserved).toBe(snap.spirit - 78);
    expect(snap.minionSummary).toBeDefined();
    expect(snap.minionSummary!.maxCount).toBe(2);
    expect(snap.minionSummary!.totalDps).toBeGreaterThan(0);
  });
});
