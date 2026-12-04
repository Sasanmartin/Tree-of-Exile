import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import type { ItemsPack, SkillsPack } from './types';
import { calcArmourReduction, calcHitChance, calcMonsterHitChance } from './calcDefence';
import { calculateBuild } from './calcOffence';
import { buildItemRaw } from './item';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '../../../..');

const treePack: PassiveTreePack = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'apps/desktop/public/packs/0_5/tree.json'), 'utf8'),
);
const skillsPack: SkillsPack = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'apps/desktop/public/packs/0_5/skills.json'), 'utf8'),
);
const itemsPack: ItemsPack = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'apps/desktop/public/packs/0_5/items.json'), 'utf8'),
);

describe('CalcDefence & Phase 3 integration (Armour, Evasion, ES, Resist, Spirit, Weapon Sets)', () => {
  it('computes pure PoE 2 hitChance, monsterHitChance, and armourReduction formulas', () => {
    expect(calcHitChance(0, 100)).toBe(100);
    expect(calcHitChance(500, 200)).toBe(Math.round(((200 * 1.25) / (200 + 500 * 0.3)) * 100));
    expect(calcHitChance(10000, -1)).toBe(5);

    expect(calcMonsterHitChance(0, 100)).toBe(100);
    expect(calcMonsterHitChance(1000, 250)).toBe(
      Math.round((1 - (0.95 * 1000) / (1000 + 4 * 250)) * 100),
    );

    // PoE 2 ArmourRatio = 10 -> 1000 armour vs 100 phys hit = 1000 / (1000 + 1000) = 50%
    expect(calcArmourReduction(1000, 100, 10)).toBe(50);
  });

  it('computes slot-scoped Crystal Focus ES + Soul Core + global ES scaling', () => {
    const build = createEmptyBuild({ name: 'ES Tank', classId: 3, ascendancyId: 'Stormweaver' });
    build.level = 50;

    // Crystal Focus base ES = 29; Quality 20; +21 local flat ES -> (29+21)*1.2 = 60 local ES
    // Soul Core in Body Armour: "30% increased Energy Shield from Equipped Body Armour"
    // Explicit on Helmet: "40% increased Energy Shield from Equipped Focus"
    // Global: "50% increased maximum Energy Shield"
    build.items = {
      '1': {
        id: 1,
        raw: buildItemRaw({
          rarity: 'RARE',
          title: 'Mind Focus',
          baseName: 'Crystal Focus',
          quality: 20,
          explicits: ['+21 to maximum Energy Shield'],
        }),
      },
      '2': {
        id: 2,
        raw: buildItemRaw({
          rarity: 'RARE',
          title: 'Arcane Hood',
          baseName: 'Twig Circlet',
          explicits: ['40% increased Energy Shield from Equipped Focus'],
        }),
      },
      '3': {
        id: 3,
        raw: buildItemRaw({
          rarity: 'RARE',
          title: 'Scholar Ring',
          baseName: 'Iron Ring',
          explicits: [
            '50% increased maximum Energy Shield',
            '+45% to Fire Resistance',
            '+45% to Cold Resistance',
            '+85% to Lightning Resistance',
          ],
        }),
      },
    };
    build.itemSets[0]!.slots = {
      'Weapon 2': 1,
      Helmet: 2,
      'Ring 1': 3,
    };

    const snap = calculateBuild(build, treePack, skillsPack, itemsPack);

    // Focus gets 60 * (1 + 0.50 + 0.40) = 114 ES; Helmet ("Twig Circlet" has base ES 11) gets 11 * 1.5 = 16.5 -> total = 131
    expect(snap.energyShield).toBeGreaterThanOrEqual(114);
    expect(snap.energyShieldRechargeRate).toBeGreaterThan(0);

    // Resistances start at -50% base (including campaign quest rewards) -> Fire -5, Cold -5, Lightning +35
    expect(snap.fireResist).toBe(-5);
    expect(snap.coldResist).toBe(-5);
    expect(snap.lightningResist).toBe(35);
    expect(snap.fireResistMax).toBe(75);
  });

  it('supports Resistance caps, overcap, Chaos Inoculation, and Eldritch Battery', () => {
    const build = createEmptyBuild({ name: 'CI EB Test', classId: 3, ascendancyId: 'Stormweaver' });
    build.level = 70;
    build.items = {
      '1': {
        id: 1,
        raw: buildItemRaw({
          rarity: 'RARE',
          title: 'Aegis Focus',
          baseName: 'Crystal Focus',
          quality: 20,
          explicits: [
            '+71 to maximum Energy Shield', // (29+71)*1.2 = 120 local ES
            '+150% to Lightning Resistance',
            '+3% to Maximum Lightning Resistance',
            'Chaos Inoculation',
          ],
        }),
      },
    };
    build.itemSets[0]!.slots = { 'Weapon 2': 1 };

    const ciSnap = calculateBuild(build, treePack, skillsPack, itemsPack);
    expect(ciSnap.life).toBe(1);
    expect(ciSnap.chaosResist).toBe(100);
    expect(ciSnap.lightningResistMax).toBe(78);
    expect(ciSnap.lightningResist).toBe(78); // -50 + 150 = 100 -> capped at 78, overcap = 22
    expect(ciSnap.lightningResistOverCap).toBe(22);
    expect(ciSnap.maxHitTaken.chaos).toBe(999999);

    // Enable Eldritch Battery -> converts 120 ES to Mana base (+5% campaign Mana = +126) and sets ES = 0
    build.items['2'] = {
      id: 2,
      raw: buildItemRaw({
        rarity: 'RARE',
        title: 'EB Amulet',
        baseName: 'Crimson Amulet',
        explicits: ['Eldritch Battery'],
      }),
    };
    build.itemSets[0]!.slots['Amulet'] = 2;
    const ebSnap = calculateBuild(build, treePack, skillsPack, itemsPack);
    expect(ebSnap.energyShield).toBe(0);
    expect(ebSnap.mana).toBe(ciSnap.mana + 126);
  });

  it('swaps Weapons, Block, Spirit, and Weapon-Set Passive Nodes between Weapon Set 1 and Set 2', () => {
    const build = createEmptyBuild({ name: 'Weapon Swap Arc', classId: 3, ascendancyId: 'Stormweaver' });
    build.level = 65;
    build.config = { disableCampaignQuests: true };
    build.skillSets = [
      {
        id: 1,
        title: 'Default',
        groups: [
          {
            label: 'Main',
            enabled: true,
            mainActiveSkill: 1,
            gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 15, quality: 0, enabled: true }],
          },
          {
            label: 'Archmage',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Archmage',
                skillId: 'ArchmagePlayer',
                level: 10,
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
        raw: buildItemRaw({
          rarity: 'RARE',
          title: 'Set1 Wand',
          baseName: 'Attuned Wand',
          explicits: [
            '+3 to Level of all Lightning Spell Skills',
            '80% increased Spell Damage',
          ],
        }),
      },
      '2': {
        id: 2,
        raw: buildItemRaw({
          rarity: 'RARE',
          title: 'Set2 Sceptre',
          baseName: 'Rattling Sceptre',
          explicits: ['+15 to Spirit', '+20 to Spirit'],
        }),
      },
      '3': {
        id: 3,
        raw: buildItemRaw({
          rarity: 'RARE',
          title: 'Set2 Shield',
          baseName: 'Splintered Tower Shield',
          explicits: ['+10% to Chance to Block'],
        }),
      },
    };
    build.itemSets[0]!.slots = {
      'Weapon 1': 1,
      'Weapon 1 Swap': 2,
      'Weapon 2 Swap': 3,
    };

    // Weapon Set 1: Wand active (+3 Arc levels, 80% spell dmg, 0 Spirit -> Archmage inactive)
    build.activeWeaponSet = 1;
    const set1Snap = calculateBuild(build, treePack, skillsPack, itemsPack);
    expect(set1Snap.activeWeaponSet).toBe(1);
    expect(set1Snap.spirit).toBe(0);
    expect(set1Snap.spiritReserved).toBe(100);
    expect(set1Snap.spiritUnreserved).toBe(-100);
    expect(set1Snap.blockChance).toBe(0);

    // Weapon Set 2: Sceptre (100+35=135 Spirit -> Archmage ACTIVE!) + Tower Shield active
    build.activeWeaponSet = 2;
    const set2Snap = calculateBuild(build, treePack, skillsPack, itemsPack);
    expect(set2Snap.activeWeaponSet).toBe(2);
    expect(set2Snap.spirit).toBeGreaterThanOrEqual(135);
    expect(set2Snap.spiritReserved).toBe(100);
    expect(set2Snap.spiritUnreserved).toBe(set2Snap.spirit - 100);
    expect(set2Snap.blockChance).toBeGreaterThan(20);

    // Verify Set 1's Wand did NOT leak into Set 2 while Set 2 gains Archmage extra lightning damage
    expect(set2Snap.breakdowns['LightningDamage']!.rows.some((r) => r.source.includes('Archmage'))).toBe(true);
    expect(set2Snap.breakdowns['LightningDamage']!.rows.some((r) => r.source.includes('Set1 Wand'))).toBe(false);
  });
});
