// Ported from src/Classes/Item.lua#L90-L2908 @ bb52d6b

import {
  and64,
  ModFlag,
  round,
  type ArmourData,
  type CharmData,
  type FlaskData,
  type ItemBaseDef,
  type ItemModLine,
  type ItemsPack,
  type Mod,
  type ModType,
  type ParsedItem,
  type RuneSlotModDef,
  type WeaponData,
} from './types';

export interface ParseItemOptions {
  globalRuneEffectInc?: number;
  globalSoulCoreEffectInc?: number;
  globalAugmentEffectInc?: number;
}

export interface EligibleRuneOption {
  name: string;
  type: RuneSlotModDef['type'];
  levelReq: number;
  localMod?: boolean;
  limit?: number;
  lines: string[];
  disabledReason?: string;
}
import { parseModLine } from './modParser';
import { setSource } from './modStore';

const DMG_TYPES = ['Physical', 'Lightning', 'Cold', 'Fire', 'Chaos'] as const;

export const EQUIPMENT_SLOTS = [
  'Weapon 1',
  'Weapon 2',
  'Weapon 1 Swap',
  'Weapon 2 Swap',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Belt',
  'Flask 1',
  'Flask 2',
  'Charm 1',
  'Charm 2',
  'Charm 3',
] as const;

const METADATA_LINE_PREFIXES = [
  'item class:',
  'rarity:',
  'unique id:',
  'item level:',
  'quality:',
  'levelreq:',
  'requires level',
  'requires class',
  'requires:',
  'sockets:',
  'rune:',
  'implicits:',
  'radius:',
  'limited to:',
  'variant:',
  'selected variant:',
  'base variant:',
  'selected base variant:',
  'version:',
  'selected version:',
  'has alt variant',
  'selected alt variant',
  'league:',
  'source:',
  'crafted:',
  'implicit:',
  'prefix:',
  'suffix:',
  'catalyst:',
  'catalystquality:',
  'talisman tier:',
  'cluster jewel',
  'charm slots:',
  'spirit:',
  'weapon range:',
  'physical damage:',
  'elemental damage:',
  'chaos damage:',
  'critical hit chance:',
  'critical strike chance:',
  'attacks per second:',
  'reload time:',
  'chance to block:',
  'block chance:',
  'armour:',
  'evasion:',
  'evasion rating:',
  'energy shield:',
  'ward:',
  'runic ward:',
];

const FOOTER_LINES = new Set([
  'corrupted',
  'twice corrupted',
  'unidentified',
  'mirrored',
  'split',
  'synthesised',
  'sanctified',
  'fractured item',
  'searing exarch item',
  'eater of worlds item',
  'requirements:',
  'desecrated prefix',
  'desecrated suffix',
]);

function applyRange(line: string, range = 0.5): string {
  // Replace PoB `(min-max)` roll ranges cleanly, preserving negative signs
  return line.replace(
    /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g,
    (_full, rawMin: string, rawMax: string) => {
      const min = Number(rawMin);
      const max = Number(rawMax);
      const val = min + (max - min) * range;
      const isFloat = rawMin.includes('.') || rawMax.includes('.');
      return isFloat ? String(round(val, 2)) : String(Math.round(val));
    },
  );
}

// Ported from src/Classes/Item.lua#L2424-L2451 @ bb52d6b
function calcLocal(
  mods: Mod[],
  name: string,
  type: ModType,
  flags: number,
): number {
  let result = type === 'MORE' ? 1 : 0;
  let i = 0;
  while (i < mods.length) {
    const mod = mods[i]!;
    if (
      mod.name === name &&
      mod.type === type &&
      mod.flags === flags &&
      mod.keywordFlags === 0 &&
      mod.tags.length === 0
    ) {
      if (type === 'MORE') {
        result *= (100 + Number(mod.value)) / 100;
      } else if (type === 'FLAG') {
        if (mod.value) result = 1;
      } else {
        result += Number(mod.value) || 0;
      }
      mods.splice(i, 1);
    } else {
      i++;
    }
  }
  return result;
}

function getSocketedAugmentTypes(base: ItemBaseDef): {
  baseType?: 'weapon' | 'armour' | 'caster';
  specificType: string;
} {
  const subType = base.subType?.toLowerCase();
  const itemType = base.type.toLowerCase();
  const baseType: 'weapon' | 'armour' | 'caster' | undefined = base.weapon
    ? 'weapon'
    : base.armour
      ? 'armour'
      : base.tags?.['wand'] || base.tags?.['staff'] || base.tags?.['sceptre']
        ? 'caster'
        : undefined;

  const specificType =
    subType === 'warstaff'
      ? 'quarterstaff'
      : itemType === 'shield' && subType === 'evasion'
        ? 'buckler'
        : itemType;

  return { baseType, specificType };
}

function findItemBase(
  candidateLines: string[],
  itemBases: Record<string, ItemBaseDef> | undefined,
  rarity?: ParsedItem['rarity'],
): { baseName: string; base?: ItemBaseDef; matchedLineIndex: number } {
  if (!itemBases) {
    const fallbackName = candidateLines[1] || candidateLines[0] || 'Custom Item';
    return { baseName: fallbackName, matchedLineIndex: -1 };
  }

  // Exact match: for RARE / UNIQUE / RELIC, check line 1 (base line) before line 0 (item title)
  const indices =
    (rarity === 'RARE' || rarity === 'UNIQUE' || rarity === 'RELIC') &&
    candidateLines.length >= 2
      ? [1, 0, 2, 3, 4, 5]
      : [0, 1, 2, 3, 4, 5];
  for (const i of indices) {
    if (i >= candidateLines.length) continue;
    const stripped = candidateLines[i]!.replace(/^Superior\s+/i, '').trim();
    if (itemBases[stripped]) {
      return { baseName: stripped, base: itemBases[stripped], matchedLineIndex: i };
    }
  }

  // Longest substring match for NORMAL/MAGIC items with prefix/suffix in name
  let best: { name: string; base: ItemBaseDef; lineIdx: number } | null = null;
  for (let i = 0; i < Math.min(candidateLines.length, 3); i++) {
    const line = candidateLines[i]!.replace(/^Superior\s+/i, '').trim();
    for (const [baseName, baseDef] of Object.entries(itemBases)) {
      if (line.includes(baseName)) {
        if (!best || baseName.length > best.name.length) {
          best = { name: baseName, base: baseDef, lineIdx: i };
        }
      }
    }
  }
  if (best) {
    return {
      baseName: best.name,
      base: best.base,
      matchedLineIndex: best.lineIdx,
    };
  }

  return {
    baseName: candidateLines[1] || candidateLines[0] || 'Custom Item',
    matchedLineIndex: -1,
  };
}

function parseLeadingNumber(text: string): number {
  const m = /([+-]?\d+(?:\.\d+)?)/.exec(text);
  return m ? Number(m[1]) : 0;
}

