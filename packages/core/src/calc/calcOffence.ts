// Ported from src/Modules/CalcOffence.lua#L1-L4600 @ bb52d6b

import {
  and64,
  floor,
  KeywordFlag,
  ModFlag,
  round,
  SkillType,
  type MinionSummary,
  type ModCfg,
  type StatBreakdown,
} from './types';
import { buildStatBreakdown, calcMod, calcVal, type ModStore } from './modStore';
import { resolveGemAndEffect } from './calcActiveSkill';
import { calcArmourReductionF, calcHitChance, type DefenceResult } from './calcDefence';
import type { CalcEnv } from './calcSetup';
import type { ActiveSkillResult } from './calcActiveSkill';

// Backwards-compatible re-exports
export { calculateBuild, compute } from './calcPerform';
export { extractItemModLines } from './calcSetup';

const DMG_TYPES = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos'] as const;
export type DamageType = (typeof DMG_TYPES)[number];

const IS_ELEMENTAL: Record<DamageType, boolean> = {
  Physical: false,
  Lightning: true,
  Cold: true,
  Fire: true,
  Chaos: false,
};

// Ported from src/Modules/CalcOffence.lua#L70-L103 @ bb52d6b
export function processDamageConversion(
  skillModList: ModStore,
  skillCfg: ModCfg,
  fromType: DamageType,
  skillOnly: boolean,
): { conv: Record<DamageType, number>; total: number } {
  let total = 0;
  const conv: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };

  for (const toType of DMG_TYPES) {
    if (toType === fromType) continue;
    let amount = 0;
    if (skillOnly) {
      amount = Math.max(
        skillModList.sum(
          'BASE',
          skillCfg,
          `SkillDamageConvertTo${toType}`,
          `Skill${fromType}DamageConvertTo${toType}`,
        ),
        0,
      );
    } else {
      const names: string[] = [
        `DamageConvertTo${toType}`,
        `${fromType}DamageConvertTo${toType}`,
      ];
      if (IS_ELEMENTAL[fromType]) {
        names.push(`ElementalDamageConvertTo${toType}`);
      }
      if (fromType !== 'Chaos') {
        names.push(`NonChaosDamageConvertTo${toType}`);
      }
      amount = Math.max(skillModList.sum('BASE', skillCfg, ...names), 0);
    }
    conv[toType] = amount / 100;
    total += amount;
  }

  if (total > 100) {
    const factor = 100 / total;
    for (const t of DMG_TYPES) {
      conv[t] = conv[t] * factor;
    }
    total = 100;
  }

  return { conv, total };
}

export interface OffenceResult {
  totalDps: number;
  averageHit: number;
  averageDamage: number;
  castRate: number;
  castTime: number;
  critChance: number;
  critEffect: number;
  critMultiplier: number;
  hitChance: number;
  manaCost: number;
  numberOfChains: number;
  lightningMin: number;
  lightningMax: number;
  fireMin: number;
  fireMax: number;
  coldMin: number;
  coldMax: number;
  physicalMin: number;
  physicalMax: number;
  chaosMin: number;
  chaosMax: number;
  projectileCount: number;
  hitsPerCast: number;
  combinedDps: number;
  igniteDps: number;
  bleedDps: number;
  poisonDps: number;
  shockMagnitude: number;
  electrocuteBuildup: number;
  minionSummary?: MinionSummary;
  breakdowns: Record<string, StatBreakdown>;
}

function calcEnemyDamageMultiplier(
  enemyDB: ModStore,
  skillModList: ModStore,
  skillCfg: ModCfg,
  modFlags: number,
  dmgType: DamageType,
  isDot = false,
  preMitHitAvg = 0,
  armourRatio = 10,
  enemyPdrCap = 75,
): number {
  let takenInc = enemyDB.sum(
    'INC',
    skillCfg,
    'DamageTaken',
    `${dmgType}DamageTaken`,
  );
  if (IS_ELEMENTAL[dmgType]) {
    takenInc += enemyDB.sum('INC', skillCfg, 'ElementalDamageTaken');
  }
  if (!isDot && and64(modFlags, ModFlag.Projectile) !== 0) {
    takenInc += enemyDB.sum('INC', undefined, 'ProjectileDamageTaken');
  }
  const takenMore = enemyDB.more(
    skillCfg,
    'DamageTaken',
    `${dmgType}DamageTaken`,
  );

  let resist = 0;
  let pen = 0;
  if (dmgType !== 'Physical') {
    const resNames = IS_ELEMENTAL[dmgType]
      ? [`${dmgType}Resist`, 'ElementalResist']
      : [`${dmgType}Resist`];
    resist = Math.max(
      -200,
      Math.min(75, enemyDB.sum('BASE', skillCfg, ...resNames)),
    );
    if (!isDot) {
      if (IS_ELEMENTAL[dmgType]) {
        pen = skillModList.sum(
          'BASE',
          skillCfg,
          `${dmgType}Penetration`,
          'ElementalPenetration',
        );
      } else if (dmgType === 'Chaos') {
        pen = skillModList.sum('BASE', skillCfg, 'ChaosPenetration');
      }
    }
  } else {
    const basePdr = enemyDB.sum('BASE', skillCfg, 'PhysicalDamageReduction');
    const armourPdr =
      !isDot && preMitHitAvg > 0
        ? calcArmourReductionF(
            Math.max(0, calcVal(enemyDB, 'Armour', skillCfg)),
            preMitHitAvg,
            armourRatio,
          )
        : 0;
    resist = Math.max(-100, Math.min(enemyPdrCap, armourPdr + basePdr));
  }

  // In PoE 2, hit penetration reduces resistance down to 0% (cannot penetrate below 0% unless specified)
  const effectiveResist =
    pen > 0 && resist > 0 ? Math.max(0, resist - pen) : resist - pen;
  return (1 + takenInc / 100) * takenMore * (1 - effectiveResist / 100);
}

/**
 * Pure PoE 2 offence calculation pass (`CalcOffence.lua`).
 * Computes chains, shock magnitude, mana cost, cast/attack speed, hit & crit,
 * damage conversion & gain-as-extra, enemy mitigation, DPS, and offence breakdowns.
 *
 * // Ported from src/Modules/CalcOffence.lua#L1-L4600 @ bb52d6b
 */
