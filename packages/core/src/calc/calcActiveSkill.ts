// Ported from src/Modules/CalcTools.lua#L81-L231 and src/Modules/CalcActiveSkill.lua#L80-L850 @ bb52d6b

import type { Gem, SkillGroup } from '../schema/build';
import {
  ModFlag,
  KeywordFlag,
  or64,
  round,
  SkillType,
  type GemDef,
  type GrantedEffectDef,
  type Mod,
  type ModCfg,
  type SkillLevelData,
  type SkillStatSet,
  type SkillsPack,
  type StatMapEntry,
} from './types';
import { cloneMod, ModList, setSource } from './modStore';
import type { CalcEnv } from './calcSetup';

// Ported from src/Modules/CalcTools.lua#L81-L105 @ bb52d6b
export function doesTypeExpressionMatch(
  checkTypes: number[] | undefined,
  skillTypes: Record<number, boolean>,
): boolean {
  if (!checkTypes || checkTypes.length === 0) {
    return true;
  }
  const stack: boolean[] = [];
  for (let i = 0; i < checkTypes.length; i++) {
    const skillType = checkTypes[i]!;
    if (skillType === SkillType.OR) {
      const other = stack.pop() ?? false;
      const prev = stack.pop() ?? false;
      stack.push(prev || other);
    } else if (skillType === SkillType.AND) {
      const other = stack.pop() ?? false;
      const prev = stack.pop() ?? false;
      stack.push(prev && other);
    } else if (skillType === SkillType.NOT) {
      const prev = stack.pop() ?? false;
      stack.push(!prev);
    } else {
      stack.push(Boolean(skillTypes[skillType]));
    }
  }
  return stack.some(Boolean);
}

// Ported from src/Modules/CalcTools.lua#L108-L133 @ bb52d6b
export function canGrantedEffectSupportActiveSkill(
  supportEffect: GrantedEffectDef,
  skillTypes: Record<number, boolean>,
): boolean {
  if (
    supportEffect.excludeSkillTypes &&
    supportEffect.excludeSkillTypes.length > 0 &&
    doesTypeExpressionMatch(supportEffect.excludeSkillTypes, skillTypes)
  ) {
    return false;
  }
  if (
    supportEffect.requireSkillTypes &&
    supportEffect.requireSkillTypes.length > 0 &&
    !doesTypeExpressionMatch(supportEffect.requireSkillTypes, skillTypes)
  ) {
    return false;
  }
  return true;
}

export function resolveGemAndEffect(
  gem: Gem,
  skills: SkillsPack,
): { gemDef?: GemDef; effectDef?: GrantedEffectDef } {
  let gemDef: GemDef | undefined;
  if (gem.gemId && skills.gems[gem.gemId]) {
    gemDef = skills.gems[gem.gemId];
  } else {
    const queryIds = [gem.gemId, gem.nameSpec, gem.skillId]
      .filter((s): s is string => Boolean(s))
      .map((s) => s.toLowerCase());
    for (const candidate of Object.values(skills.gems)) {
      const candId = candidate.id.toLowerCase();
      const candName = candidate.name.toLowerCase();
      const candEffect = candidate.grantedEffectId.toLowerCase();
      if (
        queryIds.includes(candId) ||
        queryIds.includes(candName) ||
        queryIds.includes(candEffect) ||
        queryIds.some(
          (q) =>
            candName === `${q} support` ||
            candName.replace(/\s+support$/, '') === q,
        )
      ) {
        gemDef = candidate;
        break;
      }
    }
  }

  let effectDef: GrantedEffectDef | undefined;
  if (gem.skillId && skills.skills[gem.skillId]) {
    effectDef = skills.skills[gem.skillId];
  } else if (gemDef?.grantedEffectId && skills.skills[gemDef.grantedEffectId]) {
    effectDef = skills.skills[gemDef.grantedEffectId];
  } else if (gem.gemId && skills.skills[gem.gemId]) {
    effectDef = skills.skills[gem.gemId];
  } else {
    const queryIds = [gem.skillId, gem.gemId, gem.nameSpec]
      .filter((s): s is string => Boolean(s))
      .map((s) => s.toLowerCase());
    for (const candidate of Object.values(skills.skills)) {
      const candId = candidate.id.toLowerCase();
      const candName = candidate.name.toLowerCase();
      if (queryIds.includes(candId) || queryIds.includes(candName)) {
        effectDef = candidate;
        break;
      }
    }
  }

  return { gemDef, effectDef };
}

