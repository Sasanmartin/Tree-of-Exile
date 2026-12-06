import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import { calculateBuild } from './calcPerform';
import {
  filterRunesForItem,
  getEligibleRuneOptionsForItem,
  parseItem,
} from './item';
import type { ItemsPack, SkillsPack } from './types';

const PACKS_DIR = resolve(__dirname, '../../../../apps/desktop/public/packs/0_5');
const tree = JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf8')) as PassiveTreePack;
const skills = JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf8')) as SkillsPack;
const items = JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf8')) as ItemsPack;

describe('Feature A1 — Runes & Soul Cores', () => {
  it('applies localMod=true weapon & armour runes locally without leaking into global modList', () => {
    const plainWeapon = parseItem(
      ['Rarity: RARE', 'Test Maul', 'Smithing Hammer', 'Implicits: 0', 'Sockets: S'].join('\n'),
      items,
      'Weapon 1',
    );
    const ironRuneWeapon = parseItem(
      [
        'Rarity: RARE',
        'Test Maul',
        'Smithing Hammer',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Iron Rune',
      ].join('\n'),
      items,
      'Weapon 1',
    );

    expect(ironRuneWeapon.weaponData).toBeDefined();
    expect(plainWeapon.weaponData).toBeDefined();
    expect(ironRuneWeapon.weaponData!.physicalDps).toBeGreaterThan(
      plainWeapon.weaponData!.physicalDps,
    );
    expect(
      ironRuneWeapon.modList.some((m) => m.name === 'PhysicalDamage' && m.type === 'INC'),
    ).toBe(false);

    const stormRuneWeapon = parseItem(
      [
        'Rarity: RARE',
        'Test Maul',
        'Smithing Hammer',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Storm Rune',
      ].join('\n'),
      items,
      'Weapon 1',
    );
    expect(stormRuneWeapon.weaponData!.lightningMin).toBe(1);
    expect(stormRuneWeapon.weaponData!.lightningMax).toBe(20);
    expect(stormRuneWeapon.modList.some((m) => m.name === 'LightningMin')).toBe(false);

    const plainArmour = parseItem(
      ['Rarity: RARE', 'Test Plate', 'Full Plate', 'Implicits: 0', 'Sockets: S'].join('\n'),
      items,
      'Body Armour',
    );
    const ironRuneArmour = parseItem(
      [
        'Rarity: RARE',
        'Test Plate',
        'Full Plate',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Iron Rune',
      ].join('\n'),
      items,
      'Body Armour',
    );
    expect(ironRuneArmour.armourData!.armour).toBeGreaterThan(plainArmour.armourData!.armour);
  });

  it('keeps localMod=false runes & Soul Cores global and untouched by local calcLocal passes', () => {
    const soulCoreWeapon = parseItem(
      [
        'Rarity: RARE',
        'Spirit Maul',
        'Smithing Hammer',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Soul Core of Azcapa',
      ].join('\n'),
      items,
      'Weapon 1',
    );

    expect(soulCoreWeapon.spiritValue).toBe(0);
    expect(soulCoreWeapon.modList.some((m) => m.name === 'Spirit' && m.value === 15)).toBe(true);

    const soulCoreBoots = parseItem(
      [
        'Rarity: RARE',
        'Insulated Greaves',
        'Rough Greaves',
        'Implicits: 0',
        'Sockets: S',
        "Rune: Zalatl's Soul Core of Insulation",
      ].join('\n'),
      items,
      'Boots',
    );
    expect(
      soulCoreBoots.modList.some(
        (m) => m.name === 'ArmourAppliesToLightningDamageTaken' && m.value === 40,
      ),
    ).toBe(true);
  });

  it('scales socketed runes & soul cores via local and global SocketedRuneEffect / SocketedAugmentItemEffect', () => {
    const scaledWeapon = parseItem(
      [
        'Rarity: RARE',
        'Runed Maul',
        'Smithing Hammer',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Iron Rune',
      ].join('\n'),
      items,
      'Weapon 1',
      { globalRuneEffectInc: 50 },
    );
    const baseWeapon = parseItem(
      [
        'Rarity: RARE',
        'Runed Maul',
        'Smithing Hammer',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Iron Rune',
      ].join('\n'),
      items,
      'Weapon 1',
    );
    expect(scaledWeapon.weaponData!.physicalDps).toBeGreaterThan(baseWeapon.weaponData!.physicalDps);

    const parsedSoulWeapon = parseItem(
      [
        'Rarity: RARE',
        'Soul Maul',
        'Smithing Hammer',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Soul Core of Opiloti',
        '100% increased effect of Socketed Soul Cores',
      ].join('\n'),
      items,
      'Weapon 1',
      { globalSoulCoreEffectInc: 50 },
    );
    const bleedMod = parsedSoulWeapon.modList.find((m) => m.name === 'AilmentMagnitude');
    expect(bleedMod).toBeDefined();
    expect(bleedMod!.value).toBe(100);

    // End-to-end build calculation smoke check with Iron Rune in boots
    const build = createEmptyBuild({ classId: 9 });
    build.level = 60;
    build.items['1'] = {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Iron Greaves',
        'Rough Greaves',
        'Implicits: 0',
        'Sockets: S',
        'Rune: Iron Rune',
      ].join('\n'),
    };
    build.itemSets = [{ title: 'Default', slots: { Boots: 1 } }];
    const withRune = calculateBuild(build, tree, skills, items);
    build.items['1']!.raw = ['Rarity: RARE', 'Iron Greaves', 'Rough Greaves', 'Implicits: 0'].join('\n');
    const withoutRune = calculateBuild(build, tree, skills, items);
    expect(withRune.armour).toBeGreaterThan(withoutRune.armour);
  });

  it('enforces canSocketInUniqueItems, jewellery restrictions, and limit per item in rune options', () => {
    const rareWeapon = parseItem(
      ['Rarity: RARE', 'Kalguur Edge', 'Smithing Hammer', 'Implicits: 0', 'Sockets: S'].join('\n'),
      items,
      'Weapon 1',
    );
    const uniqueWeapon = parseItem(
      [
        'Rarity: UNIQUE',
        'Hrimnor\'s Hymn',
        'Oak Greathammer',
        'Implicits: 0',
        'Sockets: S',
      ].join('\n'),
      items,
      'Weapon 1',
    );

    const rareNames = filterRunesForItem(rareWeapon, items);
    const uniqueNames = filterRunesForItem(uniqueWeapon, items);
    expect(rareNames).toContain('Passion of Aldur');
    expect(uniqueNames).not.toContain('Passion of Aldur');
    expect(uniqueNames).toContain('Iron Rune');

    const limitedWeapon = parseItem(
      [
        'Rarity: RARE',
        'Double Socket Maul',
        'Smithing Hammer',
        'Implicits: 0',
        'Sockets: S S',
        'Rune: Soul Core of Ticaba',
        'Rune: None',
      ].join('\n'),
      items,
      'Weapon 1',
    );
    const slot0Opts = getEligibleRuneOptionsForItem(limitedWeapon, items, 0);
    const slot1Opts = getEligibleRuneOptionsForItem(limitedWeapon, items, 1);
    expect(slot0Opts.find((o) => o.name === 'Soul Core of Ticaba')?.disabledReason).toBeUndefined();
    expect(slot1Opts.find((o) => o.name === 'Soul Core of Ticaba')?.disabledReason).toBe(
      'Limit 1 per item',
    );
  });
});
