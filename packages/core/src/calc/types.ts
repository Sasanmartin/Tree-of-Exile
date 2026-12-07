// Ported from src/Data/Global.lua#L1-L638, src/Modules/Common.lua#L368-L418, and src/Modules/ModTools.lua#L1-L160 @ bb52d6b

import type { PassiveTreePack } from '../schema/tree';

export const ModFlag = {
  // Damage modes
  Attack: 0x0000000000000001,
  Spell: 0x0000000000000002,
  Hit: 0x0000000000000004,
  Dot: 0x0000000000000008,
  Cast: 0x0000000000000010,
  Thorns: 0x0000000000000020,
  // Damage sources
  Melee: 0x0000000000000100,
  Area: 0x0000000000000200,
  Projectile: 0x0000000000000400,
  SourceMask: 0x0000000000000600,
  Ailment: 0x0000000000000800,
  MeleeHit: 0x0000000000001000,
  Weapon: 0x0000000000002000,
  // Weapon types
  Axe: 0x0000000000010000,
  Bow: 0x0000000000020000,
  Claw: 0x0000000000040000,
  Dagger: 0x0000000000080000,
  Mace: 0x0000000000100000,
  Staff: 0x0000000000200000,
  Sword: 0x0000000000400000,
  Wand: 0x0000000000800000,
  Unarmed: 0x0000000001000000,
  Fishing: 0x0000000002000000,
  Crossbow: 0x0000000004000000,
  Flail: 0x0000000008000000,
  Spear: 0x0000000010000000,
  Warstaff: 0x0000000020000000,
  Talisman: 0x0000000040000000,
  // Weapon classes (exceed 32-bit signed integers; require 53-bit safe bitwise ops)
  WeaponMelee: 0x0000000100000000,
  WeaponRanged: 0x0000000200000000,
  Weapon1H: 0x0000000400000000,
  Weapon2H: 0x0000000800000000,
  WeaponMask: 0x0000000f5fff0000,
} as const;

export const KeywordFlag = {
  // Skill keywords
  Aura: 0x00000001,
  Curse: 0x00000002,
  Warcry: 0x00000004,
  Movement: 0x00000008,
  Physical: 0x00000010,
  Fire: 0x00000020,
  Cold: 0x00000040,
  Lightning: 0x00000080,
  Chaos: 0x00000100,
  Vaal: 0x00000200,
  Bow: 0x00000400,
  Arrow: 0x00000800,
  // Skill types
  Trap: 0x00001000,
  Mine: 0x00002000,
  Totem: 0x00004000,
  Minion: 0x00008000,
  Attack: 0x00010000,
  Spell: 0x00020000,
  Hit: 0x00040000,
  Ailment: 0x00080000,
  Brand: 0x00100000,
  // Other effects
  Poison: 0x00200000,
  Bleed: 0x00400000,
  Ignite: 0x00800000,
  // Damage over Time types
  PhysicalDot: 0x01000000,
  LightningDot: 0x02000000,
  ColdDot: 0x04000000,
  FireDot: 0x08000000,
  ChaosDot: 0x10000000,
  MatchAll: 0x40000000,
} as const;

const TWO_32 = 4294967296;
const MAX_SAFE_HIGH = 2097151; // (2^53 - 1) >>> 32

// Ported from src/Data/Global.lua#L129-L220 @ bb52d6b
export function and64(...args: Array<number | undefined | null>): number {
  let resultLow = 0xffffffff >>> 0;
  let resultHigh = MAX_SAFE_HIGH >>> 0;
  let hasArg = false;
  for (let i = 0; i < args.length; i++) {
    const val = args[i];
    if (typeof val === 'number') {
      hasArg = true;
      const low = val >>> 0;
      const high = Math.floor(val / TWO_32) >>> 0;
      resultLow = (resultLow & low) >>> 0;
      resultHigh = (resultHigh & high) >>> 0;
    }
  }
  if (!hasArg) return 0;
  return resultHigh * TWO_32 + resultLow;
}

// Ported from src/Data/Global.lua#L156-L176 @ bb52d6b
export function or64(...args: Array<number | undefined | null>): number {
  let resultLow = 0;
  let resultHigh = 0;
  for (let i = 0; i < args.length; i++) {
    const val = args[i];
    if (typeof val === 'number') {
      const low = val >>> 0;
      const high = Math.floor(val / TWO_32) >>> 0;
      resultLow = (resultLow | low) >>> 0;
      resultHigh = (resultHigh | high) >>> 0;
    }
  }
  return resultHigh * TWO_32 + resultLow;
}