export function resolveLevelData(
  levels: Record<string, SkillLevelData> | undefined,
  level: number,
): SkillLevelData | undefined {
  if (!levels) return undefined;
  const direct = levels[String(level)];
  if (direct) return direct;
  const numericKeys = Object.keys(levels)
    .map((k) => Number(k))
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => a - b);
  if (numericKeys.length === 0) return undefined;
  const clamped =
    level <= numericKeys[0]!
      ? numericKeys[0]!
      : level >= numericKeys[numericKeys.length - 1]!
        ? numericKeys[numericKeys.length - 1]!
        : numericKeys.reduce((prev, curr) =>
            Math.abs(curr - level) < Math.abs(prev - level) ? curr : prev,
          );
  return levels[String(clamped)];
}

// Ported from src/Modules/CalcTools.lua#L161-L231 @ bb52d6b
export function buildSkillInstanceStats(
  effectiveLevel: number,
  effectiveQuality: number,
  grantedEffect: GrantedEffectDef,
  statSet: SkillStatSet | undefined,
  skills: SkillsPack,
): Record<string, number> {
  const stats: Record<string, number> = {};

  if (effectiveQuality > 0 && grantedEffect.qualityStats) {
    for (const [statName, perQual] of grantedEffect.qualityStats) {
      stats[statName] = (stats[statName] ?? 0) + Math.trunc(perQual * effectiveQuality);
    }
  }

  const constantStats =
    statSet?.constantStats && statSet.constantStats.length > 0
      ? statSet.constantStats
      : grantedEffect.constantStats;
  if (constantStats) {
    for (const [statName, val] of constantStats) {
      stats[statName] = (stats[statName] ?? 0) + (val ?? 0);
    }
  }

  const statList = statSet?.stats ?? grantedEffect.stats ?? [];
  const levelSource = statSet?.levels ?? grantedEffect.levels;
  const statSetLevel = resolveLevelData(levelSource, effectiveLevel);
  const grantedEffectLevel = resolveLevelData(grantedEffect.levels, effectiveLevel);

  if (statSetLevel && statList.length > 0) {
    let availableEffectiveness: number | undefined;
    const actorLevel =
      statSetLevel.actorLevel ?? grantedEffectLevel?.levelRequirement ?? 1;

    for (let index = 0; index < statList.length; index++) {
      const statName = statList[index]!;
      let statValue =
        statSetLevel.values[index] !== undefined
          ? statSetLevel.values[index]!
          : 1;
      const interp = statSetLevel.statInterpolation?.[index] ?? 1;

      if (interp === 3) {
        if (availableEffectiveness === undefined) {
          const baseDamageEff =
            skills.gameConstants?.['SkillDamageBaseEffectiveness'] ?? 1;
          const baseEff = statSet?.baseEffectiveness ?? 1;
          const incEff = statSet?.incrementalEffectiveness ?? 0;
          const dmgIncEff = statSet?.damageIncrementalEffectiveness ?? 0;
          availableEffectiveness =
            baseDamageEff *
            baseEff *
            (1 + incEff * (actorLevel - 1)) *
            Math.pow(1 + dmgIncEff, actorLevel - 1);
        }
        statValue = round(availableEffectiveness * statValue);
      }

      stats[statName] = (stats[statName] ?? 0) + statValue;
    }
  }

  return stats;
}

