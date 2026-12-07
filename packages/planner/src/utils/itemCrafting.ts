import { round, type ItemAffixDef, type ItemBaseDef } from '@poe2/core';

export interface CraftArchetypePreset {
  id: string;
  label: string;
  itemTitle: string;
  baseName: string;
  slots: string[];
  sockets: number;
  mods: string[];
}

export interface SelectedAffixSlot {
  group: string;
  tierIndex: number;
  rollPercent: number;
}

export const CRAFT_ARCHETYPE_PRESETS: readonly CraftArchetypePreset[] = [
  {
    id: 'caster-lightning-wand',
    label: 'Spellcaster +3 Lightning Wand',
    itemTitle: 'Storm Song',
    baseName: 'Dueling Wand',
    slots: ['Weapon 1', 'Weapon 2'],
    sockets: 1,
    mods: [
      '+3 to Level of all Lightning Spell Skills',
      '85% increased Spell Damage',
      '25% increased Cast Speed',
      '+80 to maximum Mana',
    ],
  },
  {
    id: 'caster-es-focus',
    label: 'High-ES Caster Focus',
    itemTitle: 'Void Eye',
    baseName: 'Tasalian Focus',
    slots: ['Weapon 2'],
    sockets: 1,
    mods: [
      '+60 to maximum Energy Shield',
      '60% increased Energy Shield',
      '+2 to Level of all Spell Skills',
      '20% increased Cast Speed',
    ],
  },
  {
    id: 'deadeye-tri-ele-bow',
    label: 'Deadeye Tri-Elemental Bow',
    itemTitle: 'Tempest Reach',
    baseName: 'Gemini Bow',
    slots: ['Weapon 1'],
    sockets: 2,
    mods: [
      'Adds 35 to 65 Fire Damage',
      'Adds 30 to 55 Cold Damage',
      'Adds 5 to 110 Lightning Damage',
      '18% increased Attack Speed',
      '+2.5% to Critical Hit Chance',
    ],
  },
  {
    id: 'deadeye-crit-quiver',
    label: 'Deadeye Crit & Speed Quiver',
    itemTitle: 'Storm Quiver',
    baseName: 'Volant Quiver',
    slots: ['Weapon 2'],
    sockets: 0,
    mods: [
      'Adds 12 to 24 Lightning Damage to Attacks',
      '12% increased Attack Speed',
      '35% increased Critical Hit Chance for Attacks',
      '+2 to Level of all Projectile Skills',
    ],
  },
  {
    id: 'titan-phys-mace',
    label: 'Titan High-Phys 2H Mace',
    itemTitle: 'Earth Crusher',
    baseName: 'Ruination Maul',
    slots: ['Weapon 1'],
    sockets: 2,
    mods: [
      '140% increased Physical Damage',
      'Adds 30 to 55 Physical Damage',
      '14% increased Attack Speed',
      '+2 to Level of all Melee Skills',
    ],
  },
  {
    id: 'invoker-crit-quarterstaff',
    label: 'Invoker Crit Quarterstaff',
    itemTitle: 'Gale Pillar',
    baseName: 'Bolting Quarterstaff',
    slots: ['Weapon 1'],
    sockets: 2,
    mods: [
      '110% increased Physical Damage',
      'Adds 20 to 40 Cold Damage',
      '16% increased Attack Speed',
      '+3% to Critical Hit Chance',
    ],
  },
  {
    id: 'tower-block-shield',
    label: 'Tower Block & Life Shield',
    itemTitle: 'Aegis Wall',
    baseName: 'Tawhoan Tower Shield',
    slots: ['Weapon 2'],
    sockets: 1,
    mods: [
      '+80 to Armour',
      '80% increased Armour',
      '+110 to maximum Life',
      '+30% to Fire Resistance',
    ],
  },
  {
    id: 'ci-es-regalia',
    label: 'CI High-ES Body Armour',
    itemTitle: 'Astral Mantle',
    baseName: 'Feathered Raiment',
    slots: ['Body Armour'],
    sockets: 2,
    mods: [
      '+90 to maximum Energy Shield',
      '90% increased Energy Shield',
      '+50 to Spirit',
      '+35% to Cold Resistance',
    ],
  },
  {
    id: 'titan-armour-plate',
    label: 'Titan High-Armour Plate',
    itemTitle: 'Iron Bastion',
    baseName: 'Warlord Cuirass',
    slots: ['Body Armour'],
    sockets: 2,
    mods: [
      '+120 to Armour',
      '100% increased Armour',
      '+140 to maximum Life',
      '+35% to Fire Resistance',
    ],
  },
  {
    id: 'tri-res-boots',
    label: '30% Move Speed Tri-Res Boots',
    itemTitle: 'Wind Stride',
    baseName: 'Tasalian Greaves',
    slots: ['Boots'],
    sockets: 1,
    mods: [
      '30% increased Movement Speed',
      '+85 to maximum Life',
      '+30% to Fire Resistance',
      '+30% to Cold Resistance',
      '+30% to Lightning Resistance',
    ],
  },
  {
    id: 'caster-life-ring',
    label: 'Life, Cast Speed & Resists Ring',
    itemTitle: 'Solar Band',
    baseName: 'Biostatic Ring',
    slots: ['Ring 1', 'Ring 2'],
    sockets: 0,
    mods: [
      '+90 to maximum Life',
      '+70 to maximum Mana',
      '12% increased Cast Speed',
      '+15% to all Elemental Resistances',
    ],
  },
  {
    id: 'spirit-skills-amulet',
    label: 'Spirit & +Skills Amulet',
    itemTitle: 'Soul Pendant',
    baseName: 'Portent Amulet',
    slots: ['Amulet'],
    sockets: 0,
    mods: [
      '+45 to Spirit',
      '+2 to Level of all Spell Skills',
      '+85 to maximum Life',
      '+20% to Chaos Resistance',
    ],
  },
  {
    id: 'ultimate-life-flask',
    label: 'Potent Ultimate Life Flask',
    itemTitle: 'Bubbling Flask',
    baseName: 'Ultimate Life Flask',
    slots: ['Flask 1', 'Flask 2'],
    sockets: 0,
    mods: ['65% increased Amount Recovered', '25% reduced Charges per use'],
  },
  {
    id: 'ultimate-mana-flask',
    label: 'Eternal Ultimate Mana Flask',
    itemTitle: 'Concentrated Flask',
    baseName: 'Ultimate Mana Flask',
    slots: ['Flask 1', 'Flask 2'],
    sockets: 0,
    mods: ['65% increased Amount Recovered', '50% increased Charges gained'],
  },
  {
    id: 'ruby-charm-preset',
    label: 'Enduring Ruby Charm',
    itemTitle: 'Analysts Ruby Charm',
    baseName: 'Ruby Charm',
    slots: ['Charm 1', 'Charm 2', 'Charm 3'],
    sockets: 0,
    mods: ['30% increased Duration', '25% reduced Charges per use'],
  },
];

