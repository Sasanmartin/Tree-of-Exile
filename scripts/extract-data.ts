// Ported from src/Data/Misc.lua, src/Modules/Data.lua, src/Data/SkillStatMap.lua, src/Data/Gems.lua, and src/Data/Skills/*.lua @ bb52d6b

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  KeywordFlag,
  ModFlag,
  or64,
  SkillType,
  type GemDef,
  type GrantedEffectDef,
  type MinionDef,
  type Mod,
  type ModTag,
  type SkillLevelData,
  type SkillStatSet,
  type SkillsPack,
  type StatMapEntry,
} from '../packages/core/src/calc/types';

const POB2_COMMIT = 'bb52d6b368307457eb9c54bb13f1829993d390b1';
const PACK_VERSION = '0_5';

// ============================================================================
// Upstream Constants (src/Data/Misc.lua & src/Modules/Data.lua @ bb52d6b)
// ============================================================================

const GAME_CONSTANTS: Record<string, number> = {
  AccuracyPerDexBase: 5,
  EvasionPerDexBase: 0,
  LifePerStrBase: 2,
  ManaPerIntBase: 2,
  LowPoolThreshold: 0.35,
  FullPoolThreshold: 0.9,
  BaseShockMagnitude: 20,
  BaseShockDuration: 4,
  BaseChillMagnitude: 30,
  BaseChillDuration: 2,
  BaseFreezeDuration: 4,
  BaseIgniteDuration: 4,
  IgniteChanceMultiplier: 20,
  BasePoisonDuration: 2,
  BaseBleedDuration: 5,
  SkillDamageBaseEffectiveness: 1,
};

const CHARACTER_CONSTANTS: Record<string, number> = {
  base_maximum_all_resistances: 75,
  base_critical_hit_damage_bonus: 100,
  base_evasion_rating: 7,
  accuracy_rating_per_level: 6,
  life_per_level: 12,
  mana_per_level: 4,
  inherent_mana_regen_percent: 4,
  unarmed_base_critical_strike_chance: 500,
  max_power_charges: 3,
  max_frenzy_charges: 3,
  max_endurance_charges: 3,
  power_charge_critical_strike_chance_per_charge: 0,
  frenzy_charge_attack_and_cast_speed_per_charge: 0,
  endurance_charge_damage_reduction_per_charge: 0,
};

const HIGH_PRECISION_MODS: Record<string, Record<string, number>> = {
  CritChance: {
    BASE: 2,
  },
  SelfCritChance: {
    BASE: 2,
  },
  LifeRegenPercent: {
    BASE: 1,
  },
  ManaRegenPercent: {
    BASE: 1,
  },
  EnergyShieldRegenPercent: {
    BASE: 1,
  },
};

const DEFAULT_HIGH_PRECISION = 2;

// ============================================================================
// Upstream SkillStatMap (src/Data/SkillStatMap.lua @ bb52d6b)
// ============================================================================