function parseIdSpec(spec: string): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const num = Number.parseInt(part.trim(), 10);
    if (Number.isFinite(num) && num > 0) {
      out.add(num);
    }
  }
  return out;
}

/**
 * Parses a raw PoB 2 or in-game PoE 2 copied item text into a structured `ParsedItem`
 * with resolved base stats, local weapon/armour/spirit properties, socketed runes, and global `Mod[]`.
 *
 * // Ported from src/Classes/Item.lua#L93-L2908 @ bb52d6b
 */
export function parseItem(
  raw: string,
  itemsPack?: ItemsPack,
  slotName = 'Item',
  options?: ParseItemOptions,
): ParsedItem {
  const rawLines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^-+$/.test(l));

  // Pre-scan variant/version/group metadata so mod lines can be filtered accurately regardless of line order
  const variants: string[] = [];
  const versions: string[] = [];
  let explicitSelectedVariant: number | undefined;
  let explicitSelectedAltVariant: number | undefined;
  let explicitSelectedAltVariantTwo: number | undefined;
  let explicitSelectedVersion: number | undefined;
  let hasAltVariant = false;
  const variantGroupSelections = new Map<number, number>();

  for (const line of rawLines) {
    const lower = line.toLowerCase();
    if (lower.startsWith('variant:')) {
      const val = line.slice('variant:'.length).trim().replace(/^\{[^}]+\}\s*/, '');
      if (val) variants.push(val);
    } else if (lower.startsWith('version:')) {
      const val = line.slice('version:'.length).trim();
      if (val) versions.push(val);
    } else if (lower.startsWith('selected variant:')) {
      const n = Math.floor(parseLeadingNumber(line.slice('selected variant:'.length)));
      if (n >= 1) explicitSelectedVariant = n;
    } else if (lower.startsWith('has alt variant:')) {
      hasAltVariant = line.slice('has alt variant:'.length).trim().toLowerCase() === 'true';
    } else if (lower.startsWith('selected alt variant:')) {
      const n = Math.floor(parseLeadingNumber(line.slice('selected alt variant:'.length)));
      if (n >= 1) explicitSelectedAltVariant = n;
    } else if (lower.startsWith('selected alt variant two:')) {
      const n = Math.floor(parseLeadingNumber(line.slice('selected alt variant two:'.length)));
      if (n >= 1) explicitSelectedAltVariantTwo = n;
    } else if (lower.startsWith('selected version:')) {
      const n = Math.floor(parseLeadingNumber(line.slice('selected version:'.length)));
      if (n >= 1) explicitSelectedVersion = n;
    } else if (lower.startsWith('selected variant group:')) {
      const m = /(\d+)\s*=\s*(\d+)/.exec(line.slice('selected variant group:'.length));
      if (m) {
        variantGroupSelections.set(Number(m[1]), Number(m[2]));
      }
    }
  }

  const selectedVariant =
    variants.length > 0
      ? Math.max(1, Math.min(variants.length, explicitSelectedVariant ?? variants.length))
      : explicitSelectedVariant;
  const selectedAltVariant =
    hasAltVariant && variants.length > 0
      ? Math.max(1, Math.min(variants.length, explicitSelectedAltVariant ?? variants.length))
      : explicitSelectedAltVariant;
  const selectedAltVariantTwo =
    hasAltVariant && variants.length > 0 && explicitSelectedAltVariantTwo !== undefined
      ? Math.max(1, Math.min(variants.length, explicitSelectedAltVariantTwo))
      : undefined;
  const selectedVersion =
    versions.length > 0
      ? Math.max(1, Math.min(versions.length, explicitSelectedVersion ?? versions.length))
      : explicitSelectedVersion;

  let rarity: ParsedItem['rarity'] = 'RARE';
  let quality = 0;
  let itemLevel: number | undefined;
  let levelReq = 1;
  let socketCount = 0;
  const runes: string[] = [];
  let corrupted = false;
  let mirrored = false;
  let rawSpirit: number | undefined;
  let rawCharmLimit: number | undefined;
  let explicitRadiusLabel: string | undefined;
  let jewelRingLabel: string | undefined;
  let jewelUpgradedRadius: 'Large' | 'Very Large' | undefined;

  const rawArmourHeader: {
    Armour?: number;
    Evasion?: number;
    EnergyShield?: number;
    Ward?: number;
    BlockChance?: number;
  } = {};

  const nonMetaHeaderCandidates: string[] = [];
  let implicitDividerSeen = false;
  let expectedImplicitsCount = -1;
  const modRawLines: Array<{
    raw: string;
    cleaned: string;
    flags: Omit<ItemModLine, 'raw' | 'line'>;
    range?: number;
  }> = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    const lower = line.toLowerCase();

    if (lower.startsWith('rarity:')) {
      const val = line.slice('rarity:'.length).trim().toUpperCase();
      if (
        val === 'NORMAL' ||
        val === 'MAGIC' ||
        val === 'RARE' ||
        val === 'UNIQUE' ||
        val === 'RELIC'
      ) {
        rarity = val;
      }
      continue;
    }

    if (lower.startsWith('quality:')) {
      quality = parseLeadingNumber(line.slice('quality:'.length));
      continue;
    }

    if (lower.startsWith('item level:')) {
      itemLevel = parseLeadingNumber(line.slice('item level:'.length));
      continue;
    }

    if (lower.startsWith('levelreq:')) {
      levelReq = parseLeadingNumber(line.slice('levelreq:'.length)) || 1;
      continue;
    }

    if (lower.startsWith('requires level')) {
      levelReq = parseLeadingNumber(line.slice('requires level'.length)) || 1;
      continue;
    }

    if (lower.startsWith('sockets:')) {
      const socketVal = line.slice('sockets:'.length);
      const matches = socketVal.match(/[SsRrGgBbWwAa]/g);
      socketCount = matches ? matches.length : 0;
      continue;
    }

    if (lower.startsWith('rune:')) {
      const runeName = line.slice('rune:'.length).trim();
      runes.push(runeName);
      continue;
    }

    if (lower.startsWith('spirit:')) {
      rawSpirit = parseLeadingNumber(line.slice('spirit:'.length));
      continue;
    }

    if (lower.startsWith('charm slots:')) {
      rawCharmLimit = parseLeadingNumber(line.slice('charm slots:'.length));
      continue;
    }

    if (lower.startsWith('radius:')) {
      const val = line.slice('radius:'.length).trim().replace(/\s*\([^)]*\)$/, '').trim();
      if (val) explicitRadiusLabel = val;
      continue;
    }

    if (lower.startsWith('armour:')) {
      rawArmourHeader.Armour = parseLeadingNumber(line.slice('armour:'.length));
      continue;
    }
    if (lower.startsWith('evasion rating:')) {
      rawArmourHeader.Evasion = parseLeadingNumber(line.slice('evasion rating:'.length));
      continue;
    }
    if (lower.startsWith('evasion:')) {
      rawArmourHeader.Evasion = parseLeadingNumber(line.slice('evasion:'.length));
      continue;
    }
    if (lower.startsWith('energy shield:')) {
      rawArmourHeader.EnergyShield = parseLeadingNumber(
        line.slice('energy shield:'.length),
      );
      continue;
    }
    if (lower.startsWith('ward:') || lower.startsWith('runic ward:')) {
      rawArmourHeader.Ward = parseLeadingNumber(line.slice(line.indexOf(':') + 1));
      continue;
    }
    if (lower.startsWith('chance to block:') || lower.startsWith('block chance:')) {
      rawArmourHeader.BlockChance = parseLeadingNumber(line.slice(line.indexOf(':') + 1));
      continue;
    }

    if (lower.startsWith('implicits:')) {
      implicitDividerSeen = true;
      expectedImplicitsCount = Math.max(
        0,
        Math.floor(parseLeadingNumber(line.slice('implicits:'.length))),
      );
      continue;
    }

    if (FOOTER_LINES.has(lower)) {
      if (lower === 'corrupted' || lower === 'twice corrupted') corrupted = true;
      if (lower === 'mirrored') mirrored = true;
      continue;
    }

    // Reminder text in parentheses e.g. "(Local modifiers increase this weapon's stats)"
    if (line.startsWith('(') && line.endsWith(')')) {
      continue;
    }

    if (METADATA_LINE_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
      continue;
    }

    // Check if still in item title / base name header section
    const hasBracesOrSuffix =
      /\{(?:rune|enchant|crafted|fractured|desecrated|implicit|range:)/i.test(line) ||
      /\s+\((?:implicit|enchant|rune|crafted|fractured|desecrated)\)$/i.test(line);
    if (!implicitDividerSeen && !hasBracesOrSuffix && nonMetaHeaderCandidates.length < 2) {
      // If a header line doesn't look like a mod line yet (or is in top 2 header lines), record it as title/base candidate
      const looksLikeModifier =
        /^\+?\d/.test(line) ||
        /^adds \d/i.test(line) ||
        /^grants skill:/i.test(line) ||
        /^gain \d/i.test(line);
      if (!looksLikeModifier) {
        nonMetaHeaderCandidates.push(line);
        continue;
      }
    }

    // Parse inline PoB flags and trailing in-game suffix tags
    const lineFlags: Omit<ItemModLine, 'raw' | 'line'> = {};
    let rangeVal: number | undefined;
    let lineVariantIds: Set<number> | undefined;
    let lineVersionIds: Set<number> | undefined;
    let lineGroupIds: Set<number> | undefined;
    let working = line.replace(/\{([a-zA-Z]+):?([^}]*)\}/g, (_m, k: string, v: string) => {
      const key = k.toLowerCase();
      if (key === 'range') {
        const parsed = Number(v);
        if (Number.isFinite(parsed)) rangeVal = parsed;
      } else if (key === 'variant') {
        lineVariantIds = parseIdSpec(v);
      } else if (key === 'version') {
        lineVersionIds = parseIdSpec(v);
      } else if (key === 'group') {
        lineGroupIds = parseIdSpec(v);
      } else if (key === 'rune') {
        lineFlags.rune = true;
        lineFlags.enchant = true;
        lineFlags.implicit = true;
      } else if (key === 'enchant') {
        lineFlags.enchant = true;
        lineFlags.implicit = true;
      } else if (key === 'implicit') {
        lineFlags.implicit = true;
      } else if (key === 'crafted') {
        lineFlags.crafted = true;
      } else if (key === 'fractured') {
        lineFlags.fractured = true;
      } else if (key === 'desecrated') {
        lineFlags.desecrated = true;
      } else if (key === 'disabled') {
        lineFlags.disabled = true;
      }
      return '';
    });

    if (lineVersionIds && selectedVersion !== undefined && !lineVersionIds.has(selectedVersion)) {
      continue;
    }

    if (lineVariantIds && selectedVariant !== undefined) {
      let variantMatches = false;
      if (lineGroupIds && lineGroupIds.size > 0) {
        for (const gid of lineGroupIds) {
          const gSel = variantGroupSelections.get(gid) ?? selectedVariant;
          if (lineVariantIds.has(gSel)) {
            variantMatches = true;
            break;
          }
        }
      } else {
        variantMatches =
          lineVariantIds.has(selectedVariant) ||
          (selectedAltVariant !== undefined && lineVariantIds.has(selectedAltVariant)) ||
          (selectedAltVariantTwo !== undefined && lineVariantIds.has(selectedAltVariantTwo));
      }
      if (!variantMatches) {
        continue;
      }
    }

    working = working.replace(
      /\s*\((implicit|enchant|rune|crafted|fractured|desecrated)\)\s*$/i,
      (_m, tag: string) => {
        const t = tag.toLowerCase();
        if (t === 'rune') {
          lineFlags.rune = true;
          lineFlags.enchant = true;
          lineFlags.implicit = true;
        } else if (t === 'enchant') {
          lineFlags.enchant = true;
          lineFlags.implicit = true;
        } else if (t === 'implicit') {
          lineFlags.implicit = true;
        } else if (t === 'crafted') {
          lineFlags.crafted = true;
        } else if (t === 'fractured') {
          lineFlags.fractured = true;
        } else if (t === 'desecrated') {
          lineFlags.desecrated = true;
        }
        return '';
      },
    );

    if (
      implicitDividerSeen &&
      expectedImplicitsCount > 0 &&
      modRawLines.length < expectedImplicitsCount &&
      !lineFlags.enchant &&
      !lineFlags.rune
    ) {
      lineFlags.implicit = true;
    }

    const cleaned = applyRange(working.trim(), rangeVal ?? 0.5);
    if (cleaned.length > 0) {
      modRawLines.push({
        raw: line,
        cleaned,
        flags: lineFlags,
        ...(rangeVal !== undefined ? { range: rangeVal } : {}),
      });
    }
  }

  // Resolve base item definition from itemsPack
  const { baseName, base } = findItemBase(
    nonMetaHeaderCandidates,
    itemsPack?.itemBases,
    rarity,
  );
  const title =
    nonMetaHeaderCandidates.length >= 2 && nonMetaHeaderCandidates[0] !== baseName
      ? nonMetaHeaderCandidates[0]
      : undefined;
  const name = title ? `${title}, ${baseName}` : nonMetaHeaderCandidates[0] || baseName;

  if (base?.req?.level && levelReq === 1) {
    levelReq = base.req.level;
  }

  const type =
    base?.type ??
    (slotName.startsWith('Jewel')
      ? 'Jewel'
      : inferItemTypeFromNameOrHeaders(baseName, rawArmourHeader, rawLines));
  const subType = base?.subType;

  const implicitModLines: ItemModLine[] = [];
  const enchantModLines: ItemModLine[] = [];
  const runeModLines: ItemModLine[] = [];
  const explicitModLines: ItemModLine[] = [];

  for (const ml of modRawLines) {
    const entry: ItemModLine = {
      raw: ml.raw,
      line: ml.cleaned,
      ...ml.flags,
    };
    if (ml.flags.rune) {
      runeModLines.push(entry);
    } else if (ml.flags.enchant) {
      enchantModLines.push(entry);
    } else if (ml.flags.implicit) {
      implicitModLines.push(entry);
    } else {
      explicitModLines.push(entry);
    }
  }

  // Resolve socketed Runes / Soul Cores from itemsPack.runes (Item.lua#L2140-L2212)
  if (runes.length > 0 && base && itemsPack?.runes) {
    const { baseType, specificType } = getSocketedAugmentTypes(base);
    const existingRuneLines = new Set(runeModLines.map((r) => r.line.toLowerCase()));
    for (const runeName of runes) {
      if (!runeName || runeName.toLowerCase() === 'none') continue;
      const runeDef = itemsPack.runes[runeName];
      if (!runeDef) continue;

      const matchedSlots = [];
      if (baseType && runeDef.slots[baseType]) {
        matchedSlots.push(runeDef.slots[baseType]!);
      }
      if (runeDef.slots[specificType] && specificType !== baseType) {
        matchedSlots.push(runeDef.slots[specificType]!);
      }

      for (const slotDef of matchedSlots) {
        if (slotDef.levelReq > levelReq) {
          levelReq = slotDef.levelReq;
        }
        for (const statText of slotDef.lines) {
          const norm = statText.trim().toLowerCase();
          if (existingRuneLines.has(norm)) continue;
          runeModLines.push({
            raw: `{rune}${statText}`,
            line: statText,
            rune: true,
            enchant: true,
            implicit: true,
            localMod: slotDef.localMod,
            augmentType: slotDef.type,
          });
        }
      }
    }
  }

  // Parse all non-disabled mod lines into a local working array
  const itemSource = `Item: ${slotName} (${name})`;
  const baseModArray: Mod[] = [];
  const unsupportedLines: string[] = [];
  const allocatedPassives: string[] = [];
  const allocatedPassivesSeen = new Set<string>();

  const allModEntries: ItemModLine[] = [
    ...enchantModLines,
    ...runeModLines,
    ...implicitModLines,
    ...explicitModLines,
  ];

  // Track which mods belong to Runes vs SoulCores for effect scaling
  let socketedRuneEffectInc = options?.globalRuneEffectInc ?? 0;
  let socketedSoulCoreEffectInc = options?.globalSoulCoreEffectInc ?? 0;
  let socketedAugmentEffectInc = options?.globalAugmentEffectInc ?? 0;

  const entryMods: Array<{ entry: ItemModLine; mods: Mod[] }> = [];

  for (const entry of allModEntries) {
    if (entry.disabled) continue;
    const subLines = entry.line
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedForEntry: Mod[] = [];
    for (const sub of subLines) {
      if (/^grants skill:/i.test(sub)) {
        continue;
      }
      const allocatesMatch = /^allocates\s+(.+)$/i.exec(sub);
      if (allocatesMatch && !/\s+(?:if|when|in\s+radius)\b/i.test(allocatesMatch[1]!)) {
        const notableName = allocatesMatch[1]!.replace(/\.+$/, '').trim();
        const notableKey = notableName.toLowerCase();
        if (notableName.length > 0 && !allocatedPassivesSeen.has(notableKey)) {
          allocatedPassivesSeen.add(notableKey);
          allocatedPassives.push(notableName);
        }
        continue;
      }
      if (type === 'Charm' && /^used when /i.test(sub)) {
        continue;
      }
      if (type === 'Jewel') {
        const ringMatch = /^(?:only )?affects passives in (.+ ring)$/i.exec(sub);
        if (ringMatch) {
          jewelRingLabel = ringMatch[1]!.trim();
          continue;
        }
        const upgMatch = /^upgrades? radius to (large|very large)$/i.exec(sub);
        if (upgMatch) {
          jewelUpgradedRadius = upgMatch[1]!.toLowerCase() === 'very large' ? 'Very Large' : 'Large';
          continue;
        }
        if (
          /^passives in radius (?:of .+ )?can be allocated without being connected to your tree$/i.test(sub) ||
          /^(?:small|notable) passive skills in radius also grant .+$/i.test(sub) ||
          /^(?:(?:small|notable|all)\s+)?passive skills in radius (?:also )?have \d+(?:\.\d+)?% (?:increased|reduced) effect$/i.test(sub) ||
          /^grants all bonuses of unallocated small passive skills in radius$/i.test(sub) ||
          /^allocated small passive skills in radius grant nothing$/i.test(sub) ||
          /^.+ per socketed grand spectrum$/i.test(sub)
        ) {
          continue;
        }
      }
      const res = parseModLine(sub, itemSource);
      if (res.supported) {
        for (const m of res.mods) {
          if (m.name === 'SocketedRuneEffect') {
            socketedRuneEffectInc += Number(m.value) || 0;
          } else if (m.name === 'SocketedSoulCoreEffect') {
            socketedSoulCoreEffectInc += Number(m.value) || 0;
          } else if (m.name === 'SocketedAugmentItemEffect') {
            socketedAugmentEffectInc += Number(m.value) || 0;
          } else {
            parsedForEntry.push(m);
          }
        }
      } else {
        unsupportedLines.push(sub);
      }
    }
    entryMods.push({ entry, mods: parsedForEntry });
  }

  // Scope Accuracy mods on weapons to their weapon slot so OH Accuracy doesn't bleed into MH.
  // Keep `localMod === false` rune/soul-core mods separate so local weapon/armour passes cannot consume them.
  const nonLocalRuneMods: Mod[] = [];
  const normalizedWeaponSlot = slotName.replace(/ Swap$/, '');
  const isWeaponSlot =
    normalizedWeaponSlot === 'Weapon 1' || normalizedWeaponSlot === 'Weapon 2';
  for (const { entry, mods } of entryMods) {
    const effMod =
      entry.augmentType === 'SoulCore'
        ? socketedAugmentEffectInc + socketedSoulCoreEffectInc
        : entry.rune
          ? socketedAugmentEffectInc + socketedRuneEffectInc
          : 0;
    const scalar = effMod !== 0 ? 1 + effMod / 100 : 1;
    for (const m of mods) {
      let scoped = setSource(
        scalar !== 1 && typeof m.value === 'number'
          ? { ...m, value: round(m.value * scalar, 2) }
          : m,
        itemSource,
      );
      if (isWeaponSlot && base?.weapon && scoped.name === 'Accuracy') {
        scoped = {
          ...scoped,
          tags: [...scoped.tags, { type: 'SlotName', slotName: normalizedWeaponSlot }],
        };
      }
      if (entry.rune && entry.localMod === false) {
        nonLocalRuneMods.push(scoped);
      } else {
        baseModArray.push(scoped);
      }
    }
  }

  // Parse inherent Flask / Charm buff lines separately so FlaskEffect / CharmEffect scales them cleanly
  const buffModList: Mod[] = [];
  const baseBuffLines = [
    ...(base?.charm?.buff ?? []),
    ...(base?.flask?.buff ?? []),
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  for (const buffLine of baseBuffLines) {
    const res = parseModLine(buffLine, itemSource);
    if (res.supported) {
      buffModList.push(...res.mods);
    }
  }

  // Local calculations (Item.lua#L2483-L2655)
  const remainingMods = [...baseModArray];

  const craftedQuality = calcLocal(remainingMods, 'Quality', 'BASE', 0);
  const effectiveQuality = quality + craftedQuality;

  let resolvedCharmLimit = rawCharmLimit ?? base?.charmLimit ?? 0;
  if (type === 'Belt') {
    const localCharmLimit = calcLocal(remainingMods, 'CharmLimit', 'BASE', 0);
    resolvedCharmLimit =
      rawCharmLimit !== undefined && localCharmLimit === 0
        ? rawCharmLimit
        : (base?.charmLimit ?? 0) + localCharmLimit;
  }

  let spiritValue = base?.spirit ?? rawSpirit ?? 0;
  if (base?.spirit !== undefined || rawSpirit !== undefined) {
    const localSpiritBase = calcLocal(remainingMods, 'Spirit', 'BASE', 0);
    const localSpiritInc = calcLocal(remainingMods, 'Spirit', 'INC', 0);
    spiritValue = round(
      ((base?.spirit ?? rawSpirit ?? 0) + localSpiritBase) *
        (1 + localSpiritInc / 100),
    );
  }

  let weaponData: WeaponData | undefined;
  let armourData: ArmourData | undefined;

  if (base?.weapon) {
    const w = base.weapon;
    const attackSpeedInc = calcLocal(remainingMods, 'Speed', 'INC', ModFlag.Attack);
    const attackRate = round(w.AttackRateBase * (1 + attackSpeedInc / 100), 2);
    let reloadTime = w.ReloadTimeBase;
    if (w.ReloadTimeBase !== undefined) {
      const localReloadInc =
        calcLocal(remainingMods, 'ReloadSpeed', 'INC', 0) +
        calcLocal(remainingMods, 'ReloadSpeed', 'INC', ModFlag.Attack) +
        attackSpeedInc;
      reloadTime = round(w.ReloadTimeBase / (1 + localReloadInc / 100), 2);
    }
    const localIncElem = calcLocal(remainingMods, 'LocalElementalDamage', 'INC', 0);
    const physInc = calcLocal(remainingMods, 'PhysicalDamage', 'INC', 0);

    const dmgMin: Record<string, number> = {};
    const dmgMax: Record<string, number> = {};

    const wRec: Record<string, number | undefined> = { ...w };
    for (const dmgType of DMG_TYPES) {
      const baseMin = Number(wRec[`${dmgType}Min`] ?? 0);
      const baseMax = Number(wRec[`${dmgType}Max`] ?? 0);
      const flatMin = calcLocal(remainingMods, `${dmgType}Min`, 'BASE', 0);
      const flatMax = calcLocal(remainingMods, `${dmgType}Max`, 'BASE', 0);
      let min = baseMin + flatMin;
      let max = baseMax + flatMax;

      if (dmgType === 'Physical') {
        min = round(min * (1 + physInc / 100) * (1 + effectiveQuality / 100));
        max = round(max * (1 + physInc / 100) * (1 + effectiveQuality / 100));
      } else if (dmgType !== 'Chaos') {
        const localElem = calcLocal(
          remainingMods,
          `Local${dmgType}Damage`,
          'INC',
          0,
        ) + localIncElem;
        min = round(min * (1 + localElem / 100));
        max = round(max * (1 + localElem / 100));
      }
      dmgMin[dmgType] = min;
      dmgMax[dmgType] = max;
    }

    const critBase = w.CritChanceBase + calcLocal(remainingMods, 'CritChance', 'BASE', 0);
    const critInc = calcLocal(remainingMods, 'CritChance', 'INC', 0);
    const critChance = round(critBase * (1 + critInc / 100), 2);

    const calcTypeDps = (t: string) =>
      ((dmgMin[t]! + dmgMax[t]!) / 2) * attackRate;
    const physicalDps = round(calcTypeDps('Physical'), 1);
    const elementalDps = round(
      calcTypeDps('Fire') + calcTypeDps('Cold') + calcTypeDps('Lightning'),
      1,
    );
    const chaosDps = round(calcTypeDps('Chaos'), 1);

    weaponData = {
      type: base.type,
      name,
      attackRate,
      attackSpeedInc,
      critChance,
      range: w.Range,
      ...(reloadTime !== undefined ? { reloadTime } : {}),
      isOneHanded: !(base.tags?.['twohand'] || base.tags?.['two_hand_weapon']),
      physicalMin: dmgMin['Physical']!,
      physicalMax: dmgMax['Physical']!,
      fireMin: dmgMin['Fire']!,
      fireMax: dmgMax['Fire']!,
      coldMin: dmgMin['Cold']!,
      coldMax: dmgMax['Cold']!,
      lightningMin: dmgMin['Lightning']!,
      lightningMax: dmgMax['Lightning']!,
      chaosMin: dmgMin['Chaos']!,
      chaosMax: dmgMax['Chaos']!,
      physicalDps,
      elementalDps,
      chaosDps,
      totalDps: round(physicalDps + elementalDps + chaosDps, 1),
    };
  } else if (
    base?.armour ||
    rawArmourHeader.Armour !== undefined ||
    rawArmourHeader.Evasion !== undefined ||
    rawArmourHeader.EnergyShield !== undefined ||
    rawArmourHeader.Ward !== undefined ||
    rawArmourHeader.BlockChance !== undefined
  ) {
    // Only consume local armour/ES/evasion mods when operating on an armour-bearing base or header
    const armourBase = base?.armour?.Armour ?? rawArmourHeader.Armour ?? 0;
    const evasionBase = base?.armour?.Evasion ?? rawArmourHeader.Evasion ?? 0;
    const esBase = base?.armour?.EnergyShield ?? rawArmourHeader.EnergyShield ?? 0;
    const wardBase = base?.armour?.Ward ?? rawArmourHeader.Ward ?? 0;

    // If base is resolved from itemsPack, compute from base.armour + local mods + quality.
    // Otherwise (custom text without itemsPack), compute from raw headers + local mods + quality.
    const localArmour = calcLocal(remainingMods, 'Armour', 'BASE', 0);
    const localArmourEva = calcLocal(remainingMods, 'ArmourAndEvasion', 'BASE', 0);
    const localEvasion = calcLocal(remainingMods, 'Evasion', 'BASE', 0);
    const localEvaEs = calcLocal(remainingMods, 'EvasionAndEnergyShield', 'BASE', 0);
    const localEs = calcLocal(remainingMods, 'EnergyShield', 'BASE', 0);
    const localArmourEs = calcLocal(remainingMods, 'ArmourAndEnergyShield', 'BASE', 0);
    const localWard = calcLocal(remainingMods, 'Ward', 'BASE', 0);

    const armourInc = calcLocal(remainingMods, 'Armour', 'INC', 0);
    const armourEvaInc = calcLocal(remainingMods, 'ArmourAndEvasion', 'INC', 0);
    const evasionInc = calcLocal(remainingMods, 'Evasion', 'INC', 0);
    const evaEsInc = calcLocal(remainingMods, 'EvasionAndEnergyShield', 'INC', 0);
    const esInc = calcLocal(remainingMods, 'EnergyShield', 'INC', 0);
    const wardInc = calcLocal(remainingMods, 'Ward', 'INC', 0);
    const armourEsInc = calcLocal(remainingMods, 'ArmourAndEnergyShield', 'INC', 0);
    const defencesInc = calcLocal(remainingMods, 'Defences', 'INC', 0);

    const hasResolvedBase = Boolean(base?.armour);
    const usePrecomputedEsHeader = !hasResolvedBase && rawArmourHeader.EnergyShield !== undefined;
    const usePrecomputedArmourHeader = !hasResolvedBase && rawArmourHeader.Armour !== undefined;
    const usePrecomputedEvasionHeader = !hasResolvedBase && rawArmourHeader.Evasion !== undefined;

    const qualMult = 1 + effectiveQuality / 100;

    const armour = usePrecomputedArmourHeader
      ? rawArmourHeader.Armour!
      : round(
          (armourBase + localArmour + localArmourEva + localArmourEs) *
            (1 + (armourInc + armourEvaInc + armourEsInc + defencesInc) / 100) *
            qualMult,
        );
    const evasion = usePrecomputedEvasionHeader
      ? rawArmourHeader.Evasion!
      : round(
          (evasionBase + localEvasion + localArmourEva + localEvaEs) *
            (1 + (evasionInc + armourEvaInc + evaEsInc + defencesInc) / 100) *
            qualMult,
        );
    const energyShield = usePrecomputedEsHeader
      ? rawArmourHeader.EnergyShield!
      : round(
          (esBase + localEs + localEvaEs + localArmourEs) *
            (1 + (esInc + armourEsInc + evaEsInc + defencesInc) / 100) *
            qualMult,
        );
    const ward = round(
      (wardBase + localWard) * (1 + (wardInc + defencesInc) / 100) * qualMult,
    );

    const baseBlock = base?.armour?.BlockChance ?? rawArmourHeader.BlockChance ?? 0;
    const localBlockBase = calcLocal(remainingMods, 'BlockChance', 'BASE', 0);
    const localBlockInc = calcLocal(remainingMods, 'BlockChance', 'INC', 0);
    const blockChance =
      baseBlock > 0
        ? Math.floor((baseBlock + localBlockBase) * (1 + localBlockInc / 100))
        : 0;

    if (base?.armour?.MovementPenalty) {
      remainingMods.push({
        name: 'MovementSpeed',
        type: 'BASE',
        value: -base.armour.MovementPenalty,
        source: itemSource,
        flags: 0,
        keywordFlags: 0,
        tags: [{ type: 'Condition', var: 'IgnoreMovementPenalties', neg: true }],
      });
    }

    armourData = {
      armourBase,
      armour,
      evasionBase,
      evasion,
      energyShieldBase: esBase,
      energyShield,
      wardBase,
      ward,
      blockChance,
    };
  }

  // Restore global (`localMod: false`) rune & soul-core mods untouched by local weapon/armour passes
  if (nonLocalRuneMods.length > 0) {
    remainingMods.push(...nonLocalRuneMods);
  }

  let flaskData: FlaskData | undefined;
  let charmData: CharmData | undefined;

  if (base?.flask) {
    const f = base.flask;
    const durationInc = calcLocal(remainingMods, 'Duration', 'INC', 0);
    const durationMore = calcLocal(remainingMods, 'Duration', 'MORE', 0);
    const instantPerc = Math.min(
      100,
      Math.max(0, calcLocal(remainingMods, 'FlaskInstantRecovery', 'BASE', 0)),
    );
    const recoveryMod = Math.max(
      0,
      (1 + calcLocal(remainingMods, 'FlaskRecovery', 'INC', 0) / 100) *
        calcLocal(remainingMods, 'FlaskRecovery', 'MORE', 0),
    );
    const rateMod = Math.max(
      0.1,
      1 + calcLocal(remainingMods, 'FlaskRecoveryRate', 'INC', 0) / 100,
    );
    const baseDuration = f.duration ?? 3;
    const duration = round(
      Math.max(0.1, baseDuration * Math.max(0.1, 1 + durationInc / 100) / rateMod * durationMore),
      1,
    );

    let lifeBase = 0;
    let lifeInstant = 0;
    let lifeGradual = 0;
    let lifeTotal = 0;
    let lifeEffectNotRemoved = false;
    if (f.life) {
      lifeBase = round(f.life * (1 + effectiveQuality / 100) * recoveryMod);
      lifeInstant = round(lifeBase * (instantPerc / 100));
      lifeGradual = round(lifeBase * (1 - instantPerc / 100));
      lifeTotal = round(lifeInstant + lifeGradual);
      lifeEffectNotRemoved =
        calcLocal(remainingMods, 'LifeFlaskEffectNotRemoved', 'FLAG', 0) > 0;
    }

    let manaBase = 0;
    let manaInstant = 0;
    let manaGradual = 0;
    let manaTotal = 0;
    let manaEffectNotRemoved = false;
    if (f.mana) {
      manaBase = round(f.mana * (1 + effectiveQuality / 100) * recoveryMod);
      manaInstant = round(manaBase * (instantPerc / 100));
      manaGradual = round(manaBase * (1 - instantPerc / 100));
      manaTotal = round(manaInstant + manaGradual);
      manaEffectNotRemoved =
        calcLocal(remainingMods, 'ManaFlaskEffectNotRemoved', 'FLAG', 0) > 0;
    }

    const chargesMax = Math.max(
      0,
      Math.round(
        ((f.chargesMax ?? 0) + calcLocal(remainingMods, 'FlaskCharges', 'BASE', 0)) *
          Math.max(0, 1 + calcLocal(remainingMods, 'FlaskCharges', 'INC', 0) / 100),
      ),
    );
    const chargesUsed = Math.max(
      0,
      Math.floor(
        (f.chargesUsed ?? 0) *
          Math.max(0, 1 + calcLocal(remainingMods, 'FlaskChargesUsed', 'INC', 0) / 100),
      ),
    );
    const gainBase = calcLocal(remainingMods, 'FlaskChargesGenerated', 'BASE', 0);
    const gainInc = calcLocal(remainingMods, 'FlaskChargesGained', 'INC', 0);
    const effectInc =
      calcLocal(remainingMods, 'FlaskEffect', 'INC', 0) +
      calcLocal(remainingMods, 'LocalEffect', 'INC', 0);

    flaskData = {
      lifeBase,
      lifeInstant,
      lifeGradual,
      lifeTotal,
      manaBase,
      manaInstant,
      manaGradual,
      manaTotal,
      duration,
      instantPerc,
      chargesMax,
      chargesUsed,
      gainBase,
      gainInc,
      effectInc,
      ...(lifeEffectNotRemoved ? { lifeEffectNotRemoved } : {}),
      ...(manaEffectNotRemoved ? { manaEffectNotRemoved } : {}),
    };
  } else if (base?.charm) {
    const c = base.charm;
    const durationInc = calcLocal(remainingMods, 'Duration', 'INC', 0);
    const durationMore = calcLocal(remainingMods, 'Duration', 'MORE', 0);
    const baseDuration = c.duration ?? 3;
    const duration = round(
      Math.max(
        0.1,
        baseDuration *
          Math.max(0.1, 1 + durationInc / 100) *
          (1 + effectiveQuality / 100) *
          durationMore,
      ),
      1,
    );
    const chargesMax = Math.max(
      0,
      Math.round(
        ((c.chargesMax ?? 0) + calcLocal(remainingMods, 'FlaskCharges', 'BASE', 0)) *
          Math.max(0, 1 + calcLocal(remainingMods, 'FlaskCharges', 'INC', 0) / 100),
      ),
    );
    const chargesUsed = Math.max(
      0,
      Math.floor(
        (c.chargesUsed ?? 0) *
          Math.max(0, 1 + calcLocal(remainingMods, 'FlaskChargesUsed', 'INC', 0) / 100),
      ),
    );
    const gainBase = calcLocal(remainingMods, 'FlaskChargesGenerated', 'BASE', 0);
    const gainInc = calcLocal(remainingMods, 'FlaskChargesGained', 'INC', 0);
    const effectInc =
      calcLocal(remainingMods, 'CharmEffect', 'INC', 0) +
      calcLocal(remainingMods, 'LocalEffect', 'INC', 0);

    charmData = {
      duration,
      chargesMax,
      chargesUsed,
      gainBase,
      gainInc,
      effectInc,
      buffLines: baseBuffLines,
    };
  }

  const effectiveRadiusLabel = jewelRingLabel
    ? 'Variable'
    : jewelUpgradedRadius ??
      explicitRadiusLabel ??
      (type === 'Jewel' && subType === 'Radius' ? 'Medium' : undefined);

  return {
    raw,
    rarity,
    name,
    ...(title ? { title } : {}),
    baseName,
    type,
    ...(subType ? { subType } : {}),
    ...(base ? { base } : {}),
    quality: effectiveQuality,
    ...(itemLevel !== undefined ? { itemLevel } : {}),
    levelReq,
    reqStr: base?.req?.str ?? 0,
    reqDex: base?.req?.dex ?? 0,
    reqInt: base?.req?.int ?? 0,
    socketCount,
    runes,
    corrupted,
    mirrored,
    spiritValue,
    charmLimit: resolvedCharmLimit,
    ...(variants.length > 0 ? { variants } : {}),
    ...(selectedVariant !== undefined ? { selectedVariant } : {}),
    ...(selectedAltVariant !== undefined ? { selectedAltVariant } : {}),
    ...(versions.length > 0 ? { versions } : {}),
    ...(selectedVersion !== undefined ? { selectedVersion } : {}),
    ...(effectiveRadiusLabel
      ? {
          jewelRadius: {
            label: effectiveRadiusLabel,
            ...(jewelRingLabel ? { ringLabel: jewelRingLabel } : {}),
            ...(jewelUpgradedRadius ? { upgradedTo: jewelUpgradedRadius } : {}),
          },
        }
      : {}),
    implicitModLines,
    enchantModLines,
    runeModLines,
    explicitModLines,
    allocatedPassives,
    ...(weaponData ? { weaponData } : {}),
    ...(armourData ? { armourData } : {}),
    ...(flaskData ? { flaskData } : {}),
    ...(charmData ? { charmData } : {}),
    ...(buffModList.length > 0 ? { buffModList } : {}),
    modList: remainingMods,
    unsupportedLines,
  };
}