export function partitionPresetsForSlot(slotName: string): {
  recommended: CraftArchetypePreset[];
  others: CraftArchetypePreset[];
} {
  const normalized = slotName.replace(/ Swap$/, '');
  const recommended: CraftArchetypePreset[] = [];
  const others: CraftArchetypePreset[] = [];

  for (const preset of CRAFT_ARCHETYPE_PRESETS) {
    if (preset.slots.includes(normalized)) {
      recommended.push(preset);
    } else {
      others.push(preset);
    }
  }

  return { recommended, others };
}

const AFFIX_RANGE_RE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

export function affixLineHasRange(statLine: string): boolean {
  return /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/.test(statLine);
}

export function rollAffixStatLine(statLine: string, rollPercent: number): string {
  const clamped = Math.max(0, Math.min(100, rollPercent));
  const t = clamped / 100;

  return statLine.replace(AFFIX_RANGE_RE, (_full, rawMin: string, rawMax: string) => {
    const min = Number(rawMin);
    const max = Number(rawMax);
    const val = min + (max - min) * t;
    const isFloat = rawMin.includes('.') || rawMax.includes('.');
    return isFloat ? String(round(val, 2)) : String(Math.round(val));
  });
}

export function filterAffixesForBase(
  affixes: readonly ItemAffixDef[],
  base: ItemBaseDef | undefined,
  type: 'Prefix' | 'Suffix',
  query = '',
): ItemAffixDef[] {
  const q = query.trim().toLowerCase();

  return affixes.filter((affix) => {
    if (affix.type !== type) return false;
    if (base) {
      const baseTags = base.tags ?? {};
      if (!affix.tags.some((tag) => Boolean(baseTags[tag]))) {
        return false;
      }
    }
    if (!q) return true;
    if (affix.group.toLowerCase().includes(q) || affix.affixName.toLowerCase().includes(q)) {
      return true;
    }
    return (
      affix.tiers[0]?.statLines.some((line) => line.toLowerCase().includes(q)) ?? false
    );
  });
}

export function resolveSelectedAffixLines(
  affixes: readonly ItemAffixDef[],
  selections: readonly SelectedAffixSlot[],
): string[] {
  const byGroup = new Map<string, ItemAffixDef>();
  for (const affix of affixes) {
    byGroup.set(affix.group, affix);
  }

  const lines: string[] = [];
  for (const sel of selections) {
    if (!sel.group) continue;
    const affix = byGroup.get(sel.group);
    if (!affix || affix.tiers.length === 0) continue;
    const clampedIdx = Math.max(0, Math.min(affix.tiers.length - 1, sel.tierIndex));
    const tier = affix.tiers[clampedIdx] ?? affix.tiers[0];
    if (!tier) continue;
    for (const rawLine of tier.statLines) {
      lines.push(rollAffixStatLine(rawLine, sel.rollPercent));
    }
  }
  return lines;
}