// Ported from src/Data/Global.lua#L178-L198 @ bb52d6b
export function xor64(...args: Array<number | undefined | null>): number {
  let resultLow = 0;
  let resultHigh = 0;
  for (let i = 0; i < args.length; i++) {
    const val = args[i];
    if (typeof val === 'number') {
      const low = val >>> 0;
      const high = Math.floor(val / TWO_32) >>> 0;
      resultLow = (resultLow ^ low) >>> 0;
      resultHigh = (resultHigh ^ high) >>> 0;
    }
  }
  return resultHigh * TWO_32 + resultLow;
}

// Ported from src/Data/Global.lua#L200-L220 @ bb52d6b
export function not64(a: number | undefined | null): number {
  if (typeof a !== 'number') return 0;
  const low = a >>> 0;
  const high = Math.floor(a / TWO_32) >>> 0;
  const notLow = ~low >>> 0;
  const notHigh = (~high & MAX_SAFE_HIGH) >>> 0;
  return notHigh * TWO_32 + notLow;
}

const MATCH_ALL_MASK = not64(KeywordFlag.MatchAll);

// Ported from src/Data/Global.lua#L317-L331 @ bb52d6b
export function matchKeywordFlags(keywordFlags: number, modKeywordFlags: number): boolean {
  const matchAll = and64(modKeywordFlags, KeywordFlag.MatchAll) !== 0;
  const modMasked = and64(modKeywordFlags, MATCH_ALL_MASK);
  const keywordMasked = and64(keywordFlags, MATCH_ALL_MASK);
  if (matchAll) {
    return and64(keywordMasked, modMasked) === modMasked;
  }
  return modMasked === 0 || and64(keywordMasked, modMasked) !== 0;
}

// Ported from src/Modules/Common.lua#L368-L418 @ bb52d6b
export function round(val: number, dec?: number): number {
  if (dec) {
    const m = Math.pow(10, dec);
    return Math.floor(val * m + 0.5) / m;
  }
  return Math.floor(val + 0.5);
}

export function floor(val: number, dec?: number): number {
  if (dec) {
    const m = Math.pow(10, dec);
    // Avoid float drift like 1.15 * 100 = 114.99999999999999
    return Math.floor(val * m + 1e-12) / m;
  }
  return Math.floor(val);
}

export function roundSymmetric(val: number, dec = 0): number {
  const m = Math.pow(10, dec);
  return val >= 0
    ? Math.floor(val * m + 0.5) / m
    : Math.ceil(val * m - 0.5) / m;
}

export function floorSymmetric(val: number, dec = 0): number {
  const m = Math.pow(10, dec);
  return val >= 0
    ? Math.floor(val * m + 1e-12) / m
    : Math.ceil(val * m - 1e-12) / m;
}

export function ceilSymmetric(val: number, dec = 0): number {
  const m = Math.pow(10, dec);
  return val >= 0
    ? Math.ceil(val * m - 1e-12) / m
    : Math.floor(val * m + 1e-12) / m;
}

