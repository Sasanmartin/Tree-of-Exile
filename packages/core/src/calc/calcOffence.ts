// Ported from src/Modules/CalcSetup.lua#L956-L1150, src/Modules/CalcPerform.lua#L480-L650, src/Modules/CalcActiveSkill.lua#L550-L850, and src/Modules/CalcOffence.lua#L1-L4600 @ bb52d6b

import type { Build, Gem, SkillGroup, TreeSpec } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import {
  getActiveClass,
  getDefaultAttributeForClass,
  getNodeAttributeChoice,
  resolveSwitchableNode,
} from '../tree/passiveSpec';
import {
  and64,
  floor,
  KeywordFlag,
  ModFlag,
  or64,
  round,
  SkillType,
  type CalcSnapshot,
  type GemDef,
  type GrantedEffectDef,
  type ItemsPack,
  type Mod,
  type ModCfg,
  type ModTag,
  type ParsedItem,
  type SkillLevelData,
  type SkillStatSet,
  type SkillsPack,
  type StatBreakdown,
  type StatMapEntry,
  type UnsupportedModLine,
} from './types';
import {
  buildStatBreakdown,
  calcMod,
  calcMods,
  calcVal,
  cloneMod,
  createMod,
  ModDB,
  ModList,
  setSource,
  type ModActor,
  type ModStore,
} from './modStore';
import { parseModLines } from './modParser';
import { parseItem } from './item';
import { calcHitChance, calculateDefence } from './calcDefence';

const DMG_TYPES = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos'] as const;
type DamageType = (typeof DMG_TYPES)[number];

const IS_ELEMENTAL: Record<DamageType, boolean> = {
  Physical: false,
  Lightning: true,
  Cold: true,
  Fire: true,
  Chaos: false,
};

const ITEM_METADATA_PREFIXES = [
  'rarity:',
  'unique id:',
  'item level:',
  'quality:',
  'levelreq:',
  'sockets:',
  'implicits:',
  'radius:',
  'limited to:',
  'variant:',
  'selected variant:',
  'has alt variant',
  'league:',
  'source:',
  'crafted:',
  'prefix:',
  'suffix:',
  'catalyst:',
  'catalystquality:',
  'talisman tier:',
  'cluster jewel',
  'requires ',
  'charm slots:',
  'weapon range:',
  'physical damage:',
  'elemental damage:',
  'chaos damage:',
  'critical hit chance:',
  'critical strike chance:',
  'attacks per second:',
  'reload time:',
  'block chance:',
  'armour:',
  'evasion:',
  'evasion rating:',
  'energy shield:',
  'spirit:',
];

const ITEM_FOOTER_LINES = new Set([
  'corrupted',
  'unidentified',
  'mirrored',
  'split',
  'synthesised',
  'fractured item',
  'searing exarch item',
  'eater of worlds item',
]);

