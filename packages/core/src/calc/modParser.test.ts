import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { KeywordFlag, ModFlag, or64, SkillType, type SkillsPack } from './types';
import {
  luaPatternToRegex,
  parseModLine,
  parseModLines,
  sanitizeModLine,
} from './modParser';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '../../../..');

describe('luaPatternToRegex', () => {
  it('converts Lua character classes, escapes, and frontier patterns into RegExp', () => {
    const numRegex = luaPatternToRegex('^([%+%-]?%d+)%% increased ([%a%s]+) damage$');
    const match = numRegex.exec('25% increased Lightning Damage');
    expect(match).not.toBeNull();
    expect(match?.[1]).toBe('25');
    expect(match?.[2]).toBe('Lightning');

    const frontierRegex = luaPatternToRegex('%f[%a]spell%f[%A]');
    expect(frontierRegex.test('increased spell damage')).toBe(true);
    expect(frontierRegex.test('spellslinger')).toBe(false);
  });

  it('throws on unsupported balanced %b patterns', () => {
    expect(() => luaPatternToRegex('%b()')).toThrow(/balanced pattern/i);
  });
});

describe('sanitizeModLine', () => {
  it('strips PoB color codes, metadata tags, and PoE 2 bracketed links', () => {
    expect(
      sanitizeModLine('^x55AAFF{variant:1}25% increased [Lightning] Damage^7'),
    ).toBe('25% increased Lightning Damage');

    expect(
      sanitizeModLine(
        '{tags:critical}30% increased [CriticalHit|Critical Hit] Chance for Spells',
      ),
    ).toBe('30% increased Critical Hit Chance for Spells');
  });
});