// Ported from src/Data/Global.lua#L335-L626 @ bb52d6b
export const SkillType = {
  Attack: 1,
  Spell: 2,
  Projectile: 3,
  DualWieldOnly: 4,
  Buff: 5,
  Minion: 6,
  Damage: 7,
  Area: 8,
  Duration: 9,
  RequiresShield: 10,
  ProjectileSpeed: 11,
  HasReservation: 12,
  ReservationBecomesCost: 13,
  Trappable: 14,
  Totemable: 15,
  Mineable: 16,
  ElementalStatus: 17,
  MinionsCanExplode: 18,
  Chains: 19,
  Melee: 20,
  MeleeSingleTarget: 21,
  Multicastable: 22,
  TotemCastsAlone: 23,
  CausesBurning: 24,
  SummonsTotem: 25,
  TotemCastsWhenNotDetached: 26,
  Physical: 27,
  Fire: 28,
  Cold: 29,
  Lightning: 30,
  Triggerable: 31,
  Triggers: 32,
  Trapped: 33,
  Movement: 34,
  DamageOverTime: 35,
  RemoteMined: 36,
  Triggered: 37,
  Vaal: 38,
  Aura: 39,
  CanTargetUnusableCorpse: 40,
  RangedAttack: 41,
  Chaos: 42,
  FixedSpeedProjectile: 43,
  ThresholdJewelArea: 44,
  ThresholdJewelProjectile: 45,
  ThresholdJewelDuration: 46,
  ThresholdJewelRangedAttack: 47,
  Channel: 48,
  DegenOnlySpellDamage: 49,
  InbuiltTrigger: 50,
  Golem: 51,
  Herald: 52,
  AuraAffectsEnemies: 53,
  NoRuthless: 54,
  ThresholdJewelSpellDamage: 55,
  Cascadable: 56,
  ProjectilesFromUser: 57,
  MirageArcherCanUse: 58,
  ProjectileSpiral: 59,
  SingleMainProjectile: 60,
  MinionsPersistWhenSkillRemoved: 61,
  ProjectileNumber: 62,
  Warcry: 63,
  Instant: 64,
  Brand: 65,
  TargetsDestructibleCorpses: 66,
  NonHitChill: 67,
  ChillingArea: 68,
  AppliesCurse: 69,
  Barrageable: 70,
  AuraDuration: 71,
  AreaSpell: 72,
  OR: 73,
  AND: 74,
  NOT: 75,
  AppliesMaim: 76,
  CreatesMinion: 77,
  Guard: 78,
  Travel: 79,
  Blink: 80,
  CanHaveBlessing: 81,
  ProjectilesNotFromUser: 82,
  AttackInPlace: 83,
  AttackInPlaceIsDefault: 84,
  Nova: 85,
  InstantNoRepeatWhenHeld: 86,
  InstantShiftAttackForLeftMouse: 87,
  AuraNotOnCaster: 88,
  Banner: 89,
  Rain: 90,
  Cooldown: 91,
  ThresholdJewelChaining: 92,
  Slam: 93,
  Stance: 94,
  NonRepeatable: 95,
  UsedByTotem: 96,
  Steel: 97,
  Hex: 98,
  Mark: 99,
  Aegis: 100,
  Orb: 101,
  KillNoDamageModifiers: 102,
  RandomElement: 103,
  LateConsumeCooldown: 104,
  Arcane: 105,
  FixedCastTime: 106,
  RequiresOffHandNotWeapon: 107,
  Link: 108,
  Blessing: 109,
  DynamicCooldown: 110,
  Microtransaction: 111,
  OwnerCannotUse: 112,
  ProjectilesNumberModifiersNotApplied: 113,
  TotemsAreBallistae: 114,
  SkillGrantedBySupport: 115,
  CrossbowSkill: 116,
  CrossbowAmmoSkill: 117,
  UseGlobalStats: 118,
  ModifiesNextSkill: 119,
  OngoingSkill: 120,
  UsableWhileShapeshifted: 121,
  Meta: 122,
  Bear: 123,
  Wolf: 124,
  Invokable: 125,
  CreatesSkeletonMinion: 126,
  CreatesUndeadMinion: 127,
  CreatesDemonMinion: 128,
  CommandsMinions: 129,
  ReservesManually: 130,
  ConsumesCharges: 131,
  ManualCooldownConsumption: 132,
  SupportedByHourglass: 133,
  SupportedByBreachlordsAmalgam: 134,
  ConsumesFullyBrokenArmour: 135,
  SkillConsumesFreeze: 136,
  SkillConsumesIgnite: 137,
  SkillConsumesShock: 138,
  Wall: 139,
  Persistent: 140,
  UsableWhileMoving: 141,
  CanBecomeArrowRain: 142,
  MultipleReservation: 143,
  SupportedByElementalDischarge: 144,
  Limit: 145,
  Singlular: 146,
  GeneratesCharges: 147,
  EmpowersOtherSkill: 148,
  PerformsFinalStrike: 149,
  PerfectTiming: 150,
  CanHaveMultipleOngoingSkillInstances: 151,
  Sustained: 152,
  ComboStacking: 153,
  SupportedByComboFinisher: 154,
  Offering: 155,
  Retaliation: 156,
  Shapeshift: 157,
  Invocation: 158,
  Grenade: 159,
  NoDualWield: 160,
  Jumping: 161,
  CannotChain: 162,
  CreatesGroundRune: 163,
  CreatesFissure: 164,
  SummonsAttackTotem: 165,
  NonWeaponAttack: 166,
  CreatesGroundEffect: 167,
  SupportedByComboMastery: 168,
  IceCrystal: 169,
  SkillConsumesPowerChargesOnUse: 170,
  SkillConsumesFrenzyChargesOnUse: 171,
  SkillConsumesEnduranceChargesOnUse: 172,
  SupportedByFerocity: 173,
  SupportedByPotential: 174,
  ProjectileNoCollision: 175,
  SupportedByExcise: 176,
  SupportedByExpanse: 177,
  SupportedByExecrate: 178,
  IsBlasphemy: 179,
  PersistentShowsCastTime: 180,
  GeneratesEnergy: 181,
  GeneratesRemnants: 182,
  CommandableMinion: 183,
  Bow: 184,
  AffectsPresence: 185,
  GainsStages: 186,
  HasSeals: 187,
  SupportedByExpand: 188,
  SupportedByUnleash: 189,
  SupportedBySalvo: 190,
  Spear: 191,
  GroundTargetedProjectile: 192,
  SupportedByFusillade: 193,
  HasUsageCondition: 194,
  SupportedByMobileAssault: 195,
  RequiresBuckler: 196,
  UsableWhileMounted: 197,
  Companion: 198,
  ConsumesInstillment: 199,
  CanCancelActions: 200,
  SupportedByUnmoving: 201,
  SupportedByCleanse: 202,
  Hazard: 203,
  SupportedByRally: 204,
  SupportedByFlamepierce: 205,
  SupportedByStormchain: 206,
  SupportedByFreezefork: 207,
  Palm: 208,
  CannotSpiritStrike: 209,
  SkillConsumesBleeding: 210,
  SkillConsumesPoison: 211,
  TargetsDestructibleRareCorpses: 212,
  SupportedByAncestralAid: 213,
  MinionsAreUndamagable: 214,
  GeneratesInfusion: 215,
  SkillConsumesParried: 216,
  DetonatesAfterTime: 217,
  NoAttackOrCastTime: 218,
  CreatesCompanion: 219,
  CannotTerrainChain: 220,
  SupportedByTumult: 221,
  RequiresCharges: 222,
  CannotConsumeCharges: 223,
  ConsumesRage: 224,
  NonDamageArmourBreak: 225,
  Necrotic: 226,
  Nature: 227,
  NoAttackInPlace: 228,
  DodgeReplacement: 229,
  SupportedByDurationThree: 230,
  ToggleSpawnedObjectTargetable_DefaultOn: 231,
  ToggleSpawnedObjectTargetable_DefaultOff: 232,
  ReserveInAllSets: 233,
  Unleashable: 234,
  CannotCreateJaggedGround: 235,
  SingleLevelSkill: 236,
  SupportedByZarokh: 237,
  SupportedByGarukhan: 238,
  FrozenSpite: 239,
  ObjectDurability: 240,
  Detonator: 241,
  UnlimitedTotems: 242,
  SupportedByHaemoCrystals: 243,
  SupportedByFlamePillar: 244,
  CanCreateStoneElementals: 245,
  RemnantCannotBeShared: 246,
  GamepadDoNotForceSkillAtLocation: 247,
  GamepadDeflectable: 248,
  GamepadForceAllowInteraction: 249,
  Wyvern: 250,
  Plant: 251,
  Wind: 252,
  SupportedByHayoxi: 253,
  Storm: 254,
  DisableUpdateActionLocationAfterRelease: 255,
  InteractsWithElementalGround: 256,
  SupportedByNovaProjectiles: 257,
  UsedByProxy: 258,
  SupportedByEchoingCry: 259,
  SpecialAncestralBoost: 260,
  Runic: 261,
  ActiveBlock: 262,
  SupportedByVruunsInevitablity: 263,
  SupportedByTulsAvalanche: 264,
  IndeterminateEmpowermentAmount: 265,
  GamepadDoNotChannelSkillAtLocation: 266,
  AffectedByCooldownRate: 267,
  UsedByClone: 268,
  SupportedByAncestralWarriorTotem: 269,
  SupportedBySpellTotem: 270,
  SupportedByBallistaTotem: 271,
  SupportedByMortarTotem: 272,
  SupportedByFeralInvocation: 273,
  SupportedByMirageArcher: 274,
  SupportedByMirageDeadeye: 275,
  SupportedByHollowForm: 276,
  SupportedByAnimusSplinters: 277,
  HasNoCost: 278,
  SupportedByBattershout: 279,
  SupportedByRuneforgedBlades: 280,
  SupportedByExploitWeakness: 281,
  SupportedByDrainedAilment: 282,
  SkillConsumesDazed: 283,
  SupportedByDazzle: 284,
  SupportedByFrostfire: 285,
  SupportedByBitingFrost: 286,
  SupportedByJaggedGround: 287,
  SupportedByAbidingHex: 288,
  SupportedByFrenziedRiposte: 289,
  SupportedByCreepingChill: 290,
} as const;