// Ported from src/Classes/Item.lua#L180-L360 @ bb52d6b
export function extractItemModLines(raw: string): {
  itemName: string;
  statLines: string[];
  baseEnergyShield: number;
} {
  const rawLines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^-+$/.test(l));

  let itemName = 'Equipped Item';
  let baseEnergyShield = 0;

  for (const line of rawLines) {
    const esMatch = /^Energy Shield:\s*(\d+)/i.exec(line);
    if (esMatch) {
      baseEnergyShield = Number(esMatch[1]) || 0;
    }
  }

  const hasRarity = rawLines.length > 0 && /^Rarity:/i.test(rawLines[0]!);
  if (hasRarity && rawLines.length > 1) {
    const candidateName = rawLines[1]!.replace(/^(\{[^}]*\})+/g, '').trim();
    if (candidateName && !ITEM_METADATA_PREFIXES.some((p) => candidateName.toLowerCase().startsWith(p))) {
      itemName = candidateName;
    }
  }

  const implicitsIndex = rawLines.findIndex((l) => /^Implicits:\s*\d+/i.test(l));
  const candidateModLines =
    implicitsIndex >= 0 ? rawLines.slice(implicitsIndex + 1) : rawLines;

  const statLines: string[] = [];
  let nonStatHeaderLinesSkipped = 0;

  for (let i = 0; i < candidateModLines.length; i++) {
    const rawLine = candidateModLines[i]!;
    if (implicitsIndex < 0 && i === 0 && hasRarity) {
      continue;
    }
    const cleaned = rawLine.replace(/^(\{[^}]*\})+/g, '').trim();
    if (!cleaned) continue;

    const lower = cleaned.toLowerCase();
    if (ITEM_FOOTER_LINES.has(lower)) continue;
    if (ITEM_METADATA_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
      continue;
    }

    // If there was no "Implicits:" divider after "Rarity:", up to 2 non-numeric lines right after Rarity are item name / base type
    if (
      implicitsIndex < 0 &&
      hasRarity &&
      nonStatHeaderLinesSkipped < 2 &&
      !/\d/.test(cleaned) &&
      !lower.includes('cannot ') &&
      !lower.includes('never ') &&
      !lower.includes('always ') &&
      !lower.includes('lucky')
    ) {
      nonStatHeaderLinesSkipped++;
      continue;
    }

    statLines.push(cleaned);
  }

  return { itemName, statLines, baseEnergyShield };
}