function inferItemTypeFromNameOrHeaders(
  baseName: string,
  armourHeader: { Armour?: number; Evasion?: number; EnergyShield?: number; BlockChance?: number },
  rawLines: string[],
): string {
  const joined = rawLines.join('\n').toLowerCase();
  const bn = baseName.toLowerCase();
  if (bn.includes('wand') || joined.includes('item class: wands')) return 'Wand';
  if (bn.includes('staff') || bn.includes('quarterstaff')) return 'Staff';
  if (bn.includes('sceptre')) return 'Sceptre';
  if (bn.includes('focus') || joined.includes('item class: foci')) return 'Focus';
  if (bn.includes('shield') || bn.includes('buckler') || armourHeader.BlockChance) return 'Shield';
  if (bn.includes('quiver')) return 'Quiver';
  if (bn.includes('helmet') || bn.includes('circlet') || bn.includes('hood') || bn.includes('crown')) return 'Helmet';
  if (bn.includes('robe') || bn.includes('plate') || bn.includes('armour') || bn.includes('vestments') || bn.includes('garb')) return 'Body Armour';
  if (bn.includes('gloves') || bn.includes('mitts') || bn.includes('gauntlets')) return 'Gloves';
  if (bn.includes('boots') || bn.includes('greaves') || bn.includes('sandals') || bn.includes('shoes')) return 'Boots';
  if (bn.includes('amulet')) return 'Amulet';
  if (bn.includes('ring')) return 'Ring';
  if (bn.includes('belt') || bn.includes('sash')) return 'Belt';
  if (bn.includes('flask')) return 'Flask';
  if (bn.includes('charm')) return 'Charm';
  return 'Item';
}

