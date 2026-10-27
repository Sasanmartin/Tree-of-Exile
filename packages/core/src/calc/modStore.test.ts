import { describe, expect, it } from 'vitest';
import {
  and64,
  ceilSymmetric,
  floor,
  floorSymmetric,
  KeywordFlag,
  matchKeywordFlags,
  ModFlag,
  not64,
  or64,
  round,
  roundSymmetric,
  SkillType,
  xor64,
} from './types';
import {
  buildStatBreakdown,
  calcMod,
  calcMods,
  calcVal,
  compareModParams,
  createMod,
  formatFlags,
  formatTag,
  formatTags,
  ModDB,
  ModList,
  scaleModValue,
  setSource,
} from './modStore';

describe('53-bit ModFlag bitwise helpers & matchKeywordFlags', () => {
  it('handles lower and upper 32-bit flags in and64, or64, xor64, not64', () => {
    expect(and64()).toBe(0);
    expect(and64(undefined, null)).toBe(0);

    const melee1H = or64(ModFlag.Attack, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    expect(melee1H).toBe(0x0000000500000001);

    expect(and64(melee1H, ModFlag.WeaponMelee)).toBe(ModFlag.WeaponMelee);
    expect(and64(melee1H, ModFlag.Weapon1H)).toBe(ModFlag.Weapon1H);
    expect(and64(melee1H, ModFlag.Weapon2H)).toBe(0);
    expect(and64(melee1H, ModFlag.Attack)).toBe(ModFlag.Attack);

    const weaponMasked = and64(
      or64(ModFlag.Sword, ModFlag.WeaponMelee, ModFlag.Weapon1H, ModFlag.Attack),
      ModFlag.WeaponMask
    );
    expect(weaponMasked).toBe(or64(ModFlag.Sword, ModFlag.WeaponMelee, ModFlag.Weapon1H));

    // xor64
    const toggled = xor64(melee1H, ModFlag.Weapon1H, ModFlag.Weapon2H);
    expect(and64(toggled, ModFlag.Weapon1H)).toBe(0);
    expect(and64(toggled, ModFlag.Weapon2H)).toBe(ModFlag.Weapon2H);
    expect(and64(toggled, ModFlag.WeaponMelee)).toBe(ModFlag.WeaponMelee);

    // not64
    expect(not64(undefined)).toBe(0);
    const inverted1H = not64(ModFlag.Weapon1H);
    expect(and64(melee1H, inverted1H)).toBe(or64(ModFlag.Attack, ModFlag.WeaponMelee));
  });

  it('matches keyword flags with default any-match vs KeywordFlag.MatchAll', () => {
    const fireSpell = or64(KeywordFlag.Fire, KeywordFlag.Spell);
    const fireCold = or64(KeywordFlag.Fire, KeywordFlag.Cold);
    const coldLightning = or64(KeywordFlag.Cold, KeywordFlag.Lightning);

    // Empty modKeywordFlags matches everything
    expect(matchKeywordFlags(0, 0)).toBe(true);
    expect(matchKeywordFlags(fireSpell, 0)).toBe(true);

    // Default any-match
    expect(matchKeywordFlags(fireSpell, fireCold)).toBe(true);
    expect(matchKeywordFlags(fireSpell, coldLightning)).toBe(false);

    // MatchAll requires all specified flags in modKeywordFlags to be present in keywordFlags
    const modFireColdAll = or64(KeywordFlag.Fire, KeywordFlag.Cold, KeywordFlag.MatchAll);
    const modFireSpellAll = or64(KeywordFlag.Fire, KeywordFlag.Spell, KeywordFlag.MatchAll);
    expect(matchKeywordFlags(fireSpell, modFireColdAll)).toBe(false);
    expect(matchKeywordFlags(fireSpell, modFireSpellAll)).toBe(true);
    expect(
      matchKeywordFlags(or64(KeywordFlag.Fire, KeywordFlag.Cold, KeywordFlag.Spell), modFireColdAll)
    ).toBe(true);
  });
});

describe('Rounding helpers', () => {
  it('computes round and floor with and without precision', () => {
    expect(round(2.4)).toBe(2);
    expect(round(2.5)).toBe(3);
    expect(round(2.556, 2)).toBe(2.56);
    expect(round(2.554, 2)).toBe(2.55);

    expect(floor(2.9)).toBe(2);
    expect(floor(1.15, 2)).toBe(1.15); // avoids float drift 1.15 * 100 = 114.99999999999999
    expect(floor(1.159, 2)).toBe(1.15);
  });

  it('computes symmetric rounding helpers for positive and negative values', () => {
    expect(roundSymmetric(2.5)).toBe(3);
    expect(roundSymmetric(-2.5)).toBe(-3);
    expect(roundSymmetric(2.55, 1)).toBe(2.6);
    expect(roundSymmetric(-2.55, 1)).toBe(-2.6);

    expect(floorSymmetric(2.9)).toBe(2);
    expect(floorSymmetric(-2.9)).toBe(-2);
    expect(floorSymmetric(1.29, 1)).toBe(1.2);
    expect(floorSymmetric(-1.29, 1)).toBe(-1.2);

    expect(ceilSymmetric(2.1)).toBe(3);
    expect(ceilSymmetric(-2.1)).toBe(-3);
    expect(ceilSymmetric(1.21, 1)).toBe(1.3);
    expect(ceilSymmetric(-1.21, 1)).toBe(-1.3);
  });
});

describe('ModTools helpers: createMod, compareModParams, setSource, scaleModValue', () => {
  it('creates mods with flexible argument signatures', () => {
    const basic = createMod('Life', 'BASE', 50);
    expect(basic).toEqual({
      name: 'Life',
      type: 'BASE',
      value: 50,
      flags: 0,
      keywordFlags: 0,
      tags: [],
    });

    const withSourceAndFlags = createMod(
      'Damage',
      'INC',
      25,
      'Item:1',
      ModFlag.Attack,
      KeywordFlag.Fire,
      { type: 'Condition', var: 'Ignited' },
      [{ type: 'Multiplier', var: 'FrenzyCharge' }]
    );
    expect(withSourceAndFlags).toEqual({
      name: 'Damage',
      type: 'INC',
      value: 25,
      source: 'Item:1',
      flags: ModFlag.Attack,
      keywordFlags: KeywordFlag.Fire,
      tags: [
        { type: 'Condition', var: 'Ignited' },
        { type: 'Multiplier', var: 'FrenzyCharge' },
      ],
    });

    const withTagsWithoutSource = createMod('Speed', 'MORE', 10, {
      type: 'Condition',
      var: 'Onslaught',
    });
    expect(withTagsWithoutSource.source).toBeUndefined();
    expect(withTagsWithoutSource.flags).toBe(0);
    expect(withTagsWithoutSource.tags).toEqual([{ type: 'Condition', var: 'Onslaught' }]);
  });

  it('compares mod parameters ignoring value and source', () => {
    const modA = createMod('Damage', 'INC', 20, 'Tree:1', ModFlag.Spell, KeywordFlag.Fire, {
      type: 'Condition',
      var: 'LowLife',
    });
    const modB = createMod('Damage', 'INC', 45, 'Item:2', ModFlag.Spell, KeywordFlag.Fire, {
      type: 'Condition',
      var: 'LowLife',
    });
    const modDiffTag = createMod('Damage', 'INC', 20, 'Tree:1', ModFlag.Spell, KeywordFlag.Fire, {
      type: 'Condition',
      var: 'FullLife',
    });
    const modDiffFlags = createMod('Damage', 'INC', 20, 'Tree:1', ModFlag.Attack, KeywordFlag.Fire, {
      type: 'Condition',
      var: 'LowLife',
    });

    expect(compareModParams(modA, modB)).toBe(true);
    expect(compareModParams(modA, modDiffTag)).toBe(false);
    expect(compareModParams(modA, modDiffFlags)).toBe(false);
  });

  it('sets source on mod and nested mod payload', () => {
    const inner = createMod('Life', 'BASE', 10);
    const outer = createMod('ExtraMod', 'LIST', { mod: inner });
    setSource(outer, 'Gem:1');
    expect(outer.source).toBe('Gem:1');
    expect(outer.value.mod.source).toBe('Gem:1');
  });

  it('scales mod values respecting unscalable tags, high precision, and rounding modes', () => {
    const normal = createMod('Life', 'BASE', 15);
    expect(scaleModValue(normal, 1.5).value).toBe(22); // trunc(round(22.5, 2)) = 22
    expect(scaleModValue(normal, 1.5, undefined, true).value).toBe(23); // roundSymmetric(22.5) = 23

    // Fractional base value uses DEFAULT_HIGH_PRECISION (1)
    const fractional = createMod('ManaRegen', 'BASE', 1.5);
    expect(scaleModValue(fractional, 1.25).value).toBe(1.8); // floor(1.875 * 10) / 10 = 1.8

    // High precision mod (CritChance BASE has precision 2)
    const crit = createMod('CritChance', 'BASE', 1.25);
    expect(scaleModValue(crit, 1.33).value).toBe(1.66); // floor(1.6625 * 100) / 100 = 1.66

    // Unscalable tag
    const unscalable = createMod('Effect', 'BASE', 10, {
      type: 'GlobalEffect',
      effectType: 'Buff',
      unscalable: true,
    });
    expect(scaleModValue(unscalable, 2).value).toBe(10);

    // Nested mod and keyOfScaledMod
    const nested = createMod('Nested', 'LIST', { mod: createMod('Damage', 'INC', 10) });
    expect(scaleModValue(nested, 1.5).value.mod.value).toBe(15);

    const keyScaledLevel = createMod('KeyScaled', 'LIST', {
      keyOfScaledMod: 'val',
      key: 'level',
      val: 5,
    });
    expect(scaleModValue(keyScaledLevel, 1.5).value.val).toBe(7);

    const keyScaledOther = createMod('KeyScaled', 'LIST', {
      keyOfScaledMod: 'val',
      key: 'other',
      val: 5.1,
    });
    expect(scaleModValue(keyScaledOther, 1.25).value.val).toBe(6.38);
  });

  it('formats flags and tags cleanly', () => {
    expect(formatFlags(0, ModFlag)).toBe('-');
    expect(formatFlags(or64(ModFlag.Attack, ModFlag.Spell), ModFlag)).toBe('Attack,Spell');
    expect(formatTags([])).toBe('-');
    expect(formatTag({ type: 'Condition', var: 'LowLife', neg: true })).toBe(
      'type=Condition/neg=true/var=LowLife'
    );
  });
});

describe('ModDB operations', () => {
  it('supports addMod, addList, newMod, addDB, sum, sumPositiveValues, sumNegativeValues', () => {
    const db = new ModDB();
    db.addMod(createMod('Life', 'BASE', 50, 'Tree'));
    db.addList([
      createMod('Life', 'BASE', 30, 'Item:1'),
      createMod('Life', 'INC', 20, 'Tree'),
      createMod('Life', 'INC', -10, 'Curse'),
    ]);
    db.newMod('Mana', 'BASE', 40, 'Tree');

    const otherDB = new ModDB();
    otherDB.newMod('Life', 'BASE', 20, 'Item:2');
    db.addDB(otherDB);

    expect(db.sum('BASE', null, 'Life')).toBe(100);
    expect(db.sum('BASE', { source: 'Item' }, 'Life')).toBe(50);
    expect(db.sum('BASE', null, 'Life', 'Mana')).toBe(140);
    expect(db.sum('INC', null, 'Life')).toBe(10);
    expect(db.sumPositiveValues('INC', null, 'Life')).toBe(20);
    expect(db.sumNegativeValues('INC', null, 'Life')).toBe(-10);
  });

  it('computes more() with per-modName round(modResult, 2) and highPrecisionMods floor rounding', () => {
    const db = new ModDB();
    // Two MORE mods under 'Damage': (1 + 0.15) * (1 + 0.15) = 1.3225 -> round(1.3225, 2) = 1.32
    db.newMod('Damage', 'MORE', 15);
    db.newMod('Damage', 'MORE', 15);
    // One MORE mod under 'SpellDamage': 1.1
    db.newMod('SpellDamage', 'MORE', 10);

    expect(db.more(null, 'Damage')).toBe(1.32);
    expect(db.more(null, 'Damage', 'SpellDamage')).toBeCloseTo(1.32 * 1.1, 6);

    // High precision MORE mod: SupportManaMultiplier defaults to MORE precision 4
    db.newMod('SupportManaMultiplier', 'MORE', 12.5);
    db.newMod('SupportManaMultiplier', 'MORE', 10);
    // 1.125 * 1.1 = 1.2375 -> floor(1.2375 * 10000) / 10000 = 1.2375 (whereas round(..., 2) would be 1.24)
    expect(db.more(null, 'SupportManaMultiplier')).toBe(1.2375);

    // Custom highPrecisionMods on ModDB
    db.highPrecisionMods = { CustomMore: { MORE: 3 } };
    db.newMod('CustomMore', 'MORE', 11);
    db.newMod('CustomMore', 'MORE', 11);
    // 1.11 * 1.11 = 1.2321 -> floor(1.2321 * 1000) / 1000 = 1.232
    expect(db.more(null, 'CustomMore')).toBe(1.232);
  });

  it('supports flag, override, list, tabulate, max, hasMod, combine', () => {
    const db = new ModDB();
    db.newMod('Onslaught', 'FLAG', true, 'Tree');
    db.newMod('CritOverride', 'OVERRIDE', 5, 'Item:1');
    db.newMod('CritOverrideZero', 'OVERRIDE', 0, 'Item:2');
    db.newMod('ExtraSkill', 'LIST', { skillId: 'Spark' }, 'Item:1');
    db.newMod('ExtraSkill', 'LIST', { skillId: 'Arc' }, 'Item:2');
    db.newMod('MaxRes', 'MAX', 78, 'Tree');
    db.newMod('MaxRes', 'MAX', 82, 'Item:1');
    db.newMod('ZeroBase', 'BASE', 0, 'Tree');
    db.newMod('NonZeroBase', 'BASE', 10, 'Tree');

    expect(db.flag(null, 'Onslaught')).toBe(true);
    expect(db.flag(null, 'NonExistent')).toBe(false);
    expect(db.combine('FLAG', null, 'Onslaught')).toBe(true);

    expect(db.override(null, 'CritOverride')).toBe(5);
    expect(db.override(null, 'CritOverrideZero')).toBe(0);
    expect(db.combine('OVERRIDE', null, 'CritOverride')).toBe(5);

    expect(db.list(null, 'ExtraSkill')).toEqual([{ skillId: 'Spark' }, { skillId: 'Arc' }]);
    expect(db.combine('LIST', null, 'ExtraSkill')).toHaveLength(2);

    expect(db.max(null, 'MaxRes')).toBe(82);
    expect(db.combine('MAX', null, 'MaxRes')).toBe(82);

    // tabulate filters out 0 values unless OVERRIDE
    const tabulatedBase = db.tabulate('BASE', null, 'ZeroBase', 'NonZeroBase');
    expect(tabulatedBase).toHaveLength(1);
    expect(tabulatedBase[0]?.value).toBe(10);

    const tabulatedOverride = db.tabulate('OVERRIDE', null, 'CritOverrideZero');
    expect(tabulatedOverride).toHaveLength(1);
    expect(tabulatedOverride[0]?.value).toBe(0);

    expect(db.hasMod('BASE', null, 'ZeroBase')).toBe(true);
    expect(db.hasMod('MORE', null, 'ZeroBase')).toBe(false);
    expect(db.hasMod(null, null, 'ZeroBase')).toBe(true);
  });
});

describe('ModList operations & parity with ModDB', () => {
  it('maintains parity with ModDB and supports mergeMod, mergeNewMod, scaleAddMod, scaleAddList, iterator, toArray', () => {
    const list = new ModList();
    list.mergeNewMod('Damage', 'INC', 10, 'Tree', ModFlag.Spell);
    list.mergeNewMod('Damage', 'INC', 15, 'Item', ModFlag.Spell);
    // Should merge into single mod with value 25
    expect(list.length).toBe(1);
    expect(list.sum('INC', { flags: ModFlag.Spell }, 'Damage')).toBe(25);

    // Non-additive mod (FLAG) with skipNonAdditive = true should be skipped
    list.mergeMod(createMod('CannotEvade', 'FLAG', true), true);
    expect(list.length).toBe(1);

    // With skipNonAdditive = false (default), it is added
    list.mergeMod(createMod('CannotEvade', 'FLAG', true));
    expect(list.length).toBe(2);
    expect(list.flag(null, 'CannotEvade')).toBe(true);

    // scaleAddMod and scaleAddList
    list.scaleAddMod(createMod('Life', 'BASE', 20), 1.5);
    expect(list.sum('BASE', null, 'Life')).toBe(30);

    list.scaleAddList([createMod('Mana', 'BASE', 10), createMod('Dex', 'BASE', 20)], 2);
    expect(list.sum('BASE', null, 'Mana')).toBe(20);
    expect(list.sum('BASE', null, 'Dex')).toBe(40);

    // Iterator & toArray
    const collected = [...list];
    expect(collected).toHaveLength(5);
    expect(list.toArray()).toEqual(collected);

    // more, override, list, tabulate, hasMod parity
    list.newMod('Damage', 'MORE', 20);
    list.newMod('Damage', 'MORE', 10);
    expect(list.more(null, 'Damage')).toBe(1.32);

    list.newMod('SpeedOverride', 'OVERRIDE', 1.5);
    expect(list.override(null, 'SpeedOverride')).toBe(1.5);

    list.newMod('TagItem', 'LIST', 'val1');
    expect(list.list(null, 'TagItem')).toEqual(['val1']);
    expect(list.tabulate('LIST', null, 'TagItem')).toHaveLength(1);
    expect(list.hasMod('LIST', null, 'TagItem')).toBe(true);
  });
});

describe('evalMod across all ModTag types', () => {
  it('evaluates Condition and ActorCondition tags', () => {
    const enemyDB = new ModDB();
    enemyDB.conditions['Chilled'] = true;

    const playerDB = new ModDB(undefined, { enemy: { modDB: enemyDB } });
    playerDB.conditions['LowLife'] = true;
    playerDB.newMod('Condition:Onslaught', 'FLAG', true);

    // Condition: var, varList, neg, skillCond
    playerDB.newMod('Damage', 'INC', 20, { type: 'Condition', var: 'LowLife' });
    playerDB.newMod('Damage', 'INC', 15, { type: 'Condition', var: 'Onslaught' });
    playerDB.newMod('Damage', 'INC', 10, { type: 'Condition', var: 'FullLife', neg: true });
    playerDB.newMod('Damage', 'INC', 25, {
      type: 'Condition',
      varList: ['MissingCond', 'SkillSpecificCond'],
    });
    expect(playerDB.sum('INC', { skillCond: { SkillSpecificCond: true } }, 'Damage')).toBe(70);

    // ActorCondition
    playerDB.newMod('HitDamage', 'MORE', 30, {
      type: 'ActorCondition',
      actor: 'enemy',
      var: 'Chilled',
    });
    playerDB.newMod('HitDamage', 'MORE', 50, {
      type: 'ActorCondition',
      actor: 'enemy',
      var: 'Frozen',
    });
    expect(playerDB.more(null, 'HitDamage')).toBe(1.3);
  });

  it('evaluates Multiplier (div, base, limit, limitTotal, globalLimit) and MultiplierThreshold', () => {
    const db = new ModDB();
    db.multipliers['PowerCharge'] = 5;
    db.newMod('Multiplier:FrenzyCharge', 'BASE', 4);

    // Basic multiplier with base, div, limit
    db.newMod('Crit', 'INC', 10, {
      type: 'Multiplier',
      var: 'PowerCharge',
      base: 5,
      div: 2,
      limit: 2,
    });
    // mult = min(floor(5 / 2), 2) = 2 -> value = 10 * 2 + 5 = 25
    expect(db.sum('INC', null, 'Crit')).toBe(25);

    // Multiplier with limitTotal
    db.newMod('Speed', 'INC', 6, {
      type: 'Multiplier',
      var: 'FrenzyCharge',
      limit: 20,
      limitTotal: true,
    });
    // 6 * 4 = 24, capped at limitTotal 20
    expect(db.sum('INC', null, 'Speed')).toBe(20);

    // Multiplier with globalLimit across multiple mods
    db.newMod('GlobalCapped', 'INC', 10, {
      type: 'Multiplier',
      var: 'PowerCharge',
      globalLimit: 70,
      globalLimitKey: 'cap1',
    });
    db.newMod('GlobalCapped', 'INC', 10, {
      type: 'Multiplier',
      var: 'FrenzyCharge',
      globalLimit: 70,
      globalLimitKey: 'cap1',
    });
    // First mod gives 50, second mod wants 40 but capped at 70 total -> 50 + 20 = 70
    expect(db.sum('INC', null, 'GlobalCapped')).toBe(70);

    // MultiplierThreshold
    db.newMod('ThresholdBonus', 'BASE', 100, {
      type: 'MultiplierThreshold',
      var: 'PowerCharge',
      threshold: 5,
    });
    db.newMod('ThresholdFail', 'BASE', 100, {
      type: 'MultiplierThreshold',
      var: 'PowerCharge',
      threshold: 6,
    });
    db.newMod('ThresholdUpperPass', 'BASE', 50, {
      type: 'MultiplierThreshold',
      var: 'FrenzyCharge',
      threshold: 4,
      upper: true,
    });
    db.newMod('ThresholdUpperEqualsFail', 'BASE', 50, {
      type: 'MultiplierThreshold',
      var: 'FrenzyCharge',
      threshold: 4,
      upper: true,
      equals: true,
    });
    expect(
      db.sum(
        'BASE',
        null,
        'ThresholdBonus',
        'ThresholdFail',
        'ThresholdUpperPass',
        'ThresholdUpperEqualsFail'
      )
    ).toBe(150);
  });

  it('evaluates PerStat, PercentStat, and StatThreshold tags', () => {
    const db = new ModDB(undefined, {
      output: { Str: 250, Dex: 100, Life: 2000, MaxLife: 2500 },
    });

    // PerStat: 2% INC per 10 Str -> floor(250/10) * 2 = 50
    db.newMod('Damage', 'INC', 2, {
      type: 'PerStat',
      stat: 'Str',
      div: 10,
      limit: 40,
      limitTotal: true,
    });
    expect(db.sum('INC', null, 'Damage')).toBe(40);

    // PercentStat: 10% of Str + Dex (350 * 0.1 = 35) * 1 = 35
    db.newMod('Armour', 'BASE', 1, {
      type: 'PercentStat',
      statList: ['Str', 'Dex'],
      percent: 10,
      floor: true,
    });
    expect(db.sum('BASE', null, 'Armour')).toBe(35);

    // StatThreshold: Life >= 80% of MaxLife (2000 >= 2000)
    db.newMod('HighLifeBonus', 'INC', 30, {
      type: 'StatThreshold',
      stat: 'Life',
      thresholdStat: 'MaxLife',
      thresholdPercent: 80,
    });
    expect(db.sum('INC', null, 'HighLifeBonus')).toBe(30);
  });

  it('evaluates DistanceRamp and Limit tags', () => {
    const db = new ModDB();
    db.newMod('ProjDamage', 'MORE', 50, {
      type: 'DistanceRamp',
      ramp: [
        [10, 1],
        [30, 0],
      ],
    });

    expect(db.sum('MORE', null, 'ProjDamage')).toBe(0); // no skillDist -> undefined
    expect(db.more({ skillDist: 5 }, 'ProjDamage')).toBe(1.5);
    expect(db.more({ skillDist: 20 }, 'ProjDamage')).toBe(1.25); // midpoint -> 25% more
    expect(db.more({ skillDist: 40 }, 'ProjDamage')).toBe(1);

    db.newMod('CappedStat', 'BASE', 100, { type: 'Limit', limit: 60 });
    expect(db.sum('BASE', null, 'CappedStat')).toBe(60);
  });

  it('evaluates SkillName, SkillId, SkillPart, SkillType, SlotName, ModFlagOr, KeywordFlagAnd, GemTag, IgnoreCond', () => {
    const db = new ModDB();
    db.newMod('SparkBonus', 'INC', 10, { type: 'SkillName', skillName: 'Spark' });
    db.newMod('SparkIdBonus', 'INC', 15, { type: 'SkillId', skillId: 'SparkPlayer' });
    db.newMod('PartBonus', 'INC', 20, { type: 'SkillPart', skillPart: 2 });
    db.newMod('SpellTypeBonus', 'INC', 25, { type: 'SkillType', skillType: SkillType.Spell });
    db.newMod('SlotBonus', 'INC', 30, { type: 'SlotName', slotName: 'Weapon 1' });
    db.newMod('FlagOrBonus', 'INC', 35, {
      type: 'ModFlagOr',
      modFlags: or64(ModFlag.Attack, ModFlag.Spell),
    });
    db.newMod('KeywordAndBonus', 'INC', 40, {
      type: 'KeywordFlagAnd',
      keywordFlags: or64(KeywordFlag.Lightning, KeywordFlag.Spell),
    });
    db.newMod('GemTagBonus', 'INC', 45, {
      type: 'GemTag',
      gemTagList: ['lightning', 'fire'],
    });
    db.newMod('IgnoreCondBonus', 'INC', 5, { type: 'IgnoreCond' });

    const matchingCfg = {
      skillName: 'spark',
      skillId: 'SparkPlayer',
      skillPart: 2,
      skillTypes: { [SkillType.Spell]: true },
      slotName: 'Weapon 1',
      flags: ModFlag.Spell,
      keywordFlags: or64(KeywordFlag.Lightning, KeywordFlag.Spell, KeywordFlag.Hit),
      skillGem: { tagList: { lightning: true } },
    };

    expect(
      db.sum(
        'INC',
        matchingCfg,
        'SparkBonus',
        'SparkIdBonus',
        'PartBonus',
        'SpellTypeBonus',
        'SlotBonus',
        'FlagOrBonus',
        'KeywordAndBonus',
        'GemTagBonus',
        'IgnoreCondBonus'
      )
    ).toBe(10 + 15 + 20 + 25 + 30 + 35 + 40 + 45 + 5);
  });
});

describe('Parent ModDB inheritance & CalcTools (calcMod, calcVal, calcMods, buildStatBreakdown)', () => {
  it('inherits mods, conditions, and multipliers from parent ModDB while evaluating tags in child context', () => {
    const parentDB = new ModDB();
    parentDB.conditions['ParentCond'] = true;
    parentDB.multipliers['Charge'] = 2;
    parentDB.newMod('Life', 'BASE', 100, 'Parent');
    parentDB.newMod('Life', 'INC', 10, 'Parent', {
      type: 'Multiplier',
      var: 'Charge',
    });
    parentDB.newMod('Life', 'MORE', 10, 'Parent');

    const childDB = new ModDB(parentDB);
    childDB.multipliers['Charge'] = 3; // Total Charge in child context = 3 + 2 = 5
    childDB.newMod('Life', 'BASE', 50, 'Child');
    childDB.newMod('Life', 'INC', 20, 'Child', {
      type: 'Condition',
      var: 'ParentCond',
    });
    childDB.newMod('Life', 'MORE', 20, 'Child');

    // BASE = 50 + 100 = 150
    // INC = 20 (Child) + 10 * 5 (Parent evaluated in child context) = 70
    // MORE = 1.2 (Child) * 1.1 (Parent) = 1.32
    expect(childDB.sum('BASE', null, 'Life')).toBe(150);
    expect(childDB.sum('INC', null, 'Life')).toBe(70);
    expect(childDB.more(null, 'Life')).toBeCloseTo(1.32, 6);

    expect(calcMod(childDB, null, 'Life')).toBeCloseTo(1.7 * 1.32, 6);
    expect(calcVal(childDB, 'Life')).toBeCloseTo(150 * 1.7 * 1.32, 6);

    const modsSummary = calcMods(childDB, null, 'Life');
    expect(modsSummary.base).toBe(150);
    expect(modsSummary.inc).toBe(70);
    expect(modsSummary.more).toBeCloseTo(1.32, 6);
    expect(modsSummary.val).toBeCloseTo(150 * 1.7 * 1.32, 6);

    const breakdown = buildStatBreakdown(childDB, 'Maximum Life', ['Life']);
    expect(breakdown.stat).toBe('Life');
    expect(breakdown.label).toBe('Maximum Life');
    expect(breakdown.base).toBe(150);
    expect(breakdown.inc).toBe(70);
    expect(breakdown.more).toBeCloseTo(1.32, 6);
    expect(breakdown.finalValue).toBeCloseTo(336.6, 4);
    expect(breakdown.rows).toHaveLength(6);
    expect(breakdown.formulaLines.length).toBeGreaterThanOrEqual(4);
  });
});
