import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseItem } from './item';
import type { ItemsPack } from './types';

function loadItemsPack(): ItemsPack {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const packPath = path.resolve(
    __dirname,
    '../../../../apps/desktop/public/packs/0_5/items.json',
  );
  return JSON.parse(fs.readFileSync(packPath, 'utf8')) as ItemsPack;
}

describe('Unique item variant/version/group parsing & extracted pack', () => {
  it('filters {variant:N} lines cleanly and defaults to the latest Current variant', () => {
    const itemsPack = loadItemsPack();
    const mistWhisperBase = [
      'Rarity: UNIQUE',
      'Mist Whisper',
      'Makeshift Crossbow',
      'Variant: Pre 0.1.1',
      'Variant: Current',
      '{variant:1}Adds 5 to 10 Cold Damage',
      '{variant:2}Adds 10 to 15 Cold Damage',
      'Gain 5 Mana per enemy killed',
      '{variant:2}30% increased Chill Duration on Enemies',
    ].join('\n');

    // Default (no Selected Variant:) picks variant 2 (Current)
    const parsedDefault = parseItem(mistWhisperBase, itemsPack, 'Weapon 1');
    expect(parsedDefault.variants).toEqual(['Pre 0.1.1', 'Current']);
    expect(parsedDefault.selectedVariant).toBe(2);
    expect(parsedDefault.weaponData?.coldMin).toBe(10);
    expect(parsedDefault.weaponData?.coldMax).toBe(15);
    expect(
      parsedDefault.explicitModLines.some((l) => l.line.includes('Chill Duration')),
    ).toBe(true);

    // Explicit Selected Variant: 1 picks Pre 0.1.1 and excludes variant 2 lines
    const parsedPre = parseItem(
      `${mistWhisperBase}\nSelected Variant: 1`,
      itemsPack,
      'Weapon 1',
    );
    expect(parsedPre.selectedVariant).toBe(1);
    expect(parsedPre.weaponData?.coldMin).toBe(5);
    expect(parsedPre.weaponData?.coldMax).toBe(10);
    expect(
      parsedPre.explicitModLines.some((l) => l.line.includes('Chill Duration')),
    ).toBe(false);
  });

  it('does not let skipped non-matching variant implicit lines consume Implicits count', () => {
    const raw = [
      'Rarity: UNIQUE',
      'Test Variant Amulet',
      'Gold Amulet',
      'Variant: Old',
      'Variant: Current',
      'Selected Variant: 2',
      'Implicits: 1',
      '{variant:1}+10 to Strength',
      '{variant:2}+25 to Intelligence',
      '+50 to maximum Life',
    ].join('\n');

    const parsed = parseItem(raw, undefined, 'Amulet');
    expect(parsed.implicitModLines.map((l) => l.line)).toEqual(['+25 to Intelligence']);
    expect(parsed.explicitModLines.map((l) => l.line)).toEqual(['+50 to maximum Life']);
  });

  it('filters {version:N} and {group:G}{variant:V} tags according to selected version/group', () => {
    const raw = [
      'Rarity: UNIQUE',
      'Skin of the Loyal',
      'Garment',
      'Version: Pre 0.2.0',
      'Version: Current',
      'Selected Version: 1',
      'Has Alt Variant: true',
      'Variant: Armour',
      'Variant: Evasion',
      'Selected Variant Group: 1 = 2',
      '{version:1}+10% to all Elemental Resistances',
      '{version:2}+20% to all Elemental Resistances',
      '{variant:1}{group:1}200% increased Armour',
      '{variant:2}{group:1}200% increased Evasion Rating',
    ].join('\n');

    const parsed = parseItem(raw, undefined, 'Body Armour');
    const allLines = [...parsed.implicitModLines, ...parsed.explicitModLines].map(
      (l) => l.line,
    );
    expect(allLines).toContain('+10% to all Elemental Resistances');
    expect(allLines).not.toContain('+20% to all Elemental Resistances');
    expect(allLines).toContain('200% increased Evasion Rating');
    expect(allLines).not.toContain('200% increased Armour');
  });

  it('extracts >= 400 static PoE 2 uniques into items.json and parses every unique without throwing', () => {
    const itemsPack = loadItemsPack();
    const uniques = itemsPack.uniques ?? [];
    expect(uniques.length).toBeGreaterThanOrEqual(400);

    for (const u of uniques) {
      expect(u.name.length).toBeGreaterThan(0);
      expect(u.baseName.length).toBeGreaterThan(0);
      expect(u.type.length).toBeGreaterThan(0);
      expect(u.raw.startsWith('Rarity: UNIQUE')).toBe(true);
      const parsed = parseItem(u.raw, itemsPack);
      expect(parsed.rarity).toBe('UNIQUE');
    }
  });
});
