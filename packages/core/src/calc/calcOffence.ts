// Ported from src/Modules/CalcOffence.lua#L1-L4600 @ bb52d6b

import {
  and64,
  floor,
  KeywordFlag,
  ModFlag,
  not64,
  or64,
  round,
  SkillType,
  type ModCfg,
  type StatBreakdown,
  type WeaponData,
} from './types';
import { buildStatBreakdown, calcMod, calcVal, type ModStore } from './modStore';
import { getWeaponModFlags } from './calcActiveSkill';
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
  lifeLeechRate: number;
  manaLeechRate: number;
  energyShieldLeechRate: number;
  dualWielding: boolean;
  mainHandDps?: number;
  offHandDps?: number;
  crossbowReloadTime?: number;
  crossbowBoltCount?: number;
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
  shockBonusInc = 0,
  isCrit = false,
): number {
  let takenInc =
    enemyDB.sum(
      'INC',
      skillCfg,
      'DamageTaken',
      `${dmgType}DamageTaken`,
    ) + shockBonusInc;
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
        if (isCrit && resist > 0 && skillModList.flag(skillCfg, 'IgnoreElementalResistanceOnCrit')) {
          resist = 0;
        }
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
            Math.max(0, enemyDB.sum('BASE', skillCfg, 'Armour')),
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
  const shockBonusInc = enemyDB.conditions['Shocked'] ? shockMagnitude : 0;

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

  // Cast/Attack Speed, Accuracy, Crit & Hit Pass (Single-Hand/Spell or Dual Wield MH + OH)
  const isAttackSkill =
    Boolean(skillTypes[SkillType.Attack] || baseFlags['attack']) &&
    !Boolean(skillTypes[SkillType.Spell] || baseFlags['spell']);
  const weapon = env.player.weaponData1;
  const offHandWeapon = env.player.weaponData2;
  const isDualWielding = isAttackSkill && Boolean(weapon && offHandWeapon);
  const combinesHitsWhenDualWielding =
    isDualWielding && skillModList.flag(skillCfg, 'CombinesHitsWhenDualWielding');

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

  interface HandPassResult {
    castRate: number;
    castTime: number;
    hitChance: number;
    critChance: number;
    critMultiplier: number;
    critEffect: number;
    averageHitRaw: number;
    averageDamageRaw: number;
    summedBaseMin: Record<DamageType, number>;
    summedBaseMax: Record<DamageType, number>;
    finalMinByType: Record<DamageType, number>;
    finalMaxByType: Record<DamageType, number>;
    preMitNonCritMinByType: Record<DamageType, number>;
    preMitNonCritMaxByType: Record<DamageType, number>;
    preMitCritMinByType: Record<DamageType, number>;
    preMitCritMaxByType: Record<DamageType, number>;
    preMitNonCritAvgByType: Record<DamageType, number>;
    preMitCritAvgByType: Record<DamageType, number>;
    postMitWeightedByType: Record<DamageType, number>;
  }

  const makeEmptyDmgMap = (): Record<DamageType, number> => ({
    Physical: 0,
    Lightning: 0,
    Cold: 0,
    Fire: 0,
    Chaos: 0,
  });

  const evaluateHandPass = (
    handWeapon: Partial<WeaponData> | undefined,
    handLabel: 'Main Hand' | 'Off Hand' | 'Skill',
  ): HandPassResult => {
    const baseNonWeaponFlags = and64(modFlags, not64(ModFlag.WeaponMask));
    const handFlags = isAttackSkill
      ? or64(baseNonWeaponFlags, getWeaponModFlags(handWeapon?.type))
      : modFlags;
    const handCfg: ModCfg = isDualWielding
      ? {
          ...skillCfg,
          flags: handFlags,
          slotName: handLabel === 'Off Hand' ? 'Weapon 2' : 'Weapon 1',
          skillCond: {
            ...skillCfg.skillCond,
            MainHandAttack: handLabel === 'Main Hand',
            OffHandAttack: handLabel === 'Off Hand',
          },
        }
      : { ...skillCfg, slotName: 'Weapon 1' };

    let passCastRate = 0;
    let passCastTime = 0;
    if (isAttackSkill) {
      let sourceAttackRate = activeLevelData?.attackTime
        ? 1000 / activeLevelData.attackTime
        : (handWeapon?.attackRate ?? 1.4);
      if (typeof activeLevelData?.attackSpeedMultiplier === 'number') {
        sourceAttackRate *= 1 + activeLevelData.attackSpeedMultiplier / 100;
      }
      const baseAttackTime =
        (sourceAttackRate > 0 ? 1 / sourceAttackRate : 1) +
        skillModList.sum('BASE', handCfg, 'Speed');
      const speedInc = skillModList.sum('INC', handCfg, 'Speed', 'AttackSpeed');
      const speedMore = skillModList.more(handCfg, 'Speed', 'AttackSpeed');
      const actionSpeedMod = Math.max(0, calcMod(skillModList, null, 'ActionSpeed'));
      const speedMult = round((1 + speedInc / 100) * speedMore, 2);
      const totalTimeAdded =
        skillModList.sum('BASE', handCfg, 'TotalAttackTime') +
        skillModList.sum('BASE', handCfg, 'TotalCastTime');
      const rawSpeed =
        baseAttackTime > 0 && speedMult > 0
          ? (1 / (baseAttackTime / speedMult + totalTimeAdded)) * actionSpeedMod
          : 0;
      passCastRate = round(rawSpeed, 6);
      passCastTime = passCastRate > 0 ? round(1 / passCastRate, 6) : 0;
    } else if (activeEffectDef.castTime !== 0) {
      const baseCastTime =
        (activeEffectDef.castTime ?? 1.1) + skillModList.sum('BASE', handCfg, 'Speed');
      const speedInc = skillModList.sum('INC', handCfg, 'Speed', 'CastSpeed');
      const speedMore = skillModList.more(handCfg, 'Speed', 'CastSpeed');
      const actionSpeedMod = Math.max(0, calcMod(skillModList, null, 'ActionSpeed'));
      const speedMult = round((1 + speedInc / 100) * speedMore, 2);
      const totalCastTimeAdded = skillModList.sum('BASE', handCfg, 'TotalCastTime');
      const rawSpeed =
        baseCastTime > 0 && speedMult > 0
          ? (1 / (baseCastTime / speedMult + totalCastTimeAdded)) * actionSpeedMod
          : 0;
      passCastRate = round(rawSpeed, 6);
      passCastTime = passCastRate > 0 ? round(1 / passCastRate, 6) : 0;
    }

    const handAccuracy = Math.max(0, round(calcVal(skillModList, 'Accuracy', handCfg)));
    const uncappedHitChance =
      isAttackSkill && !skillModList.flag(handCfg, 'CannotBeEvaded')
        ? calcHitChance(defence.enemyEvasion, handAccuracy, true)
        : 100;
    const passHitChance = Math.min(100, uncappedHitChance);
    const excessHitCritPct = skillModList.sum('BASE', handCfg, 'CritChanceFromExcessAccuracy');
    const excessHitCritBonus =
      isAttackSkill && excessHitCritPct > 0 && uncappedHitChance > 100
        ? ((uncappedHitChance - 100) * excessHitCritPct) / 100
        : 0;

    let passCritChance = 0;
    let passCritMult = 0;
    let passCritEff = 1;
    if (!skillModList.flag(handCfg, 'NeverCrit')) {
      const critOverride = skillModList.override(handCfg, 'CritChance');
      const defaultBaseCrit = isAttackSkill ? (handWeapon?.critChance ?? 5) : 9;
      const skillBaseCrit =
        skillModList.override(handCfg, 'CritChanceBase') ??
        activeLevelData?.critChance ??
        defaultBaseCrit;
      if (typeof critOverride === 'number') {
        passCritChance = Math.max(0, Math.min(100, critOverride));
      } else {
        const addedCrit =
          skillModList.sum('BASE', handCfg, 'CritChance') +
          enemyDB.sum('BASE', undefined, 'SelfCritChance') +
          excessHitCritBonus;
        const incCrit =
          skillModList.sum('INC', handCfg, 'CritChance') +
          enemyDB.sum('INC', undefined, 'SelfCritChance');
        const moreCrit = skillModList.more(handCfg, 'CritChance');
        const rawCrit =
          round((skillBaseCrit + addedCrit) * (1 + incCrit / 100) * moreCrit * 100) / 100;
        const critCap =
          skillModList.override(null, 'CritChanceCap') ??
          skillModList.sum('BASE', handCfg, 'CritChanceCap') ??
          100;
        passCritChance = Math.max(0, Math.min(critCap, rawCrit));
        if (isAttackSkill && passHitChance < 100) {
          passCritChance = round((passCritChance * passHitChance) / 100, 4);
        }
        if (skillModList.flag(handCfg, 'CritChanceLucky')) {
          passCritChance = round((1 - Math.pow(1 - passCritChance / 100, 2)) * 100, 2);
        }
      }

      if (skillModList.flag(handCfg, 'NoCritMultiplier')) {
        passCritMult = 1;
      } else {
        const multiOverride = skillModList.override(handCfg, 'CritMultiplier');
        let extraDamage: number;
        if (typeof multiOverride === 'number') {
          extraDamage = multiOverride / 100;
        } else {
          const extraBase = skillModList.sum('BASE', handCfg, 'CritMultiplier') / 100;
          const extraInc = 1 + skillModList.sum('INC', handCfg, 'CritMultiplier') / 100;
          const extraMore = skillModList.more(handCfg, 'CritMultiplier');
          extraDamage = extraBase * extraInc * extraMore;
        }
        const enemyInc = 1 + enemyDB.sum('INC', undefined, 'SelfCritMultiplier') / 100;
        extraDamage += enemyDB.sum('BASE', undefined, 'SelfCritMultiplier') / 100;
        extraDamage = round(extraDamage * enemyInc, 2);
        passCritMult = round(1 + Math.max(0, extraDamage), 4);
      }
      const critPct = passCritChance / 100;
      passCritEff = round(1 - critPct + critPct * passCritMult, 4);
    }

    // Conversion & Gain as Extra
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
      Physical: makeEmptyDmgMap(),
      Lightning: makeEmptyDmgMap(),
      Cold: makeEmptyDmgMap(),
      Fire: makeEmptyDmgMap(),
      Chaos: makeEmptyDmgMap(),
    };

    for (const dmgType of DMG_TYPES) {
      const { conv: skillConv, total: skillTotal } = processDamageConversion(
        skillModList,
        handCfg,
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
          handCfg,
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
        const gainPct = Math.max(0, skillModList.sum('BASE', handCfg, ...gainNames));
        gainTable[dmgType][toType] = gainPct / 100;
      }
    }

    const baseMultiplier = isAttackSkill
      ? (activeLevelData?.baseMultiplier ?? activeSkill.activeStatSet?.baseEffectiveness ?? 1)
      : 1;
    const weaponMinByType: Record<DamageType, number> = isAttackSkill
      ? {
          Physical: handWeapon ? (handWeapon.physicalMin ?? 0) : 2,
          Lightning: handWeapon?.lightningMin ?? 0,
          Cold: handWeapon?.coldMin ?? 0,
          Fire: handWeapon?.fireMin ?? 0,
          Chaos: handWeapon?.chaosMin ?? 0,
        }
      : makeEmptyDmgMap();
    const weaponMaxByType: Record<DamageType, number> = isAttackSkill
      ? {
          Physical: handWeapon ? (handWeapon.physicalMax ?? 0) : 6,
          Lightning: handWeapon?.lightningMax ?? 0,
          Cold: handWeapon?.coldMax ?? 0,
          Fire: handWeapon?.fireMax ?? 0,
          Chaos: handWeapon?.chaosMax ?? 0,
        }
      : makeEmptyDmgMap();

    const baseMinByType = makeEmptyDmgMap();
    const baseMaxByType = makeEmptyDmgMap();
    for (const dmgType of DMG_TYPES) {
      const addedMult = calcMod(
        skillModList,
        handCfg,
        `Added${dmgType}Damage`,
        'AddedDamage',
      );
      const rawMin =
        skillModList.sum('BASE', handCfg, `${dmgType}Min`) +
        enemyDB.sum('BASE', handCfg, `Self${dmgType}Min`);
      const rawMax =
        skillModList.sum('BASE', handCfg, `${dmgType}Max`) +
        enemyDB.sum('BASE', handCfg, `Self${dmgType}Max`);
      baseMinByType[dmgType] = (weaponMinByType[dmgType] + rawMin * addedMult) * baseMultiplier;
      baseMaxByType[dmgType] = (weaponMaxByType[dmgType] + rawMax * addedMult) * baseMultiplier;
    }

    const passSummedBaseMin = makeEmptyDmgMap();
    const passSummedBaseMax = makeEmptyDmgMap();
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
      passSummedBaseMin[dmgType] =
        baseMinByType[dmgType] * convMult + converted.min + gainedMin;
      passSummedBaseMax[dmgType] =
        baseMaxByType[dmgType] * convMult + converted.max + gainedMax;
    }

    const passFinalMin = makeEmptyDmgMap();
    const passFinalMax = makeEmptyDmgMap();
    const passPreNonMin = makeEmptyDmgMap();
    const passPreNonMax = makeEmptyDmgMap();
    const passPreCritMin = makeEmptyDmgMap();
    const passPreCritMax = makeEmptyDmgMap();
    const passPreNonAvg = makeEmptyDmgMap();
    const passPreCritAvg = makeEmptyDmgMap();
    const passPostWeighted = makeEmptyDmgMap();
    let totalHitAvg = 0;
    let totalCritAvg = 0;
    const critFrac = passCritChance / 100;

    for (const dmgType of DMG_TYPES) {
      if (
        skillModList.flag(handCfg, `DealNo${dmgType}`, 'DealNoDamage') ||
        (passSummedBaseMin[dmgType] === 0 && passSummedBaseMax[dmgType] === 0)
      ) {
        continue;
      }
      const modNames = getDamageModNames(dmgType);
      const calcTypeHit = (isCrit: boolean) => {
        handCfg.skillCond = { ...handCfg.skillCond, CriticalStrike: isCrit };
        const inc = 1 + skillModList.sum('INC', handCfg, ...modNames) / 100;
        const more = skillModList.more(handCfg, ...modNames);
        const moreMin = skillModList.more(handCfg, `Min${dmgType}Damage`);
        const moreMax = skillModList.more(handCfg, `Max${dmgType}Damage`);
        let hitMin = round(passSummedBaseMin[dmgType] * inc * more * moreMin);
        let hitMax = round(passSummedBaseMax[dmgType] * inc * more * moreMax);
        if (isCrit) {
          hitMin *= passCritMult;
          hitMax *= passCritMult;
        }
        const isLucky =
          skillModList.flag(handCfg, 'LuckyHits') ||
          (!isCrit &&
            dmgType === 'Lightning' &&
            skillModList.flag(handCfg, 'LightningNoCritLucky')) ||
          (isCrit && skillModList.flag(handCfg, 'CritLucky')) ||
          (IS_ELEMENTAL[dmgType] && skillModList.flag(handCfg, 'ElementalLuckHits'));
        const preMitAvg = isLucky
          ? hitMin / 3 + (2 * hitMax) / 3
          : (hitMin + hitMax) / 2;
        const effMult = calcEnemyDamageMultiplier(
          enemyDB,
          skillModList,
          handCfg,
          handFlags,
          dmgType,
          false,
          preMitAvg,
          armourRatio,
          enemyPdrCap,
          shockBonusInc,
          isCrit,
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
      passFinalMin[dmgType] = round(nonCritRes.min, 2);
      passFinalMax[dmgType] = round(nonCritRes.max, 2);
      passPreNonMin[dmgType] = nonCritRes.preMitMin;
      passPreNonMax[dmgType] = nonCritRes.preMitMax;
      passPreCritMin[dmgType] = critRes.preMitMin;
      passPreCritMax[dmgType] = critRes.preMitMax;
      passPreNonAvg[dmgType] = nonCritRes.preMitAvg;
      passPreCritAvg[dmgType] = critRes.preMitAvg;
      passPostWeighted[dmgType] =
        nonCritRes.avg * (1 - critFrac) + critRes.avg * critFrac;
      totalHitAvg += nonCritRes.avg;
      totalCritAvg += critRes.avg;
    }
    handCfg.skillCond = { ...handCfg.skillCond, CriticalStrike: false };

    const avgHitRaw = totalHitAvg * (1 - critFrac) + totalCritAvg * critFrac;
    const avgDmgRaw = (avgHitRaw * passHitChance) / 100;
    return {
      castRate: passCastRate,
      castTime: passCastTime,
      hitChance: passHitChance,
      critChance: passCritChance,
      critMultiplier: passCritMult,
      critEffect: passCritEff,
      averageHitRaw: avgHitRaw,
      averageDamageRaw: avgDmgRaw,
      summedBaseMin: passSummedBaseMin,
      summedBaseMax: passSummedBaseMax,
      finalMinByType: passFinalMin,
      finalMaxByType: passFinalMax,
      preMitNonCritMinByType: passPreNonMin,
      preMitNonCritMaxByType: passPreNonMax,
      preMitCritMinByType: passPreCritMin,
      preMitCritMaxByType: passPreCritMax,
      preMitNonCritAvgByType: passPreNonAvg,
      preMitCritAvgByType: passPreCritAvg,
      postMitWeightedByType: passPostWeighted,
    };
  };

  const hasDualWieldDoubleHitStat =
    activeSkill.activeStatSet?.constantStats?.some(
      ([statName]) =>
        statName === 'active_skill_damage_+%_final_while_dual_wielding' ||
        statName === 'skill_double_hits_when_dual_wielding',
    ) ||
    activeSkill.activeStatSet?.stats?.some(
      (statName) =>
        statName === 'active_skill_damage_+%_final_while_dual_wielding' ||
        statName === 'skill_double_hits_when_dual_wielding',
    );
  const doubleHitsWhenDualWielding =
    isDualWielding &&
    isAttackSkill &&
    (skillModList.flag(skillCfg, 'DoubleHitsWhenDualWielding') || Boolean(hasDualWieldDoubleHitStat));
  const dpsMult = calcMod(skillModList, skillCfg, 'DPS') * (doubleHitsWhenDualWielding ? 2 : 1);
  const mhPass = evaluateHandPass(weapon, isDualWielding ? 'Main Hand' : 'Skill');
  const ohPass = isDualWielding ? evaluateHandPass(offHandWeapon, 'Off Hand') : undefined;

  let castRate = mhPass.castRate;
  let castTime = mhPass.castTime;
  let hitChance = mhPass.hitChance;
  let critChance = mhPass.critChance;
  let critMultiplier = mhPass.critMultiplier;
  let critEffect = mhPass.critEffect;
  let averageHitRaw = mhPass.averageHitRaw;
  let averageDamageRaw = mhPass.averageDamageRaw;
  const summedBaseMin = { ...mhPass.summedBaseMin };
  const summedBaseMax = { ...mhPass.summedBaseMax };
  const finalMinByType = { ...mhPass.finalMinByType };
  const finalMaxByType = { ...mhPass.finalMaxByType };
  const preMitNonCritMinByType = { ...mhPass.preMitNonCritMinByType };
  const preMitNonCritMaxByType = { ...mhPass.preMitNonCritMaxByType };
  const preMitCritMinByType = { ...mhPass.preMitCritMinByType };
  const preMitCritMaxByType = { ...mhPass.preMitCritMaxByType };
  const preMitNonCritAvgByType = { ...mhPass.preMitNonCritAvgByType };
  const preMitCritAvgByType = { ...mhPass.preMitCritAvgByType };
  const postMitWeightedByType = { ...mhPass.postMitWeightedByType };
  let mainHandDps: number | undefined;
  let offHandDps: number | undefined;

  if (ohPass) {
    mainHandDps = round(mhPass.averageDamageRaw * mhPass.castRate * dpsMult, 4);
    offHandDps = round(ohPass.averageDamageRaw * ohPass.castRate * dpsMult, 4);
    castRate = combinesHitsWhenDualWielding
      ? Math.min(mhPass.castRate, ohPass.castRate)
      : mhPass.castRate > 0 && ohPass.castRate > 0
        ? round(2 / (1 / mhPass.castRate + 1 / ohPass.castRate), 6)
        : 0;
    castTime = castRate > 0 ? round(1 / castRate, 6) : 0;
    hitChance = round((mhPass.hitChance + ohPass.hitChance) / 2, 2);
    critChance = combinesHitsWhenDualWielding
      ? round(
          mhPass.critChance +
            ohPass.critChance -
            (mhPass.critChance * ohPass.critChance) / 100,
          4,
        )
      : round((mhPass.critChance + ohPass.critChance) / 2, 4);
    critMultiplier = round((mhPass.critMultiplier + ohPass.critMultiplier) / 2, 4);
    critEffect = round((mhPass.critEffect + ohPass.critEffect) / 2, 4);
    averageHitRaw = combinesHitsWhenDualWielding
      ? mhPass.averageHitRaw + ohPass.averageHitRaw
      : (mhPass.averageHitRaw + ohPass.averageHitRaw) / 2;
    averageDamageRaw = combinesHitsWhenDualWielding
      ? mhPass.averageDamageRaw + ohPass.averageDamageRaw
      : (mhPass.averageDamageRaw + ohPass.averageDamageRaw) / 2;
    const scaleFactor = combinesHitsWhenDualWielding ? 1 : 0.5;
    for (const dmgType of DMG_TYPES) {
      summedBaseMin[dmgType] =
        (mhPass.summedBaseMin[dmgType] + ohPass.summedBaseMin[dmgType]) * scaleFactor;
      summedBaseMax[dmgType] =
        (mhPass.summedBaseMax[dmgType] + ohPass.summedBaseMax[dmgType]) * scaleFactor;
      finalMinByType[dmgType] = round(
        (mhPass.finalMinByType[dmgType] + ohPass.finalMinByType[dmgType]) * scaleFactor,
        2,
      );
      finalMaxByType[dmgType] = round(
        (mhPass.finalMaxByType[dmgType] + ohPass.finalMaxByType[dmgType]) * scaleFactor,
        2,
      );
      preMitNonCritMinByType[dmgType] =
        (mhPass.preMitNonCritMinByType[dmgType] + ohPass.preMitNonCritMinByType[dmgType]) * scaleFactor;
      preMitNonCritMaxByType[dmgType] =
        (mhPass.preMitNonCritMaxByType[dmgType] + ohPass.preMitNonCritMaxByType[dmgType]) * scaleFactor;
      preMitCritMinByType[dmgType] =
        (mhPass.preMitCritMinByType[dmgType] + ohPass.preMitCritMinByType[dmgType]) * scaleFactor;
      preMitCritMaxByType[dmgType] =
        (mhPass.preMitCritMaxByType[dmgType] + ohPass.preMitCritMaxByType[dmgType]) * scaleFactor;
      preMitNonCritAvgByType[dmgType] =
        (mhPass.preMitNonCritAvgByType[dmgType] + ohPass.preMitNonCritAvgByType[dmgType]) * scaleFactor;
      preMitCritAvgByType[dmgType] =
        (mhPass.preMitCritAvgByType[dmgType] + ohPass.preMitCritAvgByType[dmgType]) * scaleFactor;
      postMitWeightedByType[dmgType] =
        (mhPass.postMitWeightedByType[dmgType] + ohPass.postMitWeightedByType[dmgType]) * scaleFactor;
    }
  }

  // Crossbow Reload Speed & Magazine Cycle Adjustment (CalcOffence.lua#L368-L406, #L3019-L3053)
  let crossbowReloadTime: number | undefined;
  let crossbowBoltCount: number | undefined;
  if (isAttackSkill && weapon?.reloadTime && weapon.reloadTime > 0) {
    const reloadTimeMulti = Math.max(
      0.01,
      calcMod(skillModList, skillCfg, 'ReloadSpeed', 'CrossbowReloadSpeed', 'Speed'),
    );
    const rawReloadTime = weapon.reloadTime / reloadTimeMulti;
    const boltCount = Math.max(
      1,
      Math.floor(skillModList.sum('BASE', skillCfg, 'CrossbowBoltCount')) || 1,
    );
    const chanceToNotConsumeAmmo = Math.min(
      100,
      Math.max(0, skillModList.sum('BASE', skillCfg, 'ChanceToNotConsumeAmmo')),
    );
    const instantReloadChance = Math.min(
      100,
      Math.max(0, skillModList.sum('BASE', skillCfg, 'InstantReloadChance')),
    );
    const effectiveReloadTime = rawReloadTime * (1 - instantReloadChance / 100);
    crossbowReloadTime = round(effectiveReloadTime, 3);
    crossbowBoltCount = boltCount;
    if (castRate > 0 && chanceToNotConsumeAmmo < 100) {
      const effectiveBoltCount = boltCount / (1 - chanceToNotConsumeAmmo / 100);
      const totalFiringTime = effectiveBoltCount / castRate;
      castRate = round(
        1 / ((totalFiringTime + effectiveReloadTime) / effectiveBoltCount),
        6,
      );
      castTime = castRate > 0 ? round(1 / castRate, 6) : 0;
    }
  }

  if (activeSkill.activeEffectDef.skillTypes?.[SkillType.Minion] && averageHitRaw === 0) {
    critChance = 0;
    critEffect = 1;
  }

  playerOutput['Speed'] = castRate;
  playerOutput['CastRate'] = castRate;
  playerOutput['CastTime'] = castTime;
  playerOutput['CritChance'] = critChance;
  playerOutput['CritMultiplier'] = critMultiplier;
  playerOutput['CritEffect'] = critEffect;

  const critChanceFraction = critChance / 100;
  const averageHit = round(averageHitRaw, 4);
  const averageDamage = round(averageDamageRaw, 4);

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
      0,
      armourRatio,
      enemyPdrCap,
      shockBonusInc,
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
      const poisonDurationIsSkillDuration = Boolean(
        activeSkill.activeStatSet?.stats?.includes('poison_duration_is_skill_duration') ||
          activeSkill.activeEffectDef.stats?.includes('poison_duration_is_skill_duration'),
      );
      const skillBaseDuration = skillModList.sum('BASE', skillCfg, 'Duration');
      const basePoisonDuration =
        poisonDurationIsSkillDuration && skillBaseDuration > 0
          ? skillBaseDuration
          : (skills.gameConstants?.['BasePoisonDuration'] ?? 2);
      const poisonDurNames = [
        'EnemyPoisonDuration',
        'PoisonDuration',
        'EnemyAilmentDuration',
        'AilmentDuration',
      ];
      if (poisonDurationIsSkillDuration) {
        poisonDurNames.push('Duration');
      }
      const poisonDurMod = Math.max(0, calcMod(skillModList, poisonCfg, ...poisonDurNames));
      const poisonStacksOverride = skillModList.override(
        poisonCfg,
        'PoisonStacks',
        'PoisonStacksMax',
      );
      const maxPoisonStacks = Math.max(
        1,
        typeof poisonStacksOverride === 'number'
          ? Math.floor(poisonStacksOverride)
          : Math.floor(
              (1 +
                skillModList.sum(
                  'BASE',
                  poisonCfg,
                  'PoisonStackLimit',
                  'PoisonStacks',
                  'PoisonStacksMax',
                )) *
                skillModList.more(
                  poisonCfg,
                  'PoisonStackLimit',
                  'PoisonStacks',
                  'PoisonStacksMax',
                ),
            ),
      );
      poisonDps = computeAilmentDps({
        types: poisonTypes,
        ailCfg: poisonCfg,
        dotType: 'Chaos',
        basePct: 0.2,
        baseDuration: basePoisonDuration,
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

  const showAverage =
    skillModList.flag(skillCfg, 'ShowAverage') && crossbowReloadTime === undefined;
  const combinedDps = showAverage
    ? round(averageDamageRaw, 4)
    : round(totalDps + igniteDps + bleedDps + poisonDps, 4);

  // Leech Rates (CalcOffence.lua#L3341-L3347, #L4526-L4948)
  const leechRateBase = env.itemsPack?.miscConstants.LeechRateBase ?? 0.02;
  const hitRateForLeech = (hitChance / 100) * effectiveHitRate * dpsMult;
  const calcResLeechRate = (
    res: 'Life' | 'Mana' | 'EnergyShield',
    pool: number,
    maxRate: number,
    recoveryRateMod: number,
  ): number => {
    if (pool <= 0 || hitRateForLeech <= 0) return 0;
    let perHitLeech = 0;
    for (const dmgType of DMG_TYPES) {
      const hitDmg = postMitWeightedByType[dmgType];
      if (hitDmg <= 0) continue;
      if (
        skillModList.flag(skillCfg, `Condition:No${res}LeechFrom${dmgType}Damage`) ||
        (IS_ELEMENTAL[dmgType] &&
          skillModList.flag(skillCfg, `No${res}LeechFromElementalDamage`))
      ) {
        continue;
      }
      const names = [`Damage${res}Leech`, `${dmgType}Damage${res}Leech`];
      if (IS_ELEMENTAL[dmgType]) {
        names.push(`ElementalDamage${res}Leech`);
      }
      const pct = Math.max(0, skillModList.sum('BASE', skillCfg, ...names));
      if (pct > 0) {
        perHitLeech += (hitDmg * pct) / 100;
      }
    }
    const amountMult = calcMod(skillModList, skillCfg, `${res}LeechAmount`);
    perHitLeech *= amountMult;
    if (perHitLeech <= 0) return 0;

    const instantProp = Math.min(
      1,
      Math.max(0, skillModList.sum('BASE', skillCfg, `${res}LeechInstantProportion`) / 100),
    );
    const instantRate = perHitLeech * instantProp * hitRateForLeech;
    const overTimeAmount = perHitLeech * (1 - instantProp);
    const duration = overTimeAmount / pool / leechRateBase;
    const instances = duration * hitRateForLeech;
    const instanceRate = pool * leechRateBase * calcMod(skillModList, skillCfg, `${res}LeechRate`);
    const sustained = Math.min(instances * instanceRate, maxRate) * recoveryRateMod;
    return round(instantRate + sustained, 1);
  };

  let lifeLeechRate = calcResLeechRate(
    'Life',
    defence.life,
    defence.maxLifeLeechRate,
    defence.lifeRecoveryRateMod,
  );
  const manaLeechRate = calcResLeechRate(
    'Mana',
    defence.mana,
    defence.maxManaLeechRate,
    defence.manaRecoveryRateMod,
  );
  let energyShieldLeechRate = calcResLeechRate(
    'EnergyShield',
    defence.energyShield,
    defence.maxEnergyShieldLeechRate,
    defence.energyShieldRecoveryRateMod,
  );
  if (skillModList.flag(skillCfg, 'ImmortalAmbition')) {
    energyShieldLeechRate = round(energyShieldLeechRate + lifeLeechRate, 1);
    lifeLeechRate = 0;
  }
  if (skillModList.flag(skillCfg, 'UnaffectedByNonInstantLifeLeech')) {
    lifeLeechRate = 0;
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
    lifeLeechRate,
    manaLeechRate,
    energyShieldLeechRate,
    dualWielding: isDualWielding,
    ...(mainHandDps !== undefined ? { mainHandDps } : {}),
    ...(offHandDps !== undefined ? { offHandDps } : {}),
    ...(crossbowReloadTime !== undefined ? { crossbowReloadTime } : {}),
    ...(crossbowBoltCount !== undefined ? { crossbowBoltCount } : {}),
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
