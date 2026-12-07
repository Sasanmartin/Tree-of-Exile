import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildItemRaw, parseItem, type ItemsPack } from '@poe2/core';
import {
  CRAFT_ARCHETYPE_PRESETS,
  filterAffixesForBase,
  getItemAnointName,
  partitionPresetsForSlot,
  resolveSelectedAffixLines,
  rollAffixStatLine,
  setAmuletAnoint,
} from './itemCrafting';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const itemsPackPath = path.resolve(
  currentDir,
  '../../../../apps/desktop/public/packs/0_5/items.json',
);

const itemsPack = JSON.parse(fs.readFileSync(itemsPackPath, 'utf-8')) as ItemsPack;

describe('itemCrafting', () => {
  it('interpolates integer, dual-range, and decimal affix lines accurately', () => {
    const dualRange = 'Allies in your Presence deal (21-24) to (32-37) added Attack Cold Damage';
    expect(rollAffixStatLine(dualRange, 0)).toBe(
      'Allies in your Presence deal 21 to 32 added Attack Cold Damage',
    );
    expect(rollAffixStatLine(dualRange, 50)).toBe(
      'Allies in your Presence deal 23 to 35 added Attack Cold Damage',
    );
    expect(rollAffixStatLine(dualRange, 100)).toBe(
      'Allies in your Presence deal 24 to 37 added Attack Cold Damage',
    );

    const decimalRange = '+(1.5-2.5)% to Critical Hit Chance';
    expect(rollAffixStatLine(decimalRange, 0)).toBe('+1.5% to Critical Hit Chance');
    expect(rollAffixStatLine(decimalRange, 50)).toBe('+2% to Critical Hit Chance');
    expect(rollAffixStatLine(decimalRange, 100)).toBe('+2.5% to Critical Hit Chance');
  });

  it('filters craftable prefixes and suffixes matching real 0_5 item base tags', () => {
    const affixes = itemsPack.affixes ?? [];
    expect(affixes.length).toBeGreaterThan(100);

    const wandBase = itemsPack.itemBases['Dueling Wand'];
    expect(wandBase).toBeDefined();
    const wandPrefixes = filterAffixesForBase(affixes, wandBase, 'Prefix');
    const wandSuffixes = filterAffixesForBase(affixes, wandBase, 'Suffix', 'cast speed');
    expect(wandPrefixes.length).toBeGreaterThan(0);
    expect(wandSuffixes.some((a) => a.group === 'IncreasedCastSpeed')).toBe(true);

    const bowBase = itemsPack.itemBases['Gemini Bow'];
    expect(bowBase).toBeDefined();
    const bowPrefixes = filterAffixesForBase(affixes, bowBase, 'Prefix', 'cold');
    expect(bowPrefixes.length).toBeGreaterThan(0);

    const resolved = resolveSelectedAffixLines(affixes, [
      { group: wandSuffixes[0]!.group, tierIndex: 0, rollPercent: 100 },
    ]);
    expect(resolved.length).toBeGreaterThan(0);
    expect(resolved[0]).not.toMatch(/\(\d+-\d+\)/);
  });

  it('partitions presets cleanly for active slot including Swap slots', () => {
    const { recommended, others } = partitionPresetsForSlot('Weapon 1 Swap');
    expect(recommended.length).toBeGreaterThan(0);
    expect(recommended.every((p) => p.slots.includes('Weapon 1'))).toBe(true);
    expect(recommended.length + others.length).toBe(CRAFT_ARCHETYPE_PRESETS.length);
  });

  it('parses every archetype preset against real 0_5 itemsPack with zero unsupported lines', () => {
    for (const preset of CRAFT_ARCHETYPE_PRESETS) {
      expect(preset.itemTitle).not.toMatch(/[+%]/);
      const raw = buildItemRaw({
        rarity: 'RARE',
        title: preset.itemTitle,
        baseName: preset.baseName,
        quality: 20,
        socketCount: preset.sockets,
        explicits: preset.mods,
      });
      const parsed = parseItem(raw, itemsPack);
      expect(parsed.base, `Preset "${preset.id}" missing base "${preset.baseName}"`).toBeDefined();
      expect(parsed.unsupportedLines, `Preset "${preset.id}" had unsupported mods`).toEqual([]);
      const hasEffectiveStats =
        parsed.modList.length > 0 ||
        (parsed.weaponData?.totalDps ?? 0) > 0 ||
        (parsed.armourData?.energyShield ?? 0) > 0 ||
        (parsed.armourData?.armour ?? 0) > 0 ||
        (parsed.flaskData?.lifeTotal ?? 0) > 0 ||
        (parsed.flaskData?.manaTotal ?? 0) > 0 ||
        (parsed.buffModList?.length ?? 0) > 0;
      expect(hasEffectiveStats, `Preset "${preset.id}" produced no stats`).toBe(true);
    }
  });

  it('gets, sets, replaces, and clears Amulet {enchant}Allocates lines cleanly', () => {
    const baseAmulet = [
      'Rarity: RARE',
      'Tempest Charm',
      'Lapis Amulet',
      'Implicits: 1',
      '+25 to Intelligence',
      '+55 to maximum Life',
    ].join('\n');

    expect(getItemAnointName(baseAmulet)).toBeNull();

    const anointed = setAmuletAnoint(baseAmulet, 'Insightfulness');
    expect(getItemAnointName(anointed)).toBe('Insightfulness');
    expect(anointed).toContain('Implicits: 2');
    expect(anointed).toContain('{enchant}Allocates Insightfulness');
    const parsed = parseItem(anointed, itemsPack, 'Amulet');
    expect(parsed.allocatedPassives).toEqual(['Insightfulness']);
    expect(parsed.unsupportedLines).toEqual([]);

    const replaced = setAmuletAnoint(anointed, 'Pure Power');
    expect(getItemAnointName(replaced)).toBe('Pure Power');
    expect(replaced).toContain('Implicits: 2');
    expect(replaced).not.toContain('Insightfulness');

    const cleared = setAmuletAnoint(replaced, null);
    expect(getItemAnointName(cleared)).toBeNull();
    expect(cleared).toContain('Implicits: 1');
    expect(cleared).toContain('+25 to Intelligence');
    expect(cleared).toContain('+55 to maximum Life');
  });
});