export type ModType = 'BASE' | 'INC' | 'MORE' | 'OVERRIDE' | 'FLAG' | 'LIST' | 'MAX';

export type ModTag =
  | {
      type: 'Condition';
      var?: string;
      varList?: string[];
      neg?: boolean;
    }
  | {
      type: 'ActorCondition';
      actor?: string;
      var?: string;
      varList?: string[];
      neg?: boolean;
    }
  | {
      type: 'Multiplier';
      var?: string;
      varList?: string[];
      base?: number;
      div?: number;
      limit?: number;
      limitVar?: string;
      limitTotal?: boolean;
      noFloor?: boolean;
      actor?: string;
      globalLimit?: number;
      globalLimitKey?: string;
    }
  | {
      type: 'MultiplierThreshold';
      var?: string;
      varList?: string[];
      threshold?: number;
      thresholdVar?: string;
      upper?: boolean;
      equals?: boolean;
      neg?: boolean;
      actor?: string;
    }
  | {
      type: 'PerStat';
      stat?: string;
      statList?: string[];
      base?: number;
      div?: number;
      limit?: number;
      limitVar?: string;
      limitTotal?: boolean;
      actor?: string;
      globalLimit?: number;
      globalLimitKey?: string;
    }
  | {
      type: 'PercentStat';
      stat?: string;
      statList?: string[];
      percent?: number;
      base?: number;
      floor?: boolean;
      limit?: number;
      limitVar?: string;
      limitTotal?: boolean;
      actor?: string;
    }
  | {
      type: 'StatThreshold';
      stat?: string;
      statList?: string[];
      threshold?: number;
      thresholdStat?: string;
      thresholdPercent?: number;
      upper?: boolean;
      equals?: boolean;
      neg?: boolean;
      actor?: string;
    }
  | {
      type: 'SkillName';
      skillName?: string;
      skillNameList?: string[];
      summonSkill?: boolean;
      neg?: boolean;
    }
  | {
      type: 'SkillId';
      skillId: string;
      neg?: boolean;
    }
  | {
      type: 'SkillPart';
      skillPart?: number;
      skillPartList?: number[];
      neg?: boolean;
    }
  | {
      type: 'SkillType';
      skillType?: number;
      skillTypeList?: number[];
      neg?: boolean;
    }
  | {
      type: 'GemTag';
      gemTag?: string;
      gemTagList?: string[];
      neg?: boolean;
    }
  | {
      type: 'GemAttrReq';
      attr: 'str' | 'dex' | 'int';
      neg?: boolean;
    }
  | {
      type: 'SlotName';
      slotName?: string;
      slotNameList?: string[];
      neg?: boolean;
    }
  | {
      type: 'ModFlagOr';
      modFlags: number;
    }
  | {
      type: 'KeywordFlagAnd';
      keywordFlags: number;
    }
  | {
      type: 'Limit';
      limit?: number;
      limitVar?: string;
    }
  | {
      type: 'DistanceRamp';
      ramp: Array<[number, number]>;
    }
  | {
      type: 'IgnoreCond';
    }
  | {
      type: 'GlobalEffect';
      effectType: string;
      effectName?: string;
      effectStackVar?: string;
      effectStackLimit?: number;
      effectCond?: string;
      unscalable?: boolean;
    };

