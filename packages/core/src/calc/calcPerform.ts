// Ported from src/Modules/CalcPerform.lua#L480-L650 @ bb52d6b

import type { Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import {
  floor,
  ModFlag,
  round,
  SkillType,
  MinionSummary,
  type CalcSnapshot,
  type FullDpsSkillEntry,
  type GameData,
  type ItemsPack,
  type NodeDeltaCandidate,
  type NodeDeltaReport,
  type NodeDeltaResult,
  type SkillsPack,
  type StatBreakdown,
} from './types';
import { buildStatBreakdown, calcMod, calcVal } from './modStore';
import {
  applyPassiveNodeToEnv,
  cloneCalcEnv,
  initEnv,
  prepareBaseEnv,
  type CalcEnv,
} from './calcSetup';
import { calculateDefence, type DefenceResult } from './calcDefence';
import {
  applyGlobalEffectsAndBuffs,
  buildActiveSkillForGroup,
  resolveActiveSkill,
  resolveGemAndEffect,
} from './calcActiveSkill';
import { calculateOffence } from './calcOffence';
import { calculateMinionGroups } from './calcMinion';

interface PreparedOffenceContext {
  env: CalcEnv;
  defence: DefenceResult;
  activeBuffs: string[];
  activeCurses: string[];
  minionSummaries: MinionSummary[];
  rage: number;
  maxRage: number;
}

function prepareEnvForOffence(env: CalcEnv): PreparedOffenceContext {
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
    const surgeRegenStat = modDB.flag(null, 'ArcaneSurgeLifeRegen')
      ? 'LifeRegen'
      : 'ManaRegen';
    const surgeManaBase = modDB.max(null, 'ArcaneSurgeManaRegen') ?? 20;
    modDB.newMod(surgeRegenStat, 'MORE', floor(surgeManaBase * surgeEffect), surgeSource);
  }

  // Evaluate Rage stacks & MORE Attack/Spell Damage (CalcPerform.lua#L784-L804)
  const maxRage = Math.max(0, Math.floor(calcVal(modDB, 'MaximumRage')));
  const minRage = Math.min(Math.max(0, Math.floor(modDB.sum('BASE', null, 'MinimumRage'))), maxRage);
  const rawRageCfg =
    typeof config['multiplierRage'] === 'number'
      ? config['multiplierRage']
      : typeof config['rage'] === 'number'
        ? config['rage']
        : typeof config['Multiplier:RageStack'] === 'number'
          ? config['Multiplier:RageStack']
          : typeof modDB.multipliers['RageStack'] === 'number'
            ? modDB.multipliers['RageStack']
            : config['useMaxRage'] === true || modDB.conditions['HaveMaximumRage']
              ? maxRage
              : 0;
  const rage = Math.max(minRage, Math.min(maxRage, Math.floor(rawRageCfg)));
  playerOutput['Rage'] = rage;
  playerOutput['MaximumRage'] = maxRage;
  modDB.multipliers['Rage'] = rage;
  if (rage > 0) {
    const rageOverride = modDB.override(null, 'RageEffect');
    const rageEffect =
      typeof rageOverride === 'number'
        ? rageOverride
        : Math.floor(rage * calcMod(modDB, null, 'RageEffect'));
    playerOutput['RageEffect'] = rageEffect;
    modDB.multipliers['RageEffect'] = rageEffect;
    if (modDB.flag(null, 'Condition:RageSpellDamage')) {
      modDB.newMod('Damage', 'MORE', rageEffect, 'Rage', ModFlag.Spell);
    } else {
      modDB.newMod('Damage', 'MORE', rageEffect, 'Rage', ModFlag.Attack);
      if (modDB.flag(null, 'RageSpellDamagePer2')) {
        modDB.newMod('Damage', 'MORE', Math.floor(rageEffect / 2), 'Rage (Druidic Champion)', ModFlag.Spell);
      }
    }
    if (maxRage > 0 && rage >= maxRage) {
      modDB.conditions['HaveMaximumRage'] = true;
    }
  }

  // Run CalcDefence (pass 1: Spirit budget, pools, Deflection, Regen, Recoup, MoveSpeed, Thresholds)
  let defence = calculateDefence({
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

  // Apply Global Effects (Archmage, Heralds, Auras, Buffs, Debuffs, Curses/Marks)
  const { activeBuffs, activeCurses, minionAuraMods } = applyGlobalEffectsAndBuffs(
    env,
    defence.spiritUnreserved,
    defence.mana,
  );

  // Re-run CalcDefence only when active buffs/auras exist so defensive buffs update Life/ES/Resists/Regen
  if (activeBuffs.length > 0) {
    defence = calculateDefence({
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
  }

  // Resolve Exposure magnitudes onto enemy resistances (CalcPerform.lua#L3478-L3509)
  for (const elem of ['Fire', 'Cold', 'Lightning'] as const) {
    const extraExp = modDB.sum('BASE', null, 'ExtraExposure', `Extra${elem}Exposure`);
    const globalExpInc = modDB.sum('INC', null, `${elem}ExposureEffect`, 'ExposureEffect');
    const enemyExpMore = enemyDB.more(null, 'ExposureEffectOnSelf');
    let bestMagnitude = 0;
    let bestSource = 'Exposure';
    for (const entry of enemyDB.tabulate('BASE', null, `${elem}Exposure`)) {
      const val = Number(entry.value) || 0;
      const mag = Math.floor((val + extraExp) * (1 + globalExpInc / 100) * enemyExpMore);
      if (mag > bestMagnitude) {
        bestMagnitude = mag;
        bestSource = entry.mod.source ?? 'Exposure';
      }
    }
    if (bestMagnitude > 0) {
      const minOverride = modDB.override(null, 'ExposureMin');
      if (typeof minOverride === 'number') {
        bestMagnitude = Math.max(bestMagnitude, minOverride);
      }
      enemyDB.conditions[`Has${elem}Exposure`] = true;
      enemyDB.conditions['HasExposure'] = true;
      enemyDB.newMod(`${elem}Resist`, 'BASE', -bestMagnitude, bestSource);
    }
  }

  const minionSummaries = calculateMinionGroups(env, defence, minionAuraMods);
  return {
    env,
    defence,
    activeBuffs,
    activeCurses,
    minionSummaries,
    rage,
    maxRage,
  };
}

/**
 * Runs the PoB 2 `CalcPerform` -> `CalcDefence` -> `CalcActiveSkill` -> `CalcOffence`
 * pipeline on an initialized `CalcEnv` and returns a complete `CalcSnapshot`.
 *
 * // Ported from src/Modules/CalcPerform.lua#L480-L650 @ bb52d6b
 */
export function performCalc(
  env: CalcEnv,
  options?: { skipFullDps?: boolean },
): CalcSnapshot {
  const {
    skills,
    modDB,
    enemyDB,
    playerOutput,
    activeSkillGroups,
    baseStr,
    baseDex,
    baseInt,
    activeWeaponSet,
    unsupportedMods,
  } = env;

  const primaryCtx = prepareEnvForOffence(env);
  const { defence, activeBuffs, activeCurses, minionSummaries, rage, maxRage } = primaryCtx;

  // Resolve active skill + supports + SkillModList
  const activeSkill = resolveActiveSkill(env);

  // Run CalcOffence (hit/crit/speed/DualWield/CrossbowReload/Leech/Ailments)
  const offence = calculateOffence({
    env,
    defence,
    activeSkill,
  });

  const minionSummary = minionSummaries[0];

  // Multi-skill Full DPS aggregator (`includeInFullDPS` + `groupCount` + per-skill `weaponSet`, DoT deduplication)
  let fullDps = offence.combinedDps;
  let fullDpsSkills: FullDpsSkillEntry[] | undefined;
  const hasFullDpsGroups =
    !options?.skipFullDps &&
    activeSkillGroups.some((g) => g.enabled !== false && g.includeInFullDPS === true);

  if (hasFullDpsGroups) {
    const entries: FullDpsSkillEntry[] = [];
    let sumHitDps = 0;
    let maxIgniteDps = 0;
    let maxBleedDps = 0;
    let sumPoisonDps = 0;
    const mainGroupIdx = Math.max(0, (env.build.mainSocketGroup ?? 1) - 1);
    let altCtx: { weaponSet: 1 | 2; ctx: PreparedOffenceContext } | null = null;

    const getContextForWeaponSet = (targetSet: 1 | 2): PreparedOffenceContext => {
      if (targetSet === env.activeWeaponSet) {
        return primaryCtx;
      }
      if (!altCtx || altCtx.weaponSet !== targetSet) {
        const altEnv = prepareBaseEnv(env.build, env.tree, env.skills, env.itemsPack, {
          weaponSetOverride: targetSet,
        });
        altCtx = { weaponSet: targetSet, ctx: prepareEnvForOffence(altEnv) };
      }
      return altCtx.ctx;
    };

    for (let gIdx = 0; gIdx < activeSkillGroups.length; gIdx++) {
      const group = activeSkillGroups[gIdx]!;
      if (group.enabled === false || group.includeInFullDPS !== true) continue;
      const count = Math.max(1, group.groupCount ?? 1);
      const grpWeaponSet: 1 | 2 =
        group.weaponSet === 1 || group.weaponSet === 2
          ? group.weaponSet
          : env.activeWeaponSet;
      const targetCtx = getContextForWeaponSet(grpWeaponSet);

      const firstMinionGem = group.gems.find((gem) => {
        if (gem.enabled === false) return false;
        const { effectDef } = resolveGemAndEffect(gem, skills);
        return Boolean(
          effectDef?.skillTypes?.[SkillType.Minion] ||
            (effectDef?.minionList?.length ?? 0) > 0,
        );
      });

      if (firstMinionGem) {
        const { effectDef } = resolveGemAndEffect(firstMinionGem, skills);
        const matchingMinion = targetCtx.minionSummaries.find(
          (m) => m.skillName === effectDef?.name,
        );
        if (matchingMinion) {
          const hitDps = round(matchingMinion.totalDps * count, 4);
          sumHitDps += hitDps;
          entries.push({
            groupIndex: gIdx + 1,
            skillName: matchingMinion.skillName,
            skillId: effectDef?.id ?? matchingMinion.skillName,
            count,
            weaponSet: grpWeaponSet,
            hitDps,
            igniteDps: 0,
            bleedDps: 0,
            poisonDps: 0,
            totalDps: hitDps,
            isMinion: true,
          });
        }
        continue;
      }

      const useMainCached = gIdx === mainGroupIdx && grpWeaponSet === env.activeWeaponSet;
      const builtGroup = useMainCached
        ? activeSkill
        : buildActiveSkillForGroup(targetCtx.env, group);
      const grpOffence = useMainCached
        ? offence
        : calculateOffence({
            env: targetCtx.env,
            defence: targetCtx.defence,
            activeSkill: builtGroup,
          });
      const grpSkillName = builtGroup.activeSkillName;
      const grpSkillId = builtGroup.activeSkillId;

      const hitDps = round(grpOffence.totalDps * count, 4);
      const igniteDps = grpOffence.igniteDps;
      const bleedDps = grpOffence.bleedDps;
      const poisonDps = round(grpOffence.poisonDps * count, 4);
      sumHitDps += hitDps;
      maxIgniteDps = Math.max(maxIgniteDps, igniteDps);
      maxBleedDps = Math.max(maxBleedDps, bleedDps);
      sumPoisonDps += poisonDps;
      entries.push({
        groupIndex: gIdx + 1,
        skillName: grpSkillName,
        skillId: grpSkillId,
        count,
        weaponSet: grpWeaponSet,
        hitDps,
        igniteDps,
        bleedDps,
        poisonDps,
        totalDps: round(hitDps + igniteDps + bleedDps + poisonDps, 4),
        isMinion: false,
      });
    }

    if (entries.length > 0) {
      fullDps = round(sumHitDps + maxIgniteDps + maxBleedDps + sumPoisonDps, 4);
      fullDpsSkills = entries;
    }
  }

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
    deflectionRating: defence.deflectionRating,
    deflectChance: defence.deflectChance,
    deflectEffect: defence.deflectEffect,
    lifeRegen: defence.lifeRegen,
    manaRegen: defence.manaRegen,
    energyShieldRegen: defence.energyShieldRegen,
    lifeLeechRate: offence.lifeLeechRate,
    manaLeechRate: offence.manaLeechRate,
    energyShieldLeechRate: offence.energyShieldLeechRate,
    maxLifeLeechRate: defence.maxLifeLeechRate,
    maxManaLeechRate: defence.maxManaLeechRate,
    maxEnergyShieldLeechRate: defence.maxEnergyShieldLeechRate,
    lifeRecoup: defence.lifeRecoup,
    manaRecoup: defence.manaRecoup,
    energyShieldRecoup: defence.energyShieldRecoup,
    movementSpeed: defence.movementSpeed,
    stunThreshold: defence.stunThreshold,
    ailmentThreshold: defence.ailmentThreshold,
    rage,
    maxRage,
    activeBuffs,
    activeCurses,
    dualWielding: offence.dualWielding,
    ...(offence.mainHandDps !== undefined ? { mainHandDps: offence.mainHandDps } : {}),
    ...(offence.offHandDps !== undefined ? { offHandDps: offence.offHandDps } : {}),
    ...(offence.crossbowReloadTime !== undefined
      ? { crossbowReloadTime: offence.crossbowReloadTime }
      : {}),
    ...(offence.crossbowBoltCount !== undefined
      ? { crossbowBoltCount: offence.crossbowBoltCount }
      : {}),
    fullDps,
    ...(fullDpsSkills ? { fullDpsSkills } : {}),
    ...(minionSummary ? { minionSummary } : {}),
    ...(minionSummaries.length > 0 ? { minionSummaries } : {}),
    ...(env.flaskCharmSummary ? { flaskCharmSummary: env.flaskCharmSummary } : {}),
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
  options?: { includeFullDps?: boolean },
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

    const snapshot = performCalc(env, { skipFullDps: !options?.includeFullDps });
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