const SKILL_STAT_MAP: Record<string, StatMapEntry[]> = {
  // Base spell damage
  spell_minimum_base_lightning_damage: [
    { mods: [{ name: 'LightningMin', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_maximum_base_lightning_damage: [
    { mods: [{ name: 'LightningMax', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_minimum_base_fire_damage: [
    { mods: [{ name: 'FireMin', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_maximum_base_fire_damage: [
    { mods: [{ name: 'FireMax', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_minimum_base_cold_damage: [
    { mods: [{ name: 'ColdMin', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_maximum_base_cold_damage: [
    { mods: [{ name: 'ColdMax', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_minimum_base_physical_damage: [
    { mods: [{ name: 'PhysicalMin', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_maximum_base_physical_damage: [
    { mods: [{ name: 'PhysicalMax', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_minimum_base_chaos_damage: [
    { mods: [{ name: 'ChaosMin', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],
  spell_maximum_base_chaos_damage: [
    { mods: [{ name: 'ChaosMax', type: 'BASE', value: null, flags: ModFlag.Spell }] },
  ],

  // Added damage
  attack_minimum_added_lightning_damage: [
    { mods: [{ name: 'LightningMin', type: 'BASE', value: null, flags: 0, keywordFlags: KeywordFlag.Attack }] },
  ],
  attack_maximum_added_lightning_damage: [
    { mods: [{ name: 'LightningMax', type: 'BASE', value: null, flags: 0, keywordFlags: KeywordFlag.Attack }] },
  ],
  spell_minimum_added_lightning_damage: [
    { mods: [{ name: 'LightningMin', type: 'BASE', value: null, flags: 0, keywordFlags: KeywordFlag.Spell }] },
  ],
  spell_maximum_added_lightning_damage: [
    { mods: [{ name: 'LightningMax', type: 'BASE', value: null, flags: 0, keywordFlags: KeywordFlag.Spell }] },
  ],
  global_minimum_added_lightning_damage: [
    { mods: [{ name: 'LightningMin', type: 'BASE', value: null }] },
  ],
  global_maximum_added_lightning_damage: [
    { mods: [{ name: 'LightningMax', type: 'BASE', value: null }] },
  ],

  // Chains & Projectiles
  number_of_chains: [
    { mods: [{ name: 'BeamChainCountMax', type: 'BASE', value: null }] },
  ],
  number_of_additional_projectiles: [
    { mods: [{ name: 'ProjectileCount', type: 'BASE', value: null }] },
  ],
  'base_number_of_projectiles_+': [
    { mods: [{ name: 'ProjectileCount', type: 'BASE', value: null }] },
  ],
  'projectile_speed_+%': [
    { mods: [{ name: 'ProjectileSpeed', type: 'INC', value: null }] },
  ],
  'base_projectile_speed_+%': [
    { mods: [{ name: 'ProjectileSpeed', type: 'INC', value: null }] },
  ],

  // Speed & Duration
  'base_cast_speed_+%': [
    { mods: [{ name: 'Speed', type: 'INC', value: null, flags: ModFlag.Cast }] },
  ],
  'active_skill_cast_speed_+%_final': [
    { mods: [{ name: 'Speed', type: 'MORE', value: null, flags: ModFlag.Cast }] },
  ],
  'support_slow_cast_cast_speed_+%_final': [
    { mods: [{ name: 'Speed', type: 'MORE', value: null, flags: ModFlag.Cast }] },
  ],
  'support_slow_cast_spell_damage_+%_final': [
    { mods: [{ name: 'Damage', type: 'MORE', value: null, flags: ModFlag.Spell }] },
  ],
  base_skill_effect_duration: [
    { mods: [{ name: 'Duration', type: 'BASE', value: null }], div: 1000 },
  ],
  'skill_effect_duration_+%': [
    { mods: [{ name: 'Duration', type: 'INC', value: null }] },
  ],

  // Damage INC & MORE
  'damage_+%': [
    { mods: [{ name: 'Damage', type: 'INC', value: null }] },
  ],
  'spell_damage_+%': [
    { mods: [{ name: 'Damage', type: 'INC', value: null, flags: ModFlag.Spell }] },
  ],
  'lightning_damage_+%': [
    { mods: [{ name: 'LightningDamage', type: 'INC', value: null }] },
  ],
  'elemental_damage_+%': [
    { mods: [{ name: 'ElementalDamage', type: 'INC', value: null }] },
  ],
  'active_skill_damage_+%_final': [
    { mods: [{ name: 'Damage', type: 'MORE', value: null }] },
  ],
  'support_controlled_destruction_spell_damage_+%_final': [
    { mods: [{ name: 'Damage', type: 'MORE', value: null, flags: ModFlag.Spell | ModFlag.Hit }] },
  ],
  'support_chain_hit_damage_+%_final': [
    { mods: [{ name: 'Damage', type: 'MORE', value: null, flags: ModFlag.Hit }] },
  ],
  'support_chain_count_+%_final': [
    { mods: [{ name: 'ChainCountMax', type: 'MORE', value: null }] },
  ],
  'support_cold_and_fire_damage_+%_final': [
    {
      mods: [
        { name: 'ColdDamage', type: 'MORE', value: null },
        { name: 'FireDamage', type: 'MORE', value: null },
      ],
    },
  ],
  'non_skill_base_all_damage_%_to_gain_as_lightning': [
    { mods: [{ name: 'DamageGainAsLightning', type: 'BASE', value: null }] },
  ],
  'support_elemental_damage_+%_final_per_different_elemental_skill_used_recently': [
    {
      mods: [
        {
          name: 'ElementalDamage',
          type: 'MORE',
          value: null,
          tags: [{ type: 'Multiplier', var: 'DifferentElementalSkillsUsedRecently' }],
        },
      ],
    },
  ],
  'support_spell_rapid_fire_repeat_use_damage_+%_final': [
    { mods: [{ name: 'RepeatDamage', type: 'MORE', value: null }] },
  ],

  // Crit
  'critical_strike_chance_+%': [
    { mods: [{ name: 'CritChance', type: 'INC', value: null }] },
  ],
  'spell_critical_strike_chance_+%': [
    { mods: [{ name: 'CritChance', type: 'INC', value: null, flags: ModFlag.Spell }] },
  ],
  'base_critical_strike_multiplier_+': [
    { mods: [{ name: 'CritMultiplier', type: 'BASE', value: null }] },
  ],
  'support_critical_damage_critical_strike_chance_+%_final': [
    { mods: [{ name: 'CritChance', type: 'MORE', value: null }] },
  ],
  global_cannot_crit: [
    { mods: [{ name: 'NeverCrit', type: 'FLAG', value: true }] },
  ],
  'support_inevitable_criticals_critical_strike_chance_+%_per_second': [
    {
      mods: [
        {
          name: 'CritChance',
          type: 'INC',
          value: null,
          tags: [{ type: 'Multiplier', var: 'SecondsSinceLastCrit', limitVar: 'InevitableCritCap' }],
        },
      ],
    },
  ],
  'support_inevitable_criticals_critical_strike_chance_+%_cap': [
    { mods: [{ name: 'InevitableCritCap', type: 'BASE', value: null }] },
  ],

  // Shock & Exposure & Penetration
  'shock_effect_+%': [
    { mods: [{ name: 'EnemyShockMagnitude', type: 'INC', value: null }] },
  ],
  'base_shock_duration_+%': [
    { mods: [{ name: 'EnemyShockDuration', type: 'INC', value: null }] },
  ],
  'base_reduce_enemy_lightning_resistance_%': [
    { mods: [{ name: 'LightningPenetration', type: 'BASE', value: null }] },
  ],
  'base_lightning_damage_resistance_%': [
    { mods: [{ name: 'LightningResist', type: 'BASE', value: null }] },
  ],
  'base_resist_all_elements_%': [
    { mods: [{ name: 'ElementalResist', type: 'BASE', value: null }] },
  ],
  'base_skill_buff_all_elements_resistance_%_to_apply': [
    {
      mods: [
        {
          name: 'ElementalResist',
          type: 'BASE',
          value: null,
          tags: [{ type: 'GlobalEffect', effectType: 'Curse' }],
        },
      ],
    },
  ],

  // Gem Levels & Cost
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
  'supported_spell_skill_gem_level_+': [
    {
      mods: [
        {
          name: 'GemLevel',
          type: 'BASE',
          value: null,
          tags: [{ type: 'SkillType', skillType: SkillType.Spell }],
        },
      ],
    },
  ],
  'support_inspiration_cost_+%_final': [
    { mods: [{ name: 'Cost', type: 'MORE', value: null }] },
  ],
  'base_mana_cost_-%': [
    { mods: [{ name: 'ManaCost', type: 'INC', value: null }], mult: -1 },
  ],
  'base_reservation_efficiency_+%': [
    { mods: [{ name: 'ReservationEfficiency', type: 'INC', value: null }] },
  ],

  // Arc infusion & quality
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

  // Archmage
  archmage_max_mana_permyriad_to_add_to_non_channelled_spell_mana_cost: [
    {
      mods: [
        {
          name: 'ManaCostNoMult',
          type: 'BASE',
          value: null,
          tags: [
            { type: 'GlobalEffect', effectType: 'Buff' },
            { type: 'SkillType', skillType: SkillType.Channel, neg: true },
            { type: 'SkillType', skillType: SkillType.Spell },
            { type: 'PercentStat', stat: 'Mana', percent: 1 },
          ],
        },
      ],
      div: 100,
    },
  ],
  'archmage_all_damage_%_to_gain_as_lightning_to_grant_to_non_channelling_spells_per_100_max_mana': [
    {
      mods: [
        {
          name: 'DamageGainAsLightning',
          type: 'BASE',
          value: null,
          tags: [
            { type: 'GlobalEffect', effectType: 'Buff' },
            { type: 'SkillType', skillType: SkillType.Channel, neg: true },
            { type: 'SkillType', skillType: SkillType.Spell },
            { type: 'PerStat', stat: 'Mana', div: 100 },
          ],
        },
      ],
    },
  ],
  base_deal_no_damage: [
    { mods: [{ name: 'DealNoDamage', type: 'FLAG', value: true }] },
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

  // Weapon Attacks, Skill Conversions & Ailments (v0.2)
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
  'base_reduce_enemy_fire_resistance_%': [
    { mods: [{ name: 'FirePenetration', type: 'BASE', value: null }] },
  ],
  'base_reduce_enemy_cold_resistance_%': [
    { mods: [{ name: 'ColdPenetration', type: 'BASE', value: null }] },
  ],
  'base_chance_to_inflict_bleeding_%': [
    { mods: [{ name: 'BleedChance', type: 'BASE', value: null }] },
  ],
  'bleed_on_hit_with_attacks_%': [
    { mods: [{ name: 'BleedChance', type: 'BASE', value: null, flags: ModFlag.Attack }] },
  ],
  'base_chance_to_poison_on_hit_%': [
    { mods: [{ name: 'PoisonChance', type: 'BASE', value: null }] },
  ],
  'base_chance_to_ignite_%': [
    { mods: [{ name: 'EnemyIgniteChance', type: 'BASE', value: null }] },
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
  base_skill_show_average_damage_instead_of_dps: [
    { mods: [{ name: 'ShowAverage', type: 'FLAG', value: true }] },
  ],
};

// ============================================================================
// Level progression helper for standard 1..40 PoE 2 gem requirement & actorLevel
// ============================================================================

const LEVEL_REQ_TABLE: number[] = [
  0, 3, 6, 10, 14, 18, 22, 26, 31, 36, 41, 46, 52, 58, 64, 66, 72, 78, 84, 90,
  90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90,
];

const ACTOR_LEVEL_TABLE: number[] = [
  1, 3.4519999027252, 6.7670001983643, 10.307999610901, 14.074999809265,
  18.068000793457, 22.287000656128, 26.732000350952, 31.40299987793,
  36.299999237061, 41.423000335693, 46.771999359131, 52.34700012207,
  58.147998809814, 64.175003051758, 70.428001403809, 76.906997680664,
  83.611999511719, 90.542999267578, 97.699996948242, 105.08300018311,
  112.69200134277, 120.52700042725, 128.58799743652, 136.875,
  145.38800048828, 154.12699890137, 163.09199523926, 172.28300476074,
  181.69999694824, 191.34300231934, 201.21200561523, 211.30700683594,
  221.62800598145, 232.17500305176, 242.94799804688, 253.94700622559,
  265.17199707031, 276.62298583984, 288.29998779297,
];

// ============================================================================
// ArcPlayer Exact Upstream Data (Levels 1..40 from src/Data/Skills/act_int.lua)
// ============================================================================

const ARC_MANA_COSTS: number[] = [
  8, 9, 11, 12, 14, 17, 19, 22, 24, 28, 31, 35, 39, 44, 49, 54, 60, 67, 74, 81,
  90, 99, 109, 120, 132, 145, 159, 174, 190, 208, 228, 249, 271, 296, 323, 352,
  383, 417, 454, 494,
];

const ARC_STAT_VALUES: Array<[number, number, number]> = [
  [1, 13, 5],
  [1, 17, 5],
  [1, 24, 5],
  [2, 31, 5],
  [2, 39, 6],
  [3, 48, 6],
  [3, 58, 6],
  [4, 69, 6],
  [4, 82, 6],
  [5, 96, 7],
  [6, 112, 7],
  [7, 130, 7],
  [8, 151, 7],
  [9, 174, 7],
  [10, 199, 8],
  [12, 228, 8],
  [14, 261, 8],
  [16, 298, 8],
  [18, 339, 8],
  [20, 386, 9],
  [23, 439, 9],
  [26, 499, 9],
  [30, 567, 9],
  [34, 644, 9],
  [38, 731, 10],
  [44, 830, 10],
  [50, 943, 10],
  [56, 1071, 10],
  [64, 1217, 10],
  [73, 1384, 11],
  [83, 1574, 11],
  [94, 1791, 11],
  [107, 2039, 11],
  [122, 2324, 11],
  [139, 2650, 11],
  [159, 3024, 11],
  [182, 3454, 11],
  [208, 3949, 11],
  [238, 4518, 11],
  [272, 5175, 12],
];

function buildArcSkill(): GrantedEffectDef {
  const effectLevels: Record<string, SkillLevelData> = {};
  const statSetLevels: Record<string, SkillLevelData> = {};

  for (let i = 0; i < 40; i++) {
    const lvl = String(i + 1);
    const levelReq = LEVEL_REQ_TABLE[i] ?? 90;
    const manaCost = ARC_MANA_COSTS[i] ?? 81;
    const vals = ARC_STAT_VALUES[i] ?? [20, 386, 9];
    const actorLevel = ACTOR_LEVEL_TABLE[i] ?? 1;

    effectLevels[lvl] = {
      levelRequirement: levelReq,
      critChance: 9,
      cost: { Mana: manaCost },
      statInterpolation: [1, 1, 1],
      actorLevel,
      values: [...vals],
    };

    statSetLevels[lvl] = {
      levelRequirement: levelReq,
      critChance: 9,
      cost: { Mana: manaCost },
      statInterpolation: [1, 1, 1],
      actorLevel,
      values: [...vals],
    };
  }

  const arcStats = [
    'spell_minimum_base_lightning_damage',
    'spell_maximum_base_lightning_damage',
    'number_of_chains',
    'base_is_projectile',
    'projectile_uses_contact_position',
    'projectile_uses_contact_direction',
    'check_for_targets_between_initiator_and_projectile_source',
    'disable_visual_hit_effect',
    'can_perform_skill_while_moving',
    'should_use_additive_aiming_animation',
    'precise_cursor_targeting_uses_contact_point_height_offset',
    'active_skill_consumes_a_lightning_infusion',
  ];

  const arcConstantStats: Array<[string, number]> = [
    ['arc_damage_+%_final_from_infusion_consumption', 200],
    ['arc_chains_gained_from_infusion_consumption', 6],
    ['movement_speed_+%_final_while_performing_action', -70],
    ['movement_speed_acceleration_+%_per_second_while_performing_action', 160],
    ['movement_speed_while_performing_action_locked_duration_%', 50],
    ['shock_effect_+%', 50],
  ];

  const arcStatMap: Record<string, StatMapEntry[]> = {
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
  };

  return {
    id: 'ArcPlayer',
    name: 'Arc',
    castTime: 1.1,
    color: 3,
    description:
      'An arc of Lightning stretches from the caster to a targeted enemy and Chains on to other nearby enemies. Consumes a Lightning Infusion if possible to deal more damage and Chain further.',
    support: false,
    skillTypes: {
      [SkillType.Spell]: true,
      [SkillType.Projectile]: true,
      [SkillType.Damage]: true,
      [SkillType.Trappable]: true,
      [SkillType.Totemable]: true,
      [SkillType.Mineable]: true,
      [SkillType.Chains]: true,
      [SkillType.Multicastable]: true,
      [SkillType.Triggerable]: true,
      [SkillType.Lightning]: true,
      [SkillType.Unleashable]: true,
      [SkillType.Invokable]: true,
      [SkillType.UsableWhileMoving]: true,
    },
    qualityStats: [['number_of_chains', 0.1]],
    altQualityStats: [
      ['active_skill_projectile_damage_+%_final_for_each_remaining_chain', 0.15],
    ],
    statMap: arcStatMap,
    constantStats: arcConstantStats,
    stats: arcStats,
    levels: effectLevels,
    statSets: [
      {
        label: 'Arc',
        baseEffectiveness: 1.75,
        incrementalEffectiveness: 0.12999999523163,
        damageIncrementalEffectiveness: 0.0082000000402331,
        statDescriptionScope: 'skill_stat_descriptions',
        baseFlags: {
          spell: true,
          chaining: true,
          projectile: true,
        },
        constantStats: arcConstantStats,
        stats: arcStats,
        levels: statSetLevels,
      },
    ],
  };
}

// ============================================================================
// Other Active Sorceress / Stormweaver Skills
// ============================================================================

const SPARK_MANA_COSTS: number[] = [
  5, 6, 7, 8, 10, 11, 13, 15, 17, 19, 21, 24, 27, 30, 33, 37, 41, 46, 51, 56,
  62, 68, 75, 83, 91, 100, 109, 120, 131, 143, 157, 171, 187, 204, 223, 243,
  264, 288, 313, 341,
];

const SPARK_STAT_VALUES: Array<[number, number, number]> = [
  [1, 10, 3],
  [1, 13, 4],
  [1, 17, 4],
  [1, 21, 4],
  [1, 26, 4],
  [2, 32, 4],
  [2, 38, 5],
  [2, 45, 5],
  [3, 53, 5],
  [3, 61, 5],
  [4, 71, 6],
  [4, 81, 6],
  [5, 93, 6],
  [6, 106, 6],
  [6, 120, 7],
  [7, 135, 7],
  [8, 153, 7],
  [9, 172, 7],
  [10, 193, 8],
  [11, 216, 8],
  [13, 242, 8],
  [14, 271, 9],
  [16, 303, 9],
  [18, 338, 9],
  [20, 378, 9],
  [22, 421, 10],
  [25, 470, 10],
  [28, 524, 10],
  [31, 584, 10],
  [34, 651, 11],
  [38, 732, 11],
  [43, 822, 11],
  [49, 928, 11],
  [55, 1048, 11],
  [62, 1183, 11],
  [70, 1337, 12],
  [80, 1512, 12],
  [90, 1711, 12],
  [102, 1938, 12],
  [116, 2195, 12],
];

function buildSparkSkill(): GrantedEffectDef {
  const levels: Record<string, SkillLevelData> = {};
  for (let i = 0; i < 40; i++) {
    const lvl = String(i + 1);
    const vals = SPARK_STAT_VALUES[i] ?? [11, 216, 8];
    levels[lvl] = {
      levelRequirement: LEVEL_REQ_TABLE[i] ?? 90,
      critChance: 9,
      cost: { Mana: SPARK_MANA_COSTS[i] ?? 56 },
      statInterpolation: [1, 1, 1],
      actorLevel: ACTOR_LEVEL_TABLE[i] ?? 1,
      values: [...vals],
    };
  }
  const stats = [
    'spell_minimum_base_lightning_damage',
    'spell_maximum_base_lightning_damage',
    'number_of_additional_projectiles',
  ];
  const constantStats: Array<[string, number]> = [
    ['base_skill_effect_duration', 2500],
    ['base_is_projectile', 1],
  ];
  return {
    id: 'SparkPlayer',
    name: 'Spark',
    castTime: 0.7,
    color: 3,
    description: 'Launches unpredictable sparks that move randomly until they hit an enemy or expire.',
    support: false,
    skillTypes: {
      [SkillType.Spell]: true,
      [SkillType.Projectile]: true,
      [SkillType.Damage]: true,
      [SkillType.Duration]: true,
      [SkillType.Lightning]: true,
      [SkillType.Multicastable]: true,
      [SkillType.Triggerable]: true,
      [SkillType.Unleashable]: true,
    },
    qualityStats: [['number_of_additional_projectiles', 0.1]],
    constantStats,
    stats,
    levels,
    statSets: [
      {
        label: 'Spark',
        baseEffectiveness: 1.35,
        incrementalEffectiveness: 0.13,
        damageIncrementalEffectiveness: 0.0082,
        baseFlags: { spell: true, projectile: true, duration: true },
        constantStats,
        stats,
        levels,
      },
    ],
  };
}

function buildOrbOfStormsSkill(): GrantedEffectDef {
  const levels: Record<string, SkillLevelData> = {};
  for (let i = 0; i < 30; i++) {
    const lvl = String(i + 1);
    const scale = Math.pow(1.18, i);
    const minDmg = Math.max(1, Math.round(1 * scale));
    const maxDmg = Math.max(16, Math.round(16 * scale));
    const maxBolts = 8 + Math.floor(i / 6);
    levels[lvl] = {
      levelRequirement: LEVEL_REQ_TABLE[i] ?? 90,
      critChance: 9,
      cost: { Mana: Math.round(11 * Math.pow(1.115, i)) },
      statInterpolation: [1, 1, 1],
      actorLevel: ACTOR_LEVEL_TABLE[i] ?? 1,
      values: [minDmg, maxDmg, maxBolts],
    };
  }
  const stats = [
    'spell_minimum_base_lightning_damage',
    'spell_maximum_base_lightning_damage',
    'orb_of_storms_max_number_of_strikes',
  ];
  return {
    id: 'OrbOfStormsPlayer',
    name: 'Orb of Storms',
    castTime: 0.6,
    color: 3,
    description: 'Creates a stationary electrical orb that unleashes chaining lightning bolts when you cast spells near it.',
    support: false,
    skillTypes: {
      [SkillType.Spell]: true,
      [SkillType.Damage]: true,
      [SkillType.Lightning]: true,
      [SkillType.Chains]: true,
      [SkillType.Orb]: true,
      [SkillType.Duration]: true,
    },
    stats,
    levels,
    statSets: [
      {
        label: 'Bolt',
        baseFlags: { spell: true, chaining: true },
        stats,
        levels,
      },
    ],
  };
}

function buildArchmageSkill(): GrantedEffectDef {
  const levels: Record<string, SkillLevelData> = {};
  for (let i = 0; i < 40; i++) {
    const lvl = String(i + 1);
    levels[lvl] = {
      levelRequirement: LEVEL_REQ_TABLE[i] ?? 90,
      actorLevel: ACTOR_LEVEL_TABLE[i] ?? 1,
      statInterpolation: [1],
      values: [800 - i * 10],
    };
  }
  const stats = [
    'archmage_max_mana_permyriad_to_add_to_non_channelled_spell_mana_cost',
    'base_deal_no_damage',
  ];
  const constantStats: Array<[string, number]> = [
    ['archmage_all_damage_%_to_gain_as_lightning_to_grant_to_non_channelling_spells_per_100_max_mana', 4],
  ];
  return {
    id: 'ArchmagePlayer',
    name: 'Archmage',
    castTime: 1,
    color: 3,
    description:
      'While active, causes your Non-Channelling Spells to cost additional mana and deal extra Lightning damage, both based on your maximum Mana.',
    support: false,
    skillTypes: {
      [SkillType.OngoingSkill]: true,
      [SkillType.HasReservation]: true,
      [SkillType.Buff]: true,
      [SkillType.Persistent]: true,
      [SkillType.Lightning]: true,
      [SkillType.AttackInPlace]: true,
    },
    qualityStats: [['base_reservation_efficiency_+%', 0.5]],
    constantStats,
    stats,
    levels,
    statSets: [
      {
        label: 'Archmage',
        incrementalEffectiveness: 0.055,
        statDescriptionScope: 'archmage',
        baseFlags: {},
        constantStats,
        stats,
        levels,
      },
    ],
  };
}

function buildManaTempestSkill(): GrantedEffectDef {
  const levels: Record<string, SkillLevelData> = {};
  for (let i = 0; i < 30; i++) {
    const lvl = String(i + 1);
    const gainPct = 30 + i;
    levels[lvl] = {
      levelRequirement: LEVEL_REQ_TABLE[i] ?? 90,
      cost: { Mana: Math.round(22 * Math.pow(1.115, i)) },
      actorLevel: ACTOR_LEVEL_TABLE[i] ?? 1,
      statInterpolation: [1],
      values: [gainPct],
    };
  }
  const stats = ['non_skill_base_all_damage_%_to_gain_as_lightning'];
  return {
    id: 'ManaTempestPlayer',
    name: 'Mana Tempest',
    castTime: 0,
    color: 3,
    description: 'Conjures a storm of mana that empowers your Lightning Spells at the cost of escalating Mana drain.',
    support: false,
    skillTypes: {
      [SkillType.Spell]: true,
      [SkillType.Area]: true,
      [SkillType.Lightning]: true,
      [SkillType.Buff]: true,
      [SkillType.Duration]: true,
    },
    stats,
    levels,
    statSets: [
      {
        label: 'Mana Tempest',
        baseFlags: { spell: true, area: true },
        stats,
        levels,
      },
    ],
  };
}

function buildCurseSkill(id: string, name: string, statName: string): GrantedEffectDef {
  const levels: Record<string, SkillLevelData> = {};
  for (let i = 0; i < 30; i++) {
    const lvl = String(i + 1);
    levels[lvl] = {
      levelRequirement: LEVEL_REQ_TABLE[i] ?? 90,
      cost: { Mana: Math.round(16 * Math.pow(1.1, i)) },
      actorLevel: ACTOR_LEVEL_TABLE[i] ?? 1,
      statInterpolation: [1],
      values: [-(25 + Math.floor(i / 2))],
    };
  }
  const stats = [statName];
  return {
    id,
    name,
    castTime: 0.7,
    color: 3,
    description: `Curses all targets in an area, lowering their resistances.`,
    support: false,
    skillTypes: {
      [SkillType.Spell]: true,
      [SkillType.Area]: true,
      [SkillType.Duration]: true,
      [SkillType.AppliesCurse]: true,
      [SkillType.Hex]: true,
    },
    stats,
    levels,
    statSets: [
      {
        label: name,
        baseFlags: { spell: true, area: true, duration: true },
        stats,
        levels,
      },
    ],
  };
}

// ============================================================================
// Support Skills (src/Data/Skills/sup_int.lua, sup_dex.lua, sup_str.lua @ bb52d6b)
// ============================================================================

interface SupportSeed {
  id: string;
  aliases?: string[];
  name: string;
  color: number;
  manaMultiplier?: number;
  requireSkillTypes: number[];
  addSkillTypes?: number[];
  excludeSkillTypes?: number[];
  constantStats: Array<[string, number]>;
  stats?: string[];
  statMap?: Record<string, StatMapEntry[]>;
}

const SUPPORT_SEEDS: SupportSeed[] = [
  {
    id: 'SupportControlledDestructionPlayer',
    aliases: ['ControlledDestructionSupport', 'ControlledDestruction'],
    name: 'Controlled Destruction',
    color: 3,
    manaMultiplier: 0,
    requireSkillTypes: [SkillType.Spell, SkillType.Damage, SkillType.AND],
    constantStats: [['support_controlled_destruction_spell_damage_+%_final', 25]],
    stats: ['global_cannot_crit'],
    statMap: {
      'support_controlled_destruction_spell_damage_+%_final': [
        {
          mods: [
            {
              name: 'Damage',
              type: 'MORE',
              value: null,
              flags: ModFlag.Hit,
            },
          ],
        },
      ],
    },
  },
  {
    id: 'SupportConsideredCastingPlayer',
    aliases: ['ConsideredCastingSupport', 'ConsideredCasting'],
    name: 'Considered Casting',
    color: 3,
    manaMultiplier: 15,
    requireSkillTypes: [SkillType.Spell],
    constantStats: [
      ['support_slow_cast_cast_speed_+%_final', -15],
      ['support_slow_cast_spell_damage_+%_final', 35],
    ],
    statMap: {
      'support_slow_cast_cast_speed_+%_final': [
        { mods: [{ name: 'Speed', type: 'MORE', value: null, flags: ModFlag.Cast }] },
      ],
      'support_slow_cast_spell_damage_+%_final': [
        { mods: [{ name: 'Damage', type: 'MORE', value: null }] },
      ],
    },
  },
  {
    id: 'SupportAddedLightningDamagePlayer',
    aliases: ['LightningAttunementSupport', 'LightningAttunement', 'AddedLightningDamageSupport'],
    name: 'Lightning Attunement',
    color: 2,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Damage, SkillType.Attack, SkillType.CrossbowAmmoSkill, SkillType.OR, SkillType.Spell, SkillType.OR, SkillType.AND],
    constantStats: [
      ['non_skill_base_all_damage_%_to_gain_as_lightning', 25],
      ['support_cold_and_fire_damage_+%_final', -50],
    ],
  },
  {
    id: 'SupportLightningMasteryPlayer',
    aliases: ['LightningMasterySupport', 'LightningMastery'],
    name: 'Lightning Mastery',
    color: 3,
    manaMultiplier: 0,
    requireSkillTypes: [SkillType.Lightning],
    constantStats: [['supported_lightning_skill_gem_level_+', 1]],
  },
  {
    id: 'SupportChainPlayer',
    aliases: ['ChainSupport', 'Chain'],
    name: 'Chain',
    color: 2,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Chains, SkillType.Projectile, SkillType.OR],
    excludeSkillTypes: [SkillType.CannotChain],
    constantStats: [
      ['number_of_chains', 1],
      ['support_chain_count_+%_final', 100],
      ['support_chain_hit_damage_+%_final', -30],
    ],
  },
  {
    id: 'SupportRapidCastingPlayer',
    aliases: ['SupportArcaneTempoPlayer', 'ArcaneTempoSupport', 'ArcaneTempo', 'RapidCastingSupport', 'RapidCasting'],
    name: 'Arcane Tempo',
    color: 3,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Spell],
    constantStats: [['base_cast_speed_+%', 15]],
  },
  {
    id: 'SupportIncreasedCriticalDamagePlayer',
    aliases: ['SupportSupercriticalPlayer', 'SupercriticalSupport', 'Supercritical', 'IncreasedCriticalDamageSupport'],
    name: 'Supercritical',
    color: 3,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Damage, SkillType.Attack, SkillType.Spell, SkillType.OR, SkillType.AND],
    constantStats: [
      ['base_critical_strike_multiplier_+', 100],
      ['support_critical_damage_critical_strike_chance_+%_final', -20],
    ],
  },
  {
    id: 'SupportInevitableCriticalsPlayer',
    aliases: ['InevitableCriticalsSupport', 'InevitableCriticals'],
    name: 'Inevitable Criticals',
    color: 3,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Damage, SkillType.Attack, SkillType.Spell, SkillType.OR, SkillType.AND],
    constantStats: [
      ['support_inevitable_criticals_critical_strike_chance_+%_per_second', 25],
      ['support_inevitable_criticals_critical_strike_chance_+%_cap', 100],
    ],
  },
  {
    id: 'SupportEfficiencyPlayer',
    aliases: ['SupportInspirationPlayer', 'InspirationSupport', 'Inspiration', 'EfficiencySupport'],
    name: 'Inspiration',
    color: 1,
    manaMultiplier: 0,
    requireSkillTypes: [SkillType.Spell, SkillType.Attack, SkillType.OR],
    constantStats: [['support_inspiration_cost_+%_final', -30]],
  },
  {
    id: 'SupportTempestuousTempoPlayer',
    aliases: ['SupportRisingTempestPlayer', 'RisingTempestSupport', 'RisingTempest'],
    name: 'Rising Tempest',
    color: 3,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Lightning, SkillType.Cold, SkillType.Fire, SkillType.OR, SkillType.OR],
    constantStats: [
      ['support_elemental_damage_+%_final_per_different_elemental_skill_used_recently', 12],
    ],
  },
  {
    id: 'SupportUnleashPlayer',
    aliases: ['UnleashSupport', 'Unleash'],
    name: 'Unleash',
    color: 3,
    manaMultiplier: 50,
    requireSkillTypes: [SkillType.Spell, SkillType.Unleashable, SkillType.AND],
    addSkillTypes: [SkillType.HasSeals, SkillType.SupportedByUnleash],
    constantStats: [
      ['support_spell_rapid_fire_repeat_use_damage_+%_final', -50],
      ['support_%_of_total_cast_time_as_base_skill_seal_gain_interval', 200],
      ['base_maximum_seals_for_skill', 2],
      ['skill_rapid_fire_repeats_per_broken_seal', 1],
    ],
  },
  {
    id: 'SupportLightningExposurePlayer',
    aliases: ['LightningExposureSupport', 'LightningExposure'],
    name: 'Lightning Exposure',
    color: 2,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Damage, SkillType.Lightning, SkillType.OR],
    constantStats: [['inflict_exposure_for_x_ms_on_shock', 8000]],
  },
  {
    id: 'SupportLightningPenetrationPlayer',
    aliases: ['LightningPenetrationSupport', 'LightningPenetration'],
    name: 'Lightning Penetration',
    color: 2,
    manaMultiplier: 20,
    requireSkillTypes: [SkillType.Damage, SkillType.Lightning, SkillType.OR],
    constantStats: [['base_reduce_enemy_lightning_resistance_%', 30]],
  },
];

function buildSupportEffect(seed: SupportSeed, targetId: string): GrantedEffectDef {
  const levels: Record<string, SkillLevelData> & Record<string, Record<string, unknown>> = {};
  for (let i = 0; i < 20; i++) {
    const lvl = String(i + 1);
    levels[lvl] = {
      levelRequirement: 0,
      manaMultiplier: seed.manaMultiplier ?? 0,
      values: [],
    };
  }
  return {
    id: targetId,
    name: seed.name,
    color: seed.color,
    support: true,
    requireSkillTypes: seed.requireSkillTypes,
    addSkillTypes: seed.addSkillTypes,
    excludeSkillTypes: seed.excludeSkillTypes,
    statMap: seed.statMap,
    constantStats: seed.constantStats,
    stats: seed.stats ?? [],
    levels,
    statSets: [
      {
        label: seed.name,
        constantStats: seed.constantStats,
        stats: seed.stats ?? [],
        levels,
      },
    ],
  };
}

// ============================================================================
// Upstream PoB 2 Skill Lua Extraction Helper (v0.2)
// ============================================================================

const SKILL_LUA_FILES = [
  'act_dex.lua',
  'act_int.lua',
  'act_str.lua',
  'sup_dex.lua',
  'sup_int.lua',
  'sup_str.lua',
  'minion.lua',
  'other.lua',
];

const EXTRA_SKILL_TYPES: Record<string, number> = {
  Attack: SkillType.Attack,
  Spell: SkillType.Spell,
  Projectile: SkillType.Projectile,
  DualWieldOnly: SkillType.DualWieldOnly,
  Buff: SkillType.Buff,
  Minion: SkillType.Minion,
  Damage: SkillType.Damage,
  Area: SkillType.Area,
  Duration: SkillType.Duration,
  RequiresShield: SkillType.RequiresShield,
  ProjectileSpeed: SkillType.ProjectileSpeed,
  HasReservation: SkillType.HasReservation,
  ReservationBecomesCost: SkillType.ReservationBecomesCost,
  Trappable: SkillType.Trappable,
  Totemable: SkillType.Totemable,
  Mineable: SkillType.Mineable,
  ElementalStatus: SkillType.ElementalStatus,
  MinionsCanExplode: SkillType.MinionsCanExplode,
  Chains: SkillType.Chains,
  Melee: SkillType.Melee,
  MeleeSingleTarget: SkillType.MeleeSingleTarget,
  Multicastable: SkillType.Multicastable,
  TotemCastsAlone: SkillType.TotemCastsAlone,
  CausesBurning: SkillType.CausesBurning,
  SummonsTotem: SkillType.SummonsTotem,
  TotemCastsWhenNotDetached: SkillType.TotemCastsWhenNotDetached,
  Physical: SkillType.Physical,
  Fire: SkillType.Fire,
  Cold: SkillType.Cold,
  Lightning: SkillType.Lightning,
  Triggerable: SkillType.Triggerable,
  Triggers: SkillType.Triggers,
  Trapped: SkillType.Trapped,
  Movement: SkillType.Movement,
  DamageOverTime: SkillType.DamageOverTime,
  RemoteMined: SkillType.RemoteMined,
  Triggered: SkillType.Triggered,
  Vaal: SkillType.Vaal,
  Aura: SkillType.Aura,
  CanTargetUnusableCorpse: SkillType.CanTargetUnusableCorpse,
  RangedAttack: SkillType.RangedAttack,
  Chaos: SkillType.Chaos,
  Channel: SkillType.Channel,
  InbuiltTrigger: SkillType.InbuiltTrigger,
  AND: SkillType.AND,
  OR: SkillType.OR,
  NOT: SkillType.NOT,
  // Common additional PoE 2 SkillType enum hashes (outside the subset already in types.ts)
  ProjectilesFromUser: 201,
  MirageArcherCanUse: 202,
  Barrageable: 203,
  UsableWhileMoving: 204,
  CanBecomeArrowRain: 205,
  Bow: 206,
  Slam: 207,
  ConsumesFullyBrokenArmour: 208,
  CreatesFissure: 209,
  PerformsFinalStrike: 210,
  AttackInPlace: 211,
  Unleashable: 212,
  AreaSpell: 213,
  Invokable: 214,
  CreatesMinion: 215,
  CreatesUndeadMinion: 216,
  CreatesSkeletonMinion: 217,
  Persistent: 218,
  MultipleReservation: 219,
  CommandableMinion: 220,
  Detonator: 221,
  CrossbowAmmoSkill: 222,
  Herald: 223,
  NoAttackOrCastTime: 224,
  DamageCannotBeReflected: 225,
  CannotChain: 226,
  HasSeals: 227,
  SupportedByUnleash: 228,
};

type LuaParsedObj = { _array: unknown[]; _map: Record<string, unknown> };

function isLuaObj(v: unknown): v is LuaParsedObj {
  return typeof v === 'object' && v !== null && Array.isArray((v as LuaParsedObj)._array);
}

class SkillLuaParser {
  private pos = 0;

  constructor(private readonly src: string) {}

  private skipWs(): void {
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos]!;
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        this.pos++;
        continue;
      }
      if (ch === '-' && this.src[this.pos + 1] === '-') {
        if (this.src.slice(this.pos + 2, this.pos + 4) === '[[') {
          const endIdx = this.src.indexOf(']]', this.pos + 4);
          this.pos = endIdx >= 0 ? endIdx + 2 : this.src.length;
        } else {
          const nl = this.src.indexOf('\n', this.pos + 2);
          this.pos = nl >= 0 ? nl + 1 : this.src.length;
        }
        continue;
      }
      break;
    }
  }

  private peek(): string | undefined {
    this.skipWs();
    return this.src[this.pos];
  }

  private parseString(): string {
    if (this.src[this.pos] === '[' && /^\[=*\[/.test(this.src.slice(this.pos))) {
      const m = /^\[(=*)\[/.exec(this.src.slice(this.pos))!;
      const eq = m[1]!;
      this.pos += m[0].length;
      const close = `]${eq}]`;
      const endIdx = this.src.indexOf(close, this.pos);
      if (endIdx < 0) {
        const rest = this.src.slice(this.pos);
        this.pos = this.src.length;
        return rest;
      }
      const out = this.src.slice(this.pos, endIdx);
      this.pos = endIdx + close.length;
      return out;
    }
    const quote = this.src[this.pos]!;
    this.pos++;
    let out = '';
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos]!;
      if (ch === '\\' && this.pos + 1 < this.src.length) {
        const next = this.src[this.pos + 1]!;
        if (next === 'n') out += '\n';
        else if (next === 'r') out += '\r';
        else if (next === 't') out += '\t';
        else out += next;
        this.pos += 2;
        continue;
      }
      this.pos++;
      if (ch === quote) break;
      out += ch;
    }
    return out;
  }

  private parseNumber(): number {
    const m = /^-?(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(
      this.src.slice(this.pos),
    );
    if (!m) throw new Error(`Expected number at ${this.pos}`);
    this.pos += m[0].length;
    return Number(m[0]);
  }

  private parseIdentPath(): string {
    const m = /^[A-Za-z_][A-Za-z0-9_.:]*/.exec(this.src.slice(this.pos));
    if (!m) throw new Error(`Expected identifier at ${this.pos}: ${this.src.slice(this.pos, this.pos + 20)}`);
    this.pos += m[0].length;
    return m[0];
  }

  private skipFunctionBody(): void {
    this.skipWs();
    if (this.src[this.pos] === '(') {
      let pDepth = 1;
      this.pos++;
      while (this.pos < this.src.length && pDepth > 0) {
        const c = this.src[this.pos++];
        if (c === '(') pDepth++;
        else if (c === ')') pDepth--;
      }
    }
    let depth = 1;
    while (this.pos < this.src.length && depth > 0) {
      this.skipWs();
      const ch = this.src[this.pos];
      if (!ch) break;
      if (ch === '"' || ch === "'") {
        this.parseString();
        continue;
      }
      const wordMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.src.slice(this.pos));
      if (wordMatch) {
        const w = wordMatch[0];
        this.pos += w.length;
        if (w === 'function' || w === 'if' || w === 'for' || w === 'while' || w === 'repeat' || w === 'do') {
          if (w === 'if' || w === 'for' || w === 'while') {
            depth++;
          } else if (w !== 'do') {
            depth++;
          }
        } else if (w === 'end' || w === 'until') {
          depth--;
        }
        continue;
      }
      this.pos++;
    }
  }

  private evalIdent(ident: string): unknown {
    if (ident === 'true') return true;
    if (ident === 'false') return false;
    if (ident === 'nil') return null;
    if (ident.startsWith('SkillType.')) {
      const name = ident.slice('SkillType.'.length);
      return (SkillType as Record<string, number>)[name] ?? EXTRA_SKILL_TYPES[name] ?? ident;
    }
    if (ident.startsWith('ModFlag.')) {
      const name = ident.slice('ModFlag.'.length);
      return (ModFlag as Record<string, number>)[name] ?? 0;
    }
    if (ident.startsWith('KeywordFlag.')) {
      const name = ident.slice('KeywordFlag.'.length);
      return (KeywordFlag as Record<string, number>)[name] ?? 0;
    }
    return ident;
  }

  private parseExpr(): unknown {
    let val = this.parsePrimaryExpr();
    while (this.pos < this.src.length) {
      this.skipWs();
      const ch = this.src[this.pos];
      if (ch === '|') {
        let acc = typeof val === 'number' ? val : 0;
        while (this.src[this.pos] === '|') {
          this.pos++;
          const rhs = this.parsePrimaryExpr();
          acc = or64(acc, typeof rhs === 'number' ? rhs : 0);
          this.skipWs();
        }
        val = acc;
        continue;
      }
      if ((ch === '+' || ch === '-' || ch === '*' || ch === '/') && this.src[this.pos + 1] !== '-') {
        const op = ch;
        this.pos++;
        const rhs = this.parsePrimaryExpr();
        if (typeof val === 'number' && typeof rhs === 'number') {
          if (op === '+') val = val + rhs;
          else if (op === '-') val = val - rhs;
          else if (op === '*') val = val * rhs;
          else if (op === '/' && rhs !== 0) val = val / rhs;
        }
        continue;
      }
      if (this.src.slice(this.pos, this.pos + 2) === '..') {
        this.pos += 2;
        const rhs = this.parsePrimaryExpr();
        val = `${String(val ?? '')}${String(rhs ?? '')}`;
        continue;
      }
      break;
    }
    return val;
  }

  private parsePrimaryExpr(): unknown {
    const ch = this.peek();
    if (ch === '{') return this.parseTable();
    if (ch === '"' || ch === "'") return this.parseString();
    if (ch === '[' && /^\[=*\[/.test(this.src.slice(this.pos))) return this.parseString();
    if (ch === '(') {
      this.pos++;
      const inner = this.parseExpr();
      if (this.peek() === ')') this.pos++;
      return inner;
    }
    if (
      ch !== undefined &&
      ((ch >= '0' && ch <= '9') ||
        (ch === '.' && this.src[this.pos + 1] !== undefined && this.src[this.pos + 1]! >= '0' && this.src[this.pos + 1]! <= '9'))
    ) {
      return this.parseNumber();
    }
    if (ch === '-') {
      const slice = this.src.slice(this.pos);
      if (/^-(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?|\.\d+)/.test(slice)) {
        return this.parseNumber();
      }
      this.pos++;
      const rhs = this.parsePrimaryExpr();
      return typeof rhs === 'number' ? -rhs : null;
    }
    const ident = this.parseIdentPath();
    if (ident === 'function') {
      this.skipFunctionBody();
      return null;
    }
    this.skipWs();
    if (this.src[this.pos] === '(') {
      this.pos++;
      const args: unknown[] = [];
      while (this.pos < this.src.length) {
        const next = this.peek();
        if (next === ')') {
          this.pos++;
          break;
        }
        args.push(this.parseExpr());
        if (this.peek() === ',') this.pos++;
      }
      if (ident === 'mod') {
        return {
          _luaCall: 'mod',
          args,
        };
      }
      if (ident === 'flag') {
        return {
          _luaCall: 'flag',
          args,
        };
      }
      if (ident === 'skill') {
        return {
          _luaCall: 'skill',
          args,
        };
      }
      if (ident === 'bit.bor' || ident === 'bor') {
        return args.reduce<number>((acc, item) => or64(acc, typeof item === 'number' ? item : 0), 0);
      }
      return null;
    }
    return this.evalIdent(ident);
  }

  parseTable(): LuaParsedObj {
    this.skipWs();
    if (this.src[this.pos] !== '{') {
      throw new Error(`Expected '{' at ${this.pos}`);
    }
    this.pos++;
    const _array: unknown[] = [];
    const _map: Record<string, unknown> = {};

    while (this.pos < this.src.length) {
      const ch = this.peek();
      if (ch === '}') {
        this.pos++;
        break;
      }
      if (ch === ',') {
        this.pos++;
        continue;
      }
      if (ch === '[') {
        this.pos++;
        const keyVal = this.parseExpr();
        if (this.peek() !== ']') {
          throw new Error(`Expected ']' at ${this.pos}`);
        }
        this.pos++;
        if (this.peek() !== '=') {
          throw new Error(`Expected '=' after [key] at ${this.pos}`);
        }
        this.pos++;
        const val = this.parseExpr();
        _map[String(keyVal)] = val;
      } else {
        const identMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(this.src.slice(this.pos));
        if (identMatch) {
          this.pos += identMatch[0].length;
          const val = this.parseExpr();
          _map[identMatch[1]!] = val;
        } else {
          _array.push(this.parseExpr());
        }
      }
      if (this.peek() === ',') this.pos++;
    }
    return { _array, _map };
  }
}

const SKILL_DATA_TO_MOD_NAME: Record<string, string> = {
  PhysicalMin: 'PhysicalMin',
  PhysicalMax: 'PhysicalMax',
  FireMin: 'FireMin',
  FireMax: 'FireMax',
  ColdMin: 'ColdMin',
  ColdMax: 'ColdMax',
  LightningMin: 'LightningMin',
  LightningMax: 'LightningMax',
  ChaosMin: 'ChaosMin',
  ChaosMax: 'ChaosMax',
  PhysicalDot: 'PhysicalDot',
  FireDot: 'FireDot',
  ColdDot: 'ColdDot',
  LightningDot: 'LightningDot',
  ChaosDot: 'ChaosDot',
  duration: 'Duration',
  critChance: 'CritChance',
  cooldown: 'Cooldown',
  radius: 'AreaOfEffect',
  chains: 'BeamChainCountMax',
  projectiles: 'ProjectileCount',
};

function convertLuaModTags(rawArgs: unknown[]): ModTag[] | undefined {
  const tags: ModTag[] = [];
  for (const arg of rawArgs) {
    if (!isLuaObj(arg)) continue;
    const m = arg._map;
    if (typeof m['type'] !== 'string') continue;
    const tag: Record<string, unknown> = { type: m['type'] };
    for (const k of [
      'var',
      'stat',
      'div',
      'limit',
      'limitVar',
      'neg',
      'effectType',
      'skillType',
      'keywordFlags',
      'actor',
      'percent',
      'base',
      'modFlags',
    ]) {
      if (m[k] !== undefined && m[k] !== null) {
        tag[k] = m[k];
      }
    }
    tags.push(tag as ModTag);
  }
  return tags.length > 0 ? tags : undefined;
}

function convertLuaStatMap(rawStatMap: unknown): Record<string, StatMapEntry[]> | undefined {
  if (!isLuaObj(rawStatMap)) return undefined;
  const out: Record<string, StatMapEntry[]> = {};
  for (const [statName, rawList] of Object.entries(rawStatMap._map)) {
    if (!isLuaObj(rawList)) continue;
    const mods: StatMapEntry['mods'] = [];
    let div: number | undefined;
    let mult: number | undefined;
    let entryValue: unknown;
    for (const item of rawList._array) {
      if (typeof item === 'object' && item !== null && '_luaCall' in item) {
        const call = item as { _luaCall: string; args: unknown[] };
        if (call._luaCall === 'mod') {
          const [mName, mType, mVal, mFlags, mKwFlags, ...restArgs] = call.args;
          if (typeof mName === 'string' && typeof mType === 'string') {
            const tags = convertLuaModTags(restArgs);
            mods.push({
              name: mName,
              type: mType as 'BASE' | 'INC' | 'MORE' | 'FLAG' | 'OVERRIDE',
              value: isLuaObj(mVal) ? null : (mVal ?? null),
              ...(typeof mFlags === 'number' && mFlags !== 0 ? { flags: mFlags } : {}),
              ...(typeof mKwFlags === 'number' && mKwFlags !== 0 ? { keywordFlags: mKwFlags } : {}),
              ...(tags ? { tags } : {}),
            });
          }
        } else if (call._luaCall === 'flag') {
          const [fName, ...restArgs] = call.args;
          if (typeof fName === 'string') {
            const tags = convertLuaModTags(restArgs);
            mods.push({
              name: fName,
              type: 'FLAG',
              value: true,
              ...(tags ? { tags } : {}),
            });
          }
        } else if (call._luaCall === 'skill') {
          const [sName, sVal, ...restArgs] = call.args;
          if (typeof sName === 'string') {
            const mappedName = SKILL_DATA_TO_MOD_NAME[sName];
            if (mappedName) {
              const tags = convertLuaModTags(restArgs);
              mods.push({
                name: mappedName,
                type: 'BASE',
                value: isLuaObj(sVal) ? null : (sVal ?? null),
                ...(tags ? { tags } : {}),
              });
            }
          }
        }
      }
    }
    if (typeof rawList._map['div'] === 'number') div = rawList._map['div'];
    if (typeof rawList._map['mult'] === 'number') mult = rawList._map['mult'];
    if (rawList._map['value'] !== undefined && !isLuaObj(rawList._map['value'])) {
      entryValue = rawList._map['value'];
    }
    if (mods.length > 0) {
      out[statName] = [
        {
          mods,
          ...(div !== undefined ? { div } : {}),
          ...(mult !== undefined ? { mult } : {}),
          ...(entryValue !== undefined ? { value: entryValue } : {}),
        },
      ];
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function extractGlobalSkillStatMap(pob2Root: string): Record<string, StatMapEntry[]> {
  const ssmPath = path.join(pob2Root, 'src', 'Data', 'SkillStatMap.lua');
  if (!fs.existsSync(ssmPath)) return {};
  const txt = fs.readFileSync(ssmPath, 'utf-8');
  const fnReturnIdx = txt.indexOf('return function');
  const tableReturnIdx = txt.indexOf('return {', fnReturnIdx >= 0 ? fnReturnIdx + 6 : 0);
  if (tableReturnIdx < 0) return {};
  const braceStart = txt.indexOf('{', tableReturnIdx);
  const parser = new SkillLuaParser(txt.slice(braceStart));
  const rawTable = parser.parseTable();
  return convertLuaStatMap(rawTable) ?? {};
}

function convertLuaConstStats(raw: unknown): Array<[string, number]> {
  if (!isLuaObj(raw)) return [];
  const out: Array<[string, number]> = [];
  for (const entry of raw._array) {
    if (typeof entry === 'string') {
      out.push([entry, 1]);
    } else if (isLuaObj(entry) && typeof entry._array[0] === 'string') {
      out.push([entry._array[0], typeof entry._array[1] === 'number' ? entry._array[1] : 1]);
    }
  }
  return out;
}

function convertLuaQualityStats(raw: unknown): Array<[string, number]> {
  if (!isLuaObj(raw)) return [];
  const out: Array<[string, number]> = [];
  for (const entry of raw._array) {
    if (isLuaObj(entry) && typeof entry._array[0] === 'string' && typeof entry._array[1] === 'number') {
      out.push([entry._array[0], entry._array[1]]);
    }
  }
  return out;
}

function convertLuaLevels(raw: unknown): Record<string, SkillLevelData> {
  const out: Record<string, SkillLevelData> = {};
  if (!isLuaObj(raw)) return out;
  for (const [lvlKey, rawLvl] of Object.entries(raw._map)) {
    if (!isLuaObj(rawLvl)) continue;
    const m = rawLvl._map;
    const costObj: Record<string, number> = {};
    if (isLuaObj(m['cost'])) {
      for (const [cType, cVal] of Object.entries(m['cost']._map)) {
        if (typeof cVal === 'number') costObj[cType] = cVal;
      }
    }
    const interp = isLuaObj(m['statInterpolation'])
      ? m['statInterpolation']._array.filter((x): x is number => typeof x === 'number')
      : undefined;
    const values = rawLvl._array.filter((x): x is number => typeof x === 'number');
    out[lvlKey] = {
      levelRequirement: typeof m['levelRequirement'] === 'number' ? m['levelRequirement'] : 0,
      ...(typeof m['critChance'] === 'number' ? { critChance: m['critChance'] } : {}),
      ...(Object.keys(costObj).length > 0 ? { cost: costObj } : {}),
      ...(typeof m['manaMultiplier'] === 'number' ? { manaMultiplier: m['manaMultiplier'] } : {}),
      ...(typeof m['costMultiplier'] === 'number' ? { costMultiplier: m['costMultiplier'] } : {}),
      ...(typeof m['cooldown'] === 'number' ? { cooldown: m['cooldown'] } : {}),
      ...(typeof m['reloadTime'] === 'number' ? { reloadTime: m['reloadTime'] } : {}),
      ...(typeof m['baseMultiplier'] === 'number' ? { baseMultiplier: m['baseMultiplier'] } : {}),
      ...(typeof m['attackSpeedMultiplier'] === 'number' ? { attackSpeedMultiplier: m['attackSpeedMultiplier'] } : {}),
      ...(typeof m['attackTime'] === 'number' ? { attackTime: m['attackTime'] } : {}),
      ...(typeof m['spiritReservationFlat'] === 'number' ? { spiritReservationFlat: m['spiritReservationFlat'] } : {}),
      ...(typeof m['spiritReservationPercent'] === 'number'
        ? { spiritReservationPercent: m['spiritReservationPercent'] }
        : {}),
      ...(interp && interp.length > 0 ? { statInterpolation: interp } : {}),
      ...(typeof m['actorLevel'] === 'number' ? { actorLevel: m['actorLevel'] } : {}),
      values,
    };
  }
  return out;
}

function extractMinionsFromLua(pob2Root: string): Record<string, MinionDef> {
  const minionsPath = path.join(pob2Root, 'src', 'Data', 'Minions.lua');
  if (!fs.existsSync(minionsPath)) return {};
  const txt = fs.readFileSync(minionsPath, 'utf-8');
  const out: Record<string, MinionDef> = {};
  const declRe = /^minions\["([^"]+)"\]\s*=\s*\{/gm;
  let match: RegExpExecArray | null;
  while ((match = declRe.exec(txt)) !== null) {
    const id = match[1]!;
    const braceStart = match.index + match[0].length - 1;
    const parser = new SkillLuaParser(txt.slice(braceStart));
    const tbl = parser.parseTable()._map;

    const skillList = isLuaObj(tbl['skillList'])
      ? tbl['skillList']._array.filter((x): x is string => typeof x === 'string')
      : [];

    const modList: Mod[] = [];
    if (isLuaObj(tbl['modList'])) {
      for (const entry of tbl['modList']._array) {
        if (typeof entry === 'object' && entry !== null && '_luaCall' in entry) {
          const call = entry as { _luaCall: string; args: unknown[] };
          if (call._luaCall === 'mod') {
            const [mName, mType, mVal, mFlags, mKwFlags, ...restArgs] = call.args;
            if (typeof mName === 'string' && typeof mType === 'string') {
              const tags = convertLuaModTags(restArgs) ?? [];
              modList.push({
                name: mName,
                type: mType as Mod['type'],
                value: isLuaObj(mVal) ? 0 : (mVal as Mod['value']) ?? 0,
                source: `Minion:${id}`,
                flags: typeof mFlags === 'number' ? mFlags : 0,
                keywordFlags: typeof mKwFlags === 'number' ? mKwFlags : 0,
                tags,
              });
            }
          }
        }
      }
    }

    out[id] = {
      id,
      name: typeof tbl['name'] === 'string' ? tbl['name'] : id,
      life: typeof tbl['life'] === 'number' ? tbl['life'] : 1,
      damage: typeof tbl['damage'] === 'number' ? tbl['damage'] : 1,
      damageSpread: typeof tbl['damageSpread'] === 'number' ? tbl['damageSpread'] : 0.2,
      ...(tbl['baseDamageIgnoresAttackSpeed'] ? { baseDamageIgnoresAttackSpeed: true } : {}),
      attackTime: typeof tbl['attackTime'] === 'number' ? tbl['attackTime'] : 1,
      ...(typeof tbl['attackRange'] === 'number' ? { attackRange: tbl['attackRange'] } : {}),
      ...(typeof tbl['accuracy'] === 'number' ? { accuracy: tbl['accuracy'] } : {}),
      critChance: typeof tbl['critChance'] === 'number' ? tbl['critChance'] : 5,
      ...(typeof tbl['energyShield'] === 'number' ? { energyShield: tbl['energyShield'] } : {}),
      ...(typeof tbl['armour'] === 'number' ? { armour: tbl['armour'] } : {}),
      ...(typeof tbl['evasion'] === 'number' ? { evasion: tbl['evasion'] } : {}),
      fireResist: typeof tbl['fireResist'] === 'number' ? tbl['fireResist'] : 0,
      coldResist: typeof tbl['coldResist'] === 'number' ? tbl['coldResist'] : 0,
      lightningResist: typeof tbl['lightningResist'] === 'number' ? tbl['lightningResist'] : 0,
      chaosResist: typeof tbl['chaosResist'] === 'number' ? tbl['chaosResist'] : 0,
      ...(typeof tbl['weaponType1'] === 'string' ? { weaponType1: tbl['weaponType1'] } : {}),
      ...(typeof tbl['limit'] === 'string' ? { limit: tbl['limit'] } : {}),
      ...(typeof tbl['spectreReservation'] === 'number'
        ? { spectreReservation: tbl['spectreReservation'] }
        : {}),
      skillList,
      ...(modList.length > 0 ? { modList } : {}),
    };
  }
  return out;
}

function extractAdditionalGemEffectIdsFromLua(pob2Root: string): Record<string, string[]> {
  const gemsPath = path.join(pob2Root, 'src', 'Data', 'Gems.lua');
  if (!fs.existsSync(gemsPath)) return {};
  const txt = fs.readFileSync(gemsPath, 'utf-8');
  const out: Record<string, string[]> = {};
  const entryRe = /\["([^"]+)"\]\s*=\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(txt)) !== null) {
    const gameId = m[1]!;
    if (!gameId.startsWith('Metadata/')) continue;
    const blockEnd = txt.indexOf('\n\t},', m.index);
    const block = txt.slice(m.index, blockEnd > m.index ? blockEnd + 4 : m.index + 1200);
    const geMatch = /grantedEffectId\s*=\s*"([^"]+)"/.exec(block);
    const variantMatch = /variantId\s*=\s*"([^"]+)"/.exec(block);
    const extras: string[] = [];
    const extraRe = /additionalGrantedEffectId\d+\s*=\s*"([^"]+)"/g;
    let em: RegExpExecArray | null;
    while ((em = extraRe.exec(block)) !== null) {
      if (em[1]) extras.push(em[1]);
    }
    if (extras.length > 0) {
      out[gameId] = extras;
      if (geMatch?.[1]) out[geMatch[1]] = extras;
      if (variantMatch?.[1]) out[variantMatch[1]] = extras;
    }
  }
  return out;
}

function mergeUpstreamSkillsAndGems(
  pob2Root: string,
  gemsDumpPath: string,
  seedSkillIds: string[],
  skills: Record<string, GrantedEffectDef>,
  gems: Record<string, GemDef>,
  minions: Record<string, MinionDef>,
): Record<string, StatMapEntry[]> {
  const skillsDir = path.join(pob2Root, 'src', 'Data', 'Skills');
  const rawGems = JSON.parse(
    fs.readFileSync(gemsDumpPath, 'utf-8'),
  ) as Record<
    string,
    GemDef & { gameId?: string; additionalGrantedEffectIds?: string[] }
  >;

  const luaAdditionalEffects = extractAdditionalGemEffectIdsFromLua(pob2Root);

  const wanted = new Set<string>(seedSkillIds);
  for (const m of Object.values(minions)) {
    for (const sId of m.skillList) {
      if (sId) wanted.add(sId);
    }
  }
  for (const [gameId, g] of Object.entries(rawGems)) {
    if (!g) continue;
    if (g.grantedEffectId) wanted.add(g.grantedEffectId);
    const extras =
      (g.additionalGrantedEffectIds && g.additionalGrantedEffectIds.length > 0
        ? g.additionalGrantedEffectIds
        : undefined) ??
      luaAdditionalEffects[gameId] ??
      luaAdditionalEffects[g.variantId ?? ''] ??
      luaAdditionalEffects[g.grantedEffectId ?? ''] ??
      [];
    if (extras.length > 0) {
      g.additionalGrantedEffectIds = extras;
      for (const extraId of extras) {
        wanted.add(extraId);
      }
    }
  }

  const seedOverrideIds = new Set(['ElementalWeaknessPlayer']);
  const skillDeclRe = /^skills\["([^"]+)"\]\s*=\s*\{/gm;
  for (const file of SKILL_LUA_FILES) {
    const fullPath = path.join(skillsDir, file);
    if (!fs.existsSync(fullPath)) continue;
    const txt = fs.readFileSync(fullPath, 'utf-8');
    let match: RegExpExecArray | null;
    while ((match = skillDeclRe.exec(txt)) !== null) {
      const id = match[1]!;
      if (!wanted.has(id) || (skills[id] && !seedOverrideIds.has(id))) continue;
      const braceStart = match.index + match[0].length - 1;
      const parser = new SkillLuaParser(txt.slice(braceStart));
      const tbl = parser.parseTable()._map;

      const skillTypes: Record<number, boolean> = {};
      if (isLuaObj(tbl['skillTypes'])) {
        for (const [k, v] of Object.entries(tbl['skillTypes']._map)) {
          if (v === true && !Number.isNaN(Number(k))) skillTypes[Number(k)] = true;
        }
      }
      const weaponTypes: Record<string, boolean> = {};
      if (isLuaObj(tbl['weaponTypes'])) {
        for (const [k, v] of Object.entries(tbl['weaponTypes']._map)) {
          if (v === true) weaponTypes[k] = true;
        }
      }
      const statSets: SkillStatSet[] = [];
      if (isLuaObj(tbl['statSets'])) {
        const entries = Object.entries(tbl['statSets']._map).sort((a, b) => Number(a[0]) - Number(b[0]));
        for (const [, rawSs] of entries) {
          if (!isLuaObj(rawSs)) continue;
          const sm = rawSs._map;
          const baseFlags: Record<string, boolean> = {};
          if (isLuaObj(sm['baseFlags'])) {
            for (const [fk, fv] of Object.entries(sm['baseFlags']._map)) {
              if (fv === true) baseFlags[fk] = true;
            }
          }
          const ssStatMap = convertLuaStatMap(sm['statMap']);
          const ssObj: SkillStatSet & { statMap?: Record<string, StatMapEntry[]> } = {
            ...(typeof sm['label'] === 'string' ? { label: sm['label'] } : {}),
            ...(typeof sm['baseEffectiveness'] === 'number' ? { baseEffectiveness: sm['baseEffectiveness'] } : {}),
            ...(typeof sm['incrementalEffectiveness'] === 'number'
              ? { incrementalEffectiveness: sm['incrementalEffectiveness'] }
              : {}),
            ...(typeof sm['damageIncrementalEffectiveness'] === 'number'
              ? { damageIncrementalEffectiveness: sm['damageIncrementalEffectiveness'] }
              : {}),
            baseFlags,
            constantStats: convertLuaConstStats(sm['constantStats']),
            stats: isLuaObj(sm['stats'])
              ? sm['stats']._array.filter((x): x is string => typeof x === 'string')
              : [],
            levels: convertLuaLevels(sm['levels']),
            ...(ssStatMap ? { statMap: ssStatMap } : {}),
          };
          statSets.push(ssObj);
        }
      }

      const requireSkillTypes = isLuaObj(tbl['requireSkillTypes'])
        ? tbl['requireSkillTypes']._array.filter((x): x is number => typeof x === 'number')
        : undefined;
      const addSkillTypes = isLuaObj(tbl['addSkillTypes'])
        ? tbl['addSkillTypes']._array.filter((x): x is number => typeof x === 'number')
        : undefined;
      const excludeSkillTypes = isLuaObj(tbl['excludeSkillTypes'])
        ? tbl['excludeSkillTypes']._array.filter((x): x is number => typeof x === 'number')
        : undefined;
      const effectStatMap = convertLuaStatMap(tbl['statMap']);

      const minionList = isLuaObj(tbl['minionList'])
        ? tbl['minionList']._array.filter((x): x is string => typeof x === 'string')
        : undefined;

      const effect: GrantedEffectDef = {
        id,
        name: typeof tbl['name'] === 'string' ? tbl['name'] : id,
        ...(typeof tbl['castTime'] === 'number' ? { castTime: tbl['castTime'] } : {}),
        ...(typeof tbl['color'] === 'number' ? { color: tbl['color'] } : {}),
        ...(typeof tbl['description'] === 'string' ? { description: tbl['description'] } : {}),
        support: tbl['support'] === true,
        ...(Object.keys(weaponTypes).length > 0 ? { weaponTypes } : {}),
        ...(minionList && minionList.length > 0 ? { minionList } : {}),
        ...(Object.keys(skillTypes).length > 0 ? { skillTypes } : {}),
        ...(requireSkillTypes && requireSkillTypes.length > 0 ? { requireSkillTypes } : {}),
        ...(addSkillTypes && addSkillTypes.length > 0 ? { addSkillTypes } : {}),
        ...(excludeSkillTypes && excludeSkillTypes.length > 0 ? { excludeSkillTypes } : {}),
        ...(effectStatMap ? { statMap: effectStatMap } : {}),
        qualityStats: convertLuaQualityStats(tbl['qualityStats']),
        levels: convertLuaLevels(tbl['levels']),
        ...(statSets.length > 0 ? { statSets } : {}),
      };
      skills[id] = effect;
    }
  }

  for (const [gameId, g] of Object.entries(rawGems)) {
    if (!g || !wanted.has(g.grantedEffectId)) continue;
    const variantKey = g.variantId || g.id || g.grantedEffectId || gameId;
    if (gems[variantKey] && !seedOverrideIds.has(g.grantedEffectId)) continue;
    const def: GemDef = {
      id: variantKey,
      name: g.name,
      gameId,
      variantId: variantKey,
      grantedEffectId: g.grantedEffectId,
      ...(g.additionalGrantedEffectIds && g.additionalGrantedEffectIds.length > 0
        ? { additionalGrantedEffectIds: g.additionalGrantedEffectIds }
        : {}),
      tags: g.tags ?? {},
      reqStr: g.reqStr ?? 0,
      reqDex: g.reqDex ?? 0,
      reqInt: g.reqInt ?? 0,
      naturalMaxLevel: g.naturalMaxLevel ?? (g.gemType === 'Support' ? 1 : 20),
      ...(g.gemType ? { gemType: g.gemType } : {}),
    };
    gems[variantKey] = def;
    if (!gems[g.grantedEffectId] || seedOverrideIds.has(g.grantedEffectId)) {
      gems[g.grantedEffectId] = { ...def, id: g.grantedEffectId };
    }
  }

  return extractGlobalSkillStatMap(pob2Root);
}

// ============================================================================
// Build Complete SkillsPack
// ============================================================================

export function buildSkillsPack(pob2RepoPath?: string): SkillsPack {
  // Optional: If an external PathOfBuilding-PoE2 checkout is provided and accessible,
  // verify its Misc.lua constants and log extraction source.
  const gameConstants = { ...GAME_CONSTANTS };
  const characterConstants = { ...CHARACTER_CONSTANTS };

  if (pob2RepoPath) {
    try {
      const miscPath = path.join(pob2RepoPath, 'src/Data/Misc.lua');
      if (fs.existsSync(miscPath)) {
        const miscContent = fs.readFileSync(miscPath, 'utf-8');
        const lifePerStrMatch = /\["LifePerStrBase"\]\s*=\s*(\d+(?:\.\d+)?)/.exec(miscContent);
        if (lifePerStrMatch) {
          gameConstants['LifePerStrBase'] = Number(lifePerStrMatch[1]);
        }
        const manaPerIntMatch = /\["ManaPerIntBase"\]\s*=\s*(\d+(?:\.\d+)?)/.exec(miscContent);
        if (manaPerIntMatch) {
          gameConstants['ManaPerIntBase'] = Number(manaPerIntMatch[1]);
        }
      }
    } catch {
      // Fallback to built-in @ bb52d6b constants
    }
  }

  const skills: Record<string, GrantedEffectDef> = {};
  const gems: Record<string, GemDef> = {};

  const registerActiveSkillAndGem = (
    effect: GrantedEffectDef,
    gemId: string,
    gameId: string,
    tags: Record<string, boolean>,
    req: { str: number; dex: number; int: number },
    aliases: string[] = [],
    gemType = 'Spell',
  ) => {
    skills[effect.id] = effect;
    for (const alias of aliases) {
      skills[alias] = { ...effect, id: alias };
    }

    const gemDef: GemDef = {
      id: gemId,
      name: effect.name,
      gameId,
      variantId: gemId,
      grantedEffectId: effect.id,
      tags,
      reqStr: req.str,
      reqDex: req.dex,
      reqInt: req.int,
      naturalMaxLevel: 20,
      gemType,
    };
    gems[gemId] = gemDef;
    gems[effect.id] = { ...gemDef, id: effect.id };
    for (const alias of aliases) {
      gems[alias] = { ...gemDef, id: alias };
    }
  };

  // Active Skills
  registerActiveSkillAndGem(
    buildArcSkill(),
    'Arc',
    'Metadata/Items/Gems/SkillGemArc',
    {
      intelligence: true,
      spell: true,
      chaining: true,
      lightning: true,
      grants_active_skill: true,
    },
    { str: 0, dex: 0, int: 100 },
    ['Arc'],
  );

  registerActiveSkillAndGem(
    buildSparkSkill(),
    'Spark',
    'Metadata/Items/Gems/SkillGemSpark',
    {
      intelligence: true,
      spell: true,
      projectile: true,
      duration: true,
      lightning: true,
      grants_active_skill: true,
    },
    { str: 0, dex: 0, int: 100 },
    ['Spark'],
  );

  registerActiveSkillAndGem(
    buildOrbOfStormsSkill(),
    'OrbOfStorms',
    'Metadata/Items/Gems/SkillGemOrbOfStorms',
    {
      intelligence: true,
      spell: true,
      chaining: true,
      orb: true,
      duration: true,
      lightning: true,
      grants_active_skill: true,
    },
    { str: 0, dex: 0, int: 100 },
    ['OrbOfStorms'],
  );

  registerActiveSkillAndGem(
    buildArchmageSkill(),
    'Archmage',
    'Metadata/Items/Gems/SkillGemArchmage',
    {
      intelligence: true,
      buff: true,
      persistent: true,
      lightning: true,
      grants_active_skill: true,
    },
    { str: 0, dex: 0, int: 100 },
    ['Archmage'],
    'Buff',
  );

  registerActiveSkillAndGem(
    buildManaTempestSkill(),
    'ManaTempest',
    'Metadata/Items/Gems/SkillGemManaTempest',
    {
      intelligence: true,
      spell: true,
      area: true,
      duration: true,
      lightning: true,
      grants_active_skill: true,
    },
    { str: 0, dex: 0, int: 100 },
    ['ManaTempest'],
  );

  registerActiveSkillAndGem(
    buildCurseSkill('ConductivityPlayer', 'Conductivity', 'base_lightning_damage_resistance_%'),
    'Conductivity',
    'Metadata/Items/Gems/SkillGemConductivity',
    {
      intelligence: true,
      spell: true,
      area: true,
      duration: true,
      curse: true,
      hex: true,
      lightning: true,
      grants_active_skill: true,
    },
    { str: 0, dex: 0, int: 100 },
    ['Conductivity'],
  );

  registerActiveSkillAndGem(
    buildCurseSkill('ElementalWeaknessPlayer', 'Elemental Weakness', 'base_resist_all_elements_%'),
    'ElementalWeakness',
    'Metadata/Items/Gems/SkillGemElementalWeakness',
    {
      intelligence: true,
      spell: true,
      area: true,
      duration: true,
      curse: true,
      hex: true,
      grants_active_skill: true,
    },
    { str: 0, dex: 0, int: 100 },
    ['ElementalWeakness'],
  );

  // Support Skills
  for (const seed of SUPPORT_SEEDS) {
    const primaryEffect = buildSupportEffect(seed, seed.id);
    skills[seed.id] = primaryEffect;

    const primaryGem: GemDef = {
      id: seed.id,
      name: seed.name,
      gameId: `Metadata/Items/Gems/${seed.id}`,
      variantId: seed.id,
      grantedEffectId: seed.id,
      tags: {
        support: true,
        intelligence: seed.color === 3,
        dexterity: seed.color === 2,
        strength: seed.color === 1,
      },
      reqStr: seed.color === 1 ? 100 : 0,
      reqDex: seed.color === 2 ? 100 : 0,
      reqInt: seed.color === 3 ? 100 : 0,
      naturalMaxLevel: 1,
      gemType: 'Support',
    };
    gems[seed.id] = primaryGem;

    for (const alias of seed.aliases ?? []) {
      skills[alias] = buildSupportEffect(seed, alias);
      gems[alias] = {
        ...primaryGem,
        id: alias,
        variantId: alias,
        grantedEffectId: seed.id,
      };
    }
  }

  // Merge Phase 2 active, support, spirit, and minion skills directly from upstream Lua + gems.json
  const extraSkillIds = [
    'LightningArrowPlayer',
    'PoisonBurstArrowPlayer',
    'SunderPlayer',
    'RollingSlamPlayer',
    'BoneshatterPlayer',
    'IceStrikePlayer',
    'TempestFlurryPlayer',
    'ExplosiveShotAmmoPlayer',
    'FireballPlayer',
    'FlameblastPlayer',
    'EssenceDrainPlayer',
    'SummonSkeletalArsonistsPlayer',
    'SummonSkeletalSnipersPlayer',
    'GrimFeastPlayer',
    'HeraldOfThunderPlayer',
    'HeraldOfAshPlayer',
    'HeraldOfIcePlayer',
    'SupportMeleePhysicalDamagePlayer',
    'SupportRapidAttacksPlayer',
    'SupportMinionMasteryPlayer',
    'SupportBrutalityPlayer',
    'SupportBleedPlayer',
    'SupportPoisonPlayer',
    'SupportElementalFocusPlayer',
    'SupportHeftPlayer',
    'SupportFirePenetrationPlayer',
    'SupportPiercePlayer',
    'ElementalWeaknessPlayer',
  ];
  const defaultPob2Root =
    '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/PathOfBuilding-PoE2';
  const gemsDumpPath =
    '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/pob2-raw-dumps/gems.json';
  let extractedStatMap: Record<string, StatMapEntry[]> = {};
  let minions: Record<string, MinionDef> = {};
  const resolvedPobRoot = pob2RepoPath ?? (fs.existsSync(defaultPob2Root) ? defaultPob2Root : undefined);
  if (resolvedPobRoot) {
    minions = extractMinionsFromLua(resolvedPobRoot);
  }
  if (resolvedPobRoot && fs.existsSync(gemsDumpPath)) {
    extractedStatMap = mergeUpstreamSkillsAndGems(
      resolvedPobRoot,
      gemsDumpPath,
      extraSkillIds,
      skills,
      gems,
      minions,
    );
  }

  return {
    version: PACK_VERSION,
    pob2Commit: POB2_COMMIT,
    extractedAt: new Date().toISOString(),
    gameConstants,
    characterConstants,
    highPrecisionMods: HIGH_PRECISION_MODS,
    defaultHighPrecision: DEFAULT_HIGH_PRECISION,
    gems,
    skills,
    skillStatMap: {
      ...extractedStatMap,
      ...SKILL_STAT_MAP,
    },
    ...(Object.keys(minions).length > 0 ? { minions } : {}),
  };
}

function main(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(currentDir, '..');
  const pob2Path = process.env.POB2_PATH;
  const pack = buildSkillsPack(pob2Path);

  const outDir = path.join(rootDir, 'apps', 'desktop', 'public', 'packs', PACK_VERSION);
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'skills.json');
  fs.writeFileSync(outPath, JSON.stringify(pack), 'utf-8');

  const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(
    `Extracted PoB 2 (${PACK_VERSION} @ ${POB2_COMMIT.slice(0, 7)}) skills pack -> ${outPath} (${Object.keys(pack.skills).length} skill entries, ${Object.keys(pack.gems).length} gem entries, ${Object.keys(pack.skillStatMap).length} statMap entries, ${sizeKb} KB)`,
  );
}

main();
