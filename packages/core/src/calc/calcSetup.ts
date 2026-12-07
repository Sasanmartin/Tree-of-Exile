// Ported from src/Modules/CalcSetup.lua#L956-L1150 @ bb52d6b

import type { AttributeChoice, Build, SkillGroup, TreeSpec } from '../schema/build';
import type { AscendancyDef, ClassDef, PassiveNode, PassiveTreePack } from '../schema/tree';
import {
  getActiveClass,
  getDefaultAttributeForClass,
  getNodeAttributeChoice,
  resolveSwitchableNode,
} from '../tree/passiveSpec';
import { evaluateRadiusJewelEffects } from '../tree/jewelRadius';
import type {
  ActiveCharmSummary,
  ActiveFlaskSummary,
  FlaskCharmSummary,
  ItemsPack,
  Mod,
  ParsedItem,
  SkillsPack,
  UnsupportedModLine,
} from './types';
import { round } from './types';
import { ModDB, type ModActor } from './modStore';
import { parseModLines } from './modParser';
import { parseItem } from './item';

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
    if (
      candidateName &&
      !ITEM_METADATA_PREFIXES.some((p) => candidateName.toLowerCase().startsWith(p))
    ) {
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

export interface CalcEnv {
  build: Build;
  tree: PassiveTreePack;
  skills: SkillsPack;
  itemsPack?: ItemsPack;
  player: ModActor;
  enemy: ModActor;
  modDB: ModDB;
  enemyDB: ModDB;
  playerOutput: Record<string, number>;
  enemyOutput: Record<string, number>;
  charLevel: number;
  enemyLevel: number;
  activeSpec?: TreeSpec;
  activeClass?: ClassDef | AscendancyDef;
  defaultAttr: AttributeChoice;
  activeWeaponSet: 1 | 2;
  baseStr: number;
  baseDex: number;
  baseInt: number;
  equippedBySlot: Record<string, ParsedItem>;
  activeSkillGroups: SkillGroup[];
  config: Record<string, number | boolean | string>;
  unsupportedMods: UnsupportedModLine[];
  appliedNodeIds: Set<number>;
  grantedPassiveNodeIds: Set<number>;
  flaskCharmSummary?: FlaskCharmSummary;
}

export interface AnointedNodeSource {
  sourceSlot: string;
  itemName: string;
  notableName: string;
}

const notableByNameCache = new WeakMap<Record<string, PassiveNode>, Map<string, PassiveNode>>();

function getNotableIndex(tree: PassiveTreePack): Map<string, PassiveNode> {
  const cached = notableByNameCache.get(tree.nodes);
  if (cached) return cached;

  const index = new Map<string, PassiveNode>();
  const rank = (node: PassiveNode): number => {
    if (node.type === 'Notable' && !node.ascendancyName && node.recipe?.length) return 4;
    if (node.type === 'Notable' && !node.ascendancyName) return 3;
    if (node.type === 'Notable' || node.isNotable) return 2;
    if (node.type === 'Keystone' || node.isKeystone) return 1;
    return 0;
  };

  for (const node of Object.values(tree.nodes)) {
    if (!node.name) continue;
    const nodeRank = rank(node);
    if (nodeRank === 0) continue;
    const key = node.name.trim().toLowerCase();
    const existing = index.get(key);
    if (!existing || nodeRank > rank(existing)) {
      index.set(key, node);
    }
  }
  notableByNameCache.set(tree.nodes, index);
  return index;
}

/**
 * Resolves a tree Notable (or Keystone) by case-insensitive display name,
 * matching PoB 2's `PassiveTree.lua` notable lookup for `Allocates <Notable>` anoints.
 */
export function resolveNotableByName(
  tree: PassiveTreePack,
  name: string,
): PassiveNode | undefined {
  const key = name.trim().replace(/\.+$/, '').toLowerCase();
  if (!key) return undefined;
  return getNotableIndex(tree).get(key);
}

/**
 * Inspects equipped items in the active ItemSet (and socketed jewels in the active TreeSpec)
 * to resolve every passive tree node granted by `Allocates <Notable>` lines.
 */
export function resolveAnointedNodes(
  build: Build,
  tree: PassiveTreePack,
  itemsPack?: ItemsPack,
): Map<number, AnointedNodeSource> {
  const result = new Map<number, AnointedNodeSource>();
  const itemSetIndex = Math.min(
    Math.max(0, build.activeItemSet ?? 0),
    Math.max(0, (build.itemSets?.length ?? 1) - 1),
  );
  const activeItemSet = build.itemSets?.[itemSetIndex] ?? build.itemSets?.[0];
  const activeWeaponSet = build.activeWeaponSet ?? 1;

  if (activeItemSet?.slots) {
    for (const [slotName, itemId] of Object.entries(activeItemSet.slots)) {
      if (
        slotName === 'Flask 1' ||
        slotName === 'Flask 2' ||
        slotName === 'Charm 1' ||
        slotName === 'Charm 2' ||
        slotName === 'Charm 3'
      ) {
        continue;
      }
      const isSwapSlot =
        slotName === 'Weapon 1 Swap' ||
        slotName === 'Weapon 2 Swap' ||
        slotName.endsWith('Swap') ||
        slotName.includes('Weapon Set 2');
      const isPrimaryWeaponSlot = slotName === 'Weapon 1' || slotName === 'Weapon 2';
      if (activeWeaponSet === 1 && isSwapSlot) continue;
      if (activeWeaponSet === 2 && isPrimaryWeaponSlot) continue;

      const stored = build.items?.[String(itemId)];
      if (!stored?.raw || !/allocates\s+/i.test(stored.raw)) continue;
      const normalizedSlot =
        activeWeaponSet === 2 && isSwapSlot
          ? slotName.replace(' Swap', '').replace(' Weapon Set 2', '').trim()
          : slotName;
      const parsed = parseItem(stored.raw, itemsPack, normalizedSlot);
      for (const notableName of parsed.allocatedPassives) {
        const node = resolveNotableByName(tree, notableName);
        if (node && !result.has(node.id)) {
          result.set(node.id, {
            sourceSlot: normalizedSlot,
            itemName: parsed.name,
            notableName: node.name,
          });
        }
      }
    }
  }

  const activeSpec = build.specs[build.activeSpec] ?? build.specs[0];
  if (activeSpec?.sockets) {
    const allocatedSet = new Set(activeSpec.nodes);
    for (const [sockIdStr, jewelItemId] of Object.entries(activeSpec.sockets)) {
      const sockId = Number.parseInt(sockIdStr, 10);
      if (!Number.isFinite(sockId) || !allocatedSet.has(sockId) || jewelItemId <= 0) continue;
      const stored = build.items?.[String(jewelItemId)];
      if (!stored?.raw || !/allocates\s+/i.test(stored.raw)) continue;
      const parsed = parseItem(stored.raw, itemsPack, 'Jewel');
      for (const notableName of parsed.allocatedPassives) {
        const node = resolveNotableByName(tree, notableName);
        if (node && !result.has(node.id)) {
          result.set(node.id, {
            sourceSlot: 'Jewel Socket',
            itemName: parsed.name,
            notableName: node.name,
          });
        }
      }
    }
  }

  return result;
}

export interface InitEnvOptions {
  /** Skip applying passive tree nodes (useful when evaluating custom node sets in Phase 4). */
  skipPassives?: boolean;
  /** Additional passive node IDs to apply on top of the active spec (e.g. hovered node delta). */
  extraNodes?: number[];
  /** Passive node IDs to exclude from the active spec (e.g. removal delta). */
  excludeNodes?: Set<number> | number[];
  /** Pre-parsed equipped items keyed by normalized slot name (avoids re-parsing items in Power Report). */
  preParsedEquippedBySlot?: Record<string, ParsedItem>;
  /** Override active Weapon Set (`1 | 2`) for per-skill Full DPS evaluation. */
  weaponSetOverride?: 1 | 2;
}

/**
 * Shallow-clones a `ModDB` onto a new `ModActor` so candidate passive-node deltas
 * (Phase 4 hovered-node preview & Power Report) can mutate `mods`/`conditions`/`multipliers`
 * without affecting the base environment.
 */
export function cloneModDB(source: ModDB, actor: ModActor): ModDB {
  const copy = new ModDB(undefined, actor);
  for (const [key, list] of Object.entries(source.mods)) {
    copy.mods[key] = [...list] as Mod[];
  }
  copy.conditions = { ...source.conditions };
  copy.multipliers = { ...source.multipliers };
  copy.highPrecisionMods = source.highPrecisionMods;
  return copy;
}

/**
 * Clones a prepared `CalcEnv` while reusing immutable pack references and parsed items.
 */
export function cloneCalcEnv(env: CalcEnv): CalcEnv {
  const playerOutput: Record<string, number> = { ...env.playerOutput };
  const enemyOutput: Record<string, number> = { ...env.enemyOutput };
  const player: ModActor = {
    output: playerOutput,
    ...(env.player.weaponData1 ? { weaponData1: env.player.weaponData1 } : {}),
    ...(env.player.weaponData2 ? { weaponData2: env.player.weaponData2 } : {}),
  };
  const enemy: ModActor = { output: enemyOutput };
  player.enemy = enemy;
  player.player = player;
  enemy.player = player;
  enemy.enemy = enemy;

  const modDB = cloneModDB(env.modDB, player);
  const enemyDB = cloneModDB(env.enemyDB, enemy);
  player.modDB = modDB;
  enemy.modDB = enemyDB;

  return {
    ...env,
    player,
    enemy,
    modDB,
    enemyDB,
    playerOutput,
    enemyOutput,
    unsupportedMods: [...env.unsupportedMods],
    appliedNodeIds: new Set(env.appliedNodeIds),
    grantedPassiveNodeIds: new Set(env.grantedPassiveNodeIds),
  };
}

/**
 * Applies a single passive tree node (including attribute choice overrides,
 * switchable ascendancy options, and any jewel socketed in that node) to `env.modDB`.
 */
export function applyPassiveNodeToEnv(
  env: CalcEnv,
  nodeId: number,
  spec?: TreeSpec,
  collectedJewels?: Array<{ socketNodeId: number; parsedJewel: ParsedItem }>,
  smallPassiveMods?: Mod[],
): void {
  const { tree, build, itemsPack, modDB, unsupportedMods } = env;
  const rawNode = tree.nodes[String(nodeId)];
  if (!rawNode || rawNode.isOnlyImage || rawNode.type === 'OnlyImage') {
    return;
  }
  if (
    (rawNode.type === 'ClassStart' ||
      rawNode.type === 'AscendClassStart' ||
      rawNode.isAscendancyStart) &&
    (!rawNode.stats || rawNode.stats.length === 0)
  ) {
    return;
  }

  const normalizedSpec: TreeSpec | undefined = spec
    ? {
        ...spec,
        attributeOverrides: spec.attributeOverrides ?? {
          str: [],
          dex: [],
          int: [],
        },
      }
    : undefined;
  const node =
    (normalizedSpec ? resolveSwitchableNode(tree, normalizedSpec, rawNode) : undefined) ??
    rawNode;
  const source = `Tree: ${node.name || node.id}`;
  const isSmallPassive =
    !node.isNotable &&
    !node.isKeystone &&
    !node.ascendancyName &&
    !node.isJewelSocket &&
    node.type !== 'ClassStart' &&
    node.type !== 'AscendClassStart' &&
    !node.isAscendancyStart;

  if (node.isAttribute) {
    const choice = normalizedSpec ? getNodeAttributeChoice(normalizedSpec, nodeId) : null;
    if (choice) {
      const attrStat =
        choice === 'str' ? 'Str' : choice === 'dex' ? 'Dex' : 'Int';
      const attrMod: Mod = {
        name: attrStat,
        type: 'BASE',
        value: 5,
        source,
        flags: 0,
        keywordFlags: 0,
        tags: [],
      };
      modDB.addMod(attrMod);
      if (smallPassiveMods && isSmallPassive) {
        smallPassiveMods.push(attrMod);
      }
    }
  } else if (node.stats && node.stats.length > 0) {
    const parsed = parseModLines(node.stats, source);
    modDB.addList(parsed.mods);
    if (smallPassiveMods && isSmallPassive) {
      smallPassiveMods.push(...parsed.mods);
    }
    if (parsed.unsupported.length > 0) {
      unsupportedMods.push(...parsed.unsupported);
    }
  }

  // Apply jewel socketed in this allocated passive node, if any
  const socketedItemId = spec?.sockets?.[String(nodeId)];
  if (socketedItemId !== undefined) {
    const storedJewel = build.items?.[String(socketedItemId)];
    if (storedJewel?.raw) {
      const jewelSlot = `Jewel ${nodeId}`;
      const parsedJewel = parseItem(storedJewel.raw, itemsPack, jewelSlot);
      collectedJewels?.push({ socketNodeId: nodeId, parsedJewel });
      const jewelSource = `Tree: Jewel (${parsedJewel.name})`;
      modDB.addList(parsedJewel.modList);
      if (parsedJewel.spiritValue > 0) {
        modDB.newMod('Spirit', 'BASE', parsedJewel.spiritValue, jewelSource);
      }
      if (parsedJewel.unsupportedLines.length > 0) {
        for (const uLine of parsedJewel.unsupportedLines) {
          unsupportedMods.push({ line: uLine, source: jewelSource });
        }
      }
    }
  }
}

/**
 * Prepares a base `CalcEnv` with actor/enemy `ModDB`s, class & level base stats,
 * config flags, passive tree + ascendancy + attribute overrides + jewel sockets,
 * and equipped items (with Weapon Set 1/2 slot swapping and rune/soul-core mods).
 *
 * Designed for reuse in Phase 4 hovered-node deltas & Power Report via `cloneCalcEnv`
 * + `applyPassiveNodeToEnv` or `InitEnvOptions`.
 *
 * // Ported from src/Modules/CalcSetup.lua#L956-L1150 @ bb52d6b
 */
export function prepareBaseEnv(
  build: Build,
  tree: PassiveTreePack,
  skills: SkillsPack,
  itemsPack?: ItemsPack,
  options?: InitEnvOptions,
): CalcEnv {
  const unsupportedMods: UnsupportedModLine[] = [];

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
  const baseEvasion = skills.characterConstants?.['base_evasion_rating'] ?? 7;
  const accuracyPerLevel = skills.characterConstants?.['accuracy_rating_per_level'] ?? 6;
  const baseCritBonus =
    skills.characterConstants?.['base_critical_hit_damage_bonus'] ?? 100;

  const cfgMap = build.config ?? {};
  const disableCampaignQuests = cfgMap['disableCampaignQuests'] === true;
  const resistPenalty =
    typeof cfgMap['resistancePenalty'] === 'number'
      ? cfgMap['resistancePenalty']
      : disableCampaignQuests
        ? -60
        : -50;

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
  modDB.newMod('Evasion', 'BASE', baseEvasion, 'Base');
  modDB.newMod('Accuracy', 'BASE', accuracyPerLevel, 'Base', {
    type: 'Multiplier',
    var: 'Level',
    base: -accuracyPerLevel,
  });
  modDB.newMod('Spirit', 'BASE', disableCampaignQuests ? 0 : 100, 'Base');
  if (!disableCampaignQuests) {
    modDB.newMod('Life', 'BASE', 20, 'Campaign');
    modDB.newMod('Life', 'INC', 5, 'Campaign');
    modDB.newMod('Mana', 'INC', 5, 'Campaign');
  }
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
  modDB.newMod('MaximumRage', 'BASE', 30, 'Base');
  modDB.newMod('EnemyCurseLimit', 'BASE', 1, 'Base');
  modDB.newMod('EnemyMarkLimit', 'BASE', 1, 'Base');
  modDB.newMod('MaxLifeLeechRate', 'BASE', 20, 'Base');
  modDB.newMod('MaxManaLeechRate', 'BASE', 20, 'Base');
  modDB.newMod('MaxEnergyShieldLeechRate', 'BASE', 10, 'Base');
  modDB.newMod('MaxLifeLeechInstance', 'BASE', 10, 'Base');
  modDB.newMod('MaxManaLeechInstance', 'BASE', 10, 'Base');
  modDB.newMod('MaxEnergyShieldLeechInstance', 'BASE', 10, 'Base');
  const manaRegenBase = itemsPack?.miscConstants.ManaRegenBase ?? 0.04;
  modDB.newMod(
    'ManaRegen',
    'BASE',
    manaRegenBase,
    'Base',
    0,
    0,
    { type: 'PerStat', stat: 'Mana', div: 1 },
    { type: 'Condition', var: 'NoInherentManaRegen', neg: true },
  );
  modDB.newMod('AilmentThreshold', 'BASE', 50, 'Base', 0, 0, {
    type: 'PercentStat',
    stat: 'Life',
    percent: 1,
  });
  modDB.newMod('ProjectileCount', 'BASE', 1, 'Base');

  // Default conditions
  modDB.conditions['Buffed'] = true;
  modDB.conditions['Combat'] = true;
  modDB.conditions['Effective'] = true;

  const skillSetIndex = Math.min(
    Math.max(0, build.activeSkillSet ?? 0),
    Math.max(0, (build.skillSets?.length ?? 1) - 1),
  );
  const activeSkillSet = build.skillSets?.[skillSetIndex] ?? build.skillSets?.[0];
  const activeSkillGroups = activeSkillSet?.groups ?? [];
  const mainGroup =
    activeSkillGroups[Math.max(0, (build.mainSocketGroup ?? 1) - 1)] ??
    activeSkillGroups[0];
  const activeWeaponSet: 1 | 2 =
    options?.weaponSetOverride === 1 || options?.weaponSetOverride === 2
      ? options.weaponSetOverride
      : mainGroup?.weaponSet === 1 || mainGroup?.weaponSet === 2
        ? mainGroup.weaponSet
        : build.activeWeaponSet === 2
          ? 2
          : 1;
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
  if (cfgMap['enemyIsShocked'] || cfgMap['conditionEnemyShocked']) {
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
  if (
    cfgMap['arcaneSurge'] ||
    cfgMap['buffArcaneSurge'] ||
    cfgMap['conditionHaveArcaneSurge'] ||
    modDB.conditions['ArcaneSurge']
  ) {
    modDB.conditions['ArcaneSurge'] = true;
    modDB.conditions['HaveArcaneSurge'] = true;
    modDB.conditions['arcaneSurge'] = true;
  }
  const defaultEnemyEleRes =
    typeof cfgMap['enemyElementalResist'] === 'number' ? cfgMap['enemyElementalResist'] : 50;
  for (const elem of ['Fire', 'Cold', 'Lightning'] as const) {
    const specificKey = `enemy${elem}Resist`;
    const resVal =
      typeof cfgMap[specificKey] === 'number' ? cfgMap[specificKey] : defaultEnemyEleRes;
    if (resVal !== 0) {
      enemyDB.newMod(`${elem}Resist`, 'BASE', resVal, 'Config');
    }
    const expToggle =
      cfgMap[`conditionEnemy${elem}Exposure`] ?? cfgMap[`enemy${elem}Exposure`];
    const expValKey = cfgMap[`enemy${elem}ExposureValue`];
    const expVal =
      typeof expValKey === 'number'
        ? expValKey
        : typeof expToggle === 'number'
          ? expToggle
          : expToggle === true
            ? 20
            : 0;
    if (expVal > 0) {
      enemyDB.newMod(`${elem}Exposure`, 'BASE', expVal, 'Config');
    }
  }
  if (cfgMap['enemyHexproof']) {
    enemyDB.newMod('Hexproof', 'FLAG', true, 'Config');
  }

  const enemyLevel =
    typeof cfgMap['enemyLevel'] === 'number'
      ? cfgMap['enemyLevel']
      : 82;
  const clampedEnemyLevel = Math.max(1, Math.min(100, Math.round(enemyLevel)));
  const bossSetting = cfgMap['enemyIsBoss'];
  const isBossEnemy =
    bossSetting === true ||
    bossSetting === 'Boss' ||
    bossSetting === 'Pinnacle' ||
    ((bossSetting === undefined || bossSetting === '') && clampedEnemyLevel >= 82);
  if (isBossEnemy) {
    enemyDB.newMod('CurseEffectOnSelf', 'MORE', -50, 'Boss');
    enemyDB.newMod('ExposureEffectOnSelf', 'MORE', -50, 'Boss');
  }
  const enemyArmour =
    typeof cfgMap['enemyArmour'] === 'number'
      ? cfgMap['enemyArmour']
      : itemsPack?.monsterArmourTable?.length
        ? Math.round(
            (itemsPack.monsterArmourTable[clampedEnemyLevel - 1] ?? 0) *
              ((itemsPack.miscConstants.PinnacleArmourMean ?? 150) / 100),
          )
        : 0;
  if (enemyArmour > 0) {
    enemyDB.newMod('Armour', 'BASE', enemyArmour, 'Config');
  }

  const equippedBySlot: Record<string, ParsedItem> = {};
  const excludeSet = options?.excludeNodes
    ? options.excludeNodes instanceof Set
      ? options.excludeNodes
      : new Set(options.excludeNodes)
    : undefined;
  const appliedNodeIds = new Set<number>();
  const grantedPassiveNodeIds = new Set<number>();

  const env: CalcEnv = {
    build,
    tree,
    skills,
    itemsPack,
    player,
    enemy,
    modDB,
    enemyDB,
    playerOutput,
    enemyOutput,
    charLevel,
    enemyLevel,
    activeSpec,
    activeClass,
    defaultAttr,
    activeWeaponSet,
    baseStr,
    baseDex,
    baseInt,
    equippedBySlot,
    activeSkillGroups,
    config: cfgMap,
    unsupportedMods,
    appliedNodeIds,
    grantedPassiveNodeIds,
  };

  // Collect allocated passive tree nodes (respecting Weapon Set 1 / 2 and optional overrides)
  const socketedJewels: Array<{ socketNodeId: number; parsedJewel: ParsedItem }> = [];
  const smallPassiveMods: Mod[] = [];
  if (!options?.skipPassives && activeSpec) {
    const ws1 = new Set(activeSpec.weaponSet1 ?? []);
    const ws2 = new Set(activeSpec.weaponSet2 ?? []);

    for (const nodeId of activeSpec.nodes) {
      if (excludeSet?.has(nodeId)) continue;
      const isGlobal = !ws1.has(nodeId) && !ws2.has(nodeId);
      const isActiveSet =
        isGlobal ||
        (activeWeaponSet === 1 && ws1.has(nodeId)) ||
        (activeWeaponSet === 2 && ws2.has(nodeId));
      if (!isActiveSet) continue;

      appliedNodeIds.add(nodeId);
      applyPassiveNodeToEnv(env, nodeId, activeSpec, socketedJewels, smallPassiveMods);
    }
  }

  if (options?.extraNodes) {
    for (const nodeId of options.extraNodes) {
      if (appliedNodeIds.has(nodeId) || excludeSet?.has(nodeId)) continue;
      appliedNodeIds.add(nodeId);
      applyPassiveNodeToEnv(env, nodeId, activeSpec, socketedJewels, smallPassiveMods);
    }
  }

  if (activeSpec && socketedJewels.length > 0) {
    const radiusJewelMods = evaluateRadiusJewelEffects({
      tree,
      spec: activeSpec,
      activeNodeIds: appliedNodeIds,
      socketedJewels,
    });
    if (radiusJewelMods.length > 0) {
      modDB.addList(radiusJewelMods);
    }
  }

  // Titan "Hulking Form" (SmallPassiveSkillEffect): scale numeric mods granted by Small Passive Skills
  const smallPassiveEffectInc = modDB.sum('INC', null, 'SmallPassiveSkillEffect');
  if (smallPassiveEffectInc !== 0 && smallPassiveMods.length > 0) {
    const deltaMult = smallPassiveEffectInc / 100;
    for (const m of smallPassiveMods) {
      if (
        (m.type === 'BASE' || m.type === 'INC' || m.type === 'MORE') &&
        typeof m.value === 'number'
      ) {
        modDB.addMod({
          ...m,
          value: round(m.value * deltaMult, 4),
          source: `Hulking Form (${m.source ?? 'Small Passive'})`,
        });
      }
    }
  }

  const SLOT_ACTIVE_CONFIG_KEY: Record<string, string> = {
    'Flask 1': 'flask1Active',
    'Flask 2': 'flask2Active',
    'Charm 1': 'charm1Active',
    'Charm 2': 'charm2Active',
    'Charm 3': 'charm3Active',
  };

  const itemSetIndex = Math.min(
    Math.max(0, build.activeItemSet ?? 0),
    Math.max(0, (build.itemSets?.length ?? 1) - 1),
  );
  const activeItemSet = build.itemSets?.[itemSetIndex] ?? build.itemSets?.[0];
  const xmlActiveSlots = new Set<string>();
  if (Array.isArray(activeItemSet?.unknown?.children)) {
    for (const rawChild of activeItemSet.unknown.children) {
      if (rawChild && typeof rawChild === 'object') {
        const elem = rawChild as { tag?: unknown; attrs?: Record<string, unknown> };
        if (
          elem.tag === 'Slot' &&
          typeof elem.attrs?.name === 'string' &&
          elem.attrs.active === 'true'
        ) {
          xmlActiveSlots.add(elem.attrs.name);
        }
      }
    }
  }
  const isConsumableSlotActive = (slotName: string): boolean => {
    const toggleKey = SLOT_ACTIVE_CONFIG_KEY[slotName];
    return Boolean(toggleKey && cfgMap[toggleKey]) || xmlActiveSlots.has(slotName);
  };

  const scaleModList = (mods: readonly Mod[] | undefined, mult: number): Mod[] => {
    if (!mods || mods.length === 0) return [];
    if (mult === 1) return [...mods];
    return mods.map((m) =>
      (m.type === 'BASE' || m.type === 'INC' || m.type === 'MORE') &&
      typeof m.value === 'number'
        ? { ...m, value: round(m.value * mult, 4) }
        : m,
    );
  };

  // Collect all equipped items into `equippedBySlot` (respecting Weapon Set 1 / 2 swapping)
  if (options?.preParsedEquippedBySlot) {
    for (const [normalizedSlot, parsedItem] of Object.entries(
      options.preParsedEquippedBySlot,
    )) {
      equippedBySlot[normalizedSlot] = parsedItem;
    }
  } else {
    const runeParseOptions = {
      globalRuneEffectInc: modDB.sum('INC', null, 'SocketedRuneEffect'),
      globalSoulCoreEffectInc: modDB.sum('INC', null, 'SocketedSoulCoreEffect'),
      globalAugmentEffectInc: modDB.sum('INC', null, 'SocketedAugmentItemEffect'),
    };
    if (activeItemSet && activeItemSet.slots) {
      for (const [slotName, itemId] of Object.entries(activeItemSet.slots)) {
        const isSwapSlot =
          slotName === 'Weapon 1 Swap' ||
          slotName === 'Weapon 2 Swap' ||
          slotName.endsWith('Swap') ||
          slotName.includes('Weapon Set 2');
        const isPrimaryWeaponSlot =
          slotName === 'Weapon 1' || slotName === 'Weapon 2';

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

        const parsedItem = parseItem(
          storedItem.raw,
          itemsPack,
          normalizedSlot,
          runeParseOptions,
        );
        equippedBySlot[normalizedSlot] = parsedItem;
      }
    }
  }

  // Pass 1: Apply all non-Flask / non-Charm equipped items so Belt CharmLimit and gear Flask/Charm stats land in modDB
  modDB.conditions['UsingNormalBodyArmour'] = equippedBySlot['Body Armour']?.rarity === 'NORMAL';
  const quiverEffectMult = Math.max(0, 1 + modDB.sum('INC', null, 'QuiverEffect') / 100);
  const focusEffectMult = Math.max(0, 1 + modDB.sum('INC', null, 'FocusEffect') / 100);
  const jewelleryEffectMult = Math.max(0, 1 + modDB.sum('INC', null, 'JewelleryEffect') / 100);

  for (const [normalizedSlot, parsedItem] of Object.entries(equippedBySlot)) {
    if (SLOT_ACTIVE_CONFIG_KEY[normalizedSlot]) continue;
    const source = `Item: ${normalizedSlot} (${parsedItem.name})`;
    let slotEffectMult = 1;
    if (normalizedSlot === 'Weapon 2' && parsedItem.type === 'Quiver') {
      slotEffectMult = quiverEffectMult;
    } else if (normalizedSlot === 'Weapon 2' && parsedItem.type === 'Focus') {
      slotEffectMult = focusEffectMult;
    } else if (
      normalizedSlot === 'Ring 1' ||
      normalizedSlot === 'Ring 2' ||
      normalizedSlot === 'Ring 3' ||
      normalizedSlot === 'Amulet'
    ) {
      slotEffectMult = jewelleryEffectMult;
    }
    modDB.addList(scaleModList(parsedItem.modList, slotEffectMult));
    if (parsedItem.spiritValue > 0) {
      modDB.newMod('Spirit', 'BASE', parsedItem.spiritValue, source);
    }
    if (parsedItem.charmLimit > 0) {
      modDB.newMod('CharmLimit', 'BASE', parsedItem.charmLimit, source);
    }
    if (parsedItem.unsupportedLines.length > 0) {
      for (const uLine of parsedItem.unsupportedLines) {
        unsupportedMods.push({ line: uLine, source });
      }
    }
  }

  // Apply passives granted by `Allocates <Notable>` (e.g., Amulet anoints / unique jewels) without double-counting
  const grantPassiveByName = (notableName: string) => {
    const node = resolveNotableByName(tree, notableName);
    if (!node) return;
    grantedPassiveNodeIds.add(node.id);
    if (appliedNodeIds.has(node.id)) return;
    appliedNodeIds.add(node.id);
    applyPassiveNodeToEnv(env, node.id, activeSpec, socketedJewels, smallPassiveMods);
  };

  for (const [normalizedSlot, parsedItem] of Object.entries(equippedBySlot)) {
    if (SLOT_ACTIVE_CONFIG_KEY[normalizedSlot]) continue;
    for (const notableName of parsedItem.allocatedPassives) {
      grantPassiveByName(notableName);
    }
  }
  for (const { parsedJewel } of socketedJewels) {
    for (const notableName of parsedJewel.allocatedPassives) {
      grantPassiveByName(notableName);
    }
  }

  // Pass 2: Evaluate Belt Charm Slot budget, EmptyCharms multiplier, and scaled active Flasks & Charms
  const cannotUseCharms = modDB.flag(null, 'CannotUseCharms');
  const rawCharmLimit = modDB.sum('BASE', null, 'CharmLimit');
  const hasBelt = Boolean(equippedBySlot['Belt']);
  const charmLimit = cannotUseCharms
    ? 0
    : Math.min(3, Math.max(0, hasBelt || rawCharmLimit > 0 ? rawCharmLimit : 1));

  const charmSlotsInOrder = ['Charm 1', 'Charm 2', 'Charm 3'] as const;
  const equippedCharms = charmSlotsInOrder
    .map((slot) => ({ slot, item: equippedBySlot[slot] }))
    .filter((entry): entry is { slot: 'Charm 1' | 'Charm 2' | 'Charm 3'; item: ParsedItem } =>
      Boolean(entry.item),
    );
  const emptyCharmSlots =
    hasBelt || rawCharmLimit > 0
      ? Math.max(0, charmLimit - Math.min(charmLimit, equippedCharms.length))
      : 0;
  modDB.multipliers['EmptyCharms'] = emptyCharmSlots;

  const globalFlaskEffectInc = modDB.sum('INC', null, 'FlaskEffect');
  const globalCharmEffectInc = modDB.sum('INC', null, 'CharmEffect');
  const globalFlaskDurInc = modDB.sum('INC', null, 'FlaskDuration');
  const globalCharmDurInc = modDB.sum('INC', null, 'CharmDuration');
  const globalLifeRecInc = modDB.sum('INC', null, 'FlaskLifeRecovery');
  const globalLifeRecMore = modDB.more(null, 'FlaskLifeRecovery');
  const globalManaRecInc = modDB.sum('INC', null, 'FlaskManaRecovery');
  const globalManaRecMore = modDB.more(null, 'FlaskManaRecovery');
  const globalLifeRateInc = modDB.sum('INC', null, 'FlaskLifeRecoveryRate');
  const globalManaRateInc = modDB.sum('INC', null, 'FlaskManaRecoveryRate');
  const globalFlaskRateInc = modDB.sum('INC', null, 'FlaskRecoveryRate');
  const globalFlaskChargesUsedInc = modDB.sum('INC', null, 'FlaskChargesUsed');
  const globalCharmChargesUsedInc = modDB.sum('INC', null, 'CharmChargesUsed');

  const activeFlasks: ActiveFlaskSummary[] = [];
  for (const slotName of ['Flask 1', 'Flask 2'] as const) {
    const parsedItem = equippedBySlot[slotName];
    if (!parsedItem || !isConsumableSlotActive(slotName)) continue;

    const source = `Item: ${slotName} (${parsedItem.name})`;
    const fd = parsedItem.flaskData;
    modDB.conditions['UsingFlask'] = true;
    if (parsedItem.subType === 'Life' || (fd?.lifeBase ?? 0) > 0) {
      modDB.conditions['UsingLifeFlask'] = true;
    }
    if (parsedItem.subType === 'Mana' || (fd?.manaBase ?? 0) > 0) {
      modDB.conditions['UsingManaFlask'] = true;
    }

    const effectMult = Math.max(0, 1 + (globalFlaskEffectInc + (fd?.effectInc ?? 0)) / 100);
    modDB.addList(scaleModList(parsedItem.buffModList, effectMult));
    modDB.addList(scaleModList(parsedItem.modList, effectMult));
    if (parsedItem.unsupportedLines.length > 0) {
      for (const uLine of parsedItem.unsupportedLines) {
        unsupportedMods.push({ line: uLine, source });
      }
    }

    const duration = round(
      Math.max(
        0.1,
        ((fd?.duration ?? 3) * Math.max(0.1, 1 + globalFlaskDurInc / 100)) /
          Math.max(0.1, 1 + globalFlaskRateInc / 100),
      ),
      2,
    );
    const lifeDur = Math.max(0.1, round(duration / Math.max(0.1, 1 + globalLifeRateInc / 100), 2));
    const manaDur = Math.max(0.1, round(duration / Math.max(0.1, 1 + globalManaRateInc / 100), 2));
    const lifeRecMult = Math.max(0, 1 + globalLifeRecInc / 100) * globalLifeRecMore;
    const manaRecMult = Math.max(0, 1 + globalManaRecInc / 100) * globalManaRecMore;
    const lifeInstant = (fd?.lifeInstant ?? 0) * lifeRecMult * effectMult;
    const lifeGradual =
      (fd?.lifeGradual ?? 0) *
      lifeRecMult *
      Math.max(0, 1 + globalFlaskDurInc / 100) *
      effectMult;
    const lifeTotal = round(lifeInstant + lifeGradual);
    const lifePerSec = round(lifeGradual / lifeDur, 1);

    const manaInstant = (fd?.manaInstant ?? 0) * manaRecMult * effectMult;
    const manaGradual =
      (fd?.manaGradual ?? 0) *
      manaRecMult *
      Math.max(0, 1 + globalFlaskDurInc / 100) *
      effectMult;
    const manaTotal = round(manaInstant + manaGradual);
    const manaPerSec = round(manaGradual / manaDur, 1);

    const chargesUsed = Math.max(
      0,
      Math.floor((fd?.chargesUsed ?? 0) * Math.max(0, 1 + globalFlaskChargesUsedInc / 100)),
    );
    const chargesMax = fd?.chargesMax ?? 0;
    const uses = chargesUsed > 0 ? Math.floor(chargesMax / chargesUsed) : 0;

    if (
      lifePerSec > 0 &&
      (fd?.lifeEffectNotRemoved || modDB.flag(null, 'LifeFlaskEffectNotRemoved')) &&
      !modDB.flag(null, 'LifeFlaskDoesNotApply')
    ) {
      modDB.newMod('LifeRecovery', 'BASE', lifePerSec, source);
    }
    if (
      manaPerSec > 0 &&
      (fd?.manaEffectNotRemoved || modDB.flag(null, 'ManaFlaskEffectNotRemoved')) &&
      !modDB.flag(null, 'ManaFlaskDoesNotApply')
    ) {
      modDB.newMod('ManaRecovery', 'BASE', manaPerSec, source);
    }

    activeFlasks.push({
      slot: slotName,
      name: parsedItem.name,
      lifeTotal,
      lifePerSec,
      manaTotal,
      manaPerSec,
      duration,
      chargesUsed,
      chargesMax,
      uses,
      effectMult: round(effectMult, 2),
    });
  }

  const activeCharms: ActiveCharmSummary[] = [];
  equippedCharms.forEach(({ slot, item: parsedItem }, idx) => {
    if (!isConsumableSlotActive(slot)) return;

    const lockedByBudget = idx >= charmLimit;
    const cd = parsedItem.charmData;
    const effectMult = Math.max(0, 1 + (globalCharmEffectInc + (cd?.effectInc ?? 0)) / 100);
    const duration = round(
      Math.max(0.1, (cd?.duration ?? 3) * Math.max(0.1, 1 + globalCharmDurInc / 100)),
      2,
    );
    const chargesUsed = Math.max(
      0,
      Math.floor((cd?.chargesUsed ?? 0) * Math.max(0, 1 + globalCharmChargesUsedInc / 100)),
    );
    const chargesMax = cd?.chargesMax ?? 0;
    const uses = chargesUsed > 0 ? Math.floor(chargesMax / chargesUsed) : 0;

    if (!lockedByBudget) {
      const source = `Item: ${slot} (${parsedItem.name})`;
      modDB.conditions['UsingCharm'] = true;
      modDB.conditions[`Using${parsedItem.baseName.replace(/\s+/g, '')}`] = true;
      modDB.addList(scaleModList(parsedItem.buffModList, effectMult));
      modDB.addList(scaleModList(parsedItem.modList, effectMult));
      if (parsedItem.unsupportedLines.length > 0) {
        for (const uLine of parsedItem.unsupportedLines) {
          unsupportedMods.push({ line: uLine, source });
        }
      }
    }

    activeCharms.push({
      slot,
      name: parsedItem.name,
      duration,
      chargesUsed,
      chargesMax,
      uses,
      effectMult: round(effectMult, 2),
      lockedByBudget,
    });
  });

  env.flaskCharmSummary = {
    flaskEffectInc: globalFlaskEffectInc,
    charmEffectInc: globalCharmEffectInc,
    charmLimit,
    activeCharmCount: activeCharms.filter((c) => !c.lockedByBudget).length,
    emptyCharmSlots,
    activeFlasks,
    activeCharms,
  };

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

  if (player.weaponData1 && player.weaponData2) {
    modDB.conditions['DualWielding'] = true;
    if (player.weaponData1.type === 'Claw' && player.weaponData2.type === 'Claw') {
      modDB.conditions['DualWieldingClaws'] = true;
    }
    if (player.weaponData1.type === 'Dagger' && player.weaponData2.type === 'Dagger') {
      modDB.conditions['DualWieldingDaggers'] = true;
    }
    if (
      player.weaponData1.isOneHanded &&
      player.weaponData2.isOneHanded &&
      player.weaponData1.type !== player.weaponData2.type
    ) {
      modDB.conditions['WieldingDifferentWeaponTypes'] = true;
    }
  }

  return env;
}

/**
 * Initializes the PoB 2 calculation environment (`CalcSetup.initEnv`).
 *
 * // Ported from src/Modules/CalcSetup.lua#L956-L1150 @ bb52d6b
 */
export function initEnv(
  build: Build,
  tree: PassiveTreePack,
  skills: SkillsPack,
  itemsPack?: ItemsPack,
  options?: InitEnvOptions,
): CalcEnv {
  return prepareBaseEnv(build, tree, skills, itemsPack, options);
}