const ALLOCATES_LINE_RE = /^(?:\{[^}]+\}\s*)*Allocates\s+(.+?)(?:\s*\([^)]*\))?\.?$/i;

function isAllocatesEnchantLine(line: string): boolean {
  const m = ALLOCATES_LINE_RE.exec(line.trim());
  if (!m) return false;
  return !/\s+(?:if|when|in\s+radius)\b/i.test(m[1]!);
}

/**
 * Extracts the current `Allocates <Notable>` anoint name from raw PoB 2 item text, if any.
 */
export function getItemAnointName(rawItem: string): string | null {
  for (const line of rawItem.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = ALLOCATES_LINE_RE.exec(trimmed);
    if (m && !/\s+(?:if|when|in\s+radius)\b/i.test(m[1]!)) {
      const cleaned = m[1]!.replace(/\.+$/, '').trim();
      if (cleaned.length > 0) return cleaned;
    }
  }
  return null;
}

/**
 * Inserts, replaces, or clears `{enchant}Allocates <Notable>` in PoB 2 raw item text,
 * keeping `Implicits: N` synchronized cleanly so PoB 2 XML / share-code round-trips work losslessly.
 */
export function setAmuletAnoint(rawItem: string, notableName: string | null): string {
  const normalizedTarget = notableName?.replace(/\.+$/, '').trim() || null;
  const lines = rawItem.replace(/\r\n/g, '\n').split('\n');

  let implicitsLineIdx = -1;
  let implicitsCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const impMatch = /^Implicits:\s*(\d+)/i.exec(lines[i]!.trim());
    if (impMatch) {
      implicitsLineIdx = i;
      implicitsCount = Number.parseInt(impMatch[1]!, 10) || 0;
      break;
    }
  }

  let removedFromImplicitBlock = 0;
  const filteredLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (trimmed && isAllocatesEnchantLine(trimmed)) {
      const wasExplicitNonImplicitTag =
        /\{enchant\}/i.test(trimmed) || /\(enchant\)/i.test(trimmed);
      if (
        implicitsLineIdx !== -1 &&
        i > implicitsLineIdx &&
        (i <= implicitsLineIdx + implicitsCount || wasExplicitNonImplicitTag)
      ) {
        if (i <= implicitsLineIdx + implicitsCount) {
          removedFromImplicitBlock++;
        }
      }
      continue;
    }
    filteredLines.push(lines[i]!);
  }

  // Re-locate `Implicits:` in filteredLines
  implicitsLineIdx = -1;
  for (let i = 0; i < filteredLines.length; i++) {
    const impMatch = /^Implicits:\s*(\d+)/i.exec(filteredLines[i]!.trim());
    if (impMatch) {
      implicitsLineIdx = i;
      implicitsCount = Math.max(0, (Number.parseInt(impMatch[1]!, 10) || 0) - removedFromImplicitBlock);
      filteredLines[i] = `Implicits: ${implicitsCount}`;
      break;
    }
  }

  if (!normalizedTarget) {
    return filteredLines.join('\n');
  }

  const enchantLine = `{enchant}Allocates ${normalizedTarget}`;
  if (implicitsLineIdx !== -1) {
    filteredLines[implicitsLineIdx] = `Implicits: ${implicitsCount + 1}`;
    filteredLines.splice(implicitsLineIdx + 1, 0, enchantLine);
    return filteredLines.join('\n');
  }

  // No `Implicits:` metadata header yet: find end of header metadata block
  const HEADER_META_RE =
    /^(?:Item Class:|Rarity:|Unique ID:|Item Level:|Quality:|LevelReq:|Requires|Sockets:|Rune:|Radius:|Limited To:|Variant:|Selected Variant:|Base Variant:|Selected Base Variant:|Version:|Selected Version:|Has Alt Variant|Selected Alt Variant|League:|Source:|Crafted:|Implicit:|Prefix:|Suffix:|Catalyst:|CatalystQuality:|Talisman Tier:|Charm Slots:|Spirit:)/i;
  let insertIdx = 0;
  let nonMetaSeen = 0;
  for (let i = 0; i < filteredLines.length; i++) {
    const trimmed = filteredLines[i]!.trim();
    if (!trimmed) continue;
    if (HEADER_META_RE.test(trimmed)) {
      insertIdx = i + 1;
      continue;
    }
    if (nonMetaSeen < 2 && !trimmed.startsWith('{') && !/[\d%+]/.test(trimmed)) {
      nonMetaSeen++;
      insertIdx = i + 1;
      continue;
    }
    break;
  }

  filteredLines.splice(insertIdx, 0, 'Implicits: 1', enchantLine);
  return filteredLines.join('\n');
}