export interface Mod {
  name: string;
  type: ModType;
  value: any;
  source?: string;
  flags: number;
  keywordFlags: number;
  tags: ModTag[];
  parsedLine?: string;
}

export interface ModCfg {
  flags?: number;
  keywordFlags?: number;
  skillName?: string;
  skillId?: string;
  skillGem?: {
    tagList?: Record<string, boolean>;
  };
  gemAttrReq?: {
    str?: boolean;
    dex?: boolean;
    int?: boolean;
  };
  skillPart?: number;
  skillTypes?: Record<number, boolean>;
  skillCond?: Record<string, boolean>;
  skillDist?: number;
  slotName?: string;
  source?: string;
  tabulate?: boolean;
}

export interface TabulatedMod {
  value: any;
  mod: Mod;
}

export interface StatBreakdownRow {
  value: number;
  modType: ModType;
  source: string;
  name: string;
  flags: number;
  keywordFlags: number;
  tagsText?: string;
  parsedLine?: string;
}

export interface StatBreakdown {
  stat: string;
  label: string;
  finalValue: number;
  base: number;
  inc: number;
  more: number;
  formulaLines: string[];
  rows: StatBreakdownRow[];
}

export interface SkillLevelData {
  levelRequirement: number;
  critChance?: number;
  cost?: Record<string, number>;
  manaMultiplier?: number;
  costMultiplier?: number;
  cooldown?: number;
  reloadTime?: number;
  spiritReservationPercent?: number;
  damageEffectiveness?: number;
  baseMultiplier?: number;
  attackSpeedMultiplier?: number;
  attackTime?: number;
  spiritReservationFlat?: number;
  statInterpolation?: number[];
  actorLevel?: number;
  values: number[];
}

