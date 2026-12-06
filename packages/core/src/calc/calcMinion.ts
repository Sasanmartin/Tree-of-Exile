// Ported from src/Modules/CalcPerform.lua#L1045-L1190 & src/Modules/CalcActiveSkill.lua#L1136-L1195 @ bb52d6b

import type { Gem, SkillGroup } from '../schema/build';
import {
  KeywordFlag,
  ModFlag,
  or64,
  round,
  SkillType,
  type GrantedEffectDef,
  type MinionSummary,
  type Mod,
  type ModCfg,
} from './types';
import { calcMod, calcVal, cloneMod, ModDB, ModList } from './modStore';
import {
  applySkillStatsToModList,
  buildSkillInstanceStats,
  canGrantedEffectSupportActiveSkill,
  getWeaponModFlags,
  resolveGemAndEffect,
  resolveLevelData,
} from './calcActiveSkill';
import type { CalcEnv } from './calcSetup';
import type { DefenceResult } from './calcDefence';
import { processDamageConversion, type DamageType } from './calcOffence';

const DMG_TYPES: readonly DamageType[] = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos'];
const IS_ELEMENTAL: Record<DamageType, boolean> = {
  Physical: false,
  Lightning: true,
  Cold: true,
  Fire: true,
  Chaos: false,
};

function clampLevel(val: number): number {
  return Math.max(1, Math.min(100, Math.round(val)));
}

function getGroupCompatibleSupports(
  group: SkillGroup,
  skills: CalcEnv['skills'],
  skillTypes: Record<number, boolean>,
): Array<{ gem: Gem; name: string; effectDef: GrantedEffectDef }> {
  const supports: Array<{ gem: Gem; name: string; effectDef: GrantedEffectDef }> = [];
  for (const gem of group.gems) {
    if (gem.enabled === false) continue;
    const { gemDef, effectDef } = resolveGemAndEffect(gem, skills);
    const isSupport = Boolean(
      effectDef?.support || gemDef?.tags?.['support'] || gemDef?.tags?.['Support'],
    );
    if (!isSupport || !effectDef) continue;
    if (canGrantedEffectSupportActiveSkill(effectDef, skillTypes)) {
      supports.push({
        gem,
        name: gemDef?.name || effectDef.name || gem.nameSpec || effectDef.id,
        effectDef,
      });
    }
  }
  return supports;
}

/**
 * Evaluates all enabled minion skill groups using upstream `Data/Minions.lua` definitions,
 * `monsterLifeTable`/`monsterDamageTable` scaling, player minion modifiers, active auras,
 * linked support gems, and enemy mitigation (`env.enemyDB`).
 *
 * // Ported from src/Modules/CalcPerform.lua#L1045-L1190 @ bb52d6b
 */
