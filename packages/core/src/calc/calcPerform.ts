// Ported from src/Modules/CalcPerform.lua#L480-L650 @ bb52d6b

import type { Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import {
  floor,
  round,
  type CalcSnapshot,
  type GameData,
  type ItemsPack,
  type NodeDeltaCandidate,
  type NodeDeltaReport,
  type NodeDeltaResult,
  type SkillsPack,
  type StatBreakdown,
} from './types';
import { buildStatBreakdown, calcVal } from './modStore';
import {
  applyPassiveNodeToEnv,
  cloneCalcEnv,
  initEnv,
  prepareBaseEnv,
  type CalcEnv,
} from './calcSetup';
import { calculateDefence } from './calcDefence';
import { applySpiritBuffs, resolveActiveSkill } from './calcActiveSkill';
import { calculateOffence } from './calcOffence';

/**
 * Runs the PoB 2 `CalcPerform` -> `CalcDefence` -> `CalcActiveSkill` -> `CalcOffence`
 * pipeline on an initialized `CalcEnv` and returns a complete `CalcSnapshot`.
 *
 * // Ported from src/Modules/CalcPerform.lua#L480-L650 @ bb52d6b
 */
export function performCalc(env: CalcEnv): CalcSnapshot {
  const {
    skills,
    itemsPack,
    modDB,
    enemyDB,
    playerOutput,
    equippedBySlot,
    activeSkillGroups,
    config,
    enemyLevel,
    baseStr,
    baseDex,
    baseInt,
    activeWeaponSet,
    unsupportedMods,
  } = env;

  // Calculate Str, Dex, Int twice so PerStat / PercentStat dependencies resolve
  for (let pass = 0; pass < 2; pass++) {
    for (const attr of ['Str', 'Dex', 'Int'] as const) {
      const val = Math.max(round(calcVal(modDB, attr)), 0);
      playerOutput[attr] = val;
      modDB.multipliers[attr] = val;
    }
  }

  // PoE 2 inherent attribute bonuses (CalcPerform.lua#L496-L520, Data.lua#L242):
  // +2 Life per Strength, +2 Mana per Intelligence, +6 Accuracy per Dexterity
  const accPerDex = itemsPack?.miscConstants.AccuracyPerDexBase ?? 6;
  if (!modDB.flag(null, 'NoAttributeBonuses')) {
    const inherentMult = modDB.flag(null, 'DoubledInherentAttributeBonuses') ? 2 : 1;
    if (
      !modDB.flag(null, 'NoStrengthAttributeBonuses') &&
      !modDB.flag(null, 'NoStrBonusToLife')
    ) {
      const lifePerStr = modDB.flag(null, 'HalvesLifeFromStrength') ? 1 : 2;
      modDB.newMod(
        'Life',
        'BASE',
        playerOutput['Str']! * lifePerStr * inherentMult,
        'Strength',
      );
    }
    if (
      !modDB.flag(null, 'NoIntelligenceAttributeBonuses') &&
      !modDB.flag(null, 'NoIntBonusToMana')
    ) {
      modDB.newMod(
        'Mana',
        'BASE',
        playerOutput['Int']! * 2 * inherentMult,
        'Intelligence',
      );
    }
    if (
      !modDB.flag(null, 'NoDexterityAttributeBonuses') &&
      !modDB.flag(null, 'NoDexBonusToAccuracy')
    ) {
      modDB.newMod(
        'Accuracy',
        'BASE',
        playerOutput['Dex']! * accPerDex * inherentMult,
        'Dexterity',
      );
    }
  }

  // Calculate charges
  for (const charge of ['Power', 'Frenzy', 'Endurance'] as const) {
    const maxVal = Math.max(0, round(calcVal(modDB, `${charge}ChargesMax`)));
    const minVal = Math.max(0, round(calcVal(modDB, `${charge}ChargesMin`)));
    const useCharge = Boolean(modDB.conditions[`Use${charge}Charges`]);
    const count = useCharge ? maxVal : minVal;
    playerOutput[`${charge}Charges`] = count;
    modDB.multipliers[`${charge}Charge`] = count;
    modDB.multipliers[`${charge}Charges`] = count;
    if (count > 0) {
      modDB.conditions[`Have${charge}Charge`] = true;
    }
  }

  // Evaluate Arcane Surge (from Config or Stormweaver Constant Gale "You have Arcane Surge")
  if (
    modDB.conditions['ArcaneSurge'] ||
    modDB.conditions['HaveArcaneSurge'] ||
    modDB.flag(null, 'Condition:HaveArcaneSurge') ||
    modDB.flag(null, 'Condition:ArcaneSurge')
  ) {
    modDB.conditions['ArcaneSurge'] = true;
    modDB.conditions['HaveArcaneSurge'] = true;
    modDB.conditions['arcaneSurge'] = true;
    const surgeEffect = 1 + modDB.sum('INC', null, 'ArcaneSurgeEffect') / 100;
    const surgeSource = modDB.flag(null, 'Condition:HaveArcaneSurge')
      ? 'Arcane Surge'
      : 'Config: Arcane Surge';
    modDB.newMod(
      'CastSpeed',
      'INC',
      floor(15 * surgeEffect),
      surgeSource,
    );
    modDB.newMod('ManaRegen', 'INC', floor(20 * surgeEffect), surgeSource);
  }

  // Run CalcDefence (pools incl. Eldritch Battery & CI, Armour, Evasion, ES, Resistances, Block, Spirit, EHP)
  const defence = calculateDefence({
    modDB,
    enemyDB,
    playerOutput,
    equippedBySlot,
    activeSkillGroups,
    skills,
    itemsPack,
    enemyLevel,
    config,
  });

  // Apply persistent Spirit reservation buffs (e.g. Archmage) if enabled and Spirit allows
  applySpiritBuffs(env, defence.spiritUnreserved, defence.mana);

  // Resolve active skill + supports + SkillModList
  const activeSkill = resolveActiveSkill(env);

  // Run CalcOffence (hit/crit/speed/DPS/conversion/breakdowns)
  const offence = calculateOffence({
    env,
    defence,
    activeSkill,
  });

  const breakdowns: Record<string, StatBreakdown> = {
    ...offence.breakdowns,
    Life: buildStatBreakdown(modDB, 'Maximum Life', ['Life'], null, {
      finalOverride: playerOutput['Life'],
    }),
    Mana: buildStatBreakdown(modDB, 'Maximum Mana', ['Mana'], null, {
      finalOverride: defence.mana,
    }),
    ...defence.breakdowns,
    Int: buildStatBreakdown(modDB, 'Intelligence', ['Int'], null, {
      finalOverride: playerOutput['Int'],
    }),
    Dex: buildStatBreakdown(modDB, 'Dexterity', ['Dex'], null, {
      finalOverride: playerOutput['Dex'],
    }),
    Str: buildStatBreakdown(modDB, 'Strength', ['Str'], null, {
      finalOverride: playerOutput['Str'],
    }),
  };

  return {
    totalDps: offence.totalDps,
    averageHit: offence.averageHit,
    averageDamage: offence.averageDamage,
    castRate: offence.castRate,
    castTime: offence.castTime,
    critChance: offence.critChance,
    critEffect: offence.critEffect,
    critMultiplier: offence.critMultiplier,
    hitChance: offence.hitChance,
    manaCost: offence.manaCost,
    numberOfChains: offence.numberOfChains,
    lightningMin: offence.lightningMin,
    lightningMax: offence.lightningMax,
    fireMin: offence.fireMin,
    fireMax: offence.fireMax,
    coldMin: offence.coldMin,
    coldMax: offence.coldMax,
    physicalMin: offence.physicalMin,
    physicalMax: offence.physicalMax,
    chaosMin: offence.chaosMin,
    chaosMax: offence.chaosMax,
    projectileCount: offence.projectileCount,
    hitsPerCast: offence.hitsPerCast,
    combinedDps: offence.combinedDps,
    igniteDps: offence.igniteDps,
    bleedDps: offence.bleedDps,
    poisonDps: offence.poisonDps,
    shockMagnitude: offence.shockMagnitude,
    electrocuteBuildup: offence.electrocuteBuildup,
    str: playerOutput['Str'] ?? baseStr,
    dex: playerOutput['Dex'] ?? baseDex,
    int: playerOutput['Int'] ?? baseInt,
    life: defence.life,
    mana: defence.mana,
    energyShield: defence.energyShield,
    spirit: defence.spirit,
    activeWeaponSet,
    spiritReserved: defence.spiritReserved,
    spiritUnreserved: defence.spiritUnreserved,
    armour: defence.armour,
    evasion: defence.evasion,
    ward: defence.ward,
    physicalDamageReduction: defence.physicalDamageReduction,
    evadeChance: defence.evadeChance,
    blockChance: defence.blockChance,
    spellBlockChance: defence.spellBlockChance,
    fireResist: defence.fireResist,
    fireResistMax: defence.fireResistMax,
    fireResistOverCap: defence.fireResistOverCap,
    coldResist: defence.coldResist,
    coldResistMax: defence.coldResistMax,
    coldResistOverCap: defence.coldResistOverCap,
    lightningResist: defence.lightningResist,
    lightningResistMax: defence.lightningResistMax,
    lightningResistOverCap: defence.lightningResistOverCap,
    chaosResist: defence.chaosResist,
    chaosResistMax: defence.chaosResistMax,
    chaosResistOverCap: defence.chaosResistOverCap,
    energyShieldRechargeRate: defence.energyShieldRechargeRate,
    energyShieldRechargeDelay: defence.energyShieldRechargeDelay,
    accuracy: defence.accuracy,
    effectiveHealthPool: defence.effectiveHealthPool,
    maxHitTaken: defence.maxHitTaken,
    ...(offence.minionSummary ? { minionSummary: offence.minionSummary } : {}),
    activeSkillName: activeSkill.activeSkillName,
    activeSkillId: activeSkill.activeSkillId,
    supportedGems: activeSkill.supportedGemNames,
    breakdowns,
    unsupportedMods,
    unsupportedLineCount: unsupportedMods.length,
  };
}

/**
 * End-to-end Path of Building 2 calculation pipeline for a Build snapshot.
 *
 * // Ported from src/Modules/CalcSetup.lua#L956-L1150, src/Modules/CalcPerform.lua#L480-L650, src/Modules/CalcActiveSkill.lua#L550-L850, and src/Modules/CalcOffence.lua#L1-L4600 @ bb52d6b
 */
export function calculateBuild(
  build: Build,
  tree: PassiveTreePack,
  skills: SkillsPack,
  itemsPack?: ItemsPack,
): CalcSnapshot {
  const env = initEnv(build, tree, skills, itemsPack);
  return performCalc(env);
}

/**
 * Unified calculation entry point accepting a `GameData` pack bundle.
 */
export function compute(build: Build, data: GameData): CalcSnapshot {
  if (!data.skills) {
    throw new Error('Cannot run compute(): GameData.skills is null');
  }
  return calculateBuild(build, data.tree, data.skills, data.items ?? undefined);
}

/**
 * Evaluates passive node add/remove candidates against a prepared `baseEnv`
 * without re-parsing items or rebuilding unchanged baseline passive nodes for additions.
 */
export function evaluateNodeDeltasFromEnv(
  baseEnv: CalcEnv,
  baseline: CalcSnapshot,
  candidates: NodeDeltaCandidate[],
): NodeDeltaReport {
  const results: NodeDeltaResult[] = candidates.map((candidate) => {
    const nodeIds =
      candidate.pathNodeIds && candidate.pathNodeIds.length > 0
        ? candidate.pathNodeIds
        : [candidate.nodeId];

    let env: CalcEnv;
    if (candidate.action === 'add') {
      env = cloneCalcEnv(baseEnv);
      for (const id of nodeIds) {
        if (env.appliedNodeIds.has(id)) continue;
        env.appliedNodeIds.add(id);
        applyPassiveNodeToEnv(env, id, env.activeSpec);
      }
    } else {
      env = prepareBaseEnv(
        baseEnv.build,
        baseEnv.tree,
        baseEnv.skills,
        baseEnv.itemsPack,
        {
          excludeNodes: new Set(nodeIds),
          preParsedEquippedBySlot: baseEnv.equippedBySlot,
        },
      );
    }

    const snapshot = performCalc(env);
    return {
      nodeId: candidate.nodeId,
      action: candidate.action,
      snapshot,
      dpsDelta: snapshot.totalDps - baseline.totalDps,
      lifeDelta: snapshot.life - baseline.life,
      manaDelta: snapshot.mana - baseline.mana,
      esDelta: snapshot.energyShield - baseline.energyShield,
      ehpDelta: snapshot.effectiveHealthPool - baseline.effectiveHealthPool,
    };
  });

  return { baseline, results };
}

/**
 * Computes baseline stats plus passive-node delta previews using `cloneCalcEnv`
 * for fast hovered-node tooltips and Phase 4 Power Reports.
 */
export function calculateNodeDeltas(
  build: Build,
  candidates: NodeDeltaCandidate[],
  tree: PassiveTreePack,
  skills: SkillsPack,
  itemsPack?: ItemsPack,
): NodeDeltaReport {
  const baseEnv = prepareBaseEnv(build, tree, skills, itemsPack);
  const baseline = performCalc(cloneCalcEnv(baseEnv));
  return evaluateNodeDeltasFromEnv(baseEnv, baseline, candidates);
}