export interface SkillStatSet {
  label?: string;
  baseEffectiveness?: number;
  incrementalEffectiveness?: number;
  damageIncrementalEffectiveness?: number;
  statDescriptionScope?: string;
  baseFlags?: Record<string, boolean>;
  constantStats?: Array<[string, number]>;
  stats?: string[];
  levels: Record<string, SkillLevelData>;
}

export interface GrantedEffectDef {
  id: string;
  name: string;
  castTime?: number;
  color?: number;
  description?: string;
  support?: boolean;
  weaponTypes?: Record<string, boolean>;
  minionList?: string[];
  skillTypes?: Record<number, boolean>;
  requireSkillTypes?: number[];
  addSkillTypes?: number[];
  excludeSkillTypes?: number[];
  statMap?: Record<string, StatMapEntry[]>;
  qualityStats?: Array<[string, number]>;
  altQualityStats?: Array<[string, number]>;
  baseMods?: Mod[];
  constantStats?: Array<[string, number]>;
  stats?: string[];
  levels?: Record<string, SkillLevelData>;
  statSets?: SkillStatSet[];
}

export interface GemDef {
  id: string;
  name: string;
  gameId?: string;
  variantId?: string;
  grantedEffectId: string;
  additionalGrantedEffectIds?: string[];
  tagString?: string;
  tags: Record<string, boolean>;
  reqStr: number;
  reqDex: number;
  reqInt: number;
  Tier?: number;
  naturalMaxLevel: number;
  gemType?: string;
}

export interface StatMapModifierDef {
  name: string;
  type: ModType;
  value: any;
  flags?: number;
  keywordFlags?: number;
  tags?: ModTag[];
}

export interface StatMapEntry {
  mods: StatMapModifierDef[];
  div?: number;
   mult?: number;
  value?: any;
}

export interface MinionDef {
  id: string;
  name: string;
  life: number;
  damage: number;
  damageSpread: number;
  baseDamageIgnoresAttackSpeed?: boolean;
  attackTime: number;
  attackRange?: number;
  accuracy?: number;
  critChance: number;
  energyShield?: number;
  armour?: number;
  evasion?: number;
  fireResist: number;
  coldResist: number;
  lightningResist: number;
  chaosResist: number;
  weaponType1?: string;
  limit?: string;
  spectreReservation?: number;
  skillList: string[];
  modList?: Mod[];
}

export interface SkillsPack {
  version: string;
  pob2Commit: string;
  extractedAt: string;
  gameConstants: Record<string, number>;
  characterConstants: Record<string, number>;
  highPrecisionMods: Record<string, Record<string, number>>;
  defaultHighPrecision: number;
  gems: Record<string, GemDef>;
  skills: Record<string, GrantedEffectDef>;
  skillStatMap: Record<string, StatMapEntry[]>;
  minions?: Record<string, MinionDef>;
}

export interface UnsupportedModLine {
  source: string;
  line: string;
}

export interface ItemBaseWeaponDef {
  PhysicalMin?: number;
  PhysicalMax?: number;
  FireMin?: number;
  FireMax?: number;
  ColdMin?: number;
  ColdMax?: number;
  LightningMin?: number;
  LightningMax?: number;
  ChaosMin?: number;
  ChaosMax?: number;
  CritChanceBase: number;
  AttackRateBase: number;
  Range: number;
  ReloadTimeBase?: number;
}

export interface ItemBaseArmourDef {
  Armour?: number;
  Evasion?: number;
  EnergyShield?: number;
  Ward?: number;
  BlockChance?: number;
  MovementPenalty?: number;
}

export interface ItemBaseFlaskDef {
  life?: number;
  mana?: number;
  duration: number;
  chargesUsed: number;
  chargesMax: number;
  buff?: string[];
}

export interface ItemBaseCharmDef {
  duration: number;
  chargesUsed: number;
  chargesMax: number;
  buff?: string[];
}

export interface ItemBaseDef {
  name: string;
  type: string;
  subType?: string;
  quality?: number;
  socketLimit?: number;
  spirit?: number;
  charmLimit?: number;
  tags: Record<string, boolean>;
  implicit?: string;
  weapon?: ItemBaseWeaponDef;
  armour?: ItemBaseArmourDef;
  flask?: ItemBaseFlaskDef;
  charm?: ItemBaseCharmDef;
  req?: {
    level?: number;
    str?: number;
    dex?: number;
    int?: number;
  };
}

export interface RuneSlotModDef {
  type: 'Rune' | 'SoulCore' | 'Idol';
  levelReq: number;
  limit?: number;
  localMod?: boolean;
  canSocketInUniqueItems?: boolean;
  canSocketInJewellery?: boolean;
  lines: string[];
  bondedLines?: string[];
}