describe('parseModLine & parseModLines', () => {
  it('parses damage INC and MORE modifiers with proper flags and types', () => {
    const genericInc = parseModLine('20% increased Damage', 'Test');
    expect(genericInc.supported).toBe(true);
    expect(genericInc.mods).toEqual([
      expect.objectContaining({
        name: 'Damage',
        type: 'INC',
        value: 20,
        flags: 0,
        keywordFlags: 0,
        source: 'Test',
      }),
    ]);

    const spellInc = parseModLine('25% increased Spell Damage', 'Test');
    expect(spellInc.supported).toBe(true);
    expect(spellInc.mods[0]).toMatchObject({
      name: 'Damage',
      type: 'INC',
      value: 25,
      flags: ModFlag.Spell,
    });

    const lightningInc = parseModLine('30% increased Lightning Damage', 'Test');
    expect(lightningInc.supported).toBe(true);
    expect(lightningInc.mods[0]).toMatchObject({
      name: 'LightningDamage',
      type: 'INC',
      value: 30,
      flags: 0,
    });

    const elementalMore = parseModLine('15% more Elemental Damage', 'Test');
    expect(elementalMore.supported).toBe(true);
    expect(elementalMore.mods[0]).toMatchObject({
      name: 'ElementalDamage',
      type: 'MORE',
      value: 15,
    });

    const spellMoreLess = parseModLine('25% more Spell Hit Damage', 'Test');
    expect(spellMoreLess.supported).toBe(true);
    expect(spellMoreLess.mods[0]).toMatchObject({
      name: 'Damage',
      type: 'MORE',
      value: 25,
      flags: ModFlag.Spell | ModFlag.Hit,
    });
  });

  it('parses flat added damage for global, spells, and attacks', () => {
    const globalAdded = parseModLine('Adds 10 to 20 Lightning Damage', 'Ring');
    expect(globalAdded.supported).toBe(true);
    expect(globalAdded.mods).toEqual([
      expect.objectContaining({
        name: 'LightningMin',
        type: 'BASE',
        value: 10,
        flags: 0,
        keywordFlags: 0,
      }),
      expect.objectContaining({
        name: 'LightningMax',
        type: 'BASE',
        value: 20,
        flags: 0,
        keywordFlags: 0,
      }),
    ]);

    const spellAdded = parseModLine('Adds 5 to 15 Cold Damage to Spells', 'Wand');
    expect(spellAdded.supported).toBe(true);
    expect(spellAdded.mods).toEqual([
      expect.objectContaining({
        name: 'ColdMin',
        type: 'BASE',
        value: 5,
        flags: ModFlag.Spell,
      }),
      expect.objectContaining({
        name: 'ColdMax',
        type: 'BASE',
        value: 15,
        flags: ModFlag.Spell,
      }),
    ]);

    const attackAdded = parseModLine('Adds 3 to 8 Fire Damage to Attacks', 'Gloves');
    expect(attackAdded.supported).toBe(true);
    expect(attackAdded.mods[0]).toMatchObject({
      name: 'FireMin',
      type: 'BASE',
      value: 3,
      flags: ModFlag.Attack,
    });
  });

  it('parses cast speed and attack/cast speed modifiers', () => {
    const castInc = parseModLine('16% increased Cast Speed', 'Wand');
    expect(castInc.supported).toBe(true);
    expect(castInc.mods[0]).toMatchObject({
      name: 'Speed',
      type: 'INC',
      value: 16,
      flags: ModFlag.Cast,
    });

    const castLess = parseModLine('15% less Cast Speed', 'Support');
    expect(castLess.supported).toBe(true);
    expect(castLess.mods[0]).toMatchObject({
      name: 'Speed',
      type: 'MORE',
      value: -15,
      flags: ModFlag.Cast,
    });

    const bothSpeed = parseModLine('10% increased Attack and Cast Speed', 'Tree');
    expect(bothSpeed.supported).toBe(true);
    expect(bothSpeed.mods).toEqual([
      expect.objectContaining({
        name: 'Speed',
        type: 'INC',
        value: 10,
        flags: ModFlag.Attack,
      }),
      expect.objectContaining({
        name: 'Speed',
        type: 'INC',
        value: 10,
        flags: ModFlag.Cast,
      }),
    ]);
  });

  it('parses critical hit chance, critical damage bonus, and NeverCrit', () => {
    const spellCrit = parseModLine(
      '30% increased Critical Hit Chance for Spells',
      'Tree',
    );
    expect(spellCrit.supported).toBe(true);
    expect(spellCrit.mods[0]).toMatchObject({
      name: 'CritChance',
      type: 'INC',
      value: 30,
      flags: ModFlag.Spell,
    });

    const critBonus = parseModLine('+25% to Critical Damage Bonus', 'Amulet');
    expect(critBonus.supported).toBe(true);
    expect(critBonus.mods[0]).toMatchObject({
      name: 'CritMultiplier',
      type: 'BASE',
      value: 25,
      flags: 0,
    });

    const spellCritBonus = parseModLine(
      '18% increased Spell Critical Damage Bonus',
      'Tree',
    );
    expect(spellCritBonus.supported).toBe(true);
    expect(spellCritBonus.mods[0]).toMatchObject({
      name: 'CritMultiplier',
      type: 'INC',
      value: 18,
      flags: ModFlag.Spell,
    });

    const neverCrit = parseModLine('Deals no Critical Hits', 'Support');
    expect(neverCrit.supported).toBe(true);
    expect(neverCrit.mods[0]).toMatchObject({
      name: 'NeverCrit',
      type: 'FLAG',
      value: true,
    });
  });

  it('parses flat and percentage attributes including dual and all-attribute lines', () => {
    const intMod = parseModLine('+25 to Intelligence', 'Helmet');
    expect(intMod.supported).toBe(true);
    expect(intMod.mods).toEqual([
      expect.objectContaining({ name: 'Int', type: 'BASE', value: 25 }),
    ]);

    const dualMod = parseModLine('+15 to Dexterity and Intelligence', 'Amulet');
    expect(dualMod.supported).toBe(true);
    expect(dualMod.mods).toHaveLength(2);
    expect(dualMod.mods.map((m) => m.name)).toEqual(['Dex', 'Int']);

    const allAttr = parseModLine('+10 to all Attributes', 'Ring');
    expect(allAttr.supported).toBe(true);
    expect(allAttr.mods.map((m) => m.name)).toEqual(['Str', 'Dex', 'Int']);
  });

  it('parses pools, mana regeneration, and mana cost modifiers', () => {
    const flatMana = parseModLine('+65 to maximum Mana', 'Wand');
    expect(flatMana.supported).toBe(true);
    expect(flatMana.mods[0]).toMatchObject({
      name: 'Mana',
      type: 'BASE',
      value: 65,
    });

    const incMana = parseModLine('12% increased maximum Mana', 'Tree');
    expect(incMana.supported).toBe(true);
    expect(incMana.mods[0]).toMatchObject({
      name: 'Mana',
      type: 'INC',
      value: 12,
    });

    const manaRegen = parseModLine('35% increased Mana Regeneration Rate', 'Ring');
    expect(manaRegen.supported).toBe(true);
    expect(manaRegen.mods[0]).toMatchObject({
      name: 'ManaRegen',
      type: 'INC',
      value: 35,
    });

    const redManaCost = parseModLine('15% reduced Mana Cost of Skills', 'Tree');
    expect(redManaCost.supported).toBe(true);
    expect(redManaCost.mods[0]).toMatchObject({
      name: 'ManaCost',
      type: 'INC',
      value: -15,
    });
  });

  it('parses resistances, penetration, chains, projectiles, gain-as-extra, and gem levels', () => {
    const pen = parseModLine('Damage Penetrates 15% Lightning Resistance', 'Tree');
    expect(pen.supported).toBe(true);
    expect(pen.mods[0]).toMatchObject({
      name: 'LightningPenetration',
      type: 'BASE',
      value: 15,
    });

    const chain = parseModLine('Chains +1 Times', 'Tree');
    expect(chain.supported).toBe(true);
    expect(chain.mods[0]).toMatchObject({
      name: 'ChainCountMax',
      type: 'BASE',
      value: 1,
    });

    const gainExtra = parseModLine(
      'Gain 20% of Damage as Extra Lightning Damage',
      'Wand',
    );
    expect(gainExtra.supported).toBe(true);
    expect(gainExtra.mods[0]).toMatchObject({
      name: 'DamageGainAsLightning',
      type: 'BASE',
      value: 20,
    });

    const gemLevel = parseModLine(
      '+2 to Level of all Lightning Spell Skills',
      'Wand',
    );
    expect(gemLevel.supported).toBe(true);
    expect(gemLevel.mods[0]).toMatchObject({
      name: 'GemLevel',
      type: 'BASE',
      value: 2,
      tags: [
        { type: 'GemTag', gemTag: 'lightning' },
        { type: 'GemTag', gemTag: 'spell' },
      ],
    });
  });

  it('parses conditional and per-stat modifiers', () => {
    const vsShocked = parseModLine(
      '30% increased Damage against Shocked Enemies',
      'Tree',
    );
    expect(vsShocked.supported).toBe(true);
    expect(vsShocked.mods[0]).toMatchObject({
      name: 'Damage',
      type: 'INC',
      value: 30,
      tags: [{ type: 'ActorCondition', actor: 'enemy', var: 'Shocked' }],
    });

    const perMana = parseModLine(
      '3% increased Spell Damage per 100 Maximum Mana',
      'Tree',
    );
    expect(perMana.supported).toBe(true);
    expect(perMana.mods[0]).toMatchObject({
      name: 'Damage',
      type: 'INC',
      value: 3,
      flags: ModFlag.Spell,
      tags: [{ type: 'PerStat', stat: 'Mana', div: 100 }],
    });

    const mom = parseModLine(
      'All Damage from Hits is taken from your Mana before Life',
      'Keystone',
    );
    expect(mom.supported).toBe(true);
    expect(mom.mods[0]).toMatchObject({
      name: 'DamageTakenFromManaBeforeLife',
      type: 'BASE',
      value: 100,
    });
  });

  it('records unsupported lines cleanly without throwing', () => {
    const batch = parseModLines(
      [
        '25% increased Spell Damage',
        'Minions revive 15% faster after dying in an Offering',
        '+40 to maximum Mana',
      ],
      'CustomSource',
    );

    expect(batch.mods).toHaveLength(2);
    expect(batch.unsupported).toEqual([
      {
        source: 'CustomSource',
        line: 'Minions revive 15% faster after dying in an Offering',
      },
    ]);
  });
});