export function calculateOffence(params: {
  env: CalcEnv;
  defence: DefenceResult;
  activeSkill: ActiveSkillResult;
}): OffenceResult {
  const { env, defence, activeSkill } = params;
  const { skills, modDB, enemyDB, playerOutput } = env;
  const {
    activeEffectDef,
    activeSkillName,
    baseFlags,
    skillTypes,
    modFlags,
    skillModList,
    skillCfg,
    effectiveGemLevel,
    activeLevelData,
  } = activeSkill;

  // Number of Chains & ChainRemaining (CalcOffence.lua#L1427-L1440)
  let numberOfChains = 0;
  if (
    !skillModList.flag(skillCfg, 'CannotChain') &&
    !skillModList.flag(skillCfg, 'NoAdditionalChains')
  ) {
    const chainBase = skillModList.sum(
      'BASE',
      skillCfg,
      'BeamChainCountMax',
      'ChainCountMax',
    );
    const chainInc = skillModList.sum(
      'INC',
      skillCfg,
      'BeamChainCountMax',
      'ChainCountMax',
    );
    const chainMore = skillModList.more(
      skillCfg,
      'BeamChainCountMax',
      'ChainCountMax',
    );
    numberOfChains = Math.max(
      0,
      Math.floor(chainBase * (1 + chainInc / 100) * chainMore),
    );
  }
  const chainUsed = Math.min(
    numberOfChains,
    skillModList.sum('BASE', skillCfg, 'ChainCount'),
  );
  const chainRemaining = Math.max(0, numberOfChains - chainUsed);
  playerOutput['ChainMax'] = numberOfChains;
  playerOutput['BeamChainCountMax'] = numberOfChains;
  playerOutput['ChainCountMax'] = numberOfChains;
  playerOutput['ChainRemaining'] = chainRemaining;
  modDB.multipliers['ChainRemaining'] = chainRemaining;
  skillModList.multipliers['ChainRemaining'] = chainRemaining;

  // Shock magnitude & conditional Shock effect on enemy
  const baseShock = skills.gameConstants?.['BaseShockMagnitude'] ?? 20;
  const shockInc = skillModList.sum(
    'INC',
    skillCfg,
    'EnemyShockMagnitude',
    'ShockEffect',
    'AilmentMagnitude',
  );
  const shockMore = skillModList.more(
    skillCfg,
    'EnemyShockMagnitude',
    'ShockEffect',
    'AilmentMagnitude',
  );
  const shockMagnitude = Math.min(
    100,
    Math.max(0, Math.floor(baseShock * (1 + shockInc / 100) * shockMore)),
  );
  if (enemyDB.conditions['Shocked']) {
    enemyDB.newMod('DamageTaken', 'INC', shockMagnitude, 'Shock');
  }

  // Mana Cost (CalcOffence.lua#L2215-L2358)
  let manaCost = 0;
  const baseManaCostFromSkill =
    activeLevelData?.cost?.['Mana'] ??
    skillModList.sum('BASE', skillCfg, 'ManaCostBase', 'CostBase');
  if (!skillModList.flag(skillCfg, 'HasNoCost') && baseManaCostFromSkill > 0) {
    const supportManaMult = floor(
      skillModList.more(skillCfg, 'SupportManaMultiplier'),
      4,
    );
    const flatManaCostBase =
      activeLevelData?.cost?.['Mana'] !== undefined
        ? baseManaCostFromSkill +
          skillModList.sum('BASE', skillCfg, 'ManaCostBase', 'CostBase')
        : baseManaCostFromSkill;
    const finalBaseCost = Math.floor(flatManaCostBase * supportManaMult);
    const incCost = skillModList.sum('INC', skillCfg, 'ManaCost', 'Cost');
    const moreManaCost = skillModList.more(skillCfg, 'ManaCost');
    const moreGenericCost = skillModList.more(skillCfg, 'Cost');
    const costEff = calcMod(
      skillModList,
      skillCfg,
      'ManaCostEfficiency',
      'CostEfficiency',
    );
    const flatAddedCost = skillModList.sum('BASE', skillCfg, 'ManaCost', 'Cost');

    let c = finalBaseCost;
    c =
      incCost < 0
        ? Math.max(0, Math.ceil((1 + incCost / 100) * c))
        : Math.max(0, Math.floor((1 + incCost / 100) * c));
    c =
      moreManaCost < 1
        ? Math.max(0, Math.ceil(moreManaCost * c))
        : Math.max(0, Math.floor(moreManaCost * c));
    c =
      moreGenericCost < 1
        ? Math.max(0, Math.ceil(moreGenericCost * c))
        : Math.max(0, Math.floor(moreGenericCost * c));
    if (costEff > 0) {
      c = Math.max(0, round(c / costEff));
    }
    manaCost = Math.max(0, c + flatAddedCost);
  }
  playerOutput['ManaCost'] = manaCost;

  // Cast/Attack Speed & Time (CalcOffence.lua#L2873-L3053)
  const isAttackSkill =
    Boolean(skillTypes[SkillType.Attack] || baseFlags['attack']) &&
    !Boolean(skillTypes[SkillType.Spell] || baseFlags['spell']);
  const weapon = env.player.weaponData1;

  let castRate = 0;
  let castTime = 0;
  if (isAttackSkill) {
    let sourceAttackRate = activeLevelData?.attackTime
      ? 1000 / activeLevelData.attackTime
      : (weapon?.attackRate ?? 1.4);
    if (typeof activeLevelData?.attackSpeedMultiplier === 'number') {
      sourceAttackRate *= 1 + activeLevelData.attackSpeedMultiplier / 100;
    }
    const baseAttackTime =
      (sourceAttackRate > 0 ? 1 / sourceAttackRate : 1) +
      skillModList.sum('BASE', skillCfg, 'Speed');
    const speedInc = skillModList.sum('INC', skillCfg, 'Speed', 'AttackSpeed');
    const speedMore = skillModList.more(skillCfg, 'Speed', 'AttackSpeed');
    const actionSpeedMod = Math.max(
      0,
      calcMod(skillModList, null, 'ActionSpeed'),
    );
    const speedMult = round((1 + speedInc / 100) * speedMore, 2);
    const totalTimeAdded =
      skillModList.sum('BASE', skillCfg, 'TotalAttackTime') +
      skillModList.sum('BASE', skillCfg, 'TotalCastTime');
    const rawSpeed =
      baseAttackTime > 0 && speedMult > 0
        ? (1 / (baseAttackTime / speedMult + totalTimeAdded)) * actionSpeedMod
        : 0;
    castRate = round(rawSpeed, 6);
    castTime = castRate > 0 ? round(1 / castRate, 6) : 0;
  } else if (activeEffectDef.castTime !== 0) {
    const baseCastTime =
      (activeEffectDef.castTime ?? 1.1) + skillModList.sum('BASE', skillCfg, 'Speed');
    const speedInc = skillModList.sum('INC', skillCfg, 'Speed', 'CastSpeed');
    const speedMore = skillModList.more(skillCfg, 'Speed', 'CastSpeed');
    const actionSpeedMod = Math.max(
      0,
      calcMod(skillModList, null, 'ActionSpeed'),
    );
    const speedMult = round((1 + speedInc / 100) * speedMore, 2);
    const totalCastTimeAdded = skillModList.sum('BASE', skillCfg, 'TotalCastTime');
    const rawSpeed =
      baseCastTime > 0 && speedMult > 0
        ? (1 / (baseCastTime / speedMult + totalCastTimeAdded)) * actionSpeedMod
        : 0;
    castRate = round(rawSpeed, 6);
    castTime = castRate > 0 ? round(1 / castRate, 6) : 0;
  }
  playerOutput['Speed'] = castRate;
  playerOutput['CastRate'] = castRate;
  playerOutput['CastTime'] = castTime;

  // Critical Hit Chance & Critical Damage Bonus (CalcOffence.lua#L3817-L4040)
  const hitChance =
    isAttackSkill && !skillModList.flag(skillCfg, 'CannotBeEvaded')
      ? calcHitChance(defence.enemyEvasion, defence.accuracy)
      : 100;
  let critChance = 0;
  let critMultiplier = 0;
  let critEffect = 1;

  if (!skillModList.flag(skillCfg, 'NeverCrit')) {
    const critOverride = skillModList.override(skillCfg, 'CritChance');
    const defaultBaseCrit = isAttackSkill ? (weapon?.critChance ?? 5) : 9;
    const skillBaseCrit =
      skillModList.override(skillCfg, 'CritChanceBase') ??
      activeLevelData?.critChance ??
      defaultBaseCrit;
    if (typeof critOverride === 'number') {
      critChance = Math.max(0, Math.min(100, critOverride));
    } else {
      const addedCrit =
        skillModList.sum('BASE', skillCfg, 'CritChance') +
        enemyDB.sum('BASE', undefined, 'SelfCritChance');
      const incCrit =
        skillModList.sum('INC', skillCfg, 'CritChance') +
        enemyDB.sum('INC', undefined, 'SelfCritChance');
      const moreCrit = skillModList.more(skillCfg, 'CritChance');
      const rawCrit =
        round((skillBaseCrit + addedCrit) * (1 + incCrit / 100) * moreCrit * 100) /
        100;
      const critCap =
        skillModList.override(null, 'CritChanceCap') ??
        skillModList.sum('BASE', skillCfg, 'CritChanceCap') ??
        100;
      critChance = Math.max(0, Math.min(critCap, rawCrit));
      if (isAttackSkill && hitChance < 100) {
        // Attacks roll a second accuracy check on critical strikes (CalcOffence.lua#L3897)
        critChance = round((critChance * hitChance) / 100, 4);
      }
      if (skillModList.flag(skillCfg, 'CritChanceLucky')) {
        critChance = round((1 - Math.pow(1 - critChance / 100, 2)) * 100, 2);
      }
    }

    if (skillModList.flag(skillCfg, 'NoCritMultiplier')) {
      critMultiplier = 1;
    } else {
      const multiOverride = skillModList.override(skillCfg, 'CritMultiplier');
      let extraDamage: number;
      if (typeof multiOverride === 'number') {
        extraDamage = multiOverride / 100;
      } else {
        const extraBase = skillModList.sum('BASE', skillCfg, 'CritMultiplier') / 100;
        const extraInc = 1 + skillModList.sum('INC', skillCfg, 'CritMultiplier') / 100;
        const extraMore = skillModList.more(skillCfg, 'CritMultiplier');
        extraDamage = extraBase * extraInc * extraMore;
      }
      const enemyInc = 1 + enemyDB.sum('INC', undefined, 'SelfCritMultiplier') / 100;
      extraDamage =
        extraDamage + enemyDB.sum('BASE', undefined, 'SelfCritMultiplier') / 100;
      extraDamage = round(extraDamage * enemyInc, 2);
      critMultiplier = round(1 + Math.max(0, extraDamage), 4);
    }

    const critPct = critChance / 100;
    critEffect = round(1 - critPct + critPct * critMultiplier, 4);
  }
  playerOutput['CritChance'] = critChance;
  playerOutput['CritMultiplier'] = critMultiplier;
  playerOutput['CritEffect'] = critEffect;

  // Damage Conversion & Gain as Extra tables (CalcOffence.lua#L2431-L2512, L4102-L4190)
  const conversionTable: Record<
    DamageType,
    Record<DamageType, number> & { mult: number }
  > = {
    Physical: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
    Lightning: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
    Cold: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
    Fire: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
    Chaos: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
  };
  const gainTable: Record<DamageType, Record<DamageType, number>> = {
    Physical: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 },
    Lightning: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 },
    Cold: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 },
    Fire: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 },
    Chaos: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 },
  };

  for (const dmgType of DMG_TYPES) {
    const { conv: skillConv, total: skillTotal } = processDamageConversion(
      skillModList,
      skillCfg,
      dmgType,
      true,
    );
    for (const toType of DMG_TYPES) {
      conversionTable[dmgType][toType] = skillConv[toType];
    }
    conversionTable[dmgType].mult = 1 - Math.min(skillTotal / 100, 1);

    if (conversionTable[dmgType].mult > 0) {
      const { conv: globalConv, total: globalTotal } = processDamageConversion(
        skillModList,
        skillCfg,
        dmgType,
        false,
      );
      if (globalTotal > 0) {
        const unconvertedMult = conversionTable[dmgType].mult;
        for (const toType of DMG_TYPES) {
          conversionTable[dmgType][toType] += unconvertedMult * globalConv[toType];
        }
        conversionTable[dmgType].mult = unconvertedMult * (1 - globalTotal / 100);
      }
    }

    for (const toType of DMG_TYPES) {
      const gainNames: string[] = [
        `DamageAs${toType}`,
        `DamageGainAs${toType}`,
        `${dmgType}DamageAs${toType}`,
        `${dmgType}DamageGainAs${toType}`,
        `SkillDamageGainAs${toType}`,
        `Skill${dmgType}DamageGainAs${toType}`,
      ];
      if (IS_ELEMENTAL[dmgType]) {
        gainNames.push(
          `ElementalDamageAs${toType}`,
          `ElementalDamageGainAs${toType}`,
          `SkillElementalDamageGainAs${toType}`,
        );
      }
      if (dmgType !== 'Chaos') {
        gainNames.push(
          `NonChaosDamageAs${toType}`,
          `NonChaosDamageGainAs${toType}`,
          `SkillNonChaosDamageGainAs${toType}`,
        );
      }
      const gainPct = Math.max(0, skillModList.sum('BASE', skillCfg, ...gainNames));
      gainTable[dmgType][toType] = gainPct / 100;
    }
  }

  // Base flat damage per type (Spell gem scalars OR Weapon attack damage * baseMultiplier)
  const baseMultiplier = isAttackSkill
    ? (activeLevelData?.baseMultiplier ?? activeSkill.activeStatSet?.baseEffectiveness ?? 1)
    : 1;
  const weaponMinByType: Record<DamageType, number> = isAttackSkill
    ? {
        Physical: weapon ? weapon.physicalMin : 2,
        Lightning: weapon?.lightningMin ?? 0,
        Cold: weapon?.coldMin ?? 0,
        Fire: weapon?.fireMin ?? 0,
        Chaos: weapon?.chaosMin ?? 0,
      }
    : { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 };
  const weaponMaxByType: Record<DamageType, number> = isAttackSkill
    ? {
        Physical: weapon ? weapon.physicalMax : 6,
        Lightning: weapon?.lightningMax ?? 0,
        Cold: weapon?.coldMax ?? 0,
        Fire: weapon?.fireMax ?? 0,
        Chaos: weapon?.chaosMax ?? 0,
      }
    : { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 };

  const baseMinByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const baseMaxByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };

  for (const dmgType of DMG_TYPES) {
    const addedMult = calcMod(
      skillModList,
      skillCfg,
      `Added${dmgType}Damage`,
      'AddedDamage',
    );
    const rawMin =
      skillModList.sum('BASE', skillCfg, `${dmgType}Min`) +
      enemyDB.sum('BASE', skillCfg, `Self${dmgType}Min`);
    const rawMax =
      skillModList.sum('BASE', skillCfg, `${dmgType}Max`) +
      enemyDB.sum('BASE', skillCfg, `Self${dmgType}Max`);
    baseMinByType[dmgType] = (weaponMinByType[dmgType] + rawMin * addedMult) * baseMultiplier;
    baseMaxByType[dmgType] = (weaponMaxByType[dmgType] + rawMax * addedMult) * baseMultiplier;
  }

  // Converted + Gained base damage per type
  const summedBaseMin: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const summedBaseMax: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };

  const getConvertedFor = (targetType: DamageType): { min: number; max: number } => {
    let min = 0;
    let max = 0;
    for (const srcType of DMG_TYPES) {
      const mult = conversionTable[srcType][targetType];
      if (mult > 0) {
        min += baseMinByType[srcType] * mult;
        max += baseMaxByType[srcType] * mult;
      }
    }
    return { min, max };
  };

  for (const dmgType of DMG_TYPES) {
    const convMult = conversionTable[dmgType].mult;
    const converted = getConvertedFor(dmgType);
    let gainedMin = 0;
    let gainedMax = 0;
    for (const srcType of DMG_TYPES) {
      const gainMult = gainTable[srcType][dmgType];
      if (gainMult > 0) {
        const srcConv = getConvertedFor(srcType);
        const srcBaseMin =
          baseMinByType[srcType] * conversionTable[srcType].mult + srcConv.min;
        const srcBaseMax =
          baseMaxByType[srcType] * conversionTable[srcType].mult + srcConv.max;
        gainedMin += srcBaseMin * gainMult;
        gainedMax += srcBaseMax * gainMult;
      }
    }
    summedBaseMin[dmgType] =
      baseMinByType[dmgType] * convMult + converted.min + gainedMin;
    summedBaseMax[dmgType] =
      baseMaxByType[dmgType] * convMult + converted.max + gainedMax;
  }

  // Calculate hit damage (non-crit and crit passes) and enemy mitigation
  const finalMinByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const finalMaxByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };

  const getDamageModNames = (dmgType: DamageType): string[] => {
    const names: string[] = ['Damage', `${dmgType}Damage`];
    if (IS_ELEMENTAL[dmgType]) {
      names.push('ElementalDamage');
    }
    if (and64(modFlags, ModFlag.Spell) !== 0) {
      names.push('SpellDamage');
    }
    if (and64(modFlags, ModFlag.Attack) !== 0) {
      names.push('AttackDamage');
    }
    return names;
  };

  const armourRatio = env.itemsPack?.miscConstants.ArmourRatio ?? 10;
  const enemyPdrCap =
    env.itemsPack?.miscConstants.EnemyPhysicalDamageReductionCap ?? 75;

  let totalHitAvg = 0;
  let totalCritAvg = 0;
  const preMitNonCritMinByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const preMitNonCritMaxByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const preMitCritMinByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const preMitCritMaxByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const preMitNonCritAvgByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };
  const preMitCritAvgByType: Record<DamageType, number> = {
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  };

  for (const dmgType of DMG_TYPES) {
    if (
      skillModList.flag(skillCfg, `DealNo${dmgType}`, 'DealNoDamage') ||
      (summedBaseMin[dmgType] === 0 && summedBaseMax[dmgType] === 0)
    ) {
      continue;
    }

    const modNames = getDamageModNames(dmgType);

    const calcTypeHit = (
      isCrit: boolean,
    ): {
      min: number;
      max: number;
      avg: number;
      preMitMin: number;
      preMitMax: number;
      preMitAvg: number;
    } => {
      skillCfg.skillCond = { ...skillCfg.skillCond, CriticalStrike: isCrit };
      const inc = 1 + skillModList.sum('INC', skillCfg, ...modNames) / 100;
      const more = skillModList.more(skillCfg, ...modNames);
      const moreMin = skillModList.more(skillCfg, `Min${dmgType}Damage`);
      const moreMax = skillModList.more(skillCfg, `Max${dmgType}Damage`);

      let hitMin = round(summedBaseMin[dmgType] * inc * more * moreMin);
      let hitMax = round(summedBaseMax[dmgType] * inc * more * moreMax);

      if (isCrit) {
        hitMin = hitMin * critMultiplier;
        hitMax = hitMax * critMultiplier;
      }

      const isLucky =
        skillModList.flag(skillCfg, 'LuckyHits') ||
        (!isCrit &&
          dmgType === 'Lightning' &&
          skillModList.flag(skillCfg, 'LightningNoCritLucky')) ||
        (isCrit && skillModList.flag(skillCfg, 'CritLucky')) ||
        (IS_ELEMENTAL[dmgType] && skillModList.flag(skillCfg, 'ElementalLuckHits'));

      const preMitAvg = isLucky
        ? hitMin / 3 + (2 * hitMax) / 3
        : (hitMin + hitMax) / 2;

      const effMult = calcEnemyDamageMultiplier(
        enemyDB,
        skillModList,
        skillCfg,
        modFlags,
        dmgType,
        false,
        preMitAvg,
        armourRatio,
        enemyPdrCap,
      );

      return {
        min: hitMin * effMult,
        max: hitMax * effMult,
        avg: preMitAvg * effMult,
        preMitMin: hitMin,
        preMitMax: hitMax,
        preMitAvg,
      };
    };

    const nonCritRes = calcTypeHit(false);
    const critRes = calcTypeHit(true);

    finalMinByType[dmgType] = round(nonCritRes.min, 2);
    finalMaxByType[dmgType] = round(nonCritRes.max, 2);
    preMitNonCritMinByType[dmgType] = nonCritRes.preMitMin;
    preMitNonCritMaxByType[dmgType] = nonCritRes.preMitMax;
    preMitCritMinByType[dmgType] = critRes.preMitMin;
    preMitCritMaxByType[dmgType] = critRes.preMitMax;
    preMitNonCritAvgByType[dmgType] = nonCritRes.preMitAvg;
    preMitCritAvgByType[dmgType] = critRes.preMitAvg;
    totalHitAvg += nonCritRes.avg;
    totalCritAvg += critRes.avg;
  }

  skillCfg.skillCond = { ...skillCfg.skillCond, CriticalStrike: false };

  const critChanceFraction = critChance / 100;
  const averageHitRaw =
    totalHitAvg * (1 - critChanceFraction) + totalCritAvg * critChanceFraction;
  const averageDamageRaw = (averageHitRaw * hitChance) / 100;
  const averageHit = round(averageHitRaw, 4);
  const averageDamage = round(averageDamageRaw, 4);
  const dpsMult = calcMod(skillModList, skillCfg, 'DPS');

  // Projectile count & skill-specific hit rate (Spark / Orb of Storms)
  const projectileCount = Math.max(
    1,
    Math.floor(skillModList.sum('BASE', skillCfg, 'ProjectileCount')),
  );
  playerOutput['ProjectileCount'] = projectileCount;

  const isSparkSkill =
    activeSkill.activeSkillId === 'SparkPlayer' ||
    activeSkillName === 'Spark';
  const isOrbOfStormsSkill =
    activeSkill.activeSkillId === 'OrbOfStormsPlayer' ||
    activeSkillName === 'Orb of Storms';

  let hitsPerCast = 1;
  let effectiveHitRate = castRate;
  if (isSparkSkill) {
    const rawHitsPerCast =
      typeof env.config['sparkHitsPerCast'] === 'number'
        ? env.config['sparkHitsPerCast']
        : 1;
    hitsPerCast = Math.max(1, Math.min(projectileCount, Math.round(rawHitsPerCast)));
    effectiveHitRate = round(castRate * hitsPerCast, 4);
  } else if (isOrbOfStormsSkill) {
    const rawTriggerRate =
      typeof env.config['orbOfStormsTriggerRate'] === 'number'
        ? env.config['orbOfStormsTriggerRate']
        : 0;
    if (rawTriggerRate > 0) {
      effectiveHitRate = Math.max(castRate, round(rawTriggerRate, 4));
    }
  }

  const totalDps = round(averageDamageRaw * effectiveHitRate * dpsMult, 4);

  // PoE 2 Ailments & DoT: Ignite, Bleed, Poison, Electrocute (CalcOffence.lua#L5250-L5639)
  const weightedPreMitByType: Record<DamageType, number> = {
    Physical:
      preMitNonCritAvgByType.Physical * (1 - critChanceFraction) +
      preMitCritAvgByType.Physical * critChanceFraction,
    Lightning:
      preMitNonCritAvgByType.Lightning * (1 - critChanceFraction) +
      preMitCritAvgByType.Lightning * critChanceFraction,
    Cold:
      preMitNonCritAvgByType.Cold * (1 - critChanceFraction) +
      preMitCritAvgByType.Cold * critChanceFraction,
    Fire:
      preMitNonCritAvgByType.Fire * (1 - critChanceFraction) +
      preMitCritAvgByType.Fire * critChanceFraction,
    Chaos:
      preMitNonCritAvgByType.Chaos * (1 - critChanceFraction) +
      preMitCritAvgByType.Chaos * critChanceFraction,
  };

  const withKeyword = (kwFlag: number): ModCfg => ({
    ...skillCfg,
    keywordFlags: (skillCfg.keywordFlags ?? 0) | kwFlag,
  });

  const clampedEnemyLevel = Math.max(1, Math.min(100, Math.round(env.enemyLevel || 82)));
  const enemyAilmentThreshold =
    env.itemsPack?.monsterAilmentThresholdTable?.[clampedEnemyLevel - 1] ?? 71303;
  const igniteChanceMult = skills.gameConstants?.['IgniteChanceMultiplier'] ?? 20;

  const sumByTypes = (
    table: Record<DamageType, number>,
    types: readonly DamageType[],
  ): number => types.reduce((acc, t) => acc + table[t], 0);

  const computeAilmentDps = (opts: {
    types: readonly DamageType[];
    ailCfg: ModCfg;
    dotType: DamageType;
    basePct: number;
    baseDuration: number;
    maxStacks: number;
    magMod: number;
    durMod: number;
    chanceOnHit: number;
    chanceOnCrit: number;
  }): number => {
    const nonCritMin = sumByTypes(preMitNonCritMinByType, opts.types);
    const nonCritMax = sumByTypes(preMitNonCritMaxByType, opts.types);
    const critMin = sumByTypes(preMitCritMinByType, opts.types);
    const critMax = sumByTypes(preMitCritMaxByType, opts.types);
    if (nonCritMax <= 0 && critMax <= 0) return 0;

    const ailmentChance =
      (opts.chanceOnHit / 100) * (1 - critChanceFraction) +
      (opts.chanceOnCrit / 100) * critChanceFraction;
    if (ailmentChance <= 0) return 0;

    const duration = Math.max(0.01, opts.baseDuration * opts.durMod);
    const ailmentStacks =
      (hitChance / 100) * ailmentChance * dpsMult * duration * effectiveHitRate;
    const stackPotential = ailmentStacks / opts.maxStacks;
    const rollAvg =
      stackPotential > 1
        ? ((ailmentStacks - (opts.maxStacks - 1) / 2) / (ailmentStacks + 1)) * 100
        : 50;
    const nonCritRoll = nonCritMin + (nonCritMax - nonCritMin) * (rollAvg / 100);
    const critRoll = critMin + (critMax - critMin) * (rollAvg / 100);
    const ailmentCritChance =
      critChanceFraction > 0
        ? 1 - Math.pow(1 - critChanceFraction, Math.max(stackPotential, 1))
        : 0;
    const wNonCrit = opts.chanceOnHit * (1 - ailmentCritChance);
    const wCrit = opts.chanceOnCrit * ailmentCritChance;
    const wTotal = wNonCrit + wCrit;
    const baseSrc = wTotal > 0 ? (nonCritRoll * wNonCrit + critRoll * wCrit) / wTotal : 0;
    const activeAilments = Math.min(ailmentStacks, opts.maxStacks);
    const effMult = calcEnemyDamageMultiplier(
      enemyDB,
      skillModList,
      opts.ailCfg,
      0,
      opts.dotType,
      true,
    );
    return round(baseSrc * opts.basePct * opts.magMod * activeAilments * effMult, 4);
  };

  // Ignite (20% of contributing pre-mitigation hit damage as Fire DoT)
  const igniteTypes: readonly DamageType[] =
    skillModList.flag(skillCfg, 'AllDamageIgnites') ||
    skillModList.flag(skillCfg, 'AllDamageCanIgnite')
      ? DMG_TYPES
      : ['Fire'];
  const igniteCfg = withKeyword(KeywordFlag.Ignite);
  const igniteNonCritAvg = sumByTypes(preMitNonCritAvgByType, igniteTypes);
  const igniteCritAvg = sumByTypes(preMitCritAvgByType, igniteTypes);
  let igniteDps = 0;
  if (!skillModList.flag(skillCfg, 'CannotIgnite') && (igniteNonCritAvg > 0 || igniteCritAvg > 0)) {
    const baseIgniteChance = skillModList.sum('BASE', igniteCfg, 'EnemyIgniteChance');
    const igniteChanceInc =
      1 +
      skillModList.sum(
        'INC',
        igniteCfg,
        'EnemyIgniteChance',
        'AilmentChance',
        'EnemyAilmentChance',
      ) /
        100;
    const igniteChanceMore = skillModList.more(
      igniteCfg,
      'EnemyIgniteChance',
      'AilmentChance',
      'EnemyAilmentChance',
    );
    const alwaysIgnite = skillModList.flag(skillCfg, 'AlwaysIgnite');
    const chanceOnHit = alwaysIgnite
      ? 100
      : Math.min(
          100,
          Math.max(
            0,
            ((igniteNonCritAvg / enemyAilmentThreshold) * igniteChanceMult + baseIgniteChance) *
              igniteChanceInc *
              igniteChanceMore,
          ),
        );
    const chanceOnCrit = alwaysIgnite
      ? 100
      : Math.min(
          100,
          Math.max(
            0,
            ((igniteCritAvg / enemyAilmentThreshold) * igniteChanceMult + baseIgniteChance) *
              igniteChanceInc *
              igniteChanceMore,
          ),
        );
    const igniteMagMod =
      (1 + skillModList.sum('INC', igniteCfg, 'IgniteMagnitude', 'AilmentMagnitude') / 100) *
      skillModList.more(igniteCfg, 'IgniteMagnitude', 'AilmentMagnitude');
    const igniteDurMod = calcMod(
      skillModList,
      igniteCfg,
      'EnemyIgniteDuration',
      'IgniteDuration',
      'EnemyAilmentDuration',
      'AilmentDuration',
      'Duration',
    );
    const maxIgniteStacks = Math.max(
      1,
      1 + Math.floor(skillModList.sum('BASE', igniteCfg, 'IgniteStackLimit', 'IgniteStacks')),
    );
    igniteDps = computeAilmentDps({
      types: igniteTypes,
      ailCfg: igniteCfg,
      dotType: 'Fire',
      basePct: 0.2,
      baseDuration: skills.gameConstants?.['BaseIgniteDuration'] ?? 4,
      maxStacks: maxIgniteStacks,
      magMod: igniteMagMod,
      durMod: igniteDurMod,
      chanceOnHit,
      chanceOnCrit,
    });
  }

  // Bleed (15% of Physical pre-mitigation hit damage, 2x when enemy is moving)
  const bleedTypes: readonly DamageType[] = skillModList.flag(skillCfg, 'AllDamageCanBleed')
    ? DMG_TYPES
    : ['Physical'];
  const bleedCfg = withKeyword(KeywordFlag.Bleed);
  let bleedDps = 0;
  if (!skillModList.flag(skillCfg, 'CannotBleed')) {
    const baseBleedChance = skillModList.sum('BASE', bleedCfg, 'BleedChance');
    const bleedChanceInc =
      1 + skillModList.sum('INC', bleedCfg, 'BleedChance', 'AilmentChance') / 100;
    const bleedChanceMore = skillModList.more(bleedCfg, 'BleedChance', 'AilmentChance');
    const bleedChance = skillModList.flag(skillCfg, 'AlwaysBleed')
      ? 100
      : Math.min(100, Math.max(0, baseBleedChance * bleedChanceInc * bleedChanceMore));
    if (bleedChance > 0) {
      const bleedMagMod =
        (1 + skillModList.sum('INC', bleedCfg, 'BleedMagnitude', 'AilmentMagnitude') / 100) *
        skillModList.more(bleedCfg, 'BleedMagnitude', 'AilmentMagnitude');
      const bleedDurMod = calcMod(
        skillModList,
        bleedCfg,
        'BleedDuration',
        'EnemyAilmentDuration',
        'AilmentDuration',
        'Duration',
      );
      const maxBleedStacks = Math.max(
        1,
        1 + Math.floor(skillModList.sum('BASE', bleedCfg, 'BleedStackLimit', 'BleedStacks')),
      );
      bleedDps = computeAilmentDps({
        types: bleedTypes,
        ailCfg: bleedCfg,
        dotType: 'Physical',
        basePct: 0.15 * (env.config['enemyIsMoving'] ? 2 : 1),
        baseDuration: skills.gameConstants?.['BaseBleedDuration'] ?? 5,
        maxStacks: maxBleedStacks,
        magMod: bleedMagMod,
        durMod: bleedDurMod,
        chanceOnHit: bleedChance,
        chanceOnCrit: bleedChance,
      });
    }
  }

  // Poison (20% of Physical + Chaos pre-mitigation hit damage as Chaos DoT, stackable)
  const poisonTypes: readonly DamageType[] = skillModList.flag(skillCfg, 'AllDamageCanPoison')
    ? DMG_TYPES
    : ['Physical', 'Chaos'];
  const poisonCfg = withKeyword(KeywordFlag.Poison);
  let poisonDps = 0;
  if (!skillModList.flag(skillCfg, 'CannotPoison')) {
    const basePoisonChance = skillModList.sum('BASE', poisonCfg, 'PoisonChance');
    const poisonChanceInc =
      1 + skillModList.sum('INC', poisonCfg, 'PoisonChance', 'AilmentChance') / 100;
    const poisonChanceMore = skillModList.more(poisonCfg, 'PoisonChance', 'AilmentChance');
    const poisonChance = skillModList.flag(skillCfg, 'AlwaysPoison')
      ? 100
      : Math.min(100, Math.max(0, basePoisonChance * poisonChanceInc * poisonChanceMore));
    if (poisonChance > 0) {
      const poisonMagMod =
        (1 + skillModList.sum('INC', poisonCfg, 'PoisonMagnitude', 'AilmentMagnitude') / 100) *
        skillModList.more(poisonCfg, 'PoisonMagnitude', 'AilmentMagnitude');
      const poisonDurMod = calcMod(
        skillModList,
        poisonCfg,
        'PoisonDuration',
        'EnemyAilmentDuration',
        'AilmentDuration',
        'Duration',
      );
      const maxPoisonStacks = Math.max(
        1,
        1 + Math.floor(skillModList.sum('BASE', poisonCfg, 'PoisonStackLimit', 'PoisonStacks')),
      );
      poisonDps = computeAilmentDps({
        types: poisonTypes,
        ailCfg: poisonCfg,
        dotType: 'Chaos',
        basePct: 0.2,
        baseDuration: skills.gameConstants?.['BasePoisonDuration'] ?? 2,
        maxStacks: maxPoisonStacks,
        magMod: poisonMagMod,
        durMod: poisonDurMod,
        chanceOnHit: poisonChance,
        chanceOnCrit: poisonChance,
      });
    }
  }

  // Electrocute buildup (Lightning pre-mitigation hit damage scaled by buildup mods)
  const electrocuteInc = skillModList.sum(
    'INC',
    skillCfg,
    'EnemyElectrocuteBuildup',
    'ElectrocuteBuildup',
    'AilmentMagnitude',
  );
  const electrocuteMore = skillModList.more(
    skillCfg,
    'EnemyElectrocuteBuildup',
    'ElectrocuteBuildup',
    'AilmentMagnitude',
  );
  const electrocuteBuildup =
    weightedPreMitByType.Lightning > 0 &&
    (skillModList.flag(skillCfg, 'CanElectrocute') || electrocuteInc !== 0 || electrocuteMore !== 1)
      ? round(
          weightedPreMitByType.Lightning *
            (1 + electrocuteInc / 100) *
            electrocuteMore,
          2,
        )
      : 0;

  const showAverage = skillModList.flag(skillCfg, 'ShowAverage');
  const combinedDps = showAverage
    ? round(averageDamageRaw, 4)
    : round(totalDps + igniteDps + bleedDps + poisonDps, 4);

  // Scoped v0.2 Minion Summary (computes active or persistent minion group reserve, life, and scaled DPS)
  let minionSummary: MinionSummary | undefined;
  for (const group of env.activeSkillGroups) {
    if (group.enabled === false) continue;
    for (const gem of group.gems) {
      if (gem.enabled === false) continue;
      const { effectDef: mEffect } = resolveGemAndEffect(gem, skills);
      if (!mEffect?.skillTypes?.[SkillType.Minion]) continue;

      const minionSkillCfg: ModCfg = { keywordFlags: KeywordFlag.Minion };
      const gemLvl = Math.max(
        1,
        Math.min(
          40,
          Math.round((gem.level ?? 1) + modDB.sum('BASE', minionSkillCfg, 'GemLevel', 'AllGemLevel')),
        ),
      );
      const maxCount = Math.max(1, Number(gem.unknown?.attrs?.['count'] ?? 1));
      const lvlEntry = mEffect.levels?.[String(gemLvl)] as
        | (Record<string, unknown> & { spiritReservationFlat?: number })
        | undefined;
      const spiritReservedPerMinion =
        typeof lvlEntry?.['spiritReservationFlat'] === 'number'
          ? lvlEntry['spiritReservationFlat']
          : 0;

      const baseLife = round(80 * Math.pow(1.11, gemLvl - 1));
      const baseHit = round(14 * Math.pow(1.12, gemLvl - 1));
      const lifeMult = calcMod(modDB, minionSkillCfg, 'MinionLife');
      const dmgMult = calcMod(modDB, minionSkillCfg, 'MinionDamage', 'Damage');
      const speedMult = calcMod(modDB, minionSkillCfg, 'MinionSpeed');

      const life = Math.max(1, round(baseLife * lifeMult));
      const averageHit = round(baseHit * dmgMult, 2);
      const attackCastRate = round(1.0 * speedMult, 2);
      const minionTotalDps = round(averageHit * attackCastRate * maxCount, 2);

      minionSummary = {
        skillName: mEffect.name,
        minionName: mEffect.minionList?.[0] ?? mEffect.name,
        maxCount,
        spiritReservedPerMinion,
        life,
        averageHit,
        attackCastRate,
        totalDps: minionTotalDps,
      };
      break;
    }
    if (minionSummary) break;
  }

  // Build Offence Stat Breakdowns for Inspector UI
  const lightningModNames = getDamageModNames('Lightning');
  const lightningBreakdown = buildStatBreakdown(
    skillModList,
    'Lightning Damage',
    lightningModNames,
    skillCfg,
    {
      baseOverride: round(
        (summedBaseMin['Lightning'] + summedBaseMax['Lightning']) / 2,
        2,
      ),
      finalOverride: round(
        (finalMinByType['Lightning'] + finalMaxByType['Lightning']) / 2,
        2,
      ),
      includeBaseMods: false,
    },
  );
  // Prepend flat base rows for LightningMin / LightningMax so users see the spell base damage
  const flatMinTab = skillModList.tabulate('BASE', skillCfg, 'LightningMin');
  const flatMaxTab = skillModList.tabulate('BASE', skillCfg, 'LightningMax');
  for (let i = 0; i < Math.max(flatMinTab.length, flatMaxTab.length); i++) {
    const minEntry = flatMinTab[i];
    const maxEntry = flatMaxTab[i];
    const src = minEntry?.mod.source ?? maxEntry?.mod.source ?? 'Skill';
    const minVal = Number(minEntry?.value ?? 0);
    const maxVal = Number(maxEntry?.value ?? 0);
    lightningBreakdown.rows.unshift({
      value: round((minVal + maxVal) / 2, 2),
      modType: 'BASE',
      source: src,
      name: `Lightning Damage (${minVal} to ${maxVal})`,
      flags: minEntry?.mod.flags ?? 0,
      keywordFlags: minEntry?.mod.keywordFlags ?? 0,
    });
  }
  const gainAsLightningTab = skillModList.tabulate(
    'BASE',
    skillCfg,
    'DamageGainAsLightning',
    'ElementalDamageGainAsLightning',
    'PhysicalDamageGainAsLightning',
    'LightningDamageGainAsLightning',
    'ColdDamageGainAsLightning',
    'FireDamageGainAsLightning',
  );
  for (const gainEntry of gainAsLightningTab) {
    lightningBreakdown.rows.push({
      value: Number(gainEntry.value) || 0,
      modType: 'BASE',
      source: gainEntry.mod.source ?? 'Unknown',
      name: `${gainEntry.mod.name} (%)`,
      flags: gainEntry.mod.flags,
      keywordFlags: gainEntry.mod.keywordFlags,
    });
  }

  const totalDpsBreakdown: StatBreakdown = {
    stat: 'TotalDPS',
    label: 'Total DPS',
    finalValue: totalDps,
    base: averageHit,
    inc: lightningBreakdown.inc,
    more: lightningBreakdown.more,
    formulaLines: [
      `Average Hit: ${averageHit} (${finalMinByType['Lightning']} to ${finalMaxByType['Lightning']} Lightning)`,
      `Cast Rate: ${round(castRate, 2)} casts/sec (Cast Time ${round(castTime, 2)}s)`,
      `Crit Effect: x${round(critEffect, 3)} (${round(critChance, 2)}% Crit Chance, x${round(critMultiplier, 2)} Crit Multi)`,
      `Total DPS: ${averageDamage} * ${round(castRate, 2)} = ${totalDps}`,
    ],
    rows: [...lightningBreakdown.rows],
  };

  const castSpeedBreakdown = buildStatBreakdown(
    skillModList,
    isAttackSkill ? 'Attack Speed' : 'Cast Speed',
    isAttackSkill ? ['Speed', 'AttackSpeed'] : ['Speed', 'CastSpeed'],
    skillCfg,
    {
      baseOverride: isAttackSkill
        ? round(weapon?.attackRate ?? 1.4, 2)
        : round(1 / (activeEffectDef.castTime ?? 1.1), 2),
      finalOverride: round(castRate, 2),
    },
  );

  const displayedBaseCrit =
    activeLevelData?.critChance ?? (isAttackSkill ? (weapon?.critChance ?? 5) : 9);
  const critChanceBreakdown = buildStatBreakdown(
    skillModList,
    'Critical Hit Chance',
    ['CritChance'],
    skillCfg,
    {
      baseOverride:
        displayedBaseCrit + skillModList.sum('BASE', skillCfg, 'CritChance'),
      finalOverride: critChance,
    },
  );
  critChanceBreakdown.rows.unshift({
    value: displayedBaseCrit,
    modType: 'BASE',
    source: `Skill: ${activeSkillName}`,
    name: 'Base Critical Hit Chance',
    flags: 0,
    keywordFlags: 0,
  });

  const critMultiBreakdown = buildStatBreakdown(
    skillModList,
    'Critical Damage Bonus',
    ['CritMultiplier'],
    skillCfg,
    {
      finalOverride: round(critMultiplier * 100, 1),
    },
  );

  const chainsBreakdown = buildStatBreakdown(
    skillModList,
    'Number of Chains',
    ['BeamChainCountMax', 'ChainCountMax'],
    skillCfg,
    {
      finalOverride: numberOfChains,
    },
  );

  const manaCostBreakdown = buildStatBreakdown(
    skillModList,
    'Mana Cost',
    ['ManaCost', 'Cost', 'SupportManaMultiplier'],
    skillCfg,
    {
      baseOverride: baseManaCostFromSkill,
      finalOverride: manaCost,
    },
  );
  if (baseManaCostFromSkill > 0) {
    manaCostBreakdown.rows.unshift({
      value: baseManaCostFromSkill,
      modType: 'BASE',
      source: `Skill: ${activeSkillName} (Lv ${effectiveGemLevel})`,
      name: 'Base Mana Cost',
      flags: 0,
      keywordFlags: 0,
    });
  }

  const ailmentsBreakdown: StatBreakdown = {
    stat: 'Ailments',
    label: 'Ailments & DoT',
    finalValue: round(igniteDps + bleedDps + poisonDps, 2),
    base: shockMagnitude,
    inc: shockInc,
    more: shockMore,
    formulaLines: [
      `Shock Magnitude: ${shockMagnitude}%`,
      `Ignite DPS: ${igniteDps}`,
      `Bleed DPS: ${bleedDps}${env.config['enemyIsMoving'] ? ' (Enemy Moving 2x)' : ''}`,
      `Poison DPS: ${poisonDps}`,
      `Electrocute Buildup: ${electrocuteBuildup}`,
      `Combined Hit + DoT DPS: ${combinedDps}`,
    ],
    rows: [
      {
        value: shockMagnitude,
        modType: 'BASE',
        source: `Skill: ${activeSkillName}`,
        name: 'Shock Magnitude (%)',
        flags: 0,
        keywordFlags: 0,
      },
      {
        value: igniteDps,
        modType: 'BASE',
        source: 'Ailment: Ignite',
        name: 'Ignite DPS',
        flags: 0,
        keywordFlags: KeywordFlag.Ignite,
      },
      {
        value: bleedDps,
        modType: 'BASE',
        source: 'Ailment: Bleed',
        name: 'Bleed DPS',
        flags: 0,
        keywordFlags: KeywordFlag.Bleed,
      },
      {
        value: poisonDps,
        modType: 'BASE',
        source: 'Ailment: Poison',
        name: 'Poison DPS',
        flags: 0,
        keywordFlags: KeywordFlag.Poison,
      },
      {
        value: electrocuteBuildup,
        modType: 'BASE',
        source: 'Ailment: Electrocute',
        name: 'Electrocute Buildup',
        flags: 0,
        keywordFlags: 0,
      },
    ],
  };

  return {
    totalDps,
    averageHit,
    averageDamage,
    castRate,
    castTime,
    critChance: round(critChance, 4),
    critEffect: round(critEffect, 4),
    critMultiplier: round(critMultiplier, 4),
    hitChance,
    manaCost,
    numberOfChains,
    lightningMin: finalMinByType['Lightning'],
    lightningMax: finalMaxByType['Lightning'],
    fireMin: finalMinByType['Fire'],
    fireMax: finalMaxByType['Fire'],
    coldMin: finalMinByType['Cold'],
    coldMax: finalMaxByType['Cold'],
    physicalMin: finalMinByType['Physical'],
    physicalMax: finalMaxByType['Physical'],
    chaosMin: finalMinByType['Chaos'],
    chaosMax: finalMaxByType['Chaos'],
    projectileCount,
    hitsPerCast,
    combinedDps,
    igniteDps,
    bleedDps,
    poisonDps,
    shockMagnitude,
    electrocuteBuildup,
    ...(minionSummary ? { minionSummary } : {}),
    breakdowns: {
      TotalDPS: totalDpsBreakdown,
      LightningDamage: lightningBreakdown,
      CastSpeed: castSpeedBreakdown,
      CritChance: critChanceBreakdown,
      CritMultiplier: critMultiBreakdown,
      Chains: chainsBreakdown,
      ManaCost: manaCostBreakdown,
      Ailments: ailmentsBreakdown,
    },
  };
}
