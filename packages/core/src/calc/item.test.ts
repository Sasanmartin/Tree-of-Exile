import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ItemsPack } from './types';
import {
  buildItemRaw,
  filterRunesForItem,
  getPrimarySlot,
  isItemValidForSlot,
  parseItem,
  updateItemRunesInRaw,
} from './item';
import { ModFlag } from './types';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '../../../..');
const itemsPack: ItemsPack = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'apps/desktop/public/packs/0_5/items.json'), 'utf8'),
);

describe('Item.lua port (parseItem, calcLocal, Runes, buildItemRaw)', () => {
  it('computes local Energy Shield + Quality on Crystal Focus without leaking local ES globally', () => {
    // Crystal Focus base ES = 29; +20 quality; +40 flat local ES; +100% inc local ES
    // Expected (Item.lua#L2591): round((29 + 40) * (1 + 1.0) * (1 + 0.2)) = round(69 * 2 * 1.2) = round(165.6) = 166
    const raw = [
      'Rarity: RARE',
      'Glyph Ward',
      'Crystal Focus',
      'Quality: 20',
      'Implicits: 0',
      '+40 to maximum Energy Shield',
      '100% increased Energy Shield',
      '30% increased Spell Damage',
      '+35% to Lightning Resistance',
    ].join('\n');

    const item = parseItem(raw, itemsPack, 'Weapon 2');
    expect(item.type).toBe('Focus');
    expect(item.baseName).toBe('Crystal Focus');
    expect(item.armourData?.energyShield).toBe(166);
    expect(getPrimarySlot(item)).toBe('Weapon 2');
    expect(isItemValidForSlot(item, 'Weapon 2')).toBe(true);
    expect(isItemValidForSlot(item, 'Helmet')).toBe(false);

    // Local ES mods must be consumed by calcLocal so they are NOT also added globally
    expect(item.modList.some((m) => m.name === 'EnergyShield')).toBe(false);
    expect(item.modList).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Damage', type: 'INC', value: 30, flags: ModFlag.Spell }),
        expect.objectContaining({ name: 'LightningResist', type: 'BASE', value: 35 }),
      ]),
    );
  });

  it('computes local Physical DPS, Attack Speed, Crit Chance, and Quality on martial weapons', () => {
    // Wooden Club: PhysicalMin=6, PhysicalMax=10, CritChanceBase=5, AttackRateBase=1.45
    // +10..20 phys, 50% inc phys, Quality 20%, 20% inc attack speed, 40% inc crit chance
    // min = round((6+10)*1.5*1.2) = round(28.8) = 29
    // max = round((10+20)*1.5*1.2) = round(54) = 54
    // attackRate = round(1.45 * 1.20, 2) = 1.74
    // critChance = round(5 * 1.40, 2) = 7
    const raw = buildItemRaw({
      rarity: 'RARE',
      title: 'Doom Basher',
      baseName: 'Wooden Club',
      quality: 20,
      explicits: [
        'Adds 10 to 20 Physical Damage',
        '50% increased Physical Damage',
        '20% increased Attack Speed',
        '40% increased Critical Hit Chance',
        '+25% to Critical Damage Bonus',
      ],
    });

    const item = parseItem(raw, itemsPack, 'Weapon 1');
    expect(item.weaponData).toBeDefined();
    expect(item.weaponData?.physicalMin).toBe(29);
    expect(item.weaponData?.physicalMax).toBe(54);
    expect(item.weaponData?.attackRate).toBe(1.74);
    expect(item.weaponData?.critChance).toBe(7);
    expect(item.weaponData?.totalDps).toBeCloseTo(((29 + 54) / 2) * 1.74, 1);

    // Local mods were consumed, while global CritMultiplier stays in modList
    expect(item.modList.some((m) => m.name === 'PhysicalMin')).toBe(false);
    expect(item.modList.some((m) => m.name === 'Speed' && m.flags === ModFlag.Attack)).toBe(false);
    expect(item.modList).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'CritMultiplier', type: 'BASE', value: 25 }),
      ]),
    );
  });

  it('resolves Sceptre base Spirit and socketed Soul Cores from itemsPack.runes', () => {
    const raw = buildItemRaw({
      rarity: 'RARE',
      title: 'Soul Beacon',
      baseName: 'Crystal Focus',
      quality: 20,
      socketCount: 1,
      runes: ["Atmohua's Soul Core of Retreat"],
      explicits: ['+20 to Intelligence'],
    });

    const item = parseItem(raw, itemsPack, 'Weapon 2');
    expect(item.socketCount).toBe(1);
    expect(item.runes).toEqual(["Atmohua's Soul Core of Retreat"]);
    expect(item.runeModLines.length).toBeGreaterThan(0);
    expect(item.modList).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'EnergyShield',
          type: 'INC',
          value: 30,
          tags: [{ type: 'SlotName', slotName: 'Body Armour' }],
        }),
        expect.objectContaining({ name: 'Int', type: 'BASE', value: 20 }),
      ]),
    );

    const eligibleRunes = filterRunesForItem(item, itemsPack);
    expect(eligibleRunes).toContain("Atmohua's Soul Core of Retreat");

    const updatedRaw = updateItemRunesInRaw(raw, ['None']);
    const updatedItem = parseItem(updatedRaw, itemsPack, 'Weapon 2');
    expect(updatedItem.runes).toEqual(['None']);
    expect(updatedItem.runeModLines).toHaveLength(0);
  });

  it('parses Rattling Sceptre local Spirit and in-game clipboard PoE 2 format', () => {
    const sceptreRaw = [
      'Rarity: RARE',
      'Dread Sceptre',
      'Rattling Sceptre',
      'Implicits: 0',
      '30% increased Spirit',
      '+40 to maximum Mana',
    ].join('\n');

    const sceptre = parseItem(sceptreRaw, itemsPack, 'Weapon 1');
    expect(sceptre.spiritValue).toBe(130);
    expect(sceptre.modList.some((m) => m.name === 'Spirit')).toBe(false);
    expect(sceptre.modList).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Mana', type: 'BASE', value: 40 })]),
    );

    const inGamePaste = [
      'Item Class: Foci',
      'Rarity: Rare',
      'Tempest Heart',
      'Crystal Focus',
      '--------',
      'Quality: +20% (augmented)',
      'Energy Shield: 62 (augmented)',
      '--------',
      'Requirements:',
      'Level: 26',
      'Int: 38',
      '--------',
      '+25% to Fire Resistance',
      '+25% to Cold Resistance',
    ].join('\n');

    const pasted = parseItem(inGamePaste, itemsPack, 'Weapon 2');
    expect(pasted.rarity).toBe('RARE');
    expect(pasted.baseName).toBe('Crystal Focus');
    expect(pasted.quality).toBe(20);
    expect(pasted.armourData?.energyShield).toBe(Math.round(29 * 1.2));
    expect(pasted.modList).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'FireResist', type: 'BASE', value: 25 }),
        expect.objectContaining({ name: 'ColdResist', type: 'BASE', value: 25 }),
      ]),
    );
  });
});