export const FALLBACK_STAT_MAP: Record<string, StatMapEntry[]> = {
  spell_minimum_base_lightning_damage: [
    { mods: [{ name: 'LightningMin', type: 'BASE', value: null }] },
  ],
  spell_maximum_base_lightning_damage: [
    { mods: [{ name: 'LightningMax', type: 'BASE', value: null }] },
  ],
  spell_minimum_base_fire_damage: [
    { mods: [{ name: 'FireMin', type: 'BASE', value: null }] },
  ],
  spell_maximum_base_fire_damage: [
    { mods: [{ name: 'FireMax', type: 'BASE', value: null }] },
  ],
  spell_minimum_base_cold_damage: [
    { mods: [{ name: 'ColdMin', type: 'BASE', value: null }] },
  ],
  spell_maximum_base_cold_damage: [
    { mods: [{ name: 'ColdMax', type: 'BASE', value: null }] },
  ],
  spell_minimum_base_physical_damage: [
    { mods: [{ name: 'PhysicalMin', type: 'BASE', value: null }] },
  ],
  spell_maximum_base_physical_damage: [
    { mods: [{ name: 'PhysicalMax', type: 'BASE', value: null }] },
  ],
  spell_minimum_base_chaos_damage: [
    { mods: [{ name: 'ChaosMin', type: 'BASE', value: null }] },
  ],
  spell_maximum_base_chaos_damage: [
    { mods: [{ name: 'ChaosMax', type: 'BASE', value: null }] },
  ],
  number_of_chains: [
    { mods: [{ name: 'BeamChainCountMax', type: 'BASE', value: null }] },
  ],
  'arc_damage_+%_final_from_infusion_consumption': [
    {
      mods: [
        {
          name: 'Damage',
          type: 'MORE',
          value: null,
          tags: [{ type: 'Condition', var: 'ArcLightningInfused' }],
        },
      ],
    },
  ],
  arc_chains_gained_from_infusion_consumption: [
    {
      mods: [
        {
          name: 'BeamChainCountMax',
          type: 'BASE',
          value: null,
          tags: [{ type: 'Condition', var: 'ArcLightningInfused' }],
        },
      ],
    },
  ],
  'active_skill_projectile_damage_+%_final_for_each_remaining_chain': [
    {
      mods: [
        {
          name: 'Damage',
          type: 'MORE',
          value: null,
          flags: ModFlag.Projectile | ModFlag.Hit,
          tags: [{ type: 'PerStat', stat: 'ChainRemaining' }],
        },
      ],
    },
  ],
  'shock_effect_+%': [
    { mods: [{ name: 'EnemyShockMagnitude', type: 'INC', value: null }] },
  ],
  'base_cast_speed_+%': [
    { mods: [{ name: 'Speed', type: 'INC', value: null, flags: ModFlag.Cast }] },
  ],
  'active_skill_cast_speed_+%_final': [
    { mods: [{ name: 'Speed', type: 'MORE', value: null, flags: ModFlag.Cast }] },
  ],
  'support_controlled_destruction_spell_damage_+%_final': [
    {
      mods: [
        {
          name: 'Damage',
          type: 'MORE',
          value: null,
          flags: ModFlag.Spell | ModFlag.Hit,
        },
      ],
    },
  ],
  'support_slow_cast_cast_speed_+%_final': [
    { mods: [{ name: 'Speed', type: 'MORE', value: null, flags: ModFlag.Cast }] },
  ],
  'support_slow_cast_spell_damage_+%_final': [
    { mods: [{ name: 'Damage', type: 'MORE', value: null }] },
  ],
  global_cannot_crit: [
    { mods: [{ name: 'CannotCrit', type: 'FLAG', value: true }] },
  ],
  'supported_lightning_skill_gem_level_+': [
    {
      mods: [
        {
          name: 'GemLevel',
          type: 'BASE',
          value: null,
          tags: [{ type: 'SkillType', skillType: SkillType.Lightning }],
        },
      ],
    },
  ],
  'base_reduce_enemy_lightning_resistance_%': [
    { mods: [{ name: 'LightningPenetration', type: 'BASE', value: null }] },
  ],
  'support_chain_hit_damage_+%_final': [
    { mods: [{ name: 'Damage', type: 'MORE', value: null, flags: ModFlag.Hit }] },
  ],
  'support_chain_count_+%_final': [
    { mods: [{ name: 'ChainCountMax', type: 'MORE', value: null }] },
  ],
  number_of_additional_projectiles: [
    { mods: [{ name: 'ProjectileCount', type: 'BASE', value: null }] },
  ],
  orb_of_storms_max_number_of_strikes: [
    { mods: [{ name: 'OrbOfStormsMaxStrikes', type: 'BASE', value: null }] },
  ],
  base_skill_effect_duration: [
    { div: 1000, mods: [{ name: 'DurationBase', type: 'BASE', value: null }] },
  ],
  'active_skill_base_physical_damage_%_to_convert_to_lightning': [
    { mods: [{ name: 'SkillPhysicalDamageConvertToLightning', type: 'BASE', value: null }] },
  ],
  'active_skill_base_physical_damage_%_to_convert_to_cold': [
    { mods: [{ name: 'SkillPhysicalDamageConvertToCold', type: 'BASE', value: null }] },
  ],
  'active_skill_base_physical_damage_%_to_convert_to_fire': [
    { mods: [{ name: 'SkillPhysicalDamageConvertToFire', type: 'BASE', value: null }] },
  ],
  'active_skill_base_physical_damage_%_to_convert_to_chaos': [
    { mods: [{ name: 'SkillPhysicalDamageConvertToChaos', type: 'BASE', value: null }] },
  ],
  'attack_speed_+%': [
    { mods: [{ name: 'Speed', type: 'INC', value: null, flags: ModFlag.Attack }] },
  ],
  'active_skill_attack_speed_+%_final': [
    { mods: [{ name: 'Speed', type: 'MORE', value: null, flags: ModFlag.Attack }] },
  ],
  'active_skill_critical_strike_chance_+%_final': [
    { mods: [{ name: 'CritChance', type: 'MORE', value: null }] },
  ],
  'base_chance_to_inflict_bleeding_%': [
    { mods: [{ name: 'BleedChance', type: 'BASE', value: null }] },
  ],
  'base_chance_to_poison_on_hit_%': [
    { mods: [{ name: 'PoisonChance', type: 'BASE', value: null }] },
  ],
  'base_chance_to_ignite_%': [
    { mods: [{ name: 'EnemyIgniteChance', type: 'BASE', value: null }] },
  ],
  'base_reduce_enemy_fire_resistance_%': [
    { mods: [{ name: 'FirePenetration', type: 'BASE', value: null }] },
  ],
  'base_reduce_enemy_cold_resistance_%': [
    { mods: [{ name: 'ColdPenetration', type: 'BASE', value: null }] },
  ],
  deal_no_elemental_damage: [
    {
      mods: [
        { name: 'DealNoFire', type: 'FLAG', value: true },
        { name: 'DealNoCold', type: 'FLAG', value: true },
        { name: 'DealNoLightning', type: 'FLAG', value: true },
      ],
    },
  ],
  base_deal_no_chaos_damage: [
    { mods: [{ name: 'DealNoChaos', type: 'FLAG', value: true }] },
  ],
  cannot_inflict_elemental_ailments: [
    { mods: [{ name: 'CannotIgnite', type: 'FLAG', value: true }, { name: 'CannotShock', type: 'FLAG', value: true }] },
  ],
  'supported_minion_skill_gem_level_+': [
    {
      mods: [
        {
          name: 'GemLevel',
          type: 'BASE',
          value: null,
          tags: [{ type: 'SkillType', skillType: SkillType.Minion }],
        },
      ],
    },
  ],
};