export interface RuneDef {
  name: string;
  slots: Record<string, RuneSlotModDef>;
}

export interface ItemAffixTierDef {
  id: string;
  tier: number;
  level: number;
  statLines: string[];
}

export interface ItemAffixDef {
  group: string;
  affixName: string;
  type: 'Prefix' | 'Suffix';
  tags: string[];
  tiers: ItemAffixTierDef[];
}

export interface UniqueItemDef {
  id: string;
  name: string;
  baseName: string;
  type: string;
  subType?: string;
  slotCategory: string;
  league?: string;
  source?: string;
  variants?: string[];
  versions?: string[];
  hasAltVariant?: boolean;
  raw: string;
}

export interface ItemsPack {
  version: string;
  pob2Commit: string;
  extractedAt: string;
  itemBases: Record<string, ItemBaseDef>;
  runes: Record<string, RuneDef>;
  affixes?: ItemAffixDef[];
  uniques?: UniqueItemDef[];
  monsterAccuracyTable: number[];
  monsterDamageTable: number[];
  monsterArmourTable: number[];
  monsterEvasionTable: number[];
  monsterAilmentThresholdTable?: number[];
  monsterLifeTable?: number[];
  monsterAllyLifeTable?: number[];
  monsterAllyDamageTable?: number[];
  minionLevelTable?: number[];
  miscConstants: {
    AccuracyPerDexBase: number;
    ArmourRatio: number;
    MaxResistCap: number;
    ResistFloor: number;
    BlockChanceCap: number;
    EvadeChanceCap: number;
    DeflectionChanceCap: number;
    DeflectEffect: number;
    EnergyShieldRechargeBase: number;
    EnergyShieldRechargeDelay: number;
    DamageReductionCap: number;
    EnemyPhysicalDamageReductionCap?: number;
    PinnacleArmourMean?: number;
    PinnacleEvasionMean?: number;
    ManaRegenBase?: number;
    LeechRateBase?: number;
  };
}

export interface ItemModLine {
  raw: string;
  line: string;
  implicit?: boolean;
  enchant?: boolean;
  rune?: boolean;
  crafted?: boolean;
  fractured?: boolean;
  desecrated?: boolean;
  disabled?: boolean;
  bonded?: boolean;
  localMod?: boolean;
  augmentType?: 'Rune' | 'SoulCore' | 'Idol';
}

export interface WeaponData {
  type: string;
  name: string;
  attackRate: number;
  attackSpeedInc: number;
  critChance: number;
  range: number;
  reloadTime?: number;
  isOneHanded?: boolean;
  physicalMin: number;
  physicalMax: number;
  fireMin: number;
  fireMax: number;
  coldMin: number;
  coldMax: number;
  lightningMin: number;
  lightningMax: number;
  chaosMin: number;
  chaosMax: number;
  physicalDps: number;
  elementalDps: number;
  chaosDps: number;
  totalDps: number;
}

export interface ArmourData {
  armourBase: number;
  armour: number;
  evasionBase: number;
  evasion: number;
  energyShieldBase: number;
  energyShield: number;
  wardBase: number;
  ward: number;
  blockChance: number;
}

export interface FlaskData {
  lifeBase: number;
  lifeInstant: number;
  lifeGradual: number;
  lifeTotal: number;
  manaBase: number;
  manaInstant: number;
  manaGradual: number;
  manaTotal: number;
  duration: number;
  instantPerc: number;
  chargesMax: number;
  chargesUsed: number;
  gainBase: number;
  gainInc: number;
  effectInc: number;
  lifeEffectNotRemoved?: boolean;
  manaEffectNotRemoved?: boolean;
}

export interface CharmData {
  duration: number;
  chargesMax: number;
  chargesUsed: number;
  gainBase: number;
  gainInc: number;
  effectInc: number;
  buffLines: string[];
}

