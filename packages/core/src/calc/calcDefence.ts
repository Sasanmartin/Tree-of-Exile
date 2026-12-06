// Ported from src/Modules/CalcDefence.lua#L32-L1750 @ bb52d6b

import type { SkillGroup } from '../schema/build';
import {
  floor,
  round,
  SkillType,
  type ItemsPack,
  type ParsedItem,
  type SkillsPack,
  type StatBreakdown,
  type StatBreakdownRow,
} from './types';
import { buildStatBreakdown, calcMod, calcMods, calcVal, type ModDB } from './modStore';

const ARMOUR_SLOTS = ['Helmet', 'Gloves', 'Boots', 'Body Armour', 'Weapon 2'] as const;
const RESIST_TYPES = ['Fire', 'Cold', 'Lightning', 'Chaos'] as const;
const IS_ELEMENTAL_RESIST: Record<(typeof RESIST_TYPES)[number], boolean> = {
  Fire: true,
  Cold: true,
  Lightning: true,
  Chaos: false,
};

export interface DefenceResult {
  life: number;
  mana: number;
  energyShield: number;
  spirit: number;
  spiritReserved: number;
  spiritUnreserved: number;
  armour: number;
  evasion: number;
  ward: number;
  physicalDamageReduction: number;
  evadeChance: number;
  blockChance: number;
  spellBlockChance: number;
  fireResist: number;
  fireResistMax: number;
  fireResistOverCap: number;
  coldResist: number;
  coldResistMax: number;
  coldResistOverCap: number;
  lightningResist: number;
  lightningResistMax: number;
  lightningResistOverCap: number;
  chaosResist: number;
  chaosResistMax: number;
  chaosResistOverCap: number;
  energyShieldRechargeRate: number;
  energyShieldRechargeDelay: number;
  accuracy: number;
  enemyEvasion: number;
  enemyAccuracy: number;
  effectiveHealthPool: number;
  maxHitTaken: {
    physical: number;
    fire: number;
    cold: number;
    lightning: number;
    chaos: number;
  };
  deflectionRating: number;
  deflectChance: number;
  deflectEffect: number;
  lifeRegen: number;
  manaRegen: number;
  energyShieldRegen: number;
  maxLifeLeechRate: number;
  maxManaLeechRate: number;
  maxEnergyShieldLeechRate: number;
  lifeRecoveryRateMod: number;
  manaRecoveryRateMod: number;
  energyShieldRecoveryRateMod: number;
  lifeRecoup: number;
  manaRecoup: number;
  energyShieldRecoup: number;
  movementSpeed: number;
  stunThreshold: number;
  ailmentThreshold: number;
  breakdowns: Record<string, StatBreakdown>;
}

// Ported from src/Modules/CalcDefence.lua#L33-L39 @ bb52d6b
export function calcHitChance(
  evasion: number,
  accuracy: number,
  uncapped = false,
): number {
  if (accuracy < 0) return 5;
  const rawChance = ((accuracy * 1.25) / (accuracy + evasion * 0.3)) * 100;
  return uncapped
    ? Math.max(round(rawChance), 5)
    : Math.max(Math.min(round(rawChance), 100), 5);
}

// Ported from src/Modules/CalcDefence.lua#L41-L47 @ bb52d6b
export function calcMonsterHitChance(evasion: number, accuracy: number): number {
  if (accuracy < 0) return 5;
  const rawChance = (1 - (0.95 * evasion) / (evasion + 4 * accuracy)) * 100;
  return Math.max(Math.min(round(rawChance), 100), 5);
}

// Ported from src/Modules/CalcDefence.lua#L49-L55 @ bb52d6b
export function calcDeflectChance(
  deflection: number,
  accuracy: number,
  cap = 95,
): number {
  if (deflection < 1) return 0;
  const chanceToNotDeflect = (accuracy / (accuracy + deflection * 0.12)) * 150 - 50;
  return Math.max(Math.min(100 - round(chanceToNotDeflect), cap), 0);
}

// Ported from src/Modules/CalcDefence.lua#L57-L69 @ bb52d6b
export function calcArmourReductionF(
  armour: number,
  rawDamage: number,
  armourRatio = 10,
): number {
  if (armour === 0 && rawDamage === 0) return 0;
  if (armour < 0) {
    const pos = -armour;
    return -((pos / (pos + rawDamage * armourRatio)) * 100);
  }
  if (armour + rawDamage * armourRatio === 0) return 0;
  return (armour / (armour + rawDamage * armourRatio)) * 100;
}

export function calcArmourReduction(
  armour: number,
  rawDamage: number,
  armourRatio = 10,
): number {
  return round(calcArmourReductionF(armour, rawDamage, armourRatio));
}

function getSpiritReservationFromSkillGroups(
  modDB: ModDB,
  activeSkillGroups: SkillGroup[],
  skills: SkillsPack,
  config: Record<string, number | boolean | string>,
): { spiritReserved: number; reservedBreakdownRows: StatBreakdownRow[] } {
  let spiritReserved = 0;
  const reservedBreakdownRows: StatBreakdownRow[] = [];
  const countedSkillIds = new Set<string>();

  for (const group of activeSkillGroups) {
    if (group.enabled === false) continue;
    for (const gem of group.gems) {
      if (gem.enabled === false) continue;
      const gemDef = skills.gems[gem.gemId];
      const effectId = gem.skillId ?? gemDef?.grantedEffectId ?? gem.gemId;
      const effectDef = skills.skills[effectId];
      if (!effectDef) continue;

      const isArchmage = effectDef.id === 'ArchmagePlayer';
      const hasReservationFlag = Boolean(
        effectDef.skillTypes?.[SkillType.HasReservation] &&
          !effectDef.skillTypes?.[SkillType.ReservationBecomesCost],
      );

      let baseFlat = 0;
      const lvlData = effectDef.levels?.[String(gem.level ?? 1)] as
        | (Record<string, unknown> & { spiritReservationFlat?: number })
        | undefined;
      if (lvlData && typeof lvlData['spiritReservationFlat'] === 'number') {
        baseFlat = lvlData['spiritReservationFlat'];
      } else if (isArchmage) {
        baseFlat = 100;
      }

      if ((hasReservationFlag || isArchmage) && baseFlat > 0) {
        countedSkillIds.add(effectDef.id);
        const countMult = effectDef.skillTypes?.[SkillType.Minion]
          ? Math.max(
              1,
              Number(gem.unknown?.attrs?.['count'] ?? group.groupCount ?? 1),
              group.groupCount ?? 1,
            )
          : 1;
        const qualEfficiency =
          isArchmage && gem.quality > 0 ? Math.trunc(0.5 * gem.quality) : 0;
        const effInc = Math.max(
          -100,
          modDB.sum('INC', null, 'SpiritReservationEfficiency', 'ReservationEfficiency') +
            qualEfficiency,
        );
        const effMore = modDB.more(
          null,
          'SpiritReservationEfficiency',
          'ReservationEfficiency',
        );
        const reserved =
          Math.max(0, round(baseFlat / (1 + effInc / 100) / effMore)) * countMult;
        spiritReserved += reserved;
        reservedBreakdownRows.push({
          value: -reserved,
          modType: 'BASE',
          source: `Skill: ${effectDef.name}${countMult > 1 ? ` x${countMult}` : ''}`,
          name: 'Spirit Reserved',
          flags: 0,
          keywordFlags: 0,
        });
      }
    }
  }

  if (config['enableArchmage'] && !countedSkillIds.has('ArchmagePlayer')) {
    const effInc = Math.max(
      -100,
      modDB.sum('INC', null, 'SpiritReservationEfficiency', 'ReservationEfficiency'),
    );
    const effMore = modDB.more(
      null,
      'SpiritReservationEfficiency',
      'ReservationEfficiency',
    );
    const reserved = Math.max(0, round(100 / (1 + effInc / 100) / effMore));
    spiritReserved += reserved;
    reservedBreakdownRows.push({
      value: -reserved,
      modType: 'BASE',
      source: 'Config: Archmage',
      name: 'Spirit Reserved',
      flags: 0,
      keywordFlags: 0,
    });
  }

  return { spiritReserved, reservedBreakdownRows };
}