// Ported from src/Modules/CalcTools.lua#L81-L105 @ bb52d6b
function doesTypeExpressionMatch(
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
function canGrantedEffectSupportActiveSkill(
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

function resolveGemAndEffect(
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
        queryIds.some((q) => candName === `${q} support` || candName.replace(/\s+support$/, '') === q)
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

function resolveLevelData(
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
function buildSkillInstanceStats(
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

const FALLBACK_STAT_MAP: Record<string, StatMapEntry[]> = {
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
    { mods: [{ name: 'Damage', type: 'MORE', value: null, flags: ModFlag.Spell | ModFlag.Hit }] },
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
};

// Ported from src/Modules/CalcActiveSkill.lua#L80-L140 @ bb52d6b
function applySkillStatsToModList(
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

  const statSetMap = (statSet as unknown as { statMap?: Record<string, StatMapEntry[]> } | undefined)?.statMap;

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

// Ported from src/Modules/CalcOffence.lua#L70-L103 @ bb52d6b
function processDamageConversion(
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
  const unsupportedMods: UnsupportedModLine[] = [];

  // =========================================================================
  // Step 1: CalcSetup — Initialize Player & Enemy ModDB, Passives, Items, Config
  // =========================================================================
  const playerOutput: Record<string, number> = {};
  const enemyOutput: Record<string, number> = {};
  const player: ModActor = { output: playerOutput };
  const enemy: ModActor = { output: enemyOutput };
  player.enemy = enemy;
  player.player = player;
  enemy.player = player;
  enemy.enemy = enemy;

  const modDB = new ModDB(undefined, player);
  const enemyDB = new ModDB(undefined, enemy);
  player.modDB = modDB;
  enemy.modDB = enemyDB;

  if (skills.highPrecisionMods) {
    modDB.highPrecisionMods = skills.highPrecisionMods;
    enemyDB.highPrecisionMods = skills.highPrecisionMods;
  }

  const specIndex = Math.min(
    Math.max(0, build.activeSpec ?? 0),
    Math.max(0, build.specs.length - 1),
  );
  const activeSpec: TreeSpec | undefined = build.specs[specIndex] ?? build.specs[0];
  const activeClass = activeSpec ? getActiveClass(tree, activeSpec) : undefined;
  const defaultAttr = getDefaultAttributeForClass(activeClass);

  const baseStr = activeClass?.baseStr ?? 7;
  const baseDex = activeClass?.baseDex ?? 7;
  const baseInt = activeClass?.baseInt ?? 15;

  // Base character attributes & constants (CalcSetup.lua#L956-L1025)
  modDB.newMod('Str', 'BASE', baseStr, 'Base');
  modDB.newMod('Dex', 'BASE', baseDex, 'Base');
  modDB.newMod('Int', 'BASE', baseInt, 'Base');

  const charLevel = Math.max(1, Math.min(100, Math.round(build.level || 1)));
  modDB.multipliers['Level'] = charLevel;
  playerOutput['Level'] = charLevel;

  const lifePerLevel = skills.characterConstants?.['life_per_level'] ?? 12;
  const manaPerLevel = skills.characterConstants?.['mana_per_level'] ?? 4;
  const baseCritBonus =
    skills.characterConstants?.['base_critical_hit_damage_bonus'] ?? 100;

  const cfgMap = build.config ?? {};
  const resistPenalty =
    typeof cfgMap['resistancePenalty'] === 'number' ? cfgMap['resistancePenalty'] : -60;

  modDB.newMod('Life', 'BASE', lifePerLevel, 'Base', {
    type: 'Multiplier',
    var: 'Level',
    base: 16,
  });
  modDB.newMod('Mana', 'BASE', manaPerLevel, 'Base', {
    type: 'Multiplier',
    var: 'Level',
    base: 30,
  });
  modDB.newMod('Spirit', 'BASE', 0, 'Base');
  modDB.newMod('CritMultiplier', 'BASE', baseCritBonus, 'Base');
  modDB.newMod('CritChanceCap', 'BASE', 100, 'Base');
  modDB.newMod('FireResist', 'BASE', resistPenalty, 'Base');
  modDB.newMod('ColdResist', 'BASE', resistPenalty, 'Base');
  modDB.newMod('LightningResist', 'BASE', resistPenalty, 'Base');
  modDB.newMod('ChaosResist', 'BASE', 0, 'Base');
  modDB.newMod('FireResistMax', 'BASE', 75, 'Base');
  modDB.newMod('ColdResistMax', 'BASE', 75, 'Base');
  modDB.newMod('LightningResistMax', 'BASE', 75, 'Base');
  modDB.newMod('ChaosResistMax', 'BASE', 75, 'Base');
  modDB.newMod('BaseBlockChanceMax', 'BASE', 75, 'Base');
  modDB.newMod('PowerChargesMax', 'BASE', 3, 'Base');
  modDB.newMod('FrenzyChargesMax', 'BASE', 3, 'Base');
  modDB.newMod('EnduranceChargesMax', 'BASE', 3, 'Base');
  modDB.newMod('ProjectileCount', 'BASE', 1, 'Base');

  // Default conditions
  modDB.conditions['Buffed'] = true;
  modDB.conditions['Combat'] = true;
  modDB.conditions['Effective'] = true;
  const activeWeaponSet: 1 | 2 = build.activeWeaponSet === 2 ? 2 : 1;
  modDB.conditions[`WeaponSet${activeWeaponSet}`] = true;

  // Apply build.config toggles & numeric inputs
  for (const [key, val] of Object.entries(cfgMap)) {
    if (typeof val === 'boolean') {
      modDB.conditions[key] = val;
    } else if (typeof val === 'number') {
      modDB.multipliers[key] = val;
    }
  }

  if (cfgMap['ArcLightningInfused']) {
    modDB.conditions['ArcLightningInfused'] = true;
  }
  if (cfgMap['enemyIsShocked']) {
    enemyDB.conditions['Shocked'] = true;
    modDB.conditions['EnemyShocked'] = true;
    modDB.conditions['ShockedEnemy'] = true;
  }
  if (cfgMap['usePowerCharges']) {
    modDB.conditions['UsePowerCharges'] = true;
    modDB.conditions['HavePowerCharge'] = true;
  }
  if (cfgMap['useFrenzyCharges']) {
    modDB.conditions['UseFrenzyCharges'] = true;
    modDB.conditions['HaveFrenzyCharge'] = true;
  }
  if (cfgMap['useEnduranceCharges']) {
    modDB.conditions['UseEnduranceCharges'] = true;
    modDB.conditions['HaveEnduranceCharge'] = true;
  }
  if (cfgMap['arcaneSurge'] || modDB.conditions['ArcaneSurge']) {
    modDB.conditions['ArcaneSurge'] = true;
    modDB.conditions['HaveArcaneSurge'] = true;
    modDB.conditions['arcaneSurge'] = true;
  }
  if (typeof cfgMap['enemyLightningResist'] === 'number' && cfgMap['enemyLightningResist'] !== 0) {
    enemyDB.newMod('LightningResist', 'BASE', cfgMap['enemyLightningResist'], 'Config');
  }

  // Collect allocated passive tree nodes
  if (activeSpec) {
    const ws1 = new Set(activeSpec.weaponSet1 ?? []);
    const ws2 = new Set(activeSpec.weaponSet2 ?? []);
    const activeWeaponSet = build.activeWeaponSet ?? 1;

    for (const nodeId of activeSpec.nodes) {
      const isGlobal = !ws1.has(nodeId) && !ws2.has(nodeId);
      const isActiveSet =
        isGlobal ||
        (activeWeaponSet === 1 && ws1.has(nodeId)) ||
        (activeWeaponSet === 2 && ws2.has(nodeId));
      if (!isActiveSet) continue;

      const rawNode = tree.nodes[String(nodeId)];
      if (!rawNode || rawNode.isOnlyImage || rawNode.type === 'OnlyImage') {
        continue;
      }
      if (
        (rawNode.type === 'ClassStart' ||
          rawNode.type === 'AscendClassStart' ||
          rawNode.isAscendancyStart) &&
        (!rawNode.stats || rawNode.stats.length === 0)
      ) {
        continue;
      }

      const normalizedSpec: TreeSpec = {
        ...activeSpec,
        attributeOverrides: activeSpec.attributeOverrides ?? {
          str: [],
          dex: [],
          int: [],
        },
      };
      const node =
        resolveSwitchableNode(tree, normalizedSpec, rawNode) ?? rawNode;
      const source = `Tree: ${node.name || node.id}`;

      if (node.isAttribute) {
        const choice =
          getNodeAttributeChoice(normalizedSpec, nodeId) ?? defaultAttr;
        const attrStat =
          choice === 'str' ? 'Str' : choice === 'dex' ? 'Dex' : 'Int';
        modDB.newMod(attrStat, 'BASE', 5, source);
      } else if (node.stats && node.stats.length > 0) {
        const parsed = parseModLines(node.stats, source);
        modDB.addList(parsed.mods);
        if (parsed.unsupported.length > 0) {
          unsupportedMods.push(...parsed.unsupported);
        }
      }
    }
  }

  // Collect equipped items from activeItemSet with strict Weapon Set 1 / 2 swapping
  const equippedBySlot: Record<string, ParsedItem> = {};
  const itemSetIndex = Math.min(
    Math.max(0, build.activeItemSet ?? 0),
    Math.max(0, (build.itemSets?.length ?? 1) - 1),
  );
  const activeItemSet = build.itemSets?.[itemSetIndex] ?? build.itemSets?.[0];
  if (activeItemSet && activeItemSet.slots) {
    for (const [slotName, itemId] of Object.entries(activeItemSet.slots)) {
      const isSwapSlot =
        slotName === 'Weapon 1 Swap' ||
        slotName === 'Weapon 2 Swap' ||
        slotName.endsWith('Swap') ||
        slotName.includes('Weapon Set 2');
      const isPrimaryWeaponSlot = slotName === 'Weapon 1' || slotName === 'Weapon 2';

      // Strict weapon-set scoping: Set 1 uses Weapon 1/2 only; Set 2 uses Weapon 1/2 Swap only
      if (activeWeaponSet === 1 && isSwapSlot) {
        continue;
      }
      if (activeWeaponSet === 2 && isPrimaryWeaponSlot) {
        continue;
      }

      const normalizedSlot =
        activeWeaponSet === 2 && isSwapSlot
          ? slotName.replace(' Swap', '').replace(' Weapon Set 2', '').trim()
          : slotName;

      const storedItem = build.items?.[String(itemId)];
      if (!storedItem || !storedItem.raw) continue;

      const parsedItem = parseItem(storedItem.raw, itemsPack, normalizedSlot);
      equippedBySlot[normalizedSlot] = parsedItem;

      const source = `Item: ${normalizedSlot} (${parsedItem.name})`;
      modDB.addList(parsedItem.modList);

      if (parsedItem.spiritValue > 0) {
        modDB.newMod('Spirit', 'BASE', parsedItem.spiritValue, source);
      }

      if (parsedItem.unsupportedLines.length > 0) {
        for (const uLine of parsedItem.unsupportedLines) {
          unsupportedMods.push({ line: uLine, source });
        }
      }
    }
  }

  // Set Using* weapon/offhand conditions
  const mainHand = equippedBySlot['Weapon 1'];
  const offHand = equippedBySlot['Weapon 2'];
  if (mainHand) {
    if (mainHand.type) {
      modDB.conditions[`Using${mainHand.type.replace(/\s+/g, '')}`] = true;
    }
    if (mainHand.weaponData) {
      player.weaponData1 = mainHand.weaponData;
    }
  } else {
    modDB.conditions['Unarmed'] = true;
  }
  if (offHand) {
    if (offHand.type) {
      modDB.conditions[`Using${offHand.type.replace(/\s+/g, '')}`] = true;
    }
    if (offHand.weaponData) {
      player.weaponData2 = offHand.weaponData;
    }
  } else {
    modDB.conditions['OffHandIsEmpty'] = true;
  }

  // =========================================================================
  // Step 2: CalcPerform & CalcDefence — Attributes, Inherent Bonuses, Pools, Charges, Defences
  // =========================================================================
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

  const skillSetIndex = Math.min(
    Math.max(0, build.activeSkillSet ?? 0),
    Math.max(0, (build.skillSets?.length ?? 1) - 1),
  );
  const activeSkillSet = build.skillSets?.[skillSetIndex] ?? build.skillSets?.[0];
  const groups = activeSkillSet?.groups ?? [];

  const enemyLevel =
    typeof cfgMap['enemyLevel'] === 'number'
      ? cfgMap['enemyLevel']
      : Math.min(85, charLevel);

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
      'Speed',
      'MORE',
      floor(10 * surgeEffect),
      surgeSource,
      ModFlag.Cast,
    );
    modDB.newMod('ManaRegen', 'INC', floor(20 * surgeEffect), surgeSource);
  }

  // Run CalcDefence (pools incl. Eldritch Battery & CI, Armour, Evasion, ES, Resistances, Block, Spirit, EHP)
  const defence = calculateDefence({
    modDB,
    enemyDB,
    playerOutput,
    equippedBySlot,
    activeSkillGroups: groups,
    skills,
    itemsPack,
    enemyLevel,
    config: cfgMap,
  });

  // Apply Archmage persistent buff if enabled and Spirit allows
  let archmageGem: Gem | undefined;
  for (const group of groups) {
    if (group.enabled === false) continue;
    for (const gem of group.gems) {
      if (gem.enabled === false) continue;
      if (gem.skillId === 'ArchmagePlayer' || gem.gemId === 'Archmage') {
        archmageGem = gem;
        break;
      }
    }
    if (archmageGem) break;
  }
  if (
    (archmageGem || cfgMap['enableArchmage']) &&
    (defence.spiritUnreserved >= 0 || cfgMap['ignoreSpiritLimit'])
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
    const extraManaPermyriad =
      amDef?.levels?.[String(amLvl)]?.values?.[0] ?? 600;
    const extraManaCost = round((defence.mana * extraManaPermyriad) / 10000);
    if (extraManaCost > 0) {
      modDB.newMod(
        'ManaCostBase',
        'BASE',
        extraManaCost,
        `Buff: Archmage (Lv ${amLvl})`,
        ModFlag.Spell,
      );
    }
  }

  // =========================================================================
  // Step 3: CalcActiveSkill & CalcOffence — Main Skill, Supports, Offence
  // =========================================================================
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
    const chosenActive =
      activeCandidates[wantedActiveIdx] ?? activeCandidates[0];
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
    modFlags = or64(modFlags, ModFlag.Attack);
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
    modFlags = or64(modFlags, ModFlag.Melee);
  }

  let keywordFlags: number = KeywordFlag.Hit;
  if (skillTypes[SkillType.Spell] || baseFlags['spell']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Spell);
  }
  if (skillTypes[SkillType.Attack] || baseFlags['attack']) {
    keywordFlags = or64(keywordFlags, KeywordFlag.Attack);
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
    const supName = sup.gemDef?.name || sup.effectDef.name || sup.gem.nameSpec || sup.effectDef.id;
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
      if (typeof anyLevel['manaMultiplier'] === 'number' && anyLevel['manaMultiplier'] !== 0) {
        skillModList.newMod(
          'SupportManaMultiplier',
          'MORE',
          anyLevel['manaMultiplier'],
          `Support: ${supName}`,
        );
      }
      if (typeof anyLevel['costMultiplier'] === 'number' && anyLevel['costMultiplier'] !== 0) {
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
  const addedGemLevel = skillModList.sum(
    'BASE',
    skillCfg,
    'GemLevel',
    'SpellLevel',
    'LightningGemLevel',
    'AllGemLevel',
  );
  const effectiveGemLevel = Math.max(1, Math.min(40, Math.round(rawGemLevel + addedGemLevel)));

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

  const activeLevelData =
    resolveLevelData(activeEffectDef.levels, effectiveGemLevel) ??
    resolveLevelData(activeStatSet?.levels, effectiveGemLevel);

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

  // Shock effect on enemy when enemyIsShocked is enabled
  if (enemyDB.conditions['Shocked']) {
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
    const effectiveShock = Math.min(
      100,
      Math.max(0, Math.floor(baseShock * (1 + shockInc / 100) * shockMore)),
    );
    enemyDB.newMod('DamageTaken', 'INC', effectiveShock, 'Shock');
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

  // Cast Speed & Cast Time (CalcOffence.lua#L2886-L3053)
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
  const castRate = round(rawSpeed, 4);
  const castTime = castRate > 0 ? round(1 / castRate, 4) : 0;
  playerOutput['Speed'] = castRate;
  playerOutput['CastRate'] = castRate;
  playerOutput['CastTime'] = castTime;

  // Critical Hit Chance & Critical Damage Bonus (CalcOffence.lua#L3817-L4040)
  const isAttackSkill =
    Boolean(skillTypes[SkillType.Attack] || baseFlags['attack']) &&
    !Boolean(skillTypes[SkillType.Spell] || baseFlags['spell']);
  const hitChance =
    isAttackSkill && !skillModList.flag(skillCfg, 'CannotBeEvaded')
      ? calcHitChance(defence.enemyEvasion, defence.accuracy)
      : 100;
  let critChance = 0;
  let critMultiplier = 1;
  let critEffect = 1;

  if (!skillModList.flag(skillCfg, 'NeverCrit')) {
    const critOverride = skillModList.override(skillCfg, 'CritChance');
    const skillBaseCrit =
      skillModList.override(skillCfg, 'CritChanceBase') ??
      activeLevelData?.critChance ??
      9;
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

  // Base flat damage per type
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
    baseMinByType[dmgType] = rawMin * addedMult;
    baseMaxByType[dmgType] = rawMax * addedMult;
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
    return names;
  };

  let totalHitAvg = 0;
  let totalCritAvg = 0;

  for (const dmgType of DMG_TYPES) {
    if (
      skillModList.flag(skillCfg, `DealNo${dmgType}`, 'DealNoDamage') ||
      (summedBaseMin[dmgType] === 0 && summedBaseMax[dmgType] === 0)
    ) {
      continue;
    }

    const modNames = getDamageModNames(dmgType);

    const calcTypeHit = (isCrit: boolean): { min: number; max: number; avg: number } => {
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

      let hitAvg = isLucky
        ? hitMin / 3 + (2 * hitMax) / 3
        : (hitMin + hitMax) / 2;

      // Enemy resistance, penetration, and damage taken (CalcOffence.lua#L4285-L4403)
      let takenInc = enemyDB.sum(
        'INC',
        skillCfg,
        'DamageTaken',
        `${dmgType}DamageTaken`,
      );
      if (IS_ELEMENTAL[dmgType]) {
        takenInc += enemyDB.sum('INC', skillCfg, 'ElementalDamageTaken');
      }
      if (and64(modFlags, ModFlag.Projectile) !== 0) {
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

      // In PoE 2, penetration reduces resistance down to 0% (cannot penetrate below 0% unless specified)
      const effectiveResist =
        pen > 0 && resist > 0 ? Math.max(0, resist - pen) : resist - pen;
      const effMult = (1 + takenInc / 100) * takenMore * (1 - effectiveResist / 100);

      hitMin = hitMin * effMult;
      hitMax = hitMax * effMult;
      hitAvg = hitAvg * effMult;

      return { min: hitMin, max: hitMax, avg: hitAvg };
    };

    const nonCritRes = calcTypeHit(false);
    const critRes = calcTypeHit(true);

    finalMinByType[dmgType] = round(nonCritRes.min, 2);
    finalMaxByType[dmgType] = round(nonCritRes.max, 2);
    totalHitAvg += nonCritRes.avg;
    totalCritAvg += critRes.avg;
  }

  skillCfg.skillCond = { ...skillCfg.skillCond, CriticalStrike: false };

  const critChanceFraction = critChance / 100;
  const averageHit = round(
    totalHitAvg * (1 - critChanceFraction) + totalCritAvg * critChanceFraction,
    2,
  );
  const averageDamage = round((averageHit * hitChance) / 100, 2);
  const dpsMult = calcMod(skillModList, skillCfg, 'DPS');
  const totalDps = round(averageDamage * castRate * dpsMult, 2);

  // =========================================================================
  // Step 4: Build Stat Breakdowns for Inspector UI
  // =========================================================================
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
    'Cast Speed',
    ['Speed', 'CastSpeed'],
    skillCfg,
    {
      baseOverride: round(1 / (activeEffectDef.castTime ?? 1.1), 2),
      finalOverride: round(castRate, 2),
    },
  );

  const critChanceBreakdown = buildStatBreakdown(
    skillModList,
    'Critical Hit Chance',
    ['CritChance'],
    skillCfg,
    {
      baseOverride:
        (activeLevelData?.critChance ?? 9) +
        skillModList.sum('BASE', skillCfg, 'CritChance'),
      finalOverride: critChance,
    },
  );
  critChanceBreakdown.rows.unshift({
    value: activeLevelData?.critChance ?? 9,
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

  const breakdowns: Record<string, StatBreakdown> = {
    TotalDPS: totalDpsBreakdown,
    LightningDamage: lightningBreakdown,
    CastSpeed: castSpeedBreakdown,
    CritChance: critChanceBreakdown,
    CritMultiplier: critMultiBreakdown,
    Chains: chainsBreakdown,
    ManaCost: manaCostBreakdown,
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
    totalDps,
    averageHit,
    averageDamage,
    castRate: round(castRate, 2),
    castTime: round(castTime, 2),
    critChance: round(critChance, 2),
    critEffect: round(critEffect, 4),
    critMultiplier: round(critMultiplier, 2),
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
    activeSkillName,
    activeSkillId,
    supportedGems: supportedGemNames,
    breakdowns,
    unsupportedMods,
    unsupportedLineCount: unsupportedMods.length,
  };
}