export function buildItemRaw(params: {
  rarity: 'NORMAL' | 'MAGIC' | 'RARE' | 'UNIQUE' | 'RELIC';
  title?: string;
  baseName: string;
  quality?: number;
  socketCount?: number;
  runes?: string[];
  implicits?: string[];
  explicits?: string[];
  corrupted?: boolean;
}): string {
  const lines: string[] = [`Rarity: ${params.rarity}`];
  if (params.title && params.title.trim().length > 0 && params.rarity !== 'NORMAL' && params.rarity !== 'MAGIC') {
    lines.push(params.title.trim());
  }
  lines.push(params.baseName.trim());
  if (params.quality !== undefined && params.quality > 0) {
    lines.push(`Quality: ${Math.floor(params.quality)}`);
  }
  const sockCount = Math.max(0, params.socketCount ?? 0);
  if (sockCount > 0) {
    lines.push(`Sockets: ${Array.from({ length: sockCount }, () => 'S').join(' ')}`);
    for (let i = 0; i < sockCount; i++) {
      lines.push(`Rune: ${params.runes?.[i] || 'None'}`);
    }
  }
  const implicits = (params.implicits ?? []).map((l) => l.trim()).filter(Boolean);
  const explicits = (params.explicits ?? []).map((l) => l.trim()).filter(Boolean);
  lines.push(`Implicits: ${implicits.length}`);
  lines.push(...implicits);
  lines.push(...explicits);
  if (params.corrupted) {
    lines.push('Corrupted');
  }
  return lines.join('\n');
}