/**
 * Ported core CalcDefence pipeline for PoE 2:
 * - Resistances (caps, elemental combined, overcap)
 * - Armour / Evasion / Energy Shield / Ward with slot-scoped scaling & Eldritch Battery conversion
 * - Physical Damage Reduction (`ArmourRatio = 10`), Evade Chance (`monsterHitChance`), Block Chance
 * - Spirit budget & persistent reservation (Archmage)
 * - Accuracy, Max Hit Taken (Physical/Fire/Cold/Lightning/Chaos, incl. MoM & PoE 2 Chaos 2x ES), EHP
 *
 * // Ported from src/Modules/CalcDefence.lua#L860-L1750 @ bb52d6b
 */
export function calculateDefence(params: {
  modDB: ModDB;
  enemyDB: ModDB;
  playerOutput: Record<string, number>;
  equippedBySlot: Record<string, ParsedItem>;
  activeSkillGroups: SkillGroup[];
  skills: SkillsPack;
  itemsPack?: ItemsPack;
  enemyLevel: number;
  config: Record<string, number | boolean | string>;
}): DefenceResult {
  const {
    modDB,
    playerOutput,
    equippedBySlot,
    activeSkillGroups,
    skills,
    itemsPack,
    enemyLevel,
    config,
  } = params;

  const maxResistCap = itemsPack?.miscConstants.MaxResistCap ?? 90;
  const resistFloor = itemsPack?.miscConstants.ResistFloor ?? -200;
  const armourRatio = itemsPack?.miscConstants.ArmourRatio ?? 10;
  const blockChanceCap = itemsPack?.miscConstants.BlockChanceCap ?? 90;
  const evadeChanceCap = itemsPack?.miscConstants.EvadeChanceCap ?? 95;
  const dmgReductionCap = itemsPack?.miscConstants.DamageReductionCap ?? 90;
  const esRechargeBase = itemsPack?.miscConstants.EnergyShieldRechargeBase ?? 0.33;
  const esRechargeDelayBase = itemsPack?.miscConstants.EnergyShieldRechargeDelay ?? 4;

  // 1. Resistances (CalcDefence.lua#L928-L988)
  const fireToColdLightPct = modDB.sum('BASE', null, 'FireResistAppliesToColdAndLightning');
  const fireMaxAppliesToColdLight = modDB.flag(null, 'FireResistMaxAppliesToColdAndLightning');
  const sharedFireBase = modDB.sum('BASE', null, 'FireResist');
  const extraFireMax = fireMaxAppliesToColdLight ? modDB.sum('BASE', null, 'FireResistMax') - 75 : 0;

  const resists: Record<string, { val: number; max: number; overCap: number }> = {};
  for (const elem of RESIST_TYPES) {
    const isElem = IS_ELEMENTAL_RESIST[elem];
    const overrideTotal = modDB.override(null, `${elem}Resist`);
    let total: number;
    if (typeof overrideTotal === 'number') {
      total = overrideTotal;
    } else {
      const resNames = isElem ? [`${elem}Resist`, 'ElementalResist'] : [`${elem}Resist`];
      let base = modDB.sum('BASE', null, ...resNames);
      if ((elem === 'Cold' || elem === 'Lightning') && fireToColdLightPct > 0) {
        base += Math.trunc((sharedFireBase * fireToColdLightPct) / 100);
      }
      const mult = Math.max(calcMod(modDB, null, ...resNames), 0);
      total = base * mult;
    }
    total = Math.trunc(total);

    const maxNames = isElem
      ? [`${elem}ResistMax`, 'ElementalResistMax']
      : [`${elem}ResistMax`];
    const maxOverride = modDB.override(null, `${elem}ResistMax`);
    const maxVal = Math.trunc(
      typeof maxOverride === 'number'
        ? maxOverride
        : Math.min(
            maxResistCap,
            modDB.sum('BASE', null, ...maxNames) +
              ((elem === 'Cold' || elem === 'Lightning') ? extraFireMax : 0),
          ),
    );

    const final = Math.max(Math.min(total, maxVal), resistFloor);
    const overCap = Math.max(0, total - maxVal);
    resists[elem] = { val: final, max: maxVal, overCap };
    playerOutput[`${elem}Resist`] = final;
    playerOutput[`${elem}ResistMax`] = maxVal;
    playerOutput[`${elem}ResistOverCap`] = overCap;
  }

  // 2. Primary Defences (Armour, Evasion, Energy Shield, Ward), Iron Reflexes & Eldritch Battery conversion
  const esToManaPct = modDB.flag(null, 'EldritchBattery')
    ? 100
    : Math.min(100, Math.max(0, modDB.sum('BASE', null, 'EnergyShieldConvertToMana')));
  const evaToArmourPct = modDB.flag(null, 'IronReflexes')
    ? 100
    : Math.min(100, Math.max(0, modDB.sum('BASE', null, 'EvasionConvertToArmour')));

  let armour = 0;
  let evasion = 0;
  let energyShield = 0;
  let ward = 0;

  const esSlotRows: StatBreakdownRow[] = [];
  const armourSlotRows: StatBreakdownRow[] = [];
  const evasionSlotRows: StatBreakdownRow[] = [];
  let convertedEsToManaBase = 0;

  for (const slot of ARMOUR_SLOTS) {
    const item = equippedBySlot[slot];
    const ad = item?.armourData;
    if (!ad) continue;

    const slotCfg = { slotName: slot };
    const slotTagSource = `Item: ${slot} (${item.name})`;

    const slotArmourBase = ad.armour + ad.evasion * (evaToArmourPct / 100);
    if (slotArmourBase > 0) {
      const { inc, more } = calcMods(
        modDB,
        slotCfg,
        'Armour',
        'ArmourAndEvasion',
        'ArmourAndEnergyShield',
        'Defences',
      );
      armour += slotArmourBase * (1 + inc / 100) * more;
      armourSlotRows.push({
        value: round(slotArmourBase),
        modType: 'BASE',
        source: slotTagSource,
        name:
          evaToArmourPct > 0 && ad.evasion > 0
            ? 'Armour (Local + Converted Evasion)'
            : 'Armour (Local Slot Base)',
        flags: 0,
        keywordFlags: 0,
      });
    }

    const slotEvasionRemaining = ad.evasion * (1 - evaToArmourPct / 100);
    if (slotEvasionRemaining > 0) {
      const { inc, more } = calcMods(
        modDB,
        slotCfg,
        'Evasion',
        'ArmourAndEvasion',
        'EvasionAndEnergyShield',
        'Defences',
      );
      evasion += slotEvasionRemaining * (1 + inc / 100) * more;
      evasionSlotRows.push({
        value: round(slotEvasionRemaining),
        modType: 'BASE',
        source: slotTagSource,
        name: 'Evasion (Local Slot Base)',
        flags: 0,
        keywordFlags: 0,
      });
    }

    if (ad.energyShield > 0) {
      if (esToManaPct > 0) {
        convertedEsToManaBase += ad.energyShield * (esToManaPct / 100);
      }
      const remainingFraction = 1 - esToManaPct / 100;
      if (remainingFraction > 0) {
        const { inc, more } = calcMods(
          modDB,
          slotCfg,
          'EnergyShield',
          'ArmourAndEnergyShield',
          'EvasionAndEnergyShield',
          'Defences',
        );
        energyShield += ad.energyShield * remainingFraction * (1 + inc / 100) * more;
      }
      esSlotRows.push({
        value: ad.energyShield,
        modType: 'BASE',
        source: slotTagSource,
        name: 'Energy Shield (Local Slot Base)',
        flags: 0,
        keywordFlags: 0,
      });
    }

    if (ad.ward > 0) {
      const { inc, more } = calcMods(modDB, slotCfg, 'Ward', 'Defences');
      ward += ad.ward * (1 + inc / 100) * more;
    }
  }

  // Global Armour, Evasion, EnergyShield, Ward
  {
    const globalArmourOwn = modDB.sum('BASE', null, 'Armour');
    const globalArmourAndEva = modDB.sum('BASE', null, 'ArmourAndEvasion');
    const globalEvaOwn = modDB.sum('BASE', null, 'Evasion');

    const effGlobalArmourBase =
      globalArmourOwn + globalArmourAndEva + globalEvaOwn * (evaToArmourPct / 100);
    if (effGlobalArmourBase > 0) {
      armour +=
        effGlobalArmourBase *
        calcMod(modDB, null, 'Armour', 'ArmourAndEvasion', 'Defences');
    }

    const effGlobalEvaBase =
      (globalEvaOwn + globalArmourAndEva) * (1 - evaToArmourPct / 100);
    if (effGlobalEvaBase > 0) {
      evasion +=
        effGlobalEvaBase *
        calcMod(modDB, null, 'Evasion', 'ArmourAndEvasion', 'Defences');
    }

    const globalEsBase = modDB.sum('BASE', null, 'EnergyShield');
    if (globalEsBase > 0) {
      if (esToManaPct > 0) {
        convertedEsToManaBase += globalEsBase * (esToManaPct / 100);
      }
      const remainingFraction = 1 - esToManaPct / 100;
      if (remainingFraction > 0) {
        energyShield += globalEsBase * remainingFraction * calcMod(modDB, null, 'EnergyShield', 'Defences');
      }
    }

    const globalWardBase = modDB.sum('BASE', null, 'Ward');
    if (globalWardBase > 0) {
      ward += globalWardBase * calcMod(modDB, null, 'Ward', 'Defences');
    }
  }

  if (convertedEsToManaBase > 0) {
    modDB.newMod('ExtraMana', 'BASE', round(convertedEsToManaBase), 'Eldritch Battery');
  }

  // Recompute Life / Mana pools cleanly (accounting for Life/Mana conversion, CI, and EB)
  // In PoE 2, Chaos Inoculation sets Life = 1 and Chaos damage taken = 0 while leaving displayed ChaosResist unchanged.
  const chaosInoculation = modDB.flag(null, 'ChaosInoculation');

  const bodyEsForCrimson = equippedBySlot['Body Armour']?.armourData?.energyShield ?? 0;
  const crimsonLifePct = modDB.sum('BASE', null, 'BodyArmourESAsLife');
  const crimsonLifeBaseBonus =
    !chaosInoculation && crimsonLifePct > 0 && bodyEsForCrimson > 0
      ? round((bodyEsForCrimson * crimsonLifePct) / 100)
      : 0;
  const lifeBase = chaosInoculation ? 0 : modDB.sum('BASE', null, 'Life') + crimsonLifeBaseBonus;
  const { val: lifeValRaw } = calcMods(modDB, null, 'Life');
  const lifeVal =
    lifeValRaw +
    (crimsonLifeBaseBonus > 0
      ? crimsonLifeBaseBonus * (1 + modDB.sum('INC', null, 'Life') / 100) * modDB.more(null, 'Life')
      : 0);
  const lifeOverride = modDB.override(null, 'Life');
  const life = chaosInoculation
    ? 1
    : typeof lifeOverride === 'number'
      ? lifeOverride
      : Math.max(round(lifeVal + modDB.sum('BASE', null, 'LifeTotal')), 1);
  const lifeReservedPct = Math.min(99, Math.max(0, modDB.sum('BASE', null, 'LifeReservedPercent')));
  playerOutput['LifeReservedPercent'] = lifeReservedPct;
  playerOutput['LifeUnreserved'] = Math.max(1, round(life * (1 - lifeReservedPct / 100)));

  const manaBase = modDB.sum('BASE', null, 'Mana') + modDB.sum('BASE', null, 'ExtraMana');
  const manaInc = modDB.sum('INC', null, 'Mana');
  const manaMore = modDB.more(null, 'Mana');
  const manaOverride = modDB.override(null, 'Mana');
  const mana =
    typeof manaOverride === 'number'
      ? manaOverride
      : Math.max(round(manaBase * (1 + manaInc / 100) * manaMore + modDB.sum('BASE', null, 'ManaTotal')), 0);

  const lifeGainAsExtraES = modDB.sum('BASE', null, 'LifeGainAsExtraES');
  const manaGainAsExtraES = modDB.sum('BASE', null, 'ManaGainAsExtraES');
  const extraEsBase =
    (lifeGainAsExtraES > 0 ? round((lifeBase * lifeGainAsExtraES) / 100) : 0) +
    (manaGainAsExtraES > 0 ? round((manaBase * manaGainAsExtraES) / 100) : 0);
  const extraEsTotal =
    (lifeGainAsExtraES > 0 ? round((modDB.sum('BASE', null, 'LifeTotal') * lifeGainAsExtraES) / 100) : 0) +
    (manaGainAsExtraES > 0 ? round((modDB.sum('BASE', null, 'ManaTotal') * manaGainAsExtraES) / 100) : 0);
  if ((extraEsBase > 0 || extraEsTotal > 0) && esToManaPct < 100) {
    energyShield +=
      extraEsBase * (1 - esToManaPct / 100) * calcMod(modDB, null, 'EnergyShield', 'Defences') +
      extraEsTotal * (1 - esToManaPct / 100);
  }

  const esOverride = modDB.override(null, 'EnergyShield');
  energyShield = modDB.flag(null, 'CannotHaveES') || modDB.flag(null, 'EldritchBattery')
    ? 0
    : typeof esOverride === 'number'
      ? esOverride
      : Math.max(round(energyShield), 0);

  armour = Math.max(round(armour), 0);
  evasion = Math.max(round(evasion), 0);
  ward = Math.max(round(ward), 0);

  playerOutput['Life'] = life;
  playerOutput['Mana'] = mana;
  playerOutput['EnergyShield'] = energyShield;
  playerOutput['Armour'] = armour;
  playerOutput['Evasion'] = evasion;
  playerOutput['Ward'] = ward;
  modDB.multipliers['Life'] = life;
  modDB.multipliers['Mana'] = mana;
  modDB.multipliers['EnergyShield'] = energyShield;

  // ES Recharge Rate & Delay
  const rechargeRateMod = calcMod(modDB, null, 'EnergyShieldRecharge', 'EnergyShieldRecoveryRate');
  const rechargeFasterMod = Math.max(0.1, calcMod(modDB, null, 'EnergyShieldRechargeFaster'));
  const effectiveEsDelayBase = Math.max(
    0.1,
    esRechargeDelayBase + modDB.sum('BASE', null, 'EnergyShieldRechargeDelayBase'),
  );
  const energyShieldRechargeRate = modDB.flag(null, 'NoEnergyShieldRecharge')
    ? 0
    : round(energyShield * esRechargeBase * rechargeRateMod, 1);
  const energyShieldRechargeDelay = round(effectiveEsDelayBase / rechargeFasterMod, 2);

  // 3. Spirit Budget & Reservations
  const spiritOverride = modDB.override(null, 'Spirit');
  let spirit = 0;
  if (typeof spiritOverride === 'number') {
    spirit = Math.max(0, round(spiritOverride));
  } else {
    let spiritBase = modDB.sum('BASE', null, 'Spirit');
    if (modDB.flag(null, 'NoSpiritFromEquipment')) {
      let equipSpirit = 0;
      for (const entry of modDB.tabulate('BASE', null, 'Spirit')) {
        if (entry.mod.source?.startsWith('Item:') && typeof entry.value === 'number') {
          equipSpirit += entry.value;
        }
      }
      spiritBase = Math.max(0, spiritBase - equipSpirit);
    }
    const bodyAd = equippedBySlot['Body Armour']?.armourData;
    const esPerSpirit = modDB.sum('BASE', null, 'BodyArmourESPerSpirit');
    const evaPerSpirit = modDB.sum('BASE', null, 'BodyArmourEvasionPerSpirit');
    if (bodyAd && esPerSpirit > 0) {
      spiritBase += Math.floor(bodyAd.energyShield / esPerSpirit);
    }
    if (bodyAd && evaPerSpirit > 0) {
      spiritBase += Math.floor(bodyAd.evasion / evaPerSpirit);
    }
    spirit = Math.max(0, round(spiritBase * calcMod(modDB, null, 'Spirit')));
  }
  playerOutput['Spirit'] = spirit;
  const { spiritReserved, reservedBreakdownRows } = getSpiritReservationFromSkillGroups(
    modDB,
    activeSkillGroups,
    skills,
    config,
  );
  const spiritUnreserved = spirit - spiritReserved;
  playerOutput['SpiritReserved'] = spiritReserved;
  playerOutput['SpiritUnreserved'] = spiritUnreserved;

  // 4. Enemy Accuracy, Physical Damage Reduction, Evade Chance, Block Chance, Accuracy
  const clampedEnemyLevel = Math.max(1, Math.min(100, Math.round(enemyLevel)));
  const enemyAccuracy =
    itemsPack?.monsterAccuracyTable[clampedEnemyLevel - 1] ?? 140;
  const pinnacleEvasionMean =
    itemsPack?.miscConstants.PinnacleEvasionMean ?? 124.9090909090909;
  const baseMonsterEvasion =
    itemsPack?.monsterEvasionTable[clampedEnemyLevel - 1] ?? 160;
  const enemyEvasion =
    typeof config['enemyEvasion'] === 'number'
      ? config['enemyEvasion']
      : Math.round(baseMonsterEvasion * (pinnacleEvasionMean / 100));
  const defaultMonsterDmg = Math.round(
    (itemsPack?.monsterDamageTable[clampedEnemyLevel - 1] ?? 100) * 1.5 * (8 / 4.4),
  );
  const enemyPhysHitDamage =
    typeof config['enemyPhysicalHitDamage'] === 'number' && config['enemyPhysicalHitDamage'] > 0
      ? config['enemyPhysicalHitDamage']
      : defaultMonsterDmg;

  let evadeChance = 0;
  if (!modDB.flag(null, 'CannotEvade')) {
    const evadeBase = modDB.sum('BASE', null, 'EvadeChance');
    const evadeMod = calcMod(modDB, null, 'EvadeChance');
    const rawEvade = (100 - calcMonsterHitChance(evasion, enemyAccuracy) + evadeBase) * evadeMod;
    const evadeCapOverride = modDB.override(null, 'EvadeChanceMax');
    const maxEvade =
      typeof evadeCapOverride === 'number'
        ? Math.min(evadeChanceCap, evadeCapOverride)
        : (modDB.max(null, 'EvadeChanceMax') ?? evadeChanceCap);
    evadeChance = Math.max(0, Math.min(maxEvade, round(rawEvade)));
  }

  // 5% monster crit chance weighted by hit chance (1 - evadeChance / 100) with +30% crit bonus
  const critExtraDamageReduction = Math.min(
    100,
    Math.max(0, modDB.sum('BASE', null, 'CritExtraDamageReduction')),
  );
  const monsterCritMult =
    1 + 0.05 * (1 - evadeChance / 100) * 0.30 * (1 - critExtraDamageReduction / 100);
  const enemyPhysHitAfterCrit = enemyPhysHitDamage * monsterCritMult;
  const armourForPdr =
    (armour +
      (modDB.flag(null, 'ArmourAndEvasionForPDR') ? evasion : 0) +
      (energyShield * modDB.sum('BASE', null, 'ESAddedToArmour')) / 100) *
    modDB.more(null, 'ArmourDefendMult');
  const armourPdr = calcArmourReduction(armourForPdr, enemyPhysHitAfterCrit, armourRatio);
  const extraPdr = modDB.sum('BASE', null, 'PhysicalDamageReduction');
  const pdrCapOverride = modDB.override(null, 'PhysicalDamageReductionMax');
  const effectivePdrCap =
    typeof pdrCapOverride === 'number'
      ? Math.min(dmgReductionCap, pdrCapOverride)
      : dmgReductionCap;
  const physicalDamageReduction = Math.min(
    effectivePdrCap,
    Math.max(0, armourPdr + extraPdr),
  );

  const shieldBlockOverride = modDB.override(null, 'ShieldBlockChanceOverride');
  const shieldBaseBlock =
    equippedBySlot['Weapon 2']?.type === 'Shield' && typeof shieldBlockOverride === 'number'
      ? shieldBlockOverride
      : (equippedBySlot['Weapon 2']?.armourData?.blockChance ?? 0);
  const blockMaxOverride = modDB.override(null, 'BlockChanceMax');
  const blockMax =
    typeof blockMaxOverride === 'number'
      ? Math.min(blockChanceCap, blockMaxOverride)
      : Math.min(
          blockChanceCap,
          modDB.sum('BASE', null, 'BaseBlockChanceMax') + modDB.sum('BASE', null, 'BlockChanceMax') ||
            75,
        );
  const blockTotal = round(
    (shieldBaseBlock + modDB.sum('BASE', null, 'BlockChance')) *
      calcMod(modDB, null, 'BlockChance'),
  );
  const blockChance = modDB.flag(null, 'CannotBlockAttacks')
    ? 0
    : Math.max(0, Math.min(blockMax, blockTotal));
  const spellBlockChance = modDB.flag(null, 'CannotBlockSpells')
    ? 0
    : modDB.flag(null, 'SpellBlockChanceIsBlockChance')
      ? blockChance
      : Math.max(
          0,
          Math.min(
            blockMax,
            round(modDB.sum('BASE', null, 'SpellBlockChance') * calcMod(modDB, null, 'BlockChance')),
          ),
        );

  const accuracy = Math.max(0, round(calcVal(modDB, 'Accuracy', { slotName: 'Weapon 1' })));
  playerOutput['Accuracy'] = accuracy;

  // 4b. Deflection (CalcDefence.lua#L1565-L1578)
  const deflectionCap = itemsPack?.miscConstants.DeflectionChanceCap ?? 95;
  const baseDeflectionEffect = itemsPack?.miscConstants.DeflectEffect ?? 40;
  const evaAsDeflection =
    modDB.sum('BASE', null, 'EvasionGainAsDeflection', 'DeflectionRatingFromEvasion');
  const armourAsDeflection = modDB.sum('BASE', null, 'ArmourGainAsDeflection');
  const deflectionFlat = modDB.sum('BASE', null, 'DeflectionRating');
  const deflectionMod = calcMod(modDB, null, 'DeflectionRating');
  const deflectionRating = Math.max(
    0,
    deflectionFlat +
      ((evasion * evaAsDeflection) / 100 + (armour * armourAsDeflection) / 100) * deflectionMod,
  );
  let deflectChance = calcDeflectChance(deflectionRating, enemyAccuracy, deflectionCap);
  if (modDB.flag(null, 'DeflectIsLucky') && deflectChance > 0) {
    const notDeflect = 1 - deflectChance / 100;
    deflectChance = round((1 - notDeflect * notDeflect) * 100, 2);
  }
  const deflectEffect = Math.min(
    100,
    Math.max(0, baseDeflectionEffect + modDB.sum('BASE', null, 'DeflectEffect')),
  );
  playerOutput['DeflectionRating'] = deflectionRating;
  playerOutput['DeflectChance'] = deflectChance;
  playerOutput['DeflectEffect'] = deflectEffect;

  // 4c. Recovery Rates, Leech Caps, Regeneration, Recoup, Movement Speed & Thresholds
  const lifeRecoveryRateMod = modDB.flag(null, 'CannotRecoverLifeOutsideLeech')
    ? 1
    : calcMod(modDB, null, 'LifeRecoveryRate');
  const manaRecoveryRateMod = calcMod(modDB, null, 'ManaRecoveryRate');
  const energyShieldRecoveryRateMod = calcMod(modDB, null, 'EnergyShieldRecoveryRate');

  const maxLifeLeechRate = round((life * calcVal(modDB, 'MaxLifeLeechRate')) / 100, 1);
  const maxManaLeechRate = round((mana * calcVal(modDB, 'MaxManaLeechRate')) / 100, 1);
  const maxEnergyShieldLeechRate = round(
    (energyShield * calcVal(modDB, 'MaxEnergyShieldLeechRate')) / 100,
    1,
  );

  // Regeneration (CalcDefence.lua#L1711-L1790, Mana -> Life -> EnergyShield order for Zealot's Oath)
  const recoveryModByRes = {
    Mana: manaRecoveryRateMod,
    Life: lifeRecoveryRateMod,
    EnergyShield: energyShieldRecoveryRateMod,
  } as const;
  const poolByRes = {
    Mana: mana,
    Life: life,
    EnergyShield: energyShield,
  } as const;
  const regenResult: Record<'Mana' | 'Life' | 'EnergyShield', number> = {
    Mana: 0,
    Life: 0,
    EnergyShield: 0,
  };
  let overflowEsFromZealotsOath = 0;

  for (const res of ['Mana', 'Life', 'EnergyShield'] as const) {
    const pool = poolByRes[res];
    const recMod = recoveryModByRes[res];
    const noRegen =
      modDB.flag(null, `No${res}Regen`) ||
      modDB.flag(null, `CannotGain${res}`) ||
      (res === 'Life' && modDB.flag(null, 'CannotRecoverLifeOutsideLeech'));
    let rawRegen = 0;
    if (!noRegen) {
      const baseRegen =
        modDB.sum('BASE', null, `${res}Regen`) +
        (pool * modDB.sum('BASE', null, `${res}RegenPercent`)) / 100 +
        (res === 'Mana' ? (life * modDB.sum('BASE', null, 'ManaRegenFromLifePercent')) / 100 : 0);
      const inc = modDB.sum('INC', null, `${res}Regen`, `${res}RecoveryRate`);
      const more = modDB.more(null, `${res}Regen`, `${res}RecoveryRate`);
      rawRegen = round(baseRegen * (1 + inc / 100) * more, 1);
    }
    const baseDegen =
      modDB.sum('BASE', null, `${res}Degen`) +
      (pool * modDB.sum('BASE', null, `${res}DegenPercent`)) / 100;
    const degenRate = baseDegen > 0 ? round(baseDegen * calcMod(modDB, null, `${res}Degen`), 1) : 0;
    const recoveryRate = round(modDB.sum('BASE', null, `${res}Recovery`) * recMod, 1);
    const overflowRecovery =
      round(modDB.sum('BASE', null, `Overflow${res}Recovery`), 1) +
      (res === 'EnergyShield' ? overflowEsFromZealotsOath : 0);
    let netRegen = round(
      (modDB.flag(null, `UnaffectedBy${res}Regen`) ? 0 : rawRegen) -
        degenRate +
        recoveryRate +
        overflowRecovery,
      1,
    );
    if (res === 'Life' && modDB.flag(null, 'ZealotsOath') && netRegen > 0) {
      overflowEsFromZealotsOath += round(netRegen - recoveryRate, 1);
      netRegen = 0;
    }
    regenResult[res] = netRegen;
    playerOutput[`${res}Regen`] = netRegen;
  }

  // Recoup (CalcDefence.lua#L1852-L1876)
  const lifeRecoup = round(modDB.sum('BASE', null, 'LifeRecoup') * lifeRecoveryRateMod, 1);
  const manaRecoup = round(modDB.sum('BASE', null, 'ManaRecoup') * manaRecoveryRateMod, 1);
  const esRecoupBase =
    modDB.sum('BASE', null, 'EnergyShieldRecoup') +
    (modDB.flag(null, 'AddLifeRecoupToEnergyShieldRecoup')
      ? modDB.sum('BASE', null, 'LifeRecoup')
      : 0);
  const energyShieldRecoup = round(esRecoupBase * energyShieldRecoveryRateMod, 1);

  // Movement Speed (CalcDefence.lua#L1925-L1938)
  const actionSpeedMod = Math.max(0, calcMod(modDB, null, 'ActionSpeed'));
  const moveOverride = modDB.override(null, 'MovementSpeed');
  let movementSpeedMod =
    typeof moveOverride === 'number'
      ? moveOverride
      : round((1 + modDB.sum('BASE', null, 'MovementSpeed')) * calcMod(modDB, null, 'MovementSpeed'), 3);
  if (modDB.flag(null, 'MovementSpeedCannotBeBelowBase')) {
    movementSpeedMod = Math.max(movementSpeedMod, 1);
  }
  const effectiveMovementSpeedMod = round(movementSpeedMod * actionSpeedMod, 3);
  const movementSpeed = round((effectiveMovementSpeedMod - 1) * 100, 1);
  playerOutput['MovementSpeed'] = movementSpeed;

  // Stun Threshold & Elemental Ailment Threshold (CalcDefence.lua#L1999, #L2744-L2775)
  let stunThresholdBase = 0;
  if (modDB.flag(null, 'StunThresholdBasedOnEnergyShieldInsteadOfLife')) {
    const pct = modDB.sum('BASE', null, 'StunThresholdEnergyShieldPercent') || 100;
    stunThresholdBase = (energyShield * pct) / 100;
  } else if (modDB.flag(null, 'StunThresholdBasedOnManaInsteadOfLife')) {
    const pct = modDB.sum('BASE', null, 'StunThresholdManaPercent') || 100;
    stunThresholdBase = (mana * pct) / 100;
  } else if (chaosInoculation) {
    stunThresholdBase = modDB.sum('BASE', null, 'Life');
  } else {
    stunThresholdBase = life;
  }
  const esToStunPct = modDB.sum('BASE', null, 'ESToStunThresholdPercent', 'StunThresholdFromES');
  if (esToStunPct > 0) {
    stunThresholdBase += (energyShield * esToStunPct) / 100;
  }
  const stunThreshold = Math.max(
    0,
    round(
      (stunThresholdBase + modDB.sum('BASE', null, 'StunThreshold')) *
        (1 + modDB.sum('INC', null, 'StunThreshold') / 100) *
        modDB.more(null, 'StunThreshold'),
    ),
  );
  playerOutput['StunThreshold'] = stunThreshold;

  const uncappedChaosInc = modDB.flag(null, 'AilmentThresholdIncreasedByUncappedChaosRes')
    ? resists['Chaos']!.val + resists['Chaos']!.overCap
    : 0;
  const esToAilmentPct = modDB.sum('BASE', null, 'AilmentThresholdFromES');
  const evaToAilmentPct = modDB.sum('BASE', null, 'AilmentThresholdFromEvasion');
  const ailmentBase =
    modDB.sum('BASE', null, 'AilmentThreshold', 'ElementalAilmentThreshold') +
    (energyShield * esToAilmentPct) / 100 +
    (evasion * evaToAilmentPct) / 100;
  const ailmentInc =
    modDB.sum('INC', null, 'AilmentThreshold', 'ElementalAilmentThreshold') + uncappedChaosInc;
  const ailmentMore = modDB.more(null, 'AilmentThreshold', 'ElementalAilmentThreshold');
  const ailmentThreshold = Math.max(0, round(ailmentBase * (1 + ailmentInc / 100) * ailmentMore));
  playerOutput['AilmentThreshold'] = ailmentThreshold;

  // 5. Max Hit Taken & Effective Health Pool (CalcDefence.lua#L588-L699)
  const preventedLifeLoss = Math.min(
    99,
    Math.max(0, modDB.sum('BASE', null, 'LifeLossPrevented')),
  );
  const lifeHitPool =
    preventedLifeLoss > 0 ? life / (1 - preventedLifeLoss / 100) : life;
  const momPct = Math.min(
    100,
    Math.max(0, modDB.sum('BASE', null, 'DamageTakenFromManaBeforeLife', 'MindOverMatter')),
  );
  const momFraction = momPct / 100;
  const momManaPool =
    momFraction > 0 && momFraction < 1
      ? Math.min(lifeHitPool / (1 - momFraction) - lifeHitPool, mana)
      : momFraction >= 1
        ? mana
        : 0;

  const computeDamageTakenMult = (
    dmgType: 'Physical' | 'Fire' | 'Cold' | 'Lightning' | 'Chaos',
  ): number => {
    if (dmgType === 'Chaos' && chaosInoculation) {
      return 0;
    }

    let mult = 1;
    const isElem = dmgType !== 'Physical' && dmgType !== 'Chaos';
    if (dmgType === 'Physical') {
      mult = 1 - physicalDamageReduction / 100;
    } else {
      const resVal = resists[dmgType]?.val ?? 0;
      // PoE 2 default monster elemental penetration (3%) cannot penetrate below 0% resistance
      const monsterElemPen = 3;
      const effRes = isElem && resVal > 0 ? Math.max(0, resVal - monsterElemPen) : resVal;
      mult = 1 - effRes / 100;
      const armourAppliesPct = modDB.sum('BASE', null, `ArmourAppliesTo${dmgType}DamageTaken`);
      if (armourAppliesPct > 0 && armour > 0) {
        const effectiveArmour = armour * (armourAppliesPct / 100);
        const elemPdr = calcArmourReduction(effectiveArmour, enemyPhysHitAfterCrit, armourRatio);
        mult *= 1 - elemPdr / 100;
      }
      if (isElem) {
        const evaAppliesPct = modDB.sum('BASE', null, 'EvasionAppliesToElementalDamageTaken');
        if (evaAppliesPct > 0 && evasion > 0) {
          const effectiveEva = evasion * (evaAppliesPct / 100);
          const evaPdr = calcArmourReduction(effectiveEva, enemyPhysHitAfterCrit, armourRatio);
          mult *= 1 - evaPdr / 100;
        }
      }
    }

    const damageTakenNames = isElem
      ? ['DamageTaken', 'ElementalDamageTaken', `${dmgType}DamageTaken`]
      : ['DamageTaken', `${dmgType}DamageTaken`];
    const damageTakenMore =
      modDB.more(null, 'DamageTakenWhenHit') * modDB.more(null, ...damageTakenNames);
    return mult * damageTakenMore;
  };

  type DmgType = 'Physical' | 'Fire' | 'Cold' | 'Lightning' | 'Chaos';
  const EHP_DMG_TYPES: readonly DmgType[] = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'];
  const damageShiftTable: Record<DmgType, Record<DmgType, number>> = {
    Physical: { Physical: 100, Fire: 0, Cold: 0, Lightning: 0, Chaos: 0 },
    Fire: { Physical: 0, Fire: 100, Cold: 0, Lightning: 0, Chaos: 0 },
    Cold: { Physical: 0, Fire: 0, Cold: 100, Lightning: 0, Chaos: 0 },
    Lightning: { Physical: 0, Fire: 0, Cold: 0, Lightning: 100, Chaos: 0 },
    Chaos: { Physical: 0, Fire: 0, Cold: 0, Lightning: 0, Chaos: 100 },
  };
  for (const srcType of EHP_DMG_TYPES) {
    const isElem = srcType === 'Fire' || srcType === 'Cold' || srcType === 'Lightning';
    let destTotal = 0;
    for (const dstType of EHP_DMG_TYPES) {
      if (dstType === srcType) continue;
      const modNames = [
        `${srcType}DamageTakenAs${dstType}`,
        `${srcType}DamageFromHitsTakenAs${dstType}`,
      ];
      if (isElem) {
        modNames.push(
          `ElementalDamageTakenAs${dstType}`,
          `ElementalDamageFromHitsTakenAs${dstType}`,
        );
      }
      const pct = Math.max(0, modDB.sum('BASE', null, ...modNames));
      damageShiftTable[srcType][dstType] = pct;
      destTotal += pct;
    }
    if (destTotal > 100) {
      const scale = 100 / destTotal;
      for (const dstType of EHP_DMG_TYPES) {
        if (dstType !== srcType) {
          damageShiftTable[srcType][dstType] *= scale;
        }
      }
      damageShiftTable[srcType][srcType] = 0;
    } else {
      damageShiftTable[srcType][srcType] = Math.max(100 - destTotal, 0);
    }
  }

  const takenMultByType: Record<DmgType, number> = {
    Physical: computeDamageTakenMult('Physical'),
    Fire: computeDamageTakenMult('Fire'),
    Cold: computeDamageTakenMult('Cold'),
    Lightning: computeDamageTakenMult('Lightning'),
    Chaos: computeDamageTakenMult('Chaos'),
  };

  const computeMaxHit = (srcType: DmgType): number => {
    let effMult = 0;
    for (const dstType of EHP_DMG_TYPES) {
      const share = damageShiftTable[srcType][dstType] / 100;
      if (share > 0) {
        effMult += share * takenMultByType[dstType];
      }
    }
    if (effMult <= 0) return 999999;

    // In PoE 2, Chaos damage deals 2x damage to Energy Shield unless ChaosNotDoubleESDamage
    const hasChaosPortion =
      damageShiftTable[srcType].Chaos > 0 && takenMultByType.Chaos > 0;
    const esMult =
      hasChaosPortion && !modDB.flag(null, 'ChaosNotDoubleESDamage') && !chaosInoculation
        ? 2
        : 1;
    const effectiveEs = energyShield / esMult;
    const rawPool = lifeHitPool + effectiveEs + momManaPool;
    return Math.max(0, round(rawPool / effMult));
  };

  const maxHitTaken = {
    physical: computeMaxHit('Physical'),
    fire: computeMaxHit('Fire'),
    cold: computeMaxHit('Cold'),
    lightning: computeMaxHit('Lightning'),
    chaos: computeMaxHit('Chaos'),
  };

  const projectileBlockChance = blockChance;
  const spellProjectileBlockChance = Math.max(spellBlockChance, projectileBlockChance, 0);
  const effectiveAverageBlockChance =
    (blockChance + projectileBlockChance + spellBlockChance + spellProjectileBlockChance) / 4;
  const blockedHitDamageTakenPct =
    modDB.override(null, 'BlockedHitDamageTakenPct') ?? modDB.sum('BASE', null, 'BlockEffect');
  const blockEffectPct = Math.max(0, 100 - blockedHitDamageTakenPct);
  const blockMitigationMult = 1 - (effectiveAverageBlockChance / 100) * (blockEffectPct / 100);

  const effectiveDeflectMulti =
    deflectChance > 0
      ? deflectChance < 100
        ? 1 - (deflectChance * deflectEffect) / 10000
        : 1 - deflectEffect / 100
      : 1;

  // PoB 2 default enemy hit & numberOfHitsToDie EHP (CalcDefence.lua#L588-L635, #L2054-L2215)
  const rawEnemyIn: Record<DmgType, number> = {
    Physical: enemyPhysHitDamage,
    Fire: defaultMonsterDmg,
    Cold: defaultMonsterDmg,
    Lightning: defaultMonsterDmg,
    Chaos: Math.round(defaultMonsterDmg / 2.5),
  };
  const totalEnemyDamageIn =
    rawEnemyIn.Physical +
    rawEnemyIn.Fire +
    rawEnemyIn.Cold +
    rawEnemyIn.Lightning +
    rawEnemyIn.Chaos;
  const shiftedEnemyIn: Record<DmgType, number> = {
    Physical: 0,
    Fire: 0,
    Cold: 0,
    Lightning: 0,
    Chaos: 0,
  };
  for (const srcType of EHP_DMG_TYPES) {
    for (const dstType of EHP_DMG_TYPES) {
      shiftedEnemyIn[dstType] +=
        rawEnemyIn[srcType] * (damageShiftTable[srcType][dstType] / 100);
    }
  }
  const baseDamageIn: Record<DmgType, number> = {
    Physical: shiftedEnemyIn.Physical * takenMultByType.Physical * monsterCritMult * blockMitigationMult * effectiveDeflectMulti,
    Fire: shiftedEnemyIn.Fire * takenMultByType.Fire * monsterCritMult * blockMitigationMult * effectiveDeflectMulti,
    Cold: shiftedEnemyIn.Cold * takenMultByType.Cold * monsterCritMult * blockMitigationMult * effectiveDeflectMulti,
    Lightning: shiftedEnemyIn.Lightning * takenMultByType.Lightning * monsterCritMult * blockMitigationMult * effectiveDeflectMulti,
    Chaos: shiftedEnemyIn.Chaos * takenMultByType.Chaos * monsterCritMult * blockMitigationMult * effectiveDeflectMulti,
  };
  const baseDamageTotal = EHP_DMG_TYPES.reduce((s, t) => s + baseDamageIn[t], 0);
  const reverseDmgTypes: readonly DmgType[] = ['Chaos', 'Fire', 'Cold', 'Lightning', 'Physical'];
  const chaosNotDoubleEs = modDB.flag(null, 'ChaosNotDoubleESDamage');
  const eternalLife = modDB.flag(null, 'EternalLife');
  const ehpSpeedUp = preventedLifeLoss > 0 || momFraction > 0 ? 4 : 8;

  const reducePools = (
    pool: { life: number; es: number; mana: number },
    dmg: Record<DmgType, number>,
  ): number => {
    let overkill = 0;
    for (const dmgType of reverseDmgTypes) {
      let rem = dmg[dmgType];
      if (rem <= 0) continue;
      const esMult = dmgType === 'Chaos' && !chaosNotDoubleEs && !chaosInoculation ? 2 : 1;
      if (eternalLife && pool.es > 0) {
        const absorb = Math.min(rem, pool.es / esMult);
        pool.es -= absorb * esMult;
        rem -= absorb;
      } else if (pool.es > 0) {
        const absorb = Math.min(rem, pool.es / esMult);
        pool.es -= absorb * esMult;
        rem -= absorb;
      }
      if (momFraction > 0 && pool.mana > 0 && rem > 0) {
        const lifePool = preventedLifeLoss > 0 ? pool.life / (1 - preventedLifeLoss / 100) : pool.life;
        const momCap = momFraction < 1 ? Math.min(lifePool / (1 - momFraction) - lifePool, pool.mana) : pool.mana;
        const absorb = Math.min(rem * momFraction, momCap);
        pool.mana -= absorb;
        rem -= absorb;
      }
      if (rem > 0) {
        if (preventedLifeLoss > 0) {
          const canTake = pool.life / (1 - preventedLifeLoss / 100);
          if (canTake < rem) {
            overkill += rem - canTake;
            pool.life = 0;
          } else {
            pool.life -= rem * (1 - preventedLifeLoss / 100);
          }
        } else if (pool.life < rem) {
          overkill += rem - pool.life;
          pool.life = 0;
        } else {
          pool.life -= rem;
        }
      }
    }
    return overkill;
  };

  let iterations = 0;
  const maxEhpIterations = 250;
  const numberOfHitsToDie = (dmgIn: Record<DmgType, number>, cycles = 1): number => {
    const dmgSum = EHP_DMG_TYPES.reduce((s, t) => s + dmgIn[t], 0);
    if (dmgSum <= 0) return Infinity;
    const pool = { life, es: energyShield, mana };
    let numHits = 0;
    let iterationMult = 1;
    let cyclesRan = false;
    let lastOverkill = 0;
    while (pool.life > 0 && iterations < maxEhpIterations) {
      iterations += 1;
      const hitDmg: Record<DmgType, number> = {
        Physical: dmgIn.Physical * iterationMult,
        Fire: dmgIn.Fire * iterationMult,
        Cold: dmgIn.Cold * iterationMult,
        Lightning: dmgIn.Lightning * iterationMult,
        Chaos: dmgIn.Chaos * iterationMult,
      };
      lastOverkill = reducePools(pool, hitDmg);
      if (pool.life > 0 && dmgSum >= 1e9) return Infinity;
      iterationMult = 1;
      if (!cyclesRan && pool.life > 0 && iterations < maxEhpIterations) {
        const scaledDmg: Record<DmgType, number> = {
          Physical: dmgIn.Physical * ehpSpeedUp,
          Fire: dmgIn.Fire * ehpSpeedUp,
          Cold: dmgIn.Cold * ehpSpeedUp,
          Lightning: dmgIn.Lightning * ehpSpeedUp,
          Chaos: dmgIn.Chaos * ehpSpeedUp,
        };
        const subHits = numberOfHitsToDie(scaledDmg, cycles * ehpSpeedUp);
        if (!Number.isFinite(subHits)) return Infinity;
        iterationMult = Math.max((subHits - 1) * ehpSpeedUp - 1, 1);
        cyclesRan = true;
      }
      numHits += iterationMult;
    }
    if (pool.life <= 0 && cycles === 1 && dmgSum > 0) {
      numHits -= lastOverkill / dmgSum;
    }
    return numHits;
  };

  const numMitigatedHits = baseDamageTotal > 0 ? numberOfHitsToDie(baseDamageIn) : Infinity;
  const totalNumberOfHits = Number.isFinite(numMitigatedHits)
    ? numMitigatedHits / Math.max(0.05, 1 - evadeChance / 100)
    : Infinity;
  const effectiveHealthPool =
    baseDamageTotal > 0 && Number.isFinite(totalNumberOfHits)
      ? round(totalNumberOfHits * totalEnemyDamageIn, 4)
      : 999999;

  // 6. Breakdowns
  const esBreakdown = buildStatBreakdown(modDB, 'Maximum Energy Shield', ['EnergyShield', 'Defences'], null, {
    finalOverride: energyShield,
    includeBaseMods: false,
  });
  for (const row of esSlotRows) {
    esBreakdown.rows.unshift(row);
  }
  esBreakdown.formulaLines.unshift(
    `Gear Base ES: ${esSlotRows.reduce((s, r) => s + r.value, 0)}`,
    `Final Energy Shield: ${energyShield} (Recharge ${energyShieldRechargeRate}/s after ${energyShieldRechargeDelay}s)`,
  );

  const armourBreakdown = buildStatBreakdown(modDB, 'Armour', ['Armour', 'Defences'], null, {
    finalOverride: armour,
    includeBaseMods: false,
  });
  for (const row of armourSlotRows) {
    armourBreakdown.rows.unshift(row);
  }
  armourBreakdown.formulaLines.unshift(
    `Estimated PDR vs Lv${clampedEnemyLevel} Hit (${round(enemyPhysHitDamage)} dmg): ${physicalDamageReduction}%`,
  );

  const evasionBreakdown = buildStatBreakdown(modDB, 'Evasion Rating', ['Evasion', 'Defences'], null, {
    finalOverride: evasion,
    includeBaseMods: false,
  });
  for (const row of evasionSlotRows) {
    evasionBreakdown.rows.unshift(row);
  }
  evasionBreakdown.formulaLines.unshift(
    `Estimated Evade vs Lv${clampedEnemyLevel} Acc (${enemyAccuracy}): ${evadeChance}%`,
  );

  const spiritBreakdown = buildStatBreakdown(modDB, 'Spirit', ['Spirit'], null, {
    finalOverride: spiritUnreserved,
  });
  spiritBreakdown.rows.push(...reservedBreakdownRows);
  spiritBreakdown.formulaLines = [
    `Maximum Spirit: ${spirit}`,
    `Reserved: ${spiritReserved}`,
    `Unreserved: ${spiritUnreserved}`,
  ];

  const makeResistBd = (elem: (typeof RESIST_TYPES)[number]): StatBreakdown => {
    const r = resists[elem]!;
    const bd = buildStatBreakdown(
      modDB,
      `${elem} Resistance`,
      IS_ELEMENTAL_RESIST[elem] ? [`${elem}Resist`, 'ElementalResist'] : [`${elem}Resist`],
      null,
      { finalOverride: r.val },
    );
    bd.formulaLines = [
      `Uncapped Total: ${r.val + r.overCap}%`,
      `Maximum Cap: ${r.max}%`,
      `Effective ${elem} Resist: ${r.val}% (${r.overCap}% over cap)`,
    ];
    return bd;
  };

  const hitThroughChance = Math.max(0.05, (1 - evadeChance / 100) * blockMitigationMult);
  const ehpBreakdown: StatBreakdown = {
    stat: 'EHP',
    label: 'Effective Hit Pool',
    finalValue: effectiveHealthPool,
    base: life + energyShield + round(momManaPool),
    inc: 0,
    more: round(1 / hitThroughChance, 3),
    formulaLines: [
      `Raw Pool: ${life} Life + ${energyShield} ES${momManaPool > 0 ? ` + ${round(momManaPool)} MoM Mana` : ''}`,
      `Max Hit (Phys/Fire/Cold/Light/Chaos): ${maxHitTaken.physical} / ${maxHitTaken.fire} / ${maxHitTaken.cold} / ${maxHitTaken.lightning} / ${maxHitTaken.chaos}`,
      `Avoidance Multiplier: x${round(1 / hitThroughChance, 2)} (Evade ${evadeChance}%, Block ${blockChance}%)`,
      `Estimated Effective Hit Pool: ${effectiveHealthPool}`,
    ],
    rows: [
      { value: life, modType: 'BASE', source: 'Pools', name: 'Maximum Life', flags: 0, keywordFlags: 0 },
      { value: energyShield, modType: 'BASE', source: 'Pools', name: 'Maximum Energy Shield', flags: 0, keywordFlags: 0 },
      { value: physicalDamageReduction, modType: 'BASE', source: 'Mitigation', name: 'Physical Damage Reduction %', flags: 0, keywordFlags: 0 },
      { value: evadeChance, modType: 'BASE', source: 'Avoidance', name: 'Evade Chance %', flags: 0, keywordFlags: 0 },
      { value: blockChance, modType: 'BASE', source: 'Avoidance', name: 'Block Chance %', flags: 0, keywordFlags: 0 },
    ],
  };

  const deflectBreakdown: StatBreakdown = {
    stat: 'DeflectChance',
    label: 'Deflect Chance',
    finalValue: deflectChance,
    base: deflectionRating,
    inc: modDB.sum('INC', null, 'DeflectionRating'),
    more: modDB.more(null, 'DeflectionRating'),
    formulaLines: [
      `Deflection Rating: ${deflectionRating}`,
      `Deflect Chance: ${deflectChance}% (${deflectEffect}% damage prevented on deflect)`,
    ],
    rows: [
      { value: deflectionRating, modType: 'BASE', source: 'Defence', name: 'Deflection Rating', flags: 0, keywordFlags: 0 },
      { value: deflectChance, modType: 'BASE', source: 'Avoidance', name: 'Deflect Chance (%)', flags: 0, keywordFlags: 0 },
      { value: deflectEffect, modType: 'BASE', source: 'Mitigation', name: 'Deflect Effect (%)', flags: 0, keywordFlags: 0 },
    ],
  };

  return {
    life,
    mana,
    energyShield,
    spirit,
    spiritReserved,
    spiritUnreserved,
    armour,
    evasion,
    ward,
    physicalDamageReduction,
    evadeChance,
    blockChance,
    spellBlockChance,
    fireResist: resists['Fire']!.val,
    fireResistMax: resists['Fire']!.max,
    fireResistOverCap: resists['Fire']!.overCap,
    coldResist: resists['Cold']!.val,
    coldResistMax: resists['Cold']!.max,
    coldResistOverCap: resists['Cold']!.overCap,
    lightningResist: resists['Lightning']!.val,
    lightningResistMax: resists['Lightning']!.max,
    lightningResistOverCap: resists['Lightning']!.overCap,
    chaosResist: resists['Chaos']!.val,
    chaosResistMax: resists['Chaos']!.max,
    chaosResistOverCap: resists['Chaos']!.overCap,
    energyShieldRechargeRate,
    energyShieldRechargeDelay,
    accuracy,
    enemyEvasion,
    enemyAccuracy,
    effectiveHealthPool,
    maxHitTaken,
    deflectionRating,
    deflectChance,
    deflectEffect,
    lifeRegen: regenResult.Life,
    manaRegen: regenResult.Mana,
    energyShieldRegen: regenResult.EnergyShield,
    maxLifeLeechRate,
    maxManaLeechRate,
    maxEnergyShieldLeechRate,
    lifeRecoveryRateMod,
    manaRecoveryRateMod,
    energyShieldRecoveryRateMod,
    lifeRecoup,
    manaRecoup,
    energyShieldRecoup,
    movementSpeed,
    stunThreshold,
    ailmentThreshold,
    breakdowns: {
      EnergyShield: esBreakdown,
      Armour: armourBreakdown,
      Evasion: evasionBreakdown,
      Spirit: spiritBreakdown,
      DeflectChance: deflectBreakdown,
      LifeRegen: buildStatBreakdown(modDB, 'Life Regeneration', ['LifeRegen'], null, {
        finalOverride: regenResult.Life,
      }),
      ManaRegen: buildStatBreakdown(modDB, 'Mana Regeneration', ['ManaRegen'], null, {
        finalOverride: regenResult.Mana,
      }),
      MovementSpeed: buildStatBreakdown(modDB, 'Movement Speed', ['MovementSpeed'], null, {
        finalOverride: movementSpeed,
      }),
      FireResist: makeResistBd('Fire'),
      ColdResist: makeResistBd('Cold'),
      LightningResist: makeResistBd('Lightning'),
      ChaosResist: makeResistBd('Chaos'),
      BlockChance: buildStatBreakdown(modDB, 'Block Chance', ['BlockChance'], null, {
        baseOverride: shieldBaseBlock + modDB.sum('BASE', null, 'BlockChance'),
        finalOverride: blockChance,
      }),
      EHP: ehpBreakdown,
    },
  };
}