export interface ParsedItem {
  raw: string;
  rarity: 'NORMAL' | 'MAGIC' | 'RARE' | 'UNIQUE' | 'RELIC';
  name: string;
  title?: string;
  baseName: string;
  type: string;
  subType?: string;
  base?: ItemBaseDef;
  quality: number;
  itemLevel?: number;
  levelReq: number;
  reqStr: number;
  reqDex: number;
  reqInt: number;
  socketCount: number;
  runes: string[];
  corrupted: boolean;
  mirrored: boolean;
  spiritValue: number;
  charmLimit: number;
  variants?: string[];
  selectedVariant?: number;
  selectedAltVariant?: number;
  versions?: string[];
  selectedVersion?: number;
  jewelRadius?: {
    label: string;
    ringLabel?: string;
    upgradedTo?: 'Large' | 'Very Large';
  };
  implicitModLines: ItemModLine[];
  enchantModLines: ItemModLine[];
  runeModLines: ItemModLine[];
  explicitModLines: ItemModLine[];
  allocatedPassives: string[];
  weaponData?: WeaponData;
  armourData?: ArmourData;
  flaskData?: FlaskData;
  charmData?: CharmData;
  buffModList?: Mod[];
  modList: Mod[];
  unsupportedLines: string[];
}

export interface GameData {
  version: string;
  tree: PassiveTreePack;
  skills: SkillsPack | null;
  items: ItemsPack | null;
}

export interface NodeDeltaCandidate {
  nodeId: number;
  action: 'add' | 'remove';
  pathNodeIds?: number[];
}

export interface NodeDeltaResult {
  nodeId: number;
  action: 'add' | 'remove';
  snapshot: CalcSnapshot;
  dpsDelta: number;
  lifeDelta: number;
  manaDelta: number;
  esDelta: number;
  ehpDelta: number;
}

export interface NodeDeltaReport {
  baseline: CalcSnapshot;
  results: NodeDeltaResult[];
}

export interface CalcSnapshot {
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
  str: number;
  dex: number;
  int: number;
  life: number;
  mana: number;
  energyShield: number;
  spirit: number;
  // Phase 3: Defence, Spirit, Resistances, Accuracy & Weapon Set snapshot
  activeWeaponSet: 1 | 2;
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
  effectiveHealthPool: number;
  maxHitTaken: {
    physical: number;
    fire: number;
    cold: number;
    lightning: number;
    chaos: number;
  };
  // Phase 2 (v0.3): Deflection, Recovery, Utility, Buffs/Curses, Rage, Dual Wield, Crossbow, Full DPS & Minions
  deflectionRating: number;
  deflectChance: number;
  deflectEffect: number;
  lifeRegen: number;
  manaRegen: number;
  energyShieldRegen: number;
  lifeLeechRate: number;
  manaLeechRate: number;
  energyShieldLeechRate: number;
  maxLifeLeechRate: number;
  maxManaLeechRate: number;
  maxEnergyShieldLeechRate: number;
  lifeRecoup: number;
  manaRecoup: number;
  energyShieldRecoup: number;
  movementSpeed: number;
  stunThreshold: number;
  ailmentThreshold: number;
  rage: number;
  maxRage: number;
  activeBuffs: string[];
  activeCurses: string[];
  dualWielding: boolean;
  mainHandDps?: number;
  offHandDps?: number;
  crossbowReloadTime?: number;
  crossbowBoltCount?: number;
  fullDps: number;
  fullDpsSkills?: FullDpsSkillEntry[];
  minionSummary?: MinionSummary;
  minionSummaries?: MinionSummary[];
  flaskCharmSummary?: FlaskCharmSummary;
  activeSkillName: string;
  activeSkillId: string;
  supportedGems: string[];
  breakdowns: Record<string, StatBreakdown>;
  unsupportedMods: UnsupportedModLine[];
  unsupportedLineCount: number;
}

export interface FullDpsSkillEntry {
  groupIndex: number;
  skillName: string;
  skillId: string;
  count: number;
  weaponSet?: 1 | 2;
  hitDps: number;
  igniteDps: number;
  bleedDps: number;
  poisonDps: number;
  totalDps: number;
  isMinion: boolean;
}

export interface MinionSummary {
  skillName: string;
  minionName: string;
  maxCount: number;
  spiritReservedPerMinion: number;
  life: number;
  averageHit: number;
  attackCastRate: number;
  totalDps: number;
}

export interface ActiveFlaskSummary {
  slot: string;
  name: string;
  lifeTotal: number;
  lifePerSec: number;
  manaTotal: number;
  manaPerSec: number;
  duration: number;
  chargesUsed: number;
  chargesMax: number;
  uses: number;
  effectMult: number;
}

export interface ActiveCharmSummary {
  slot: string;
  name: string;
  duration: number;
  chargesUsed: number;
  chargesMax: number;
  uses: number;
  effectMult: number;
  lockedByBudget: boolean;
}

export interface FlaskCharmSummary {
  flaskEffectInc: number;
  charmEffectInc: number;
  charmLimit: number;
  activeCharmCount: number;
  emptyCharmSlots: number;
  activeFlasks: ActiveFlaskSummary[];
  activeCharms: ActiveCharmSummary[];
}