/**
 * Updates socketed Runes / Soul Cores in raw PoB item text while preserving item structure.
 */
export function updateItemRunesInRaw(raw: string, nextRunes: string[]): string {
  const lines = raw.split(/\r?\n/);
  const filtered: string[] = [];
  let insertedRunes = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('rune:')) {
      continue;
    }
    if (lower.startsWith('{rune}')) {
      continue;
    }
    if (lower.startsWith('sockets:')) {
      filtered.push(`Sockets: ${Array.from({ length: nextRunes.length }, () => 'S').join(' ')}`);
      for (const r of nextRunes) {
        filtered.push(`Rune: ${r || 'None'}`);
      }
      insertedRunes = true;
      continue;
    }
    filtered.push(line);
  }

  if (!insertedRunes && nextRunes.length > 0) {
    const implicitsIdx = filtered.findIndex((l) => l.trim().toLowerCase().startsWith('implicits:'));
    const insertIdx = implicitsIdx >= 0 ? implicitsIdx : filtered.length;
    const toInsert = [
      `Sockets: ${Array.from({ length: nextRunes.length }, () => 'S').join(' ')}`,
      ...nextRunes.map((r) => `Rune: ${r || 'None'}`),
    ];
    filtered.splice(insertIdx, 0, ...toInsert);
  }

  return filtered.join('\n');
}