export function getWeaponModFlags(weaponType: string | undefined): number {
  switch (weaponType) {
    case 'Bow':
      return or64(ModFlag.Weapon, ModFlag.Bow, ModFlag.WeaponRanged, ModFlag.Weapon2H);
    case 'Crossbow':
      return or64(ModFlag.Weapon, ModFlag.Crossbow, ModFlag.WeaponRanged, ModFlag.Weapon2H);
    case 'One Hand Mace':
    case 'Mace':
      return or64(ModFlag.Weapon, ModFlag.Mace, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    case 'Two Hand Mace':
      return or64(ModFlag.Weapon, ModFlag.Mace, ModFlag.WeaponMelee, ModFlag.Weapon2H);
    case 'Staff':
    case 'Warstaff':
    case 'Quarterstaff':
      return or64(ModFlag.Weapon, ModFlag.Staff, ModFlag.WeaponMelee, ModFlag.Weapon2H);
    case 'One Hand Sword':
    case 'Sword':
      return or64(ModFlag.Weapon, ModFlag.Sword, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    case 'Two Hand Sword':
      return or64(ModFlag.Weapon, ModFlag.Sword, ModFlag.WeaponMelee, ModFlag.Weapon2H);
    case 'One Hand Axe':
    case 'Axe':
      return or64(ModFlag.Weapon, ModFlag.Axe, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    case 'Two Hand Axe':
      return or64(ModFlag.Weapon, ModFlag.Axe, ModFlag.WeaponMelee, ModFlag.Weapon2H);
    case 'Spear':
      return or64(ModFlag.Weapon, ModFlag.Spear, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    case 'Flail':
      return or64(ModFlag.Weapon, ModFlag.Flail, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    case 'Dagger':
      return or64(ModFlag.Weapon, ModFlag.Dagger, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    case 'Claw':
      return or64(ModFlag.Weapon, ModFlag.Claw, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    case 'Wand':
      return or64(ModFlag.Weapon, ModFlag.Wand, ModFlag.WeaponRanged, ModFlag.Weapon1H);
    case 'Sceptre':
      return or64(ModFlag.Weapon, ModFlag.Mace, ModFlag.WeaponMelee, ModFlag.Weapon1H);
    default:
      return ModFlag.Unarmed;
  }
}

// Ported from src/Modules/CalcActiveSkill.lua#L80-L140 @ bb52d6b
export function applySkillStatsToModList(
  stats: Record<string, number>,
  grantedEffect: GrantedEffectDef,
  statSet: SkillStatSet | undefined,
  skills: SkillsPack,
  modList: ModList,
  sourceLabel: string,
): void {
  if (grantedEffect.baseMods) {
    for (const baseMod of grantedEffect.baseMods) {
      const cloned = cloneMod(baseMod);
      setSource(cloned, sourceLabel);
      modList.addMod(cloned);
    }
  }

  const statSetMap = (
    statSet as unknown as { statMap?: Record<string, StatMapEntry[]> } | undefined
  )?.statMap;

  for (const [statName, statValue] of Object.entries(stats)) {
    if (statValue === 0) continue;

    const entries =
      statSetMap?.[statName] ??
      grantedEffect.statMap?.[statName] ??
      skills.skillStatMap?.[statName] ??
      FALLBACK_STAT_MAP[statName];

    if (!entries || entries.length === 0) continue;

    for (const entry of entries) {
      if (!entry.mods || entry.mods.length === 0) continue;
      const computedVal =
        entry.value !== undefined && entry.value !== null
          ? entry.value
          : (statValue * (entry.mult ?? 1)) / (entry.div ?? 1);

      for (const modDef of entry.mods) {
        const finalVal =
          modDef.value !== undefined && modDef.value !== null
            ? modDef.value
            : computedVal;
        const mod: Mod = {
          name: modDef.name,
          type: modDef.type,
          value: finalVal,
          source: sourceLabel,
          flags: modDef.flags ?? 0,
          keywordFlags: modDef.keywordFlags ?? 0,
          tags: modDef.tags ? modDef.tags.map((t) => ({ ...t })) : [],
        };
        modList.addMod(mod);
      }
    }
  }
}

/**
 * Applies persistent Spirit reservation buffs (e.g. Archmage) to `env.modDB`
 * when enabled in skill groups or config and Spirit allows.
 */
export function applySpiritBuffs(
  env: CalcEnv,
  spiritUnreserved: number,
  mana: number,
): void {
  const { activeSkillGroups, config, skills, modDB } = env;
  let archmageGem: Gem | undefined;
  for (const group of activeSkillGroups) {
    if (group.enabled === false) continue;
    for (const gem of group.gems) {
      if (gem.enabled === false) continue;
      if (
        gem.skillId === 'ArchmagePlayer' ||
        gem.gemId === 'Archmage' ||
        gem.gemId === 'Metadata/Items/Gems/SkillGemArchmage'
      ) {
        archmageGem = gem;
        break;
      }
    }
    if (archmageGem) break;
  }

  if (
    (archmageGem || config['enableArchmage']) &&
    (spiritUnreserved >= 0 || config['ignoreSpiritLimit'])
  ) {
    const amDef = skills.skills['ArchmagePlayer'];
    const amLvl = archmageGem?.level ?? 20;
    const amQual = archmageGem?.quality ?? 0;
    const baseGainPer100 =
      amDef?.constantStats?.find((c) => c[0].includes('gain_as_lightning'))?.[1] ?? 4;
    const gainPer100 = baseGainPer100 + amQual * 0.05;
    modDB.newMod(
      'DamageGainAsLightning',
      'BASE',
      gainPer100,
      `Buff: Archmage (Lv ${amLvl})`,
      ModFlag.Spell,
      0,
      { type: 'PerStat', stat: 'Mana', div: 100 },
    );
    const extraManaPermyriad = amDef?.levels?.[String(amLvl)]?.values?.[0] ?? 600;
    const extraManaCost = Math.ceil((mana * extraManaPermyriad) / 10000);
    if (extraManaCost > 0) {
      modDB.newMod(
        'ManaCost',
        'BASE',
        extraManaCost,
        `Buff: Archmage (Lv ${amLvl})`,
        ModFlag.Spell,
      );
    }
  }
}

export interface ActiveSkillResult {
  activeGemInstance?: Gem;
  activeGemDef?: GemDef;
  activeEffectDef: GrantedEffectDef;
  activeStatSet?: SkillStatSet;
  activeSkillId: string;
  activeSkillName: string;
  baseFlags: Record<string, boolean>;
  skillTypes: Record<number, boolean>;
  modFlags: number;
  keywordFlags: number;
  skillModList: ModList;
  skillCfg: ModCfg;
  supportedGemNames: string[];
  effectiveGemLevel: number;
  effectiveGemQuality: number;
  activeLevelData?: SkillLevelData;
}

/**
 * Resolves the main active skill, compatible support gems, skill flags/keywords,
 * effective gem level/quality, and builds the active `skillModList`.
 *
 * // Ported from src/Modules/CalcActiveSkill.lua#L550-L850 @ bb52d6b
 */
export function resolveActiveSkill(env: CalcEnv): ActiveSkillResult {
  const { build, activeSkillGroups: groups, skills, modDB, player } = env;

  const mainGroupIndex = Math.max(0, (build.mainSocketGroup ?? 1) - 1);
  let mainGroup: SkillGroup | undefined = groups[mainGroupIndex];
  if (!mainGroup || mainGroup.enabled === false) {
    mainGroup = groups.find((g) => g.enabled !== false && g.gems.length > 0) ?? mainGroup;
  }

  // Find active gem and support gems in mainGroup
  let activeGemInstance: Gem | undefined;
  let activeGemDef: GemDef | undefined;
  let activeEffectDef: GrantedEffectDef | undefined;
  const candidateSupports: Array<{
    gem: Gem;
    gemDef?: GemDef;
    effectDef: GrantedEffectDef;
  }> = [];

  if (mainGroup && mainGroup.enabled !== false) {
    const activeCandidates: Array<{
      gem: Gem;
      gemDef?: GemDef;
      effectDef?: GrantedEffectDef;
    }> = [];

    for (const gem of mainGroup.gems) {
      if (gem.enabled === false) continue;
      const { gemDef, effectDef } = resolveGemAndEffect(gem, skills);
      const isSupport = Boolean(
        effectDef?.support || gemDef?.tags?.['support'] || gemDef?.tags?.['Support'],
      );
      if (isSupport && effectDef) {
        candidateSupports.push({ gem, gemDef, effectDef });
      } else if (!isSupport) {
        activeCandidates.push({ gem, gemDef, effectDef });
      }
    }

    const wantedActiveIdx = Math.max(0, (mainGroup.mainActiveSkill ?? 1) - 1);
    const chosenActive = activeCandidates[wantedActiveIdx] ?? activeCandidates[0];
    if (chosenActive) {
      activeGemInstance = chosenActive.gem;
      activeGemDef = chosenActive.gemDef;
      activeEffectDef = chosenActive.effectDef;
    }
  }

  // Fallback to ArcPlayer Level 1 if no active skill is present
  if (!activeEffectDef) {
    activeEffectDef = skills.skills['ArcPlayer'] ?? {
      id: 'ArcPlayer',
      name: 'Arc',
      castTime: 1.1,
      skillTypes: {
        [SkillType.Spell]: true,
        [SkillType.Projectile]: true,
        [SkillType.Damage]: true,
        [SkillType.Chains]: true,
        [SkillType.Lightning]: true,
      },
      qualityStats: [['number_of_chains', 0.1]],
      levels: {
        '1': { levelRequirement: 0, critChance: 9, cost: { Mana: 8 }, values: [] },
      },
      statSets: [
        {
          label: 'Arc',
          baseEffectiveness: 1.75,
          incrementalEffectiveness: 0.13,
          damageIncrementalEffectiveness: 0.0082,
          baseFlags: { spell: true, chaining: true, projectile: true },
          constantStats: [
            ['arc_damage_+%_final_from_infusion_consumption', 200],
            ['arc_chains_gained_from_infusion_consumption', 6],
            ['shock_effect_+%', 50],
          ],
          stats: [
            'spell_minimum_base_lightning_damage',
            'spell_maximum_base_lightning_damage',
            'number_of_chains',
          ],
          levels: {
            '1': {
              levelRequirement: 0,
              statInterpolation: [1, 1, 1],
              actorLevel: 1,
              values: [1, 13, 5],
            },
          },
        },
      ],
    };
  }
  if (!activeGemDef && skills.gems['Arc'] && activeEffectDef.id === 'ArcPlayer') {
    activeGemDef = skills.gems['Arc'];
  }

  const activeSkillId = activeEffectDef.id;
  const activeSkillName = activeEffectDef.name || activeGemDef?.name || 'Arc';
  const activeStatSet: SkillStatSet | undefined = activeEffectDef.statSets?.[0];
  const baseFlags = activeStatSet?.baseFlags ?? {
    spell: true,
    projectile: true,
    chaining: true,
  };

  // Build skillTypes table and filter compatible support gems
  const skillTypes: Record<number, boolean> = {};
  if (activeEffectDef.skillTypes) {
    for (const [k, v] of Object.entries(activeEffectDef.skillTypes)) {
      if (v) skillTypes[Number(k)] = true;
    }
  }
  if (Object.keys(skillTypes).length === 0) {
    skillTypes[SkillType.Spell] = true;
    skillTypes[SkillType.Damage] = true;
    skillTypes[SkillType.Projectile] = true;
    skillTypes[SkillType.Chains] = true;
    skillTypes[SkillType.Lightning] = true;
  }

  // Two-pass support compatibility (mirrors CalcActiveSkill.lua#L185-L231)
  const acceptedSupports: Array<{
    gem: Gem;
    gemDef?: GemDef;
    effectDef: GrantedEffectDef;
  }> = [];
  const pendingSupports = [...candidateSupports];
  let addedNewSupport = true;
  while (addedNewSupport) {
    addedNewSupport = false;
    for (let i = 0; i < pendingSupports.length; i++) {
      const sup = pendingSupports[i]!;
      if (canGrantedEffectSupportActiveSkill(sup.effectDef, skillTypes)) {
        if (sup.effectDef.addSkillTypes) {
          for (const st of sup.effectDef.addSkillTypes) {
            if (!skillTypes[st]) {
              skillTypes[st] = true;
              addedNewSupport = true;
            }
          }
        }
      }
    }
  }
  for (const sup of candidateSupports) {
    if (canGrantedEffectSupportActiveSkill(sup.effectDef, skillTypes)) {
      acceptedSupports.push(sup);
    }
  }

  const skillModList = new ModList(modDB, player);

  // Build skillCfg flags and keywordFlags (CalcActiveSkill.lua#L580-L664)
  let modFlags: number = ModFlag.Hit;
  if (baseFlags['attack'] || skillTypes[SkillType.Attack]) {
    modFlags = or64(modFlags, ModFlag.Attack, getWeaponModFlags(player.weaponData1?.type));
  } else {
    modFlags = or64(modFlags, ModFlag.Cast);
    if (baseFlags['spell'] || skillTypes[SkillType.Spell]) {
      modFlags = or64(modFlags, ModFlag.Spell);
    }
  }
  if (baseFlags['projectile'] || skillTypes[SkillType.Projectile]) {
    modFlags = or64(modFlags, ModFlag.Projectile);
  }
  if (baseFlags['area'] || skillTypes[SkillType.Area]) {
    modFlags = or64(modFlags, ModFlag.Area);
  }
  if (baseFlags['melee'] || skillTypes[SkillType.Melee]) {
    modFlags = or64(modFlags, ModFlag.Melee, ModFlag.MeleeHit);
  }

  let keywordFlags: number = KeywordFlag.Hit;
  if (skillTypes[SkillType.Spell] || baseFlags['spell']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Spell);
  }
  if (skillTypes[SkillType.Attack] || baseFlags['attack']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Attack);
  }
  if (skillTypes[SkillType.Minion] || baseFlags['minion']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Minion);
  }
  if (skillTypes[SkillType.Lightning] || activeGemDef?.tags?.['lightning']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Lightning);
  }
  if (skillTypes[SkillType.Fire] || activeGemDef?.tags?.['fire']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Fire);
  }
  if (skillTypes[SkillType.Cold] || activeGemDef?.tags?.['cold']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Cold);
  }
  if (skillTypes[SkillType.Physical] || activeGemDef?.tags?.['physical']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Physical);
  }
  if (skillTypes[SkillType.Chaos] || activeGemDef?.tags?.['chaos']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Chaos);
  }

  const skillCfg: ModCfg = {
    flags: modFlags,
    keywordFlags,
    skillName: activeSkillName,
    skillId: activeSkillId,
    skillTypes,
    skillPart: 1,
    skillGem: {
      tagList: activeGemDef?.tags ?? {
        intelligence: true,
        spell: true,
        chaining: true,
        lightning: true,
        grants_active_skill: true,
      },
    },
    skillCond: {},
  };

  // Evaluate support gems first so any +GemLevel / +GemQuality from supports apply to the active skill
  const supportedGemNames: string[] = [];
  for (const sup of acceptedSupports) {
    const supName =
      sup.gemDef?.name || sup.effectDef.name || sup.gem.nameSpec || sup.effectDef.id;
    supportedGemNames.push(supName);
    const supLevel = Math.max(1, Math.min(40, sup.gem.level ?? 1));
    const supQuality = Math.max(0, sup.gem.quality ?? 0);
    const supStatSet = sup.effectDef.statSets?.[0];
    const supStats = buildSkillInstanceStats(
      supLevel,
      supQuality,
      sup.effectDef,
      supStatSet,
      skills,
    );
    applySkillStatsToModList(
      supStats,
      sup.effectDef,
      supStatSet,
      skills,
      skillModList,
      `Support: ${supName}`,
    );

    const supEffectLevel =
      resolveLevelData(sup.effectDef.levels, supLevel) ??
      resolveLevelData(supStatSet?.levels, supLevel);
    if (supEffectLevel) {
      const anyLevel = supEffectLevel as unknown as Record<string, unknown>;
      if (
        typeof anyLevel['manaMultiplier'] === 'number' &&
        anyLevel['manaMultiplier'] !== 0
      ) {
        skillModList.newMod(
          'SupportManaMultiplier',
          'MORE',
          anyLevel['manaMultiplier'],
          `Support: ${supName}`,
        );
      }
      if (
        typeof anyLevel['costMultiplier'] === 'number' &&
        anyLevel['costMultiplier'] !== 0
      ) {
        skillModList.newMod(
          'SupportManaMultiplier',
          'MORE',
          anyLevel['costMultiplier'],
          `Support: ${supName}`,
        );
      }
    }
  }

  // Compute effective active gem level & quality
  const rawGemLevel = activeGemInstance?.level ?? 1;
  const gemLevelStatNames = ['GemLevel', 'AllGemLevel'];
  if (skillTypes[SkillType.Spell] || baseFlags['spell']) gemLevelStatNames.push('SpellLevel');
  if (skillTypes[SkillType.Attack] || baseFlags['attack']) gemLevelStatNames.push('AttackGemLevel');
  if (skillTypes[SkillType.Melee] || baseFlags['melee']) gemLevelStatNames.push('MeleeGemLevel');
  if (skillTypes[SkillType.Projectile] || baseFlags['projectile']) gemLevelStatNames.push('ProjectileGemLevel');
  if (skillTypes[SkillType.Minion] || baseFlags['minion']) gemLevelStatNames.push('MinionGemLevel');
  if (skillTypes[SkillType.Lightning] || activeGemDef?.tags?.['lightning']) gemLevelStatNames.push('LightningGemLevel');
  if (skillTypes[SkillType.Fire] || activeGemDef?.tags?.['fire']) gemLevelStatNames.push('FireGemLevel');
  if (skillTypes[SkillType.Cold] || activeGemDef?.tags?.['cold']) gemLevelStatNames.push('ColdGemLevel');
  if (skillTypes[SkillType.Physical] || activeGemDef?.tags?.['physical']) gemLevelStatNames.push('PhysicalGemLevel');
  if (skillTypes[SkillType.Chaos] || activeGemDef?.tags?.['chaos']) gemLevelStatNames.push('ChaosGemLevel');
  const addedGemLevel = skillModList.sum('BASE', skillCfg, ...gemLevelStatNames);
  const effectiveGemLevel = Math.max(
    1,
    Math.min(40, Math.round(rawGemLevel + addedGemLevel)),
  );

  const rawGemQuality = activeGemInstance?.quality ?? 0;
  const addedGemQuality = skillModList.sum('BASE', skillCfg, 'GemQuality');
  const effectiveGemQuality = Math.max(0, rawGemQuality + addedGemQuality);

  // Evaluate active skill stats and map into skillModList
  const activeStats = buildSkillInstanceStats(
    effectiveGemLevel,
    effectiveGemQuality,
    activeEffectDef,
    activeStatSet,
    skills,
  );
  applySkillStatsToModList(
    activeStats,
    activeEffectDef,
    activeStatSet,
    skills,
    skillModList,
    `Skill: ${activeSkillName}`,
  );

  const effectLevelData = resolveLevelData(activeEffectDef.levels, effectiveGemLevel);
  const statSetLevelData = resolveLevelData(activeStatSet?.levels, effectiveGemLevel);
  const activeLevelData =
    effectLevelData || statSetLevelData
      ? {
          ...(statSetLevelData ?? { levelRequirement: 0, values: [] }),
          ...(effectLevelData ?? {}),
        }
      : undefined;

  return {
    activeGemInstance,
    activeGemDef,
    activeEffectDef,
    activeStatSet,
    activeSkillId,
    activeSkillName,
    baseFlags,
    skillTypes,
    modFlags,
    keywordFlags,
    skillModList,
    skillCfg,
    supportedGemNames,
    effectiveGemLevel,
    effectiveGemQuality,
    activeLevelData,
  };
}