export function calculateMinionGroups(
  env: CalcEnv,
  _defence: DefenceResult,
  minionAuraMods: Mod[] = [],
): MinionSummary[] {
  const { activeSkillGroups, skills, itemsPack, modDB, enemyDB } = env;
  const summaries: MinionSummary[] = [];

  for (const group of activeSkillGroups) {
    if (group.enabled === false) continue;
    for (const gem of group.gems) {
      if (gem.enabled === false) continue;
      const { gemDef, effectDef } = resolveGemAndEffect(gem, skills);
      const isSupport = Boolean(
        effectDef?.support || gemDef?.tags?.['support'] || gemDef?.tags?.['Support'],
      );
      if (isSupport || !effectDef) continue;

      const isMinionSkill = Boolean(
        effectDef.skillTypes?.[SkillType.Minion] || (effectDef.minionList?.length ?? 0) > 0,
      );
      if (!isMinionSkill) continue;

      const parentCfg: ModCfg = { keywordFlags: KeywordFlag.Minion };
      const parentTypes: Record<number, boolean> = { ...(effectDef.skillTypes ?? {}) };
      const parentSupports = getGroupCompatibleSupports(group, skills, parentTypes);

      const parentModList = new ModList(modDB, env.player);
      for (const sup of parentSupports) {
        const supLvl = Math.max(1, Math.min(40, sup.gem.level ?? 1));
        const supQual = Math.max(0, sup.gem.quality ?? 0);
        const supSs = sup.effectDef.statSets?.[0];
        const supStats = buildSkillInstanceStats(supLvl, supQual, sup.effectDef, supSs, skills);
        applySkillStatsToModList(supStats, sup.effectDef, supSs, skills, parentModList, `Support: ${sup.name}`);
      }

      const addedGemLevel = parentModList.sum(
        'BASE',
        parentCfg,
        'MinionGemLevel',
        'GemLevel',
        'AllGemLevel',
      );
      const gemLvl = Math.max(1, Math.min(40, Math.round((gem.level ?? 1) + addedGemLevel)));
      const parentLevelData = resolveLevelData(effectDef.levels, gemLvl);
      const summonSs = effectDef.statSets?.[0];
      const minionLevel = clampLevel(
        itemsPack?.minionLevelTable?.[gemLvl - 1] ?? Math.min(80, gemLvl * 2),
      );

      // Build summon gem's own stats onto parentModList (ActiveSkeletonLimit, MinionLife, etc.)
      const gemQual = Math.max(0, (gem.quality ?? 0) + parentModList.sum('BASE', parentCfg, 'GemQuality'));
      const summonStats = buildSkillInstanceStats(gemLvl, gemQual, effectDef, summonSs, skills);
      applySkillStatsToModList(
        summonStats,
        effectDef,
        summonSs,
        skills,
        parentModList,
        `Skill: ${effectDef.name}`,
        { skipGlobalEffects: true },
      );

      const spiritReservedPerMinion =
        typeof parentLevelData?.spiritReservationFlat === 'number'
          ? parentLevelData.spiritReservationFlat
          : 0;

      const minionId = effectDef.minionList?.[0];
      const minionDef = minionId ? skills.minions?.[minionId] : undefined;

      // Initialize Minion ModDB (CalcPerform.lua#L1057-L1155)
      const minionModDB = new ModDB();
      minionModDB.multipliers['Level'] = minionLevel;

      const allyLife =
        itemsPack?.monsterAllyLifeTable?.[minionLevel - 1] ??
        itemsPack?.monsterLifeTable?.[minionLevel - 1] ??
        round(80 * Math.pow(1.11, gemLvl - 1));
      const baseLife = Math.floor(allyLife * (minionDef?.life ?? 1));
      minionModDB.newMod('Life', 'BASE', Math.max(1, baseLife), 'Base');
      if (minionDef?.energyShield) {
        minionModDB.newMod('LifeConvertToEnergyShield', 'BASE', minionDef.energyShield * 100, 'Base');
      }
      minionModDB.newMod('CannotBeEvaded', 'FLAG', true, 'Minion Attacks always hit');
      minionModDB.newMod('CritMultiplier', 'BASE', 100, 'Base');
      minionModDB.newMod('FireResist', 'BASE', minionDef?.fireResist ?? 0, 'Base');
      minionModDB.newMod('ColdResist', 'BASE', minionDef?.coldResist ?? 0, 'Base');
      minionModDB.newMod('LightningResist', 'BASE', minionDef?.lightningResist ?? 0, 'Base');
      minionModDB.newMod('ChaosResist', 'BASE', minionDef?.chaosResist ?? 0, 'Base');

      for (const m of minionDef?.modList ?? []) {
        minionModDB.addMod(cloneMod(m));
      }

      // Forward player Minion* modifiers + active Auras to minionModDB
      const forwardMap: Array<[string, string]> = [
        ['MinionLife', 'Life'],
        ['MinionDamage', 'Damage'],
        ['MinionSpeed', 'Speed'],
        ['MinionCritChance', 'CritChance'],
        ['MinionCritMultiplier', 'CritMultiplier'],
        ['MinionAccuracy', 'Accuracy'],
      ];
      for (const [srcStat, dstStat] of forwardMap) {
        for (const t of ['BASE', 'INC', 'MORE'] as const) {
          for (const entry of parentModList.tabulate(t, parentCfg, srcStat)) {
            if (typeof entry.value === 'number' && entry.value !== 0) {
              minionModDB.newMod(dstStat, t, entry.value, entry.mod.source ?? 'Player', entry.mod.flags);
            }
          }
        }
      }
      for (const listEntry of parentModList.tabulate('LIST', parentCfg, 'MinionModifier')) {
        const inner = (listEntry.mod.value as { mod?: Mod } | undefined)?.mod;
        if (inner) {
          minionModDB.addMod(cloneMod(inner));
        }
      }
      for (const auraMod of minionAuraMods) {
        minionModDB.addMod(cloneMod(auraMod));
      }

      // Minion Life pool (CalcDefence.lua#L96)
      const lifeToEsPct = Math.min(
        100,
        Math.max(0, minionModDB.sum('BASE', null, 'LifeConvertToEnergyShield')),
      );
      const lifeInc = minionModDB.sum('INC', null, 'Life');
      const lifeMore = minionModDB.more(null, 'Life');
      const life = Math.max(
        1,
        Math.round(Math.max(1, baseLife) * (1 - lifeToEsPct / 100) * (1 + lifeInc / 100) * lifeMore),
      );

      // Resolve primary minion active skill from minionDef.skillList[0]
      const minionSkillId = minionDef?.skillList?.[0];
      const minionSkillDef = minionSkillId ? skills.skills[minionSkillId] : undefined;
      const minionSs = minionSkillDef?.statSets?.[0];
      const minionSkillTypes: Record<number, boolean> = {
        ...(minionSkillDef?.skillTypes ?? {}),
        [SkillType.Minion]: true,
      };
      const minionSkillModList = new ModList(minionModDB);

      // Apply compatible support gems onto the minion's skill
      for (const sup of getGroupCompatibleSupports(group, skills, minionSkillTypes)) {
        const supLvl = Math.max(1, Math.min(40, sup.gem.level ?? 1));
        const supQual = Math.max(0, sup.gem.quality ?? 0);
        const supSs = sup.effectDef.statSets?.[0];
        const supStats = buildSkillInstanceStats(supLvl, supQual, sup.effectDef, supSs, skills);
        applySkillStatsToModList(supStats, sup.effectDef, supSs, skills, minionSkillModList, `Support: ${sup.name}`);
      }

      // Evaluate minion skill stats at minionLevel (CalcActiveSkill.lua#L1171-L1179)
      if (minionSkillDef) {
        const minionStats = buildSkillInstanceStats(minionLevel, 0, minionSkillDef, minionSs, skills);
        applySkillStatsToModList(
          minionStats,
          minionSkillDef,
          minionSs,
          skills,
          minionSkillModList,
          `MinionSkill: ${minionSkillDef.name}`,
          { skipGlobalEffects: true },
        );
      }

      const minionBaseFlags = minionSs?.baseFlags ?? {};
      const isSpellMinion =
        Boolean(minionBaseFlags['spell'] || minionSkillTypes[SkillType.Spell]) &&
        !Boolean(minionBaseFlags['attack'] || minionSkillTypes[SkillType.Attack]);
      const modFlags = isSpellMinion
        ? or64(ModFlag.Hit, ModFlag.Spell, ModFlag.Cast)
        : or64(ModFlag.Hit, ModFlag.Attack, getWeaponModFlags(minionDef?.weaponType1));
      const skillCfg: ModCfg = {
        flags: modFlags,
        keywordFlags: or64(KeywordFlag.Hit, KeywordFlag.Minion, isSpellMinion ? KeywordFlag.Spell : KeywordFlag.Attack),
        skillName: minionSkillDef?.name ?? effectDef.name,
        skillId: minionSkillId ?? effectDef.id,
        skillTypes: minionSkillTypes,
        skillCond: {},
      };

      // Base damage: explicit spell/skill min/max or monsterAllyDamageTable * minionDef.damage
      const dmgSpread = minionDef?.damageSpread ?? 0.2;
      const allyDmg =
        itemsPack?.monsterAllyDamageTable?.[minionLevel - 1] ??
        itemsPack?.monsterDamageTable?.[minionLevel - 1] ??
        round(14 * Math.pow(1.12, gemLvl - 1));
      const baseAttackDmgRaw =
        Math.floor(allyDmg) *
        (minionDef?.damage ?? 1) *
        (minionDef?.baseDamageIgnoresAttackSpeed ? 1 : (minionDef?.attackTime ?? 1));
      const minionSkillLevelData = resolveLevelData(minionSkillDef?.levels, minionLevel);
      const baseMultiplier = isSpellMinion
        ? 1
        : (minionSkillLevelData?.baseMultiplier ?? minionSs?.baseEffectiveness ?? 1);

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
        const defaultMin = !isSpellMinion && dmgType === 'Physical' ? Math.floor(baseAttackDmgRaw * (1 - dmgSpread)) : 0;
        const defaultMax = !isSpellMinion && dmgType === 'Physical' ? Math.floor(baseAttackDmgRaw * (1 + dmgSpread)) : 0;
        const addedMin = minionSkillModList.sum('BASE', skillCfg, `${dmgType}Min`);
        const addedMax = minionSkillModList.sum('BASE', skillCfg, `${dmgType}Max`);
        const addedMult = calcMod(minionSkillModList, skillCfg, `Added${dmgType}Damage`, 'AddedDamage');
        baseMinByType[dmgType] = (defaultMin + addedMin * addedMult) * baseMultiplier;
        baseMaxByType[dmgType] = (defaultMax + addedMax * addedMult) * baseMultiplier;
      }

      // Conversion & Gain as Extra
      const summedMin: Record<DamageType, number> = { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 };
      const summedMax: Record<DamageType, number> = { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0 };
      const convMap: Record<DamageType, Record<DamageType, number> & { mult: number }> = {
        Physical: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
        Lightning: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
        Cold: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
        Fire: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
        Chaos: { Physical: 0, Lightning: 0, Cold: 0, Fire: 0, Chaos: 0, mult: 1 },
      };

      for (const srcType of DMG_TYPES) {
        const sConv = processDamageConversion(minionSkillModList, skillCfg, srcType, true);
        for (const dstType of DMG_TYPES) convMap[srcType][dstType] = sConv.conv[dstType];
        convMap[srcType].mult = 1 - Math.min(sConv.total / 100, 1);
        if (convMap[srcType].mult > 0) {
          const gConv = processDamageConversion(minionSkillModList, skillCfg, srcType, false);
          if (gConv.total > 0) {
            const rem = convMap[srcType].mult;
            for (const dstType of DMG_TYPES) convMap[srcType][dstType] += rem * gConv.conv[dstType];
            convMap[srcType].mult = rem * (1 - gConv.total / 100);
          }
        }
      }

      for (const dmgType of DMG_TYPES) {
        let convInMin = 0;
        let convInMax = 0;
        for (const srcType of DMG_TYPES) {
          const m = convMap[srcType][dmgType];
          if (m > 0) {
            convInMin += baseMinByType[srcType] * m;
            convInMax += baseMaxByType[srcType] * m;
          }
        }
        summedMin[dmgType] = baseMinByType[dmgType] * convMap[dmgType].mult + convInMin;
        summedMax[dmgType] = baseMaxByType[dmgType] * convMap[dmgType].mult + convInMax;
      }

      // Crit
      const baseCrit = minionSkillLevelData?.critChance ?? minionDef?.critChance ?? 5;
      const critChance = minionSkillModList.flag(skillCfg, 'NeverCrit')
        ? 0
        : Math.max(
            0,
            Math.min(
              100,
              (baseCrit + minionSkillModList.sum('BASE', skillCfg, 'CritChance')) *
                calcMod(minionSkillModList, skillCfg, 'CritChance'),
            ),
          );
      const critExtra =
        (minionSkillModList.sum('BASE', skillCfg, 'CritMultiplier') / 100) *
        calcMod(minionSkillModList, skillCfg, 'CritMultiplier');
      const critMult = 1 + Math.max(0, critExtra);
      const critFrac = critChance / 100;

      // Hit damage & enemy mitigation
      let nonCritHit = 0;
      let critHit = 0;
      const armourRatio = itemsPack?.miscConstants.ArmourRatio ?? 10;
      const enemyPdrCap = itemsPack?.miscConstants.EnemyPhysicalDamageReductionCap ?? 75;
      for (const dmgType of DMG_TYPES) {
        if (summedMin[dmgType] === 0 && summedMax[dmgType] === 0) continue;
        const modNames = ['Damage', `${dmgType}Damage`];
        if (IS_ELEMENTAL[dmgType]) modNames.push('ElementalDamage');
        if (isSpellMinion) modNames.push('SpellDamage');
        else modNames.push('AttackDamage');

        const mult = calcMod(minionSkillModList, skillCfg, ...modNames);
        const hitMin = round(summedMin[dmgType] * mult);
        const hitMax = round(summedMax[dmgType] * mult);
        const preNonAvg = (hitMin + hitMax) / 2;
        const preCritAvg = (hitMin * critMult + hitMax * critMult) / 2;

        const takenInc =
          enemyDB.sum('INC', skillCfg, 'DamageTaken', `${dmgType}DamageTaken`) +
          (IS_ELEMENTAL[dmgType] ? enemyDB.sum('INC', skillCfg, 'ElementalDamageTaken') : 0);
        const takenMore = enemyDB.more(skillCfg, 'DamageTaken', `${dmgType}DamageTaken`);
        const takenMult = (1 + takenInc / 100) * takenMore;

        const calcMit = (preAvg: number): number => {
          let effRes = 0;
          if (dmgType === 'Physical') {
            const basePdr = enemyDB.sum('BASE', skillCfg, 'PhysicalDamageReduction');
            const enemyArmour = Math.max(0, calcVal(enemyDB, 'Armour', skillCfg));
            const armourPdr =
              enemyArmour > 0 && preAvg > 0
                ? (enemyArmour / (enemyArmour + preAvg * armourRatio)) * 100
                : 0;
            effRes = Math.max(-100, Math.min(enemyPdrCap, basePdr + armourPdr));
          } else {
            const resNames = IS_ELEMENTAL[dmgType]
              ? [`${dmgType}Resist`, 'ElementalResist']
              : [`${dmgType}Resist`];
            const res = Math.max(-200, Math.min(75, enemyDB.sum('BASE', skillCfg, ...resNames)));
            const pen = IS_ELEMENTAL[dmgType]
              ? minionSkillModList.sum('BASE', skillCfg, `${dmgType}Penetration`, 'ElementalPenetration')
              : minionSkillModList.sum('BASE', skillCfg, 'ChaosPenetration');
            effRes = pen > 0 && res > 0 ? Math.max(0, res - pen) : res - pen;
          }
          return preAvg * takenMult * (1 - effRes / 100);
        };

        nonCritHit += calcMit(preNonAvg);
        critHit += calcMit(preCritAvg);
      }
      const rawAvgHit = nonCritHit * (1 - critFrac) + critHit * critFrac;

      // Speed
      const baseTime = isSpellMinion
        ? (minionSkillDef?.castTime ?? 1)
        : (minionSkillLevelData?.attackTime ? minionSkillLevelData.attackTime / 1000 : (minionDef?.attackTime ?? 1.25));
      const speedMod = calcMod(minionSkillModList, skillCfg, 'Speed', isSpellMinion ? 'CastSpeed' : 'AttackSpeed');
      const rawAttackCastRate = baseTime > 0 ? (1 / baseTime) * speedMod : 0;
      const attackCastRate = round(rawAttackCastRate, 2);

      // Active minion count limit
      let maxCount = 0;
      if (minionDef?.limit) {
        maxCount = Math.floor(parentModList.sum('BASE', parentCfg, minionDef.limit));
      }
      if (maxCount <= 0) {
        maxCount = Math.max(1, Number(gem.unknown?.attrs?.['count'] ?? 1));
      }

      const averageHit = round(rawAvgHit, 2);
      const totalDps = round(rawAvgHit * rawAttackCastRate * maxCount, 4);

      summaries.push({
        skillName: effectDef.name,
        minionName: minionDef?.name ?? effectDef.minionList?.[0] ?? effectDef.name,
        maxCount,
        spiritReservedPerMinion,
        life,
        averageHit,
        attackCastRate,
        totalDps,
      });
    }
  }

  return summaries;
}