// Ported from src/Classes/Item.lua#L2395-L2411 @ bb52d6b
export function getPrimarySlot(item: ParsedItem): string {
  if (
    item.base?.weapon ||
    item.type === 'Wand' ||
    item.type === 'Sceptre' ||
    item.type === 'Staff'
  ) {
    return 'Weapon 1';
  }
  if (item.type === 'Focus' || item.type === 'Quiver' || item.type === 'Shield') {
    return 'Weapon 2';
  }
  if (item.type === 'Ring') {
    return 'Ring 1';
  }
  if (item.type === 'Flask') {
    return 'Flask 1';
  }
  if (item.type === 'Charm') {
    return 'Charm 1';
  }
  if (item.type === 'Jewel') {
    return 'Jewel';
  }
  return item.type;
}

export function isItemValidForSlot(item: ParsedItem, slotName: string): boolean {
  const baseSlot = slotName.replace(/ Swap$/, '');
  const t = item.type;
  if (baseSlot === 'Weapon 1') {
    return (
      Boolean(item.base?.weapon) ||
      t === 'Wand' ||
      t === 'Sceptre' ||
      t === 'Staff' ||
      t.includes('Sword') ||
      t.includes('Axe') ||
      t.includes('Mace') ||
      t === 'Bow' ||
      t === 'Crossbow' ||
      t === 'Spear' ||
      t === 'Quarterstaff' ||
      t === 'Flail' ||
      t === 'Dagger' ||
      t === 'Claw' ||
      t === 'Talisman'
    );
  }
  if (baseSlot === 'Weapon 2') {
    return (
      t === 'Focus' ||
      t === 'Shield' ||
      t === 'Quiver' ||
      t === 'Sceptre' ||
      t === 'Wand' ||
      Boolean(item.base?.tags?.['one_hand_weapon'] || item.base?.tags?.['onehand'])
    );
  }
  if (baseSlot === 'Ring 1' || baseSlot === 'Ring 2' || baseSlot === 'Ring 3') {
    return t === 'Ring';
  }
  if (baseSlot === 'Flask 1' || baseSlot === 'Flask 2') {
    return t === 'Flask';
  }
  if (baseSlot === 'Charm 1' || baseSlot === 'Charm 2' || baseSlot === 'Charm 3') {
    return t === 'Charm';
  }
  return t === baseSlot;
}

