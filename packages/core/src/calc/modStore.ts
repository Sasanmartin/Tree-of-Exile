// Ported from src/Modules/ModTools.lua#L1-L315, src/Classes/ModStore.lua#L1-L1084, src/Classes/ModDB.lua#L1-L569, src/Classes/ModList.lua#L1-L429, and src/Modules/CalcTools.lua#L1-L75 @ bb52d6b

import {
  and64,
  floor,
  KeywordFlag,
  matchKeywordFlags,
  ModFlag,
  round,
  roundSymmetric,
  SkillType,
  type Mod,
  type ModCfg,
  type ModTag,
  type ModType,
  type StatBreakdown,
  type StatBreakdownRow,
  type TabulatedMod,
} from './types';

// Ported from src/Modules/Data.lua#L480-L603 @ bb52d6b
export const DEFAULT_HIGH_PRECISION = 1;

// Ported from src/Modules/Data.lua#L482-L603 @ bb52d6b
export const DEFAULT_HIGH_PRECISION_MODS: Record<string, Record<string, number>> = {
  CritChance: { BASE: 2 },
  SelfCritChance: { BASE: 2 },
  LifeRegenPercent: { BASE: 2 },
  ManaRegenPercent: { BASE: 2 },
  EnergyShieldRegenPercent: { BASE: 2 },
  WardRegenPercent: { BASE: 2 },
  LifeRegen: { BASE: 1 },
  ManaRegen: { BASE: 1 },
  EnergyShieldRegen: { BASE: 1 },
  WardRegen: { BASE: 1 },
  RageRegen: { BASE: 1 },
  LifeDegenPercent: { BASE: 2 },
  ManaDegenPercent: { BASE: 2 },
  EnergyShieldDegenPercent: { BASE: 2 },
  LifeDegen: { BASE: 1 },
  ManaDegen: { BASE: 1 },
  EnergyShieldDegen: { BASE: 1 },
  DamageLifeLeech: { BASE: 2 },
  PhysicalDamageLifeLeech: { BASE: 2 },
  ElementalDamageLifeLeech: { BASE: 2 },
  FireDamageLifeLeech: { BASE: 2 },
  ColdDamageLifeLeech: { BASE: 2 },
  LightningDamageLifeLeech: { BASE: 2 },
  ChaosDamageLifeLeech: { BASE: 2 },
  DamageManaLeech: { BASE: 2 },
  PhysicalDamageManaLeech: { BASE: 2 },
  ElementalDamageManaLeech: { BASE: 2 },
  FireDamageManaLeech: { BASE: 2 },
  ColdDamageManaLeech: { BASE: 2 },
  LightningDamageManaLeech: { BASE: 2 },
  ChaosDamageManaLeech: { BASE: 2 },
  DamageEnergyShieldLeech: { BASE: 2 },
  PhysicalDamageEnergyShieldLeech: { BASE: 2 },
  ElementalDamageEnergyShieldLeech: { BASE: 2 },
  FireDamageEnergyShieldLeech: { BASE: 2 },
  ColdDamageEnergyShieldLeech: { BASE: 2 },
  LightningDamageEnergyShieldLeech: { BASE: 2 },
  ChaosDamageEnergyShieldLeech: { BASE: 2 },
  SupportManaMultiplier: { MORE: 4 },
  ReservationMultiplier: { MORE: 4 },
};

// Ported from src/Classes/ModStore.lua#L65-L79 @ bb52d6b
export interface ModActor {
  output?: Record<string, any>;
  weaponData1?: Record<string, any>;
  weaponData2?: Record<string, any>;
  itemList?: Record<string, any>;
  modDB?: ModStore;
  enemy?: ModActor;
  player?: ModActor;
  parent?: ModActor;
  [key: string]: any;
}

// Ported from src/Modules/Common.lua#L150-L163 @ bb52d6b
function cloneValue<T>(val: T): T {
  if (val === null || typeof val !== 'object') {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => cloneValue(item)) as unknown as T;
  }
  const copy: Record<string, any> = {};
  for (const key of Object.keys(val as Record<string, any>)) {
    copy[key] = cloneValue((val as Record<string, any>)[key]);
  }
  return copy as T;
}

// Ported from src/Modules/ModTools.lua#L57-L91 @ bb52d6b
export function cloneMod(mod: Mod): Mod {
  return {
    name: mod.name,
    type: mod.type,
    value: cloneValue(mod.value),
    ...(mod.source !== undefined ? { source: mod.source } : {}),
    flags: mod.flags,
    keywordFlags: mod.keywordFlags,
    tags: mod.tags ? mod.tags.map((t) => cloneValue(t)) : [],
    ...(mod.parsedLine !== undefined ? { parsedLine: mod.parsedLine } : {}),
  };
}

// Ported from src/Modules/ModTools.lua#L57-L91 @ bb52d6b
export function createMod(modName: string, modType: ModType, modVal: any, ...args: any[]): Mod {
  let flags = 0;
  let keywordFlags = 0;
  let source: string | undefined;
  let idx = 0;

  if (args.length > idx) {
    if (typeof args[idx] === 'string') {
      source = args[idx];
      idx++;
    } else if (args[idx] === undefined || args[idx] === null) {
      idx++;
    }
  }
  if (args.length > idx) {
    if (typeof args[idx] === 'number') {
      flags = args[idx];
      idx++;
    } else if (args[idx] === undefined || args[idx] === null) {
      idx++;
    }
  }
  if (args.length > idx) {
    if (typeof args[idx] === 'number') {
      keywordFlags = args[idx];
      idx++;
    } else if (args[idx] === undefined || args[idx] === null) {
      idx++;
    }
  }

  const tags: ModTag[] = [];
  for (let i = idx; i < args.length; i++) {
    const arg = args[i];
    if (Array.isArray(arg)) {
      for (const item of arg) {
        if (item && typeof item === 'object' && 'type' in item) {
          tags.push(item as ModTag);
        }
      }
    } else if (arg && typeof arg === 'object' && 'type' in arg) {
      tags.push(arg as ModTag);
    }
  }

  const mod: Mod = {
    name: modName,
    type: modType,
    value: modVal,
    flags,
    keywordFlags,
    tags,
  };
  if (source !== undefined) {
    mod.source = source;
  }
  return mod;
}

// Ported from src/Modules/ModTools.lua#L159-L172 @ bb52d6b
export function formatFlags(flags: number, src: Record<string, number>): string {
  const flagNames: string[] = [];
  for (const [name, val] of Object.entries(src)) {
    if (val !== 0 && and64(flags, val) === val) {
      flagNames.push(name);
    }
  }
  flagNames.sort();
  return flagNames.length > 0 ? flagNames.join(',') : '-';
}

// Ported from src/Modules/ModTools.lua#L174-L209 @ bb52d6b
export function formatTag(tag: Record<string, any>): string {
  const paramNames: string[] = [];
  let haveType = false;
  for (const [name, val] of Object.entries(tag)) {
    if (val === undefined) continue;
    if (name === 'type') {
      haveType = true;
    } else {
      paramNames.push(name);
    }
  }
  paramNames.sort();
  if (haveType) {
    paramNames.unshift('type');
  }
  const parts: string[] = [];
  for (const paramName of paramNames) {
    const val = tag[paramName];
    let formattedVal: string;
    if (Array.isArray(val)) {
      if (val.length > 0 && typeof val[0] === 'object' && val[0] !== null) {
        if (Array.isArray(val[0])) {
          formattedVal = `{${val.map((pair: any[]) => `{${pair.join(',')}}`).join(',')}}`;
        } else {
          formattedVal = `{${formatTags(val as ModTag[])}}`;
        }
      } else {
        formattedVal = `{${val.join(',')}}`;
      }
    } else if (val && typeof val === 'object') {
      formattedVal = `{${formatTag(val)}}`;
    } else {
      formattedVal = String(val);
    }
    parts.push(`${paramName}=${formattedVal}`);
  }
  return parts.join('/');
}