describe('Integration with extracted data packs (0_5)', () => {
  it('verifies skills.json contains ArcPlayer Level 1 & Level 20 and core supports', () => {
    const skillsPath = path.join(
      rootDir,
      'apps/desktop/public/packs/0_5/skills.json',
    );
    expect(fs.existsSync(skillsPath)).toBe(true);

    const pack = JSON.parse(fs.readFileSync(skillsPath, 'utf-8')) as SkillsPack;
    expect(pack.version).toBe('0_5');
    expect(pack.pob2Commit).toBe('bb52d6b368307457eb9c54bb13f1829993d390b1');
    expect(pack.gameConstants['LifePerStrBase']).toBe(2);
    expect(pack.gameConstants['ManaPerIntBase']).toBe(2);

    const arc = pack.skills['ArcPlayer'];
    expect(arc).toBeDefined();
    expect(arc?.name).toBe('Arc');
    expect(arc?.castTime).toBe(1.1);
    expect(arc?.skillTypes?.[SkillType.Spell]).toBe(true);
    expect(arc?.skillTypes?.[SkillType.Lightning]).toBe(true);
    expect(arc?.skillTypes?.[SkillType.Chains]).toBe(true);

    const lvl1 = arc?.statSets?.[0]?.levels['1'] ?? arc?.levels?.['1'];
    expect(lvl1).toBeDefined();
    expect(lvl1?.critChance).toBe(9);
    expect(lvl1?.cost?.['Mana']).toBe(8);
    expect(lvl1?.values).toEqual([1, 13, 5]);

    const lvl20 = arc?.statSets?.[0]?.levels['20'] ?? arc?.levels?.['20'];
    expect(lvl20).toBeDefined();
    expect(lvl20?.critChance).toBe(9);
    expect(lvl20?.cost?.['Mana']).toBe(81);
    expect(lvl20?.values).toEqual([20, 386, 9]);

    // Verify supports
    expect(pack.skills['SupportControlledDestructionPlayer']).toBeDefined();
    expect(pack.skills['SupportConsideredCastingPlayer']).toBeDefined();
    expect(pack.skills['SupportAddedLightningDamagePlayer']).toBeDefined();
    expect(pack.skills['SupportLightningMasteryPlayer']).toBeDefined();
    expect(pack.skills['SupportChainPlayer']).toBeDefined();
    expect(pack.skills['SupportRapidCastingPlayer']).toBeDefined();
  });

  it('parses Sorceress / Stormweaver passive tree nodes from tree.json', () => {
    const treePath = path.join(rootDir, 'apps/desktop/public/packs/0_5/tree.json');
    expect(fs.existsSync(treePath)).toBe(true);

    const tree = JSON.parse(fs.readFileSync(treePath, 'utf-8')) as {
      nodes: Record<
        string,
        {
          id: number;
          name?: string;
          ascendancyName?: string;
          stats?: string[];
        }
      >;
    };

    const stormweaverStats: string[] = [];
    const lightningAndSpellStats: string[] = [];

    for (const node of Object.values(tree.nodes)) {
      if (!node.stats || node.stats.length === 0) continue;
      if (node.ascendancyName === 'Stormweaver') {
        stormweaverStats.push(...node.stats);
      }
      for (const s of node.stats) {
        if (
          /^(?:\d+% increased (?:Lightning|Spell|Elemental) Damage|\d+% increased Cast Speed|\d+% increased Maximum Mana|\d+% increased Mana Regeneration Rate|\d+% increased Critical Hit Chance(?: for Spells)?|\+\d+% to Critical Damage Bonus)$/i.test(
            s,
          )
        ) {
          lightningAndSpellStats.push(s);
        }
      }
    }

    expect(stormweaverStats.length).toBeGreaterThan(0);
    const swParsed = parseModLines(stormweaverStats, 'Tree: Stormweaver');
    expect(swParsed.mods.length).toBeGreaterThan(10);

    expect(lightningAndSpellStats.length).toBeGreaterThan(20);
    const coreTreeParsed = parseModLines(
      lightningAndSpellStats,
      'Tree: SorceressCore',
    );
    expect(coreTreeParsed.unsupported).toHaveLength(0);
    expect(coreTreeParsed.mods.length).toBe(lightningAndSpellStats.length);
  });

  it('parses Phase 3 local/global defences, Spirit, slot-scoped ES, block, and keystones', () => {
    const combinedEs = parseModLine('80% increased Armour and Energy Shield', 'Body');
    expect(combinedEs.supported).toBe(true);
    expect(combinedEs.mods[0]).toMatchObject({
      name: 'ArmourAndEnergyShield',
      type: 'INC',
      value: 80,
    });

    const focusEs = parseModLine('40% increased Energy Shield from Equipped Focus', 'Body');
    expect(focusEs.supported).toBe(true);
    expect(focusEs.mods[0]).toMatchObject({
      name: 'EnergyShield',
      type: 'INC',
      value: 40,
      tags: [{ type: 'SlotName', slotName: 'Weapon 2' }],
    });

    const spiritFlat = parseModLine('+15 to Spirit', 'Amulet');
    expect(spiritFlat.supported).toBe(true);
    expect(spiritFlat.mods[0]).toMatchObject({ name: 'Spirit', type: 'BASE', value: 15 });

    const spiritInc = parseModLine('30% increased Spirit', 'Sceptre');
    expect(spiritInc.supported).toBe(true);
    expect(spiritInc.mods[0]).toMatchObject({ name: 'Spirit', type: 'INC', value: 30 });

    const blockMod = parseModLine('25% increased Block chance', 'Shield');
    expect(blockMod.supported).toBe(true);
    expect(blockMod.mods[0]).toMatchObject({ name: 'BlockChance', type: 'INC', value: 25 });

    const ci = parseModLine('Chaos Inoculation', 'Keystone');
    expect(ci.supported).toBe(true);
    expect(ci.mods[0]).toMatchObject({ name: 'ChaosInoculation', type: 'FLAG', value: true });

    const eb = parseModLine('Eldritch Battery', 'Keystone');
    expect(eb.supported).toBe(true);
    expect(eb.mods).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'EldritchBattery', type: 'FLAG', value: true }),
        expect.objectContaining({ name: 'EnergyShieldConvertToMana', type: 'BASE', value: 100 }),
      ]),
    );
  });

  it('parses v0.3 PoE 2 tree modifiers and reaches >= 85% real 0_5 tree stat-line coverage', () => {
    const cases: Array<[string, string, string, number]> = [
      ['Gain Deflection Rating equal to 4% of Evasion Rating', 'DeflectionRatingFromEvasion', 'BASE', 4],
      ['10% increased Area of Effect for Attacks', 'AreaOfEffect', 'INC', 10],
      ['30% increased Flammability Magnitude', 'EnemyFlammabilityMagnitude', 'INC', 30],
      ['15% increased Armour, Evasion and Energy Shield from Equipped Shield', 'Defences', 'INC', 15],
      ['Gain additional Stun Threshold equal to 8% of maximum Energy Shield', 'StunThresholdFromES', 'BASE', 8],
      ['Gain 1 Rage on Melee Hit', 'RageOnMeleeHit', 'BASE', 1],
      ['25% increased Critical Damage Bonus for Attack Damage', 'CritMultiplier', 'INC', 25],
      ['5% reduced Movement Speed Penalty from using Skills while moving', 'MovementSpeedPenaltyWhileUsingSkills', 'INC', -5],
    ];
    for (const [line, modName, modType, val] of cases) {
      const parsed = parseModLine(line, 'Tree:Test');
      expect(parsed.supported, `Expected supported: "${line}"`).toBe(true);
      expect(parsed.mods[0]).toMatchObject({ name: modName, type: modType, value: val });
    }

    const treePath = path.join(rootDir, 'apps/desktop/public/packs/0_5/tree.json');
    const tree = JSON.parse(fs.readFileSync(treePath, 'utf-8')) as {
      nodes: Record<string, { stats?: string[] }>;
    };
    let total = 0;
    let supported = 0;
    for (const node of Object.values(tree.nodes)) {
      for (const raw of node.stats ?? []) {
        for (const subLine of raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
          total++;
          if (parseModLine(subLine, 'Tree').supported) supported++;
        }
      }
    }
    expect(total).toBeGreaterThan(5000);
    expect(supported / total).toBeGreaterThanOrEqual(0.85);
  });

  it('parses v0.4 weapon-class scopes, conditional tags, recovery, minions/totems, and Smith of Kitava / multi-line wraps', () => {
    const oneHandSpeed = parseModLine('8% increased Attack Speed with One Handed Melee Weapons', 'Tree');
    expect(oneHandSpeed.supported).toBe(true);
    expect(oneHandSpeed.mods[0]).toMatchObject({
      name: 'Speed',
      type: 'INC',
      value: 8,
    });
    expect(oneHandSpeed.mods[0]!.flags).toBe(
      or64(ModFlag.Attack, ModFlag.Weapon1H, ModFlag.WeaponMelee),
    );

    const recoup = parseModLine('12% of Physical Damage taken Recouped as Life', 'Tree');
    expect(recoup.supported).toBe(true);
    expect(recoup.mods[0]).toMatchObject({ name: 'PhysicalLifeRecoup', type: 'BASE', value: 12 });

    const condArmour = parseModLine('40% increased Armour while Bleeding', 'Tree');
    expect(condArmour.supported).toBe(true);
    expect(condArmour.mods[0]).toMatchObject({
      name: 'Armour',
      type: 'INC',
      value: 40,
      tags: [{ type: 'Condition', var: 'Bleeding' }],
    });

    const minionCrit = parseModLine('Minions have 20% increased Critical Hit Chance', 'Tree');
    expect(minionCrit.supported).toBe(true);
    expect(minionCrit.mods[0]).toMatchObject({
      name: 'MinionCritChance',
      type: 'INC',
      value: 20,
      keywordFlags: KeywordFlag.Minion,
    });

    const smithRes = parseModLine('Body Armour grants +75% to Fire Resistance', 'Tree:Tantalum Alloy');
    expect(smithRes.supported).toBe(true);
    expect(smithRes.mods[0]).toMatchObject({
      name: 'FireResist',
      type: 'BASE',
      value: 75,
      tags: [{ type: 'Condition', var: 'UsingNormalBodyArmour' }],
    });

    const quality = parseModLine('+2% to Quality of all Skills', 'Tree:Skill Gem Quality');
    expect(quality.supported).toBe(true);
    expect(quality.mods[0]).toMatchObject({ name: 'GemQuality', type: 'BASE', value: 2 });

    const wrapped = parseModLines(
      ['Attacks using your Weapons have Added Physical Damage equal\nto 25% of the Accuracy Rating on the Weapon'],
      'Tree:Penetrate',
    );
    expect(wrapped.unsupported).toHaveLength(0);
    expect(wrapped.mods[0]).toMatchObject({ name: 'WeaponAccuracyAsPhys', type: 'BASE', value: 25 });
  });
});