export function getEligibleRuneOptionsForItem(
  item: ParsedItem,
  itemsPack: ItemsPack | undefined,
  socketIndex?: number,
): EligibleRuneOption[] {
  if (!itemsPack?.runes) return [];
  const isUnique = item.rarity === 'UNIQUE' || item.rarity === 'RELIC';
  const isJewellery =
    item.type === 'Ring' || item.type === 'Amulet' || item.type === 'Belt';
  const socketCounts = new Map<string, number>();
  for (let i = 0; i < item.runes.length; i++) {
    if (socketIndex !== undefined && i === socketIndex) continue;
    const r = item.runes[i];
    if (r && r.toLowerCase() !== 'none') {
      socketCounts.set(r, (socketCounts.get(r) ?? 0) + 1);
    }
  }

  const { baseType, specificType } = item.base
    ? getSocketedAugmentTypes(item.base)
    : { baseType: undefined, specificType: item.type.toLowerCase() };

  const options: EligibleRuneOption[] = [];
  for (const [runeName, def] of Object.entries(itemsPack.runes)) {
    const slotDef =
      (baseType ? def.slots[baseType] : undefined) ??
      def.slots[specificType] ??
      (!item.base ? Object.values(def.slots)[0] : undefined);
    if (!slotDef) continue;
    if (isUnique && !slotDef.canSocketInUniqueItems) continue;
    if (isJewellery && !slotDef.canSocketInJewellery) continue;

    const usedInOtherSockets = socketCounts.get(runeName) ?? 0;
    const disabledReason =
      slotDef.limit !== undefined && usedInOtherSockets >= slotDef.limit
        ? `Limit ${slotDef.limit} per item`
        : undefined;

    options.push({
      name: runeName,
      type: slotDef.type,
      levelReq: slotDef.levelReq,
      localMod: slotDef.localMod,
      limit: slotDef.limit,
      lines: slotDef.lines,
      ...(disabledReason ? { disabledReason } : {}),
    });
  }

  return options.sort((a, b) => a.name.localeCompare(b.name));
}

export function filterRunesForItem(
  item: ParsedItem,
  itemsPack: ItemsPack | undefined,
): string[] {
  return getEligibleRuneOptionsForItem(item, itemsPack).map((o) => o.name);
}

export function and64FlagsCheck(flags: number, mask: number): boolean {
  return and64(flags, mask) === mask;
}