// Ported from src/Modules/ModTools.lua#L211-L217 @ bb52d6b
export function formatTags(tagList: ModTag[]): string {
  if (!tagList || tagList.length === 0) {
    return '-';
  }
  return tagList.map((t) => formatTag(t as Record<string, any>)).join(',');
}

// Ported from src/Modules/ModTools.lua#L144-L157 @ bb52d6b
export function compareModParams(modA: Mod, modB: Mod): boolean {
  const tagsA = modA.tags ?? [];
  const tagsB = modB.tags ?? [];
  if (
    modA.name !== modB.name ||
    modA.type !== modB.type ||
    modA.flags !== modB.flags ||
    modA.keywordFlags !== modB.keywordFlags ||
    tagsA.length !== tagsB.length
  ) {
    return false;
  }
  for (let i = 0; i < tagsA.length; i++) {
    const tagA = tagsA[i]!;
    const tagB = tagsB[i]!;
    if (tagA.type !== tagB.type) {
      return false;
    }
    if (formatTag(tagA) !== formatTag(tagB)) {
      return false;
    }
  }
  return true;
}

// Ported from src/Modules/ModTools.lua#L277-L283 @ bb52d6b
export function setSource(mod: Mod, source: string): Mod {
  mod.source = source;
  if (mod.value && typeof mod.value === 'object' && 'mod' in mod.value && mod.value.mod) {
    mod.value.mod.source = source;
  }
  return mod;
}

// Ported from src/Classes/ModStore.lua#L82-L119 @ bb52d6b
export function scaleModValue(
  mod: Mod,
  scale: number,
  highPrecision?: number,
  roundToNearest?: boolean
): Mod {
  let unscalable = false;
  if (mod.tags) {
    for (let i = 0; i < mod.tags.length; i++) {
      if ((mod.tags[i] as any).unscalable) {
        unscalable = true;
        break;
      }
    }
  }
  const scaledMod = cloneMod(mod);
  if (scale === 1 || unscalable) {
    return scaledMod;
  }

  let subMod: Mod = scaledMod;
  if (scaledMod.value && typeof scaledMod.value === 'object') {
    if ('mod' in scaledMod.value && scaledMod.value.mod) {
      subMod = scaledMod.value.mod as Mod;
    } else if ('keyOfScaledMod' in scaledMod.value && scaledMod.value.keyOfScaledMod) {
      const key = scaledMod.value.keyOfScaledMod as string;
      if (typeof scaledMod.value[key] === 'number') {
        if (scaledMod.value.key === 'level') {
          scaledMod.value[key] = Math.floor(scaledMod.value[key] * scale);
        } else {
          scaledMod.value[key] = round(scaledMod.value[key] * scale, 2);
        }
      }
    }
  }

  if (typeof subMod.value === 'number') {
    const precision =
      highPrecision ??
      DEFAULT_HIGH_PRECISION_MODS[subMod.name]?.[subMod.type] ??
      (Math.floor(subMod.value) !== subMod.value ? DEFAULT_HIGH_PRECISION : undefined);
    if (precision !== undefined) {
      const power = Math.pow(10, precision);
      subMod.value = Math.floor(subMod.value * scale * power) / power;
    } else if (roundToNearest) {
      subMod.value = roundSymmetric(subMod.value * scale);
    } else {
      subMod.value = Math.trunc(round(subMod.value * scale, 2)) || 0;
    }
  }

  return scaledMod;
}

// Ported from src/Classes/ModDB.lua#L144 @ bb52d6b
function matchesSource(modSource: string | undefined, cfgSource: string | undefined): boolean {
  if (!cfgSource) {
    return true;
  }
  if (!modSource) {
    return false;
  }
  if (modSource === cfgSource) {
    return true;
  }
  const colonIdx = modSource.indexOf(':');
  const prefix = colonIdx >= 0 ? modSource.slice(0, colonIdx) : modSource;
  return prefix === cfgSource;
}

function isNameInBuffList(buffList: Array<{ name?: string }> | undefined, name: string | undefined): boolean {
  if (!buffList || !name) {
    return false;
  }
  for (const buff of buffList) {
    if (buff && buff.name === name) {
      return true;
    }
  }
  return false;
}

// Ported from src/Classes/ModStore.lua#L63-L1084 @ bb52d6b
export abstract class ModStore {
  parent?: ModStore;
  actor: ModActor;
  multipliers: Record<string, number>;
  conditions: Record<string, boolean>;
  highPrecisionMods?: Record<string, Record<string, number>>;

  constructor(parent?: ModStore, actor?: ModActor) {
    this.parent = parent;
    this.actor = actor ?? (parent ? parent.actor : {});
    this.multipliers = {};
    this.conditions = {};
    this.highPrecisionMods = parent?.highPrecisionMods;
  }

  abstract addMod(mod: Mod): void;
  abstract addList(modList: Iterable<Mod>): void;

  abstract sum(modType: ModType, cfg?: ModCfg | null, ...modNames: string[]): number;
  abstract more(cfg?: ModCfg | null, ...modNames: string[]): number;
  abstract flag(cfg?: ModCfg | null, ...modNames: string[]): boolean;
  abstract override(cfg?: ModCfg | null, ...modNames: string[]): any;
  abstract list(cfg?: ModCfg | null, ...modNames: string[]): any[];
  abstract tabulate(
    modType: ModType | null | undefined,
    cfg?: ModCfg | null,
    ...modNames: string[]
  ): TabulatedMod[];
  abstract hasMod(
    modType: ModType | null | undefined,
    cfg?: ModCfg | null,
    ...modNames: string[]
  ): boolean;

  /** @internal */
  abstract sumInternal(
    context: ModStore,
    modType: ModType,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): number;

  /** @internal */
  abstract moreInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): number;

  /** @internal */
  abstract flagInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): boolean;

  /** @internal */
  abstract overrideInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): any;

  /** @internal */
  abstract listInternal(
    context: ModStore,
    result: any[],
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): void;

  /** @internal */
  abstract tabulateInternal(
    context: ModStore,
    result: TabulatedMod[],
    modType: ModType | null | undefined,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): void;

  /** @internal */
  abstract hasModInternal(
    modType: ModType | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): boolean;

  // Ported from src/Classes/ModStore.lua#L107 @ bb52d6b
  getHighPrecision(modName: string, modType: ModType): number | undefined {
    if (this.highPrecisionMods?.[modName]?.[modType] !== undefined) {
      return this.highPrecisionMods[modName][modType];
    }
    if (this.parent) {
      return this.parent.getHighPrecision(modName, modType);
    }
    return DEFAULT_HIGH_PRECISION_MODS[modName]?.[modType];
  }

  // Ported from src/Classes/ModStore.lua#L121-L125 @ bb52d6b
  copyList(modList: Iterable<Mod>): void {
    for (const mod of modList) {
      this.addMod(cloneMod(mod));
    }
  }

  // Ported from src/Classes/ModStore.lua#L82-L119 @ bb52d6b
  scaleAddMod(mod: Mod, scale: number, roundToNearest?: boolean): void {
    let unscalable = false;
    if (mod.tags) {
      for (let i = 0; i < mod.tags.length; i++) {
        if ((mod.tags[i] as any).unscalable) {
          unscalable = true;
          break;
        }
      }
    }
    if (scale === 1 || unscalable) {
      this.addMod(mod);
    } else {
      const subMod =
        mod.value && typeof mod.value === 'object' && 'mod' in mod.value && mod.value.mod
          ? (mod.value.mod as Mod)
          : mod;
      const highPrecision = this.getHighPrecision(subMod.name, subMod.type);
      this.addMod(scaleModValue(mod, scale, highPrecision, roundToNearest));
    }
  }

  // Ported from src/Classes/ModStore.lua#L127-L135 @ bb52d6b
  scaleAddList(modList: Iterable<Mod>, scale: number, roundToNearest?: boolean): void {
    if (scale === 1) {
      this.addList(modList);
    } else {
      for (const mod of modList) {
        this.scaleAddMod(mod, scale, roundToNearest);
      }
    }
  }

  // Ported from src/Classes/ModStore.lua#L142-L144 @ bb52d6b
  newMod(modName: string, modType: ModType, modVal: any, ...args: any[]): void {
    this.addMod(createMod(modName, modType, modVal, ...args));
  }

  // Ported from src/Classes/ModStore.lua#L182-L196 @ bb52d6b
  combine(modType: ModType, cfg: ModCfg | null | undefined, ...modNames: string[]): any {
    switch (modType) {
      case 'MORE':
        return this.more(cfg, ...modNames);
      case 'FLAG':
        return this.flag(cfg, ...modNames);
      case 'OVERRIDE':
        return this.override(cfg, ...modNames);
      case 'LIST':
        return this.list(cfg, ...modNames);
      case 'MAX':
        return this.max(cfg, ...modNames);
      default:
        return this.sum(modType, cfg, ...modNames);
    }
  }

  // Ported from src/Classes/ModStore.lua#L228-L237 @ bb52d6b
  sumPositiveValues(modType: ModType, cfg: ModCfg | null | undefined, ...modNames: string[]): number {
    let total = 0;
    const modTable = this.tabulate(modType, cfg, ...modNames);
    for (const entry of modTable) {
      if (typeof entry.value === 'number' && entry.value > 0) {
        total += entry.value;
      }
    }
    return total;
  }

  // Ported from src/Classes/ModStore.lua#L248-L256 @ bb52d6b
  sumNegativeValues(modType: ModType, cfg: ModCfg | null | undefined, ...modNames: string[]): number {
    let total = 0;
    const modTable = this.tabulate(modType, cfg, ...modNames);
    for (const entry of modTable) {
      if (typeof entry.value === 'number' && entry.value < 0) {
        total += entry.value;
      }
    }
    return total;
  }

  // Ported from src/Classes/ModStore.lua#L369-L378 @ bb52d6b
  max(cfg?: ModCfg | null, ...modNames: string[]): number | undefined {
    let maxVal: number | undefined;
    for (const entry of this.tabulate('MAX', cfg, ...modNames)) {
      const val = this.evalMod(entry.mod, cfg);
      if (typeof val === 'number' && val > (maxVal ?? 0)) {
        maxVal = val;
      }
    }
    return maxVal;
  }

  // Ported from src/Classes/ModStore.lua#L409-L415 @ bb52d6b
  getCondition(varName: string, cfg?: ModCfg | null, noMod?: boolean): boolean {
    const overrideCond = (cfg as any)?.overrideCond;
    if (overrideCond && overrideCond[varName] !== undefined) {
      return Boolean(overrideCond[varName]);
    }
    return Boolean(
      this.conditions[varName] ||
        (this.parent && this.parent.getCondition(varName, cfg, true)) ||
        (!noMod && this.flag(cfg, `Condition:${varName}`))
    );
  }

  // Ported from src/Classes/ModStore.lua#L421-L423 @ bb52d6b
  getMultiplier(varName: string, cfg?: ModCfg | null, noMod?: boolean): number {
    const multName = `Multiplier:${varName}`;
    if (!noMod) {
      const overrideVal = this.override(cfg, multName);
      if (overrideVal !== undefined && overrideVal !== null && overrideVal !== false) {
        return Number(overrideVal);
      }
    }
    return (
      (this.multipliers[varName] ?? 0) +
      (this.parent ? this.parent.getMultiplier(varName, cfg, true) : 0) +
      (!noMod ? this.sum('BASE', cfg, multName) : 0)
    );
  }

  // Ported from src/Classes/ModStore.lua#L428-L471 @ bb52d6b
  getStat(stat: string, cfg?: ModCfg | null): number {
    if (stat === 'ManaReservedPercent') {
      const totalMana = this.actor.output?.['Mana'] ?? 0;
      if (totalMana === 0) {
        return 0;
      }
      let reservedPercentMana = 0;
      const activeSkillList = this.actor.activeSkillList;
      if (Array.isArray(activeSkillList)) {
        for (const activeSkill of activeSkillList) {
          if (
            activeSkill.skillTypes?.[SkillType.Aura] &&
            !activeSkill.activeEffect?.statSet?.skillFlags?.disable &&
            activeSkill.buffList?.[0] &&
            activeSkill.buffList[0].name === cfg?.skillName
          ) {
            const manaBase = activeSkill.skillData?.['ManaReservedBase'] ?? 0;
            reservedPercentMana = Math.floor((manaBase / totalMana) * 100);
            break;
          }
        }
      }
      return Math.min(reservedPercentMana, 100);
    }

    if (stat === 'LifeReservedPercent') {
      const totalLife = this.actor.output?.['Life'] ?? 0;
      if (totalLife === 0) {
        return 0;
      }
      let reservedPercentLife = 0;
      const activeSkillList = this.actor.activeSkillList;
      if (Array.isArray(activeSkillList)) {
        for (const activeSkill of activeSkillList) {
          if (
            activeSkill.skillTypes?.[SkillType.HasReservation] &&
            !activeSkill.skillFlags?.disable &&
            activeSkill.buffList?.[0] &&
            cfg &&
            (isNameInBuffList(activeSkill.buffList, cfg.skillName) ||
              isNameInBuffList(activeSkill.buffList, (cfg as any).summonSkillName))
          ) {
            const lifeBase = activeSkill.skillData?.['LifeReservedBase'] ?? 0;
            reservedPercentLife = Math.floor((lifeBase / totalLife) * 100);
            break;
          }
        }
      }
      return Math.min(reservedPercentLife, 100);
    }

    if (stat === 'ManaUnreserved' && Number.isNaN(this.actor.output?.[stat])) {
      return this.actor.output?.['Mana'] ?? 0;
    }
    if (
      stat === 'ManaUnreserved' &&
      this.actor.output?.[stat] !== undefined &&
      this.actor.output[stat] < 0
    ) {
      const reservedPercentBeforeEfficiency =
        (Math.abs(this.actor.output['ManaUnreservedPercent'] ?? 0) + 100) *
        ((100 + (this.actor['ManaEfficiency'] ?? 0)) / 100);
      return (this.actor.output['Mana'] ?? 0) * (Math.ceil(reservedPercentBeforeEfficiency) / 100);
    }

    return this.actor.output?.[stat] ?? (cfg as any)?.skillStats?.[stat] ?? 0;
  }

  // Ported from src/Classes/ModStore.lua#L73-L79 @ bb52d6b
  protected getActor(actorType?: string): any {
    if (!actorType) {
      return undefined;
    }
    if (actorType === 'player') {
      return (
        this.actor.player ||
        (this.actor.parent && this.actor.parent.player) ||
        (this.actor.enemy && this.actor.enemy.player)
      );
    }
    return this.actor[actorType];
  }

  protected resolveActorModStore(actorObj: any): ModStore | undefined {
    if (!actorObj) {
      return undefined;
    }
    if (actorObj instanceof ModStore) {
      return actorObj;
    }
    return actorObj.modDB;
  }

  protected getActorStat(actorType: string | undefined, stat: string, cfg?: ModCfg | null): number {
    if (actorType) {
      const actorObj = this.getActor(actorType);
      const store = this.resolveActorModStore(actorObj);
      if (store) {
        return store.getStat(stat, cfg);
      }
      if (actorObj?.output && stat in actorObj.output) {
        return actorObj.output[stat];
      }
    }
    return this.getStat(stat, cfg);
  }

  // Ported from src/Classes/ModStore.lua#L490-L1084 @ bb52d6b
  evalMod(mod: Mod, cfg?: ModCfg | null, globalLimits?: Record<string, number>): any {
    let value = mod.value;
    const tags = mod.tags ?? [];

    for (const tag of tags) {
      switch (tag.type) {
        case 'IgnoreCond':
        case 'GlobalEffect': {
          break;
        }

        case 'Multiplier': {
          let target: ModStore = this;
          let limitTarget: ModStore = this;

          if ((tag as any).limitActor) {
            const limitActor = this.getActor((tag as any).limitActor);
            const store = this.resolveActorModStore(limitActor);
            if (!store) {
              return undefined;
            }
            limitTarget = store;
          }
          if (tag.actor) {
            const actor = this.getActor(tag.actor);
            const store = this.resolveActorModStore(actor);
            if (!store) {
              return undefined;
            }
            target = store;
          }

          let base = 0;
          if (tag.varList) {
            for (const v of tag.varList) {
              base += target.getMultiplier(v, cfg);
            }
          } else if (tag.var) {
            base = target.getMultiplier(tag.var, cfg);
          }

          const div = (tag as any).divVar
            ? this.getMultiplier((tag as any).divVar, cfg)
            : (tag.div ?? 1);
          let mult = tag.noFloor ? base / div : Math.floor(base / div + 0.0001);

          let limitTotal: number | undefined;
          let limitNegTotal: number | undefined;
          if (tag.limit !== undefined || tag.limitVar !== undefined) {
            const limit =
              tag.limit !== undefined ? tag.limit : limitTarget.getMultiplier(tag.limitVar!, cfg);
            if (tag.limitTotal) {
              limitTotal = limit;
            } else if ((tag as any).limitNegTotal) {
              limitNegTotal = limit;
            } else {
              mult = Math.min(mult, limit);
            }
          }

          if ((tag as any).invert && mult !== 0) {
            mult = 1 / mult;
          }

          if (value && typeof value === 'object') {
            value = cloneValue(value);
            if ('mod' in value && value.mod) {
              value.mod.value = value.mod.value * mult + (tag.base ?? 0);
              if (limitTotal !== undefined) {
                value.mod.value = Math.min(value.mod.value, limitTotal);
              }
              if (limitNegTotal !== undefined) {
                value.mod.value = Math.max(value.mod.value, limitNegTotal);
              }
            } else {
              value.value = value.value * mult + (tag.base ?? 0);
              if (limitTotal !== undefined) {
                value.value = Math.min(value.value, limitTotal);
              }
              if (limitNegTotal !== undefined) {
                value.value = Math.max(value.value, limitNegTotal);
              }
            }
          } else {
            value = value * mult + (tag.base ?? 0);
            if (limitTotal !== undefined) {
              value = Math.min(value, limitTotal);
            }
            if (limitNegTotal !== undefined) {
              value = Math.max(value, limitNegTotal);
            }
          }
          break;
        }

        case 'MultiplierThreshold': {
          let target: ModStore = this;
          let thresholdTarget: ModStore = this;
          if ((tag as any).thresholdActor) {
            const thresholdActor = this.getActor((tag as any).thresholdActor);
            const store = this.resolveActorModStore(thresholdActor);
            if (!store) {
              return undefined;
            }
            thresholdTarget = store;
          }
          if (tag.actor) {
            const actor = this.getActor(tag.actor);
            const store = this.resolveActorModStore(actor);
            if (!store) {
              return undefined;
            }
            target = store;
          }

          let mult = 0;
          if (tag.varList) {
            for (const v of tag.varList) {
              mult += target.getMultiplier(v, cfg);
            }
          } else if (tag.var) {
            mult = target.getMultiplier(tag.var, cfg);
          }

          const threshold =
            tag.threshold !== undefined
              ? tag.threshold
              : ((tag as any).thresholdActor ? thresholdTarget : target).getMultiplier(
                  tag.thresholdVar!,
                  cfg
                );

          let fail: boolean;
          if (tag.upper) {
            fail = tag.equals ? mult >= threshold : mult > threshold;
          } else if (tag.equals) {
            fail = mult !== threshold;
          } else {
            fail = mult < threshold;
          }
          if (tag.neg) {
            fail = !fail;
          }
          if (fail) {
            return undefined;
          }
          break;
        }

        case 'PerStat': {
          let base = 0;
          if (tag.statList) {
            for (const stat of tag.statList) {
              base += this.getActorStat(tag.actor, stat, cfg);
            }
          } else if (tag.stat) {
            base = this.getActorStat(tag.actor, tag.stat, cfg);
          }

          const div = (tag as any).divVar
            ? this.getMultiplier((tag as any).divVar, cfg)
            : (tag.div ?? 1);
          let mult = Math.floor(base / div + 0.0001);

          let limitTotal: number | undefined;
          if (tag.limit !== undefined || tag.limitVar !== undefined) {
            const limit =
              tag.limit !== undefined ? tag.limit : this.getMultiplier(tag.limitVar!, cfg);
            if (tag.limitTotal) {
              limitTotal = limit;
            } else {
              mult = Math.min(mult, limit);
            }
          }

          if (value && typeof value === 'object') {
            value = cloneValue(value);
            if ('mod' in value && value.mod) {
              value.mod.value = value.mod.value * mult + (tag.base ?? 0);
              if (limitTotal !== undefined) {
                value.mod.value = Math.min(value.mod.value, limitTotal);
              }
            } else {
              value.value = value.value * mult + (tag.base ?? 0);
              if (limitTotal !== undefined) {
                value.value = Math.min(value.value, limitTotal);
              }
            }
          } else {
            value = value * mult + (tag.base ?? 0);
            if (limitTotal !== undefined) {
              value = Math.min(value, limitTotal);
            }
          }
          break;
        }

        case 'PercentStat': {
          let base = 0;
          if (tag.statList) {
            for (const stat of tag.statList) {
              base += this.getActorStat(tag.actor, stat, cfg);
            }
          } else if (tag.stat) {
            base = this.getActorStat(tag.actor, tag.stat, cfg);
          }

          const percent =
            tag.percent !== undefined
              ? tag.percent
              : (tag as any).percentVar
                ? this.getMultiplier((tag as any).percentVar, cfg)
                : undefined;
          let mult = base * (percent !== undefined ? percent / 100 : 1);
          if (tag.floor) {
            mult = Math.floor(mult);
          }

          let limitTotal: number | undefined;
          if (tag.limit !== undefined || tag.limitVar !== undefined) {
            const limit =
              tag.limit !== undefined ? tag.limit : this.getMultiplier(tag.limitVar!, cfg);
            if (tag.limitTotal) {
              limitTotal = limit;
            } else {
              mult = Math.min(mult, limit);
            }
          }

          if (value && typeof value === 'object') {
            value = cloneValue(value);
            if ('mod' in value && value.mod) {
              value.mod.value = Math.ceil(value.mod.value * mult + (tag.base ?? 0));
              if (limitTotal !== undefined) {
                value.mod.value = Math.min(value.mod.value, limitTotal);
              }
            } else {
              value.value = Math.ceil(value.value * mult + (tag.base ?? 0));
              if (limitTotal !== undefined) {
                value.value = Math.min(value.value, limitTotal);
              }
            }
          } else {
            value = Math.ceil(value * mult + (tag.base ?? 0));
            if (limitTotal !== undefined) {
              value = Math.min(value, limitTotal);
            }
          }
          break;
        }

        case 'StatThreshold': {
          let stat = 0;
          if (tag.statList) {
            for (const statName of tag.statList) {
              stat += this.getActorStat(tag.actor, statName, cfg);
            }
          } else if (tag.stat) {
            stat = this.getActorStat(tag.actor, tag.stat, cfg);
          }

          let threshold =
            tag.threshold !== undefined
              ? tag.threshold
              : tag.thresholdStat
                ? this.getActorStat(tag.actor, tag.thresholdStat, cfg)
                : 0;
          if (tag.thresholdPercent !== undefined || (tag as any).thresholdPercentVar !== undefined) {
            const thresholdPercent =
              tag.thresholdPercent !== undefined
                ? tag.thresholdPercent
                : this.getMultiplier((tag as any).thresholdPercentVar, cfg);
            threshold = threshold * (thresholdPercent !== undefined ? thresholdPercent / 100 : 1);
          }

          let fail: boolean;
          if (tag.upper) {
            fail = tag.equals ? stat >= threshold : stat > threshold;
          } else if (tag.equals) {
            fail = stat !== threshold;
          } else {
            fail = stat < threshold;
          }
          if (tag.neg) {
            fail = !fail;
          }
          if (fail) {
            return undefined;
          }
          break;
        }

        case 'DistanceRamp': {
          if (!cfg || cfg.skillDist === undefined || cfg.skillDist === null || tag.ramp.length === 0) {
            return undefined;
          }
          const dist = cfg.skillDist;
          const ramp = tag.ramp;
          const first = ramp[0]!;
          const last = ramp[ramp.length - 1]!;
          if (dist <= first[0]) {
            value = value * first[1];
          } else if (dist >= last[0]) {
            value = value * last[1];
          } else {
            for (let r = 0; r < ramp.length - 1; r++) {
              const dat = ramp[r]!;
              const next = ramp[r + 1]!;
              if (dist <= next[0]) {
                value = value * (dat[1] + ((next[1] - dat[1]) * (dist - dat[0])) / (next[0] - dat[0]));
                break;
              }
            }
          }
          break;
        }

        case 'Limit': {
          const limit =
            tag.limit !== undefined
              ? tag.limit
              : tag.limitVar
                ? this.getMultiplier(tag.limitVar, cfg)
                : 0;
          value = (tag as any).neg ? Math.max(value, -limit) : Math.min(value, limit);
          break;
        }

        case 'Condition': {
          let match = false;
          const allOneH =
            (this.actor.weaponData1?.countsAsAll1H ? this.actor.weaponData1 : undefined) ||
            (this.actor.weaponData2?.countsAsAll1H ? this.actor.weaponData2 : undefined);
          if (tag.varList) {
            for (const v of tag.varList) {
              if (tag.neg && allOneH && allOneH[`Added${v}`] !== undefined) {
                if (!allOneH[`Added${v}`]) {
                  return undefined;
                }
              } else if (this.getCondition(v, cfg) || Boolean(cfg?.skillCond?.[v])) {
                match = true;
                break;
              }
            }
          } else if (tag.var) {
            if (tag.neg && allOneH && allOneH[`Added${tag.var}`] !== undefined) {
              if (!allOneH[`Added${tag.var}`]) {
                return undefined;
              }
            } else {
              match = this.getCondition(tag.var, cfg) || Boolean(cfg?.skillCond?.[tag.var]);
            }
          }
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'ActorCondition': {
          let match = false;
          let target: ModStore | undefined = this;
          let actorObj: any;
          if (tag.actor) {
            actorObj = this.getActor(tag.actor);
            target = this.resolveActorModStore(actorObj);
          }
          if (target && (tag.var || tag.varList)) {
            if (tag.varList) {
              for (const v of tag.varList) {
                if (target.getCondition(v, cfg)) {
                  match = true;
                  break;
                }
              }
            } else if (tag.var) {
              match = target.getCondition(tag.var, cfg);
            }
          } else if (actorObj?.conditions && (tag.var || tag.varList)) {
            if (tag.varList) {
              for (const v of tag.varList) {
                if (actorObj.conditions[v]) {
                  match = true;
                  break;
                }
              }
            } else if (tag.var) {
              match = Boolean(actorObj.conditions[tag.var]);
            }
          } else if (tag.actor && cfg && tag.actor === (cfg as any).actor) {
            match = true;
          }
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'SkillName': {
          let match = false;
          const rawMatchName = tag.summonSkill
            ? ((cfg as any)?.summonSkillName ?? '')
            : (cfg?.skillName ?? '');
          const matchName = String(rawMatchName).toLowerCase();
          const partialMatch = Boolean((tag as any).partialMatch);
          if (tag.skillNameList) {
            for (const name of tag.skillNameList) {
              const nameLower = name.toLowerCase();
              if (
                (partialMatch && matchName.includes(nameLower)) ||
                (!partialMatch && nameLower === matchName)
              ) {
                match = true;
                break;
              }
            }
          } else if (tag.skillName) {
            const nameLower = tag.skillName.toLowerCase();
            match = partialMatch ? matchName.includes(nameLower) : nameLower === matchName;
          }
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'SkillId': {
          if (!cfg) {
            return undefined;
          }
          const cfgSkillId = cfg.skillId ?? (cfg as any).skillGrantedEffect?.id;
          if (!cfgSkillId) {
            return undefined;
          }
          let match = cfgSkillId === tag.skillId;
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'SkillPart': {
          if (!cfg) {
            return undefined;
          }
          let match = false;
          if (tag.skillPartList) {
            for (const part of tag.skillPartList) {
              if (part === cfg.skillPart) {
                match = true;
                break;
              }
            }
          } else {
            match = tag.skillPart === cfg.skillPart;
          }
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'SkillType': {
          let match = false;
          if (tag.skillTypeList) {
            for (const st of tag.skillTypeList) {
              if (cfg?.skillTypes?.[st]) {
                match = true;
                break;
              }
            }
          } else if (tag.skillType !== undefined) {
            match = Boolean(cfg?.skillTypes?.[tag.skillType]);
          }
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'GemTag': {
          let match = false;
          const gemTags: Record<string, boolean> | undefined =
            cfg?.skillGem?.tagList ?? (cfg?.skillGem as any)?.tags;
          const hasGemTag = (gt: string): boolean => {
            if (!gemTags) return false;
            const lower = gt.toLowerCase();
            return Boolean(gemTags[lower] || gemTags[gt]);
          };
          if (tag.gemTagList) {
            for (const gt of tag.gemTagList) {
              if (hasGemTag(gt)) {
                match = true;
                break;
              }
            }
          } else if (tag.gemTag) {
            match = hasGemTag(tag.gemTag);
          }
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'GemAttrReq': {
          let match = Boolean(cfg?.gemAttrReq?.[tag.attr]);
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'SlotName': {
          if (!cfg) {
            return undefined;
          }
          let match = false;
          if (tag.slotNameList) {
            for (const slot of tag.slotNameList) {
              if (slot === cfg.slotName) {
                match = true;
                break;
              }
            }
          } else {
            match = tag.slotName === cfg.slotName;
          }
          if (tag.neg) {
            match = !match;
          }
          if (!match) {
            return undefined;
          }
          break;
        }

        case 'ModFlagOr': {
          if (!cfg || !cfg.flags) {
            return undefined;
          }
          if (and64(cfg.flags, tag.modFlags) === 0) {
            return undefined;
          }
          break;
        }

        case 'KeywordFlagAnd': {
          if (!cfg || !cfg.keywordFlags) {
            return undefined;
          }
          if (and64(cfg.keywordFlags, tag.keywordFlags) !== tag.keywordFlags) {
            return undefined;
          }
          break;
        }
      }
    }

    // Apply global limits
    for (let i = 0; i < tags.length; i++) {
      const tag = tags[i] as any;
      if (tag.globalLimit !== undefined) {
        const key = tag.globalLimitKey ?? `${mod.name}:${tag.type}`;
        if (globalLimits) {
          value = value ?? 0;
          globalLimits[key] = globalLimits[key] ?? 0;
          if (globalLimits[key] + value > tag.globalLimit) {
            value = tag.globalLimit - globalLimits[key];
          }
          globalLimits[key] += value;
        } else if (typeof value === 'number' && value > tag.globalLimit) {
          value = tag.globalLimit;
        }
      }
    }

    return value;
  }
}

// Ported from src/Classes/ModDB.lua#L20-L569 @ bb52d6b
export class ModDB extends ModStore {
  mods: Record<string, Mod[]> = {};

  constructor(parent?: ModStore, actor?: ModActor) {
    super(parent, actor);
  }

  // Ported from src/Classes/ModDB.lua#L31-L37 @ bb52d6b
  addMod(mod: Mod): void {
    const name = mod.name;
    if (!this.mods[name]) {
      this.mods[name] = [];
    }
    this.mods[name].push(mod);
  }

  // Ported from src/Classes/ModDB.lua#L113-L122 @ bb52d6b
  addList(modList: Iterable<Mod>): void {
    if (!modList) {
      return;
    }
    for (const mod of modList) {
      this.addMod(mod);
    }
  }

  // Ported from src/Classes/ModDB.lua#L124-L135 @ bb52d6b
  addDB(modDB: ModDB): void {
    for (const [modName, modList] of Object.entries(modDB.mods)) {
      if (!this.mods[modName]) {
        this.mods[modName] = [];
      }
      const target = this.mods[modName];
      for (let i = 0; i < modList.length; i++) {
        target.push(modList[i]!);
      }
    }
  }

  // Ported from src/Classes/ModStore.lua#L202-L217 @ bb52d6b
  sum(modType: ModType, cfg?: ModCfg | null, ...modNames: string[]): number {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.sumInternal(this, modType, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModDB.lua#L137-L212 @ bb52d6b
  sumInternal(
    context: ModStore,
    modType: ModType,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): number {
    let result = 0;
    let globalLimits: Record<string, number> | undefined;

    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      const modList = this.mods[modName];
      if (modList) {
        for (let i = 0; i < modList.length; i++) {
          const mod = modList[i]!;
          if (
            mod.type === modType &&
            and64(flags, mod.flags) === mod.flags &&
            matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
            matchesSource(mod.source, source)
          ) {
            if (mod.tags && mod.tags.length > 0) {
              if (!globalLimits) {
                globalLimits = {};
              }
              const val = context.evalMod(mod, cfg, globalLimits) ?? 0;
              result += val;
            } else {
              result += mod.value;
            }
          }
        }
      }
    }

    if (this.parent) {
      result += this.parent.sumInternal(context, modType, cfg, flags, keywordFlags, source, modNames);
    }
    return result;
  }

  // Ported from src/Classes/ModStore.lua#L261-L276 @ bb52d6b
  more(cfg?: ModCfg | null, ...modNames: string[]): number {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.moreInternal(this, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModDB.lua#L214-L295 @ bb52d6b
  moreInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): number {
    let result = 1;
    let modPrecision: number | undefined;
    let globalLimits: Record<string, number> | undefined;

    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      const modList = this.mods[modName];
      let modResult = 1;
      if (modList) {
        for (let i = 0; i < modList.length; i++) {
          const mod = modList[i]!;
          if (
            mod.type === 'MORE' &&
            and64(flags, mod.flags) === mod.flags &&
            matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
            matchesSource(mod.source, source)
          ) {
            let value: number;
            if (mod.tags && mod.tags.length > 0) {
              if (!globalLimits) {
                globalLimits = {};
              }
              value = context.evalMod(mod, cfg, globalLimits) ?? 0;
            } else {
              value = mod.value ?? 0;
            }
            modResult *= 1 + value / 100;
            const hp = context.getHighPrecision(mod.name, mod.type);
            if (hp !== undefined) {
              modPrecision = modPrecision !== undefined ? Math.max(modPrecision, hp) : hp;
            }
          }
        }
      }
      if (modPrecision !== undefined) {
        const power = Math.pow(10, modPrecision);
        result = Math.floor(result * modResult * power) / power;
      } else {
        result = result * round(modResult, 2);
      }
    }

    if (this.parent) {
      result *= this.parent.moreInternal(context, cfg, flags, keywordFlags, source, modNames);
    }
    return result;
  }

  // Ported from src/Classes/ModStore.lua#L281-L296 @ bb52d6b
  flag(cfg?: ModCfg | null, ...modNames: string[]): boolean {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.flagInternal(this, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModDB.lua#L297-L342 @ bb52d6b
  flagInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): boolean {
    const checkSource = !cfg || !(cfg as any).ignoreSourceInCheckConditions;
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      const modList = this.mods[modName];
      if (modList) {
        for (let i = 0; i < modList.length; i++) {
          const mod = modList[i]!;
          if (
            mod.type === 'FLAG' &&
            and64(flags, mod.flags) === mod.flags &&
            matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
            (!checkSource || matchesSource(mod.source, source))
          ) {
            if (mod.tags && mod.tags.length > 0) {
              if (context.evalMod(mod, cfg)) {
                return true;
              }
            } else if (mod.value) {
              return true;
            }
          }
        }
      }
    }
    if (this.parent) {
      return this.parent.flagInternal(context, cfg, flags, keywordFlags, source, modNames);
    }
    return false;
  }

  // Ported from src/Classes/ModStore.lua#L301-L316 @ bb52d6b
  override(cfg?: ModCfg | null, ...modNames: string[]): any {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.overrideInternal(this, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModDB.lua#L344-L389 @ bb52d6b
  overrideInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): any {
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      const modList = this.mods[modName];
      if (modList) {
        for (let i = 0; i < modList.length; i++) {
          const mod = modList[i]!;
          if (
            mod.type === 'OVERRIDE' &&
            and64(flags, mod.flags) === mod.flags &&
            matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
            matchesSource(mod.source, source)
          ) {
            if (mod.tags && mod.tags.length > 0) {
              const value = context.evalMod(mod, cfg);
              if (value !== undefined && value !== null && value !== false) {
                return value;
              }
            } else if (mod.value !== undefined && mod.value !== null && mod.value !== false) {
              return mod.value;
            }
          }
        }
      }
    }
    if (this.parent) {
      return this.parent.overrideInternal(context, cfg, flags, keywordFlags, source, modNames);
    }
    return undefined;
  }

  // Ported from src/Classes/ModStore.lua#L321-L339 @ bb52d6b
  list(cfg?: ModCfg | null, ...modNames: string[]): any[] {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    const result: any[] = [];
    this.listInternal(this, result, cfg, flags, keywordFlags, source, modNames);
    return result;
  }

  // Ported from src/Classes/ModDB.lua#L391-L436 @ bb52d6b
  listInternal(
    context: ModStore,
    result: any[],
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): void {
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      const modList = this.mods[modName];
      if (modList) {
        for (let i = 0; i < modList.length; i++) {
          const mod = modList[i]!;
          if (
            mod.type === 'LIST' &&
            and64(flags, mod.flags) === mod.flags &&
            matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
            matchesSource(mod.source, source)
          ) {
            if (mod.tags && mod.tags.length > 0) {
              const value = context.evalMod(mod, cfg);
              if (value !== undefined && value !== null && value !== false) {
                result.push(value);
              }
            } else if (mod.value !== undefined && mod.value !== null && mod.value !== false) {
              result.push(mod.value);
            }
          }
        }
      }
    }
    if (this.parent) {
      this.parent.listInternal(context, result, cfg, flags, keywordFlags, source, modNames);
    }
  }

  // Ported from src/Classes/ModStore.lua#L345-L364 @ bb52d6b
  tabulate(
    modType: ModType | null | undefined,
    cfg?: ModCfg | null,
    ...modNames: string[]
  ): TabulatedMod[] {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    const result: TabulatedMod[] = [];
    this.tabulateInternal(this, result, modType, cfg, flags, keywordFlags, source, modNames);
    return result;
  }

  // Ported from src/Classes/ModDB.lua#L438-L493 @ bb52d6b
  tabulateInternal(
    context: ModStore,
    result: TabulatedMod[],
    modType: ModType | null | undefined,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): void {
    let globalLimits: Record<string, number> | undefined;
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      const modList = this.mods[modName];
      if (modList) {
        for (let i = 0; i < modList.length; i++) {
          const mod = modList[i]!;
          if (
            (!modType || mod.type === modType) &&
            and64(flags, mod.flags) === mod.flags &&
            matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
            matchesSource(mod.source, source)
          ) {
            let value: any;
            if (mod.tags && mod.tags.length > 0) {
              if (!globalLimits) {
                globalLimits = {};
              }
              value = context.evalMod(mod, cfg, globalLimits);
            } else {
              value = mod.value;
            }
            if (
              value !== undefined &&
              value !== null &&
              value !== false &&
              (value !== 0 || mod.type === 'OVERRIDE')
            ) {
              result.push({ value, mod });
            }
          }
        }
      }
    }
    if (this.parent) {
      this.parent.tabulateInternal(
        context,
        result,
        modType,
        cfg,
        flags,
        keywordFlags,
        source,
        modNames
      );
    }
  }

  // Ported from src/Classes/ModStore.lua#L388-L403 @ bb52d6b
  hasMod(
    modType: ModType | null | undefined,
    cfg?: ModCfg | null,
    ...modNames: string[]
  ): boolean {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.hasModInternal(modType, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModDB.lua#L495-L532 @ bb52d6b
  hasModInternal(
    modType: ModType | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): boolean {
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      const modList = this.mods[modName];
      if (modList) {
        for (let i = 0; i < modList.length; i++) {
          const mod = modList[i]!;
          if (
            (!modType || mod.type === modType) &&
            and64(flags, mod.flags) === mod.flags &&
            matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
            matchesSource(mod.source, source)
          ) {
            return true;
          }
        }
      }
    }
    if (this.parent) {
      return this.parent.hasModInternal(modType, flags, keywordFlags, source, modNames);
    }
    return false;
  }
}

// Ported from src/Classes/ModList.lua#L19-L429 @ bb52d6b
export class ModList extends ModStore implements Iterable<Mod> {
  mods: Mod[] = [];

  constructor(parent?: ModStore, actor?: ModActor) {
    super(parent, actor);
  }

  [Symbol.iterator](): Iterator<Mod> {
    return this.mods[Symbol.iterator]();
  }

  toArray(): Mod[] {
    return [...this.mods];
  }

  get length(): number {
    return this.mods.length;
  }

  // Ported from src/Classes/ModList.lua#L29-L31 @ bb52d6b
  addMod(mod: Mod): void {
    this.mods.push(mod);
  }

  // Ported from src/Classes/ModList.lua#L90-L96 @ bb52d6b
  addList(modList: Iterable<Mod>): void {
    if (!modList) {
      return;
    }
    for (const mod of modList) {
      this.mods.push(mod);
    }
  }

  // Ported from src/Classes/ModList.lua#L75-L88 @ bb52d6b
  mergeMod(mod: Mod, skipNonAdditive?: boolean): void {
    if (mod.type === 'BASE' || mod.type === 'INC' || mod.type === 'MORE') {
      for (let i = 0; i < this.mods.length; i++) {
        if (compareModParams(this.mods[i]!, mod)) {
          const merged = cloneMod(this.mods[i]!);
          merged.value = merged.value + mod.value;
          this.mods[i] = merged;
          return;
        }
      }
    }
    if (!skipNonAdditive) {
      this.addMod(mod);
    }
  }

  // Ported from src/Classes/ModList.lua#L98-L100 @ bb52d6b
  mergeNewMod(modName: string, modType: ModType, modVal: any, ...args: any[]): void {
    this.mergeMod(createMod(modName, modType, modVal, ...args));
  }

  // Ported from src/Classes/ModStore.lua#L202-L217 @ bb52d6b
  sum(modType: ModType, cfg?: ModCfg | null, ...modNames: string[]): number {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.sumInternal(this, modType, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModList.lua#L125-L162 @ bb52d6b
  sumInternal(
    context: ModStore,
    modType: ModType,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): number {
    let result = 0;
    let globalLimits: Record<string, number> | undefined;

    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      for (let i = 0; i < this.mods.length; i++) {
        const mod = this.mods[i]!;
        if (
          mod.name === modName &&
          mod.type === modType &&
          and64(flags, mod.flags) === mod.flags &&
          matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
          matchesSource(mod.source, source)
        ) {
          if (mod.tags && mod.tags.length > 0) {
            if (!globalLimits) {
              globalLimits = {};
            }
            result += context.evalMod(mod, cfg, globalLimits) ?? 0;
          } else {
            result += mod.value;
          }
        }
      }
    }

    if (this.parent) {
      result += this.parent.sumInternal(context, modType, cfg, flags, keywordFlags, source, modNames);
    }
    return result;
  }

  // Ported from src/Classes/ModStore.lua#L261-L276 @ bb52d6b
  more(cfg?: ModCfg | null, ...modNames: string[]): number {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.moreInternal(this, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModList.lua#L164-L227 @ bb52d6b
  moreInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): number {
    let result = 1;
    let modPrecision: number | undefined;
    let globalLimits: Record<string, number> | undefined;

    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      let modResult = 1;
      for (let i = 0; i < this.mods.length; i++) {
        const mod = this.mods[i]!;
        if (
          mod.name === modName &&
          mod.type === 'MORE' &&
          and64(flags, mod.flags) === mod.flags &&
          matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
          matchesSource(mod.source, source)
        ) {
          let value: number;
          if (mod.tags && mod.tags.length > 0) {
            if (!globalLimits) {
              globalLimits = {};
            }
            value = context.evalMod(mod, cfg, globalLimits) ?? 0;
          } else {
            value = mod.value ?? 0;
          }
          modResult *= 1 + value / 100;
          const hp = context.getHighPrecision(mod.name, mod.type);
          if (hp !== undefined) {
            modPrecision = modPrecision !== undefined ? Math.max(modPrecision, hp) : hp;
          }
        }
      }
      if (modPrecision !== undefined) {
        const power = Math.pow(10, modPrecision);
        result = Math.floor(result * modResult * power) / power;
      } else {
        result = result * round(modResult, 2);
      }
    }

    if (this.parent) {
      result *= this.parent.moreInternal(context, cfg, flags, keywordFlags, source, modNames);
    }
    return result;
  }

  // Ported from src/Classes/ModStore.lua#L281-L296 @ bb52d6b
  flag(cfg?: ModCfg | null, ...modNames: string[]): boolean {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.flagInternal(this, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModList.lua#L229-L266 @ bb52d6b
  flagInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): boolean {
    const checkSource = !cfg || !(cfg as any).ignoreSourceInCheckConditions;
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      for (let i = 0; i < this.mods.length; i++) {
        const mod = this.mods[i]!;
        if (
          mod.name === modName &&
          mod.type === 'FLAG' &&
          and64(flags, mod.flags) === mod.flags &&
          matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
          (!checkSource || matchesSource(mod.source, source))
        ) {
          if (mod.tags && mod.tags.length > 0) {
            if (context.evalMod(mod, cfg)) {
              return true;
            }
          } else if (mod.value) {
            return true;
          }
        }
      }
    }
    if (this.parent) {
      return this.parent.flagInternal(context, cfg, flags, keywordFlags, source, modNames);
    }
    return false;
  }

  // Ported from src/Classes/ModStore.lua#L301-L316 @ bb52d6b
  override(cfg?: ModCfg | null, ...modNames: string[]): any {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.overrideInternal(this, cfg, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModList.lua#L268-L307 @ bb52d6b
  overrideInternal(
    context: ModStore,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): any {
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      for (let i = 0; i < this.mods.length; i++) {
        const mod = this.mods[i]!;
        if (
          mod.name === modName &&
          mod.type === 'OVERRIDE' &&
          and64(flags, mod.flags) === mod.flags &&
          matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
          matchesSource(mod.source, source)
        ) {
          if (mod.tags && mod.tags.length > 0) {
            const value = context.evalMod(mod, cfg);
            if (value !== undefined && value !== null && value !== false) {
              return value;
            }
          } else if (mod.value !== undefined && mod.value !== null && mod.value !== false) {
            return mod.value;
          }
        }
      }
    }
    if (this.parent) {
      return this.parent.overrideInternal(context, cfg, flags, keywordFlags, source, modNames);
    }
    return undefined;
  }

  // Ported from src/Classes/ModStore.lua#L321-L339 @ bb52d6b
  list(cfg?: ModCfg | null, ...modNames: string[]): any[] {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    const result: any[] = [];
    this.listInternal(this, result, cfg, flags, keywordFlags, source, modNames);
    return result;
  }

  // Ported from src/Classes/ModList.lua#L309-L348 @ bb52d6b
  listInternal(
    context: ModStore,
    result: any[],
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): void {
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      for (let i = 0; i < this.mods.length; i++) {
        const mod = this.mods[i]!;
        if (
          mod.name === modName &&
          mod.type === 'LIST' &&
          and64(flags, mod.flags) === mod.flags &&
          matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
          matchesSource(mod.source, source)
        ) {
          if (mod.tags && mod.tags.length > 0) {
            const value = context.evalMod(mod, cfg);
            if (value !== undefined && value !== null && value !== false) {
              result.push(value);
            }
          } else if (mod.value !== undefined && mod.value !== null && mod.value !== false) {
            result.push(mod.value);
          }
        }
      }
    }
    if (this.parent) {
      this.parent.listInternal(context, result, cfg, flags, keywordFlags, source, modNames);
    }
  }

  // Ported from src/Classes/ModStore.lua#L345-L364 @ bb52d6b
  tabulate(
    modType: ModType | null | undefined,
    cfg?: ModCfg | null,
    ...modNames: string[]
  ): TabulatedMod[] {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    const result: TabulatedMod[] = [];
    this.tabulateInternal(this, result, modType, cfg, flags, keywordFlags, source, modNames);
    return result;
  }

  // Ported from src/Classes/ModList.lua#L350-L391 @ bb52d6b
  tabulateInternal(
    context: ModStore,
    result: TabulatedMod[],
    modType: ModType | null | undefined,
    cfg: ModCfg | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): void {
    let globalLimits: Record<string, number> | undefined;
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      for (let i = 0; i < this.mods.length; i++) {
        const mod = this.mods[i]!;
        if (
          mod.name === modName &&
          (!modType || mod.type === modType) &&
          and64(flags, mod.flags) === mod.flags &&
          matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
          matchesSource(mod.source, source)
        ) {
          let value: any;
          if (mod.tags && mod.tags.length > 0) {
            if (!globalLimits) {
              globalLimits = {};
            }
            value = context.evalMod(mod, cfg, globalLimits);
          } else {
            value = mod.value;
          }
          if (
            value !== undefined &&
            value !== null &&
            value !== false &&
            (value !== 0 || mod.type === 'OVERRIDE')
          ) {
            result.push({ value, mod });
          }
        }
      }
    }
    if (this.parent) {
      this.parent.tabulateInternal(
        context,
        result,
        modType,
        cfg,
        flags,
        keywordFlags,
        source,
        modNames
      );
    }
  }

  // Ported from src/Classes/ModStore.lua#L388-L403 @ bb52d6b
  hasMod(
    modType: ModType | null | undefined,
    cfg?: ModCfg | null,
    ...modNames: string[]
  ): boolean {
    const flags = cfg?.flags ?? 0;
    const keywordFlags = cfg?.keywordFlags ?? 0;
    const source = cfg?.source;
    return this.hasModInternal(modType, flags, keywordFlags, source, modNames);
  }

  // Ported from src/Classes/ModList.lua#L392-L423 @ bb52d6b
  hasModInternal(
    modType: ModType | null | undefined,
    flags: number,
    keywordFlags: number,
    source: string | undefined,
    modNames: string[]
  ): boolean {
    for (let n = 0; n < modNames.length; n++) {
      const modName = modNames[n]!;
      for (let i = 0; i < this.mods.length; i++) {
        const mod = this.mods[i]!;
        if (
          mod.name === modName &&
          (!modType || mod.type === modType) &&
          and64(flags, mod.flags) === mod.flags &&
          matchKeywordFlags(keywordFlags, mod.keywordFlags) &&
          matchesSource(mod.source, source)
        ) {
          return true;
        }
      }
    }
    if (this.parent) {
      return this.parent.hasModInternal(modType, flags, keywordFlags, source, modNames);
    }
    return false;
  }
}

// Ported from src/Modules/CalcTools.lua#L15-L19 @ bb52d6b
export function calcMod(modStore: ModStore, cfg: ModCfg | null | undefined, ...names: string[]): number {
  return (1 + modStore.sum('INC', cfg, ...names) / 100) * modStore.more(cfg, ...names);
}

// Ported from src/Modules/CalcTools.lua#L49-L57 @ bb52d6b
export function calcVal(modStore: ModStore, name: string, cfg?: ModCfg | null): number {
  const baseVal = modStore.sum('BASE', cfg, name);
  if (baseVal !== 0) {
    return baseVal * calcMod(modStore, cfg, name);
  }
  return 0;
}

// Ported from src/Modules/CalcTools.lua#L26-L47 @ bb52d6b
export function calcMods(
  modStore: ModStore,
  cfg: ModCfg | null | undefined,
  ...names: string[]
): { base: number; inc: number; more: number; val: number } {
  const base = modStore.sum('BASE', cfg, ...names);
  const inc = modStore.sum('INC', cfg, ...names);
  const more = modStore.more(cfg, ...names);
  const val = base !== 0 ? base * (1 + inc / 100) * more : 0;
  return { base, inc, more, val };
}

// Ported from src/Classes/ModStore.lua#L345-L364 and src/Modules/CalcTools.lua#L15-L57 @ bb52d6b
export function buildStatBreakdown(
  modStore: ModStore,
  label: string,
  statNames: string[],
  cfg?: ModCfg | null,
  options?: { baseOverride?: number; finalOverride?: number; includeBaseMods?: boolean }
): StatBreakdown {
  const includeBaseMods = options?.includeBaseMods ?? true;
  const tabulated = statNames.length > 0 ? modStore.tabulate(null, cfg, ...statNames) : [];

  const sumBase = statNames.length > 0 ? modStore.sum('BASE', cfg, ...statNames) : 0;
  const base = options?.baseOverride !== undefined ? options.baseOverride : sumBase;
  const inc = statNames.length > 0 ? modStore.sum('INC', cfg, ...statNames) : 0;
  const more = statNames.length > 0 ? modStore.more(cfg, ...statNames) : 1;
  const overrideVal = statNames.length > 0 ? modStore.override(cfg, ...statNames) : undefined;

  const computedFinal =
    typeof overrideVal === 'number' ? overrideVal : base * (1 + inc / 100) * more;
  const finalValue = options?.finalOverride !== undefined ? options.finalOverride : computedFinal;

  const rows: StatBreakdownRow[] = [];
  for (let i = 0; i < tabulated.length; i++) {
    const entry = tabulated[i]!;
    const mod = entry.mod;
    if (
      mod.type !== 'BASE' &&
      mod.type !== 'INC' &&
      mod.type !== 'MORE' &&
      mod.type !== 'OVERRIDE'
    ) {
      continue;
    }
    if (mod.type === 'BASE' && !includeBaseMods) {
      continue;
    }
    const row: StatBreakdownRow = {
      value: typeof entry.value === 'number' ? entry.value : Number(entry.value) || 0,
      modType: mod.type,
      source: mod.source ?? 'Unknown',
      name: mod.name,
      flags: mod.flags,
      keywordFlags: mod.keywordFlags,
    };
    if (mod.tags && mod.tags.length > 0) {
      row.tagsText = formatTags(mod.tags);
    }
    if (mod.parsedLine !== undefined) {
      row.parsedLine = mod.parsedLine;
    }
    rows.push(row);
  }

  const formulaLines: string[] = [];
  if (typeof overrideVal === 'number') {
    formulaLines.push(`Override: ${overrideVal}`);
  } else {
    formulaLines.push(`Base: ${base}`);
    if (inc !== 0) {
      formulaLines.push(
        `Increased/Reduced: ${inc >= 0 ? '+' : ''}${inc}% (x${round(1 + inc / 100, 4)})`
      );
    }
    if (more !== 1) {
      formulaLines.push(`More/Less: x${round(more, 4)}`);
    }
    formulaLines.push(
      `Total: ${base} * ${round(1 + inc / 100, 4)} * ${round(more, 4)} = ${round(finalValue, 2)}`
    );
  }

  return {
    stat: statNames[0] ?? label,
    label,
    finalValue,
    base,
    inc,
    more,
    formulaLines,
    rows,
  };
}

export { floor, ModFlag, KeywordFlag, SkillType };
