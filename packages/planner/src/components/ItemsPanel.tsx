import React, { useId, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  buildItemRaw,
  EQUIPMENT_SLOTS,
  evaluateItemUpgrade,
  getCandidateSlotsForItem,
  getPrimarySlot,
  isItemValidForSlot,
  parseItem,
  resolveNotableByName,
  updateItemRunesInRaw,
  type CalcSnapshot,
  type ItemBaseDef,
  type ItemsPack,
  type ParsedItem,
  type PassiveNode,
  type PassiveTreePack,
  type SkillsPack,
  type UniqueItemDef,
} from '@poe2/core';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Edit3,
  Package,
  Plus,
  Scale,
  Search,
  Shield,
  Swords,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { Platform } from '../platform';
import { useBuildStore } from '../store/buildStore';
import {
  CRAFT_ARCHETYPE_PRESETS,
  type SelectedAffixSlot,
  affixLineHasRange,
  filterAffixesForBase,
  getItemAnointName,
  partitionPresetsForSlot,
  resolveSelectedAffixLines,
  setAmuletAnoint,
} from '../utils/itemCrafting';
import { RuneSocketPicker } from './RuneSocketPicker';

export interface ItemsPanelProps {
  tree?: PassiveTreePack | null;
  skills?: SkillsPack | null;
  itemsPack?: ItemsPack | null;
  snapshot?: CalcSnapshot | null;
  platform?: Platform;
}

function formatSignedDelta(val: number, unit = '', decimals = 1): string {
  const prefix = val > 0 ? '+' : '';
  const abs = Math.abs(val);
  const body =
    abs >= 1_000_000
      ? `${(val / 1_000_000).toFixed(2)}M`
      : abs >= 10_000
        ? `${(val / 1_000).toFixed(1)}k`
        : Number.isInteger(val)
          ? val.toLocaleString()
          : Number(val.toFixed(decimals)).toLocaleString();
  return `${prefix}${body}${unit}`;
}

function deltaToneClass(val: number): string {
  if (val > 0) return 'border-emerald-500/45 bg-emerald-950/35 text-emerald-200';
  if (val < 0) return 'border-rose-500/45 bg-rose-950/35 text-rose-200';
  return 'border-zinc-700 bg-zinc-900 text-zinc-400';
}

const RARITY_STYLES: Record<ParsedItem['rarity'], string> = {
  NORMAL: 'border-zinc-700 text-zinc-200',
  MAGIC: 'border-sky-500/50 text-sky-300',
  RARE: 'border-amber-400/50 text-amber-300',
  UNIQUE: 'border-orange-500/60 text-orange-300',
  RELIC: 'border-emerald-400/60 text-emerald-300',
};

function summarizeItemStats(parsed: ParsedItem): string[] {
  const badges: string[] = [];
  if (parsed.weaponData && parsed.weaponData.totalDps > 0) {
    badges.push(`${parsed.weaponData.totalDps} DPS`);
  }
  if (parsed.spiritValue > 0) {
    badges.push(`${parsed.spiritValue} Spirit`);
  }
  if (parsed.charmLimit > 0) {
    badges.push(`${parsed.charmLimit} Charm Slot${parsed.charmLimit === 1 ? '' : 's'}`);
  }
  if (parsed.flaskData) {
    if (parsed.flaskData.lifeTotal > 0) {
      badges.push(`${parsed.flaskData.lifeTotal} Life / ${parsed.flaskData.duration}s`);
    }
    if (parsed.flaskData.manaTotal > 0) {
      badges.push(`${parsed.flaskData.manaTotal} Mana / ${parsed.flaskData.duration}s`);
    }
    if (parsed.flaskData.chargesMax > 0) {
      badges.push(`${parsed.flaskData.chargesUsed}/${parsed.flaskData.chargesMax} chg`);
    }
  }
  if (parsed.charmData) {
    badges.push(`${parsed.charmData.duration}s`);
    if (parsed.charmData.chargesMax > 0) {
      badges.push(`${parsed.charmData.chargesUsed}/${parsed.charmData.chargesMax} chg`);
    }
  }
  if (parsed.armourData) {
    if (parsed.armourData.energyShield > 0) badges.push(`${parsed.armourData.energyShield} ES`);
    if (parsed.armourData.armour > 0) badges.push(`${parsed.armourData.armour} AR`);
    if (parsed.armourData.evasion > 0) badges.push(`${parsed.armourData.evasion} EV`);
    if (parsed.armourData.blockChance > 0) badges.push(`${parsed.armourData.blockChance}% Block`);
  }
  return badges;
}

function isItemTypeAllowedInSlot(
  slotName: string,
  itemType: string,
  base?: ItemBaseDef,
): boolean {
  const s = slotName.replace(/ Swap$/, '');
  if (s === 'Weapon 1') {
    return (
      Boolean(base?.weapon) ||
      itemType === 'Wand' ||
      itemType === 'Sceptre' ||
      itemType === 'Staff' ||
      itemType === 'Bow' ||
      itemType === 'Crossbow' ||
      itemType === 'Spear' ||
      itemType === 'Quarterstaff' ||
      itemType === 'Flail' ||
      itemType === 'Dagger' ||
      itemType === 'Claw' ||
      itemType === 'Talisman' ||
      itemType.includes('Sword') ||
      itemType.includes('Axe') ||
      itemType.includes('Mace')
    );
  }
  if (s === 'Weapon 2') {
    return (
      itemType === 'Focus' ||
      itemType === 'Shield' ||
      itemType === 'Quiver' ||
      itemType === 'Sceptre' ||
      itemType === 'Wand' ||
      Boolean(base?.tags?.['onehand'] || base?.tags?.['one_hand_weapon']) ||
      itemType.startsWith('One Handed ')
    );
  }
  if (s === 'Ring 1' || s === 'Ring 2' || s === 'Ring 3') return itemType === 'Ring';
  if (s === 'Flask 1' || s === 'Flask 2') return itemType === 'Flask';
  if (s === 'Charm 1' || s === 'Charm 2' || s === 'Charm 3') return itemType === 'Charm';
  return itemType === s;
}

function getSlotBaseFilter(slotName: string): (base: ItemBaseDef) => boolean {
  return (b) => isItemTypeAllowedInSlot(slotName, b.type, b);
}

function buildUniqueRaw(
  unique: UniqueItemDef,
  variantIdx?: number,
  versionIdx?: number,
): string {
  const lines = unique.raw
    .split(/\r?\n/)
    .filter(
      (l) =>
        !/^\s*selected variant:/i.test(l) &&
        !/^\s*selected version:/i.test(l),
    );
  const insertLines: string[] = [];
  if (variantIdx !== undefined && (unique.variants?.length ?? 0) > 1) {
    insertLines.push(`Selected Variant: ${variantIdx}`);
  }
  if (versionIdx !== undefined && (unique.versions?.length ?? 0) > 1) {
    insertLines.push(`Selected Version: ${versionIdx}`);
  }
  if (insertLines.length === 0) return lines.join('\n');

  let insertAt = lines.findIndex((l) => /^\s*(variant|version):/i.test(l));
  if (insertAt >= 0) {
    while (
      insertAt + 1 < lines.length &&
      /^\s*(variant|version):/i.test(lines[insertAt + 1]!)
    ) {
      insertAt++;
    }
    insertAt += 1;
  } else {
    const implicitsIdx = lines.findIndex((l) => /^\s*implicits:/i.test(l));
    insertAt = implicitsIdx >= 0 ? implicitsIdx : Math.min(3, lines.length);
  }
  lines.splice(insertAt, 0, ...insertLines);
  return lines.join('\n');
}

const SLOT_ACTIVE_CONFIG_KEYS: Record<string, string> = {
  'Flask 1': 'flask1Active',
  'Flask 2': 'flask2Active',
  'Charm 1': 'charm1Active',
  'Charm 2': 'charm2Active',
  'Charm 3': 'charm3Active',
};

function createEmptyAffixSlots(): [SelectedAffixSlot, SelectedAffixSlot, SelectedAffixSlot] {
  return [
    { group: '', tierIndex: 0, rollPercent: 50 },
    { group: '', tierIndex: 0, rollPercent: 50 },
    { group: '', tierIndex: 0, rollPercent: 50 },
  ];
}

export function ItemsPanel({
  tree,
  skills,
  itemsPack,
  snapshot,
  platform,
}: ItemsPanelProps) {
  const build = useBuildStore((s) => s.build);
  const setActiveWeaponSet = useBuildStore((s) => s.setActiveWeaponSet);
  const addItem = useBuildStore((s) => s.addItem);
  const updateItem = useBuildStore((s) => s.updateItem);
  const deleteItem = useBuildStore((s) => s.deleteItem);
  const equipItem = useBuildStore((s) => s.equipItem);
  const setConfigValue = useBuildStore((s) => s.setConfigValue);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'paste' | 'craft' | 'unique'>('paste');
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [comparingPoolItemId, setComparingPoolItemId] = useState<number | null>(null);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [targetSlot, setTargetSlot] = useState<string>('Weapon 1');
  const [rawTextDraft, setRawTextDraft] = useState('');
  const [anointPickerOpen, setAnointPickerOpen] = useState(false);
  const [anointQuery, setAnointQuery] = useState('');

  // Unique preset browser state
  const [uniqueSearchQuery, setUniqueSearchQuery] = useState('');
  const [uniqueShowAllSlots, setUniqueShowAllSlots] = useState(false);
  const [selectedUniqueId, setSelectedUniqueId] = useState('');
  const [selectedUniqueVariant, setSelectedUniqueVariant] = useState(1);
  const [selectedUniqueVersion, setSelectedUniqueVersion] = useState(1);
  const uniqueSearchId = useId();
  const uniqueVariantId = useId();
  const uniqueVersionId = useId();

  // Quick-craft form state
  const [craftRarity, setCraftRarity] = useState<'RARE' | 'MAGIC' | 'NORMAL'>('RARE');
  const [craftTitle, setCraftTitle] = useState('Custom Gear');
  const [craftBaseName, setCraftBaseName] = useState('Crystal Focus');
  const [craftQuality, setCraftQuality] = useState(20);
  const [craftSockets, setCraftSockets] = useState(1);
  const [craftModsText, setCraftModsText] = useState(
    '+40 to maximum Energy Shield\n60% increased Spell Damage\n+30% to Lightning Resistance',
  );
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [affixFilterQuery, setAffixFilterQuery] = useState('');
  const [prefixSlots, setPrefixSlots] = useState<
    [SelectedAffixSlot, SelectedAffixSlot, SelectedAffixSlot]
  >(createEmptyAffixSlots);
  const [suffixSlots, setSuffixSlots] = useState<
    [SelectedAffixSlot, SelectedAffixSlot, SelectedAffixSlot]
  >(createEmptyAffixSlots);

  const presetSelectId = useId();
  const craftNameId = useId();
  const craftRarityId = useId();
  const craftBaseId = useId();
  const craftQualityId = useId();
  const craftSocketsId = useId();
  const affixSearchId = useId();
  const craftModsId = useId();

  const itemSetIndex = Math.min(
    Math.max(0, build.activeItemSet ?? 0),
    Math.max(0, (build.itemSets?.length ?? 1) - 1),
  );
  const activeItemSet = build.itemSets?.[itemSetIndex] ?? build.itemSets?.[0];
  const slots = activeItemSet?.slots ?? {};
  const activeWeaponSet = build.activeWeaponSet ?? 1;

  const visibleSlots = useMemo(() => {
    const weaponSlots =
      activeWeaponSet === 2
        ? ['Weapon 1 Swap', 'Weapon 2 Swap']
        : ['Weapon 1', 'Weapon 2'];
    const otherSlots = EQUIPMENT_SLOTS.filter(
      (s) =>
        s !== 'Weapon 1' &&
        s !== 'Weapon 2' &&
        s !== 'Weapon 1 Swap' &&
        s !== 'Weapon 2 Swap',
    );
    return [...weaponSlots, ...otherSlots];
  }, [activeWeaponSet]);

  const parsedPool = useMemo(() => {
    const entries: Array<{ id: number; parsed: ParsedItem }> = [];
    for (const [idStr, stored] of Object.entries(build.items ?? {})) {
      const idNum = Number(idStr);
      if (!Number.isFinite(idNum) || !stored.raw) continue;
      entries.push({
        id: idNum,
        parsed: parseItem(stored.raw, itemsPack ?? undefined),
      });
    }
    return entries.sort((a, b) => a.id - b.id);
  }, [build.items, itemsPack]);

  const parsedById = useMemo(() => {
    const map = new Map<number, ParsedItem>();
    for (const entry of parsedPool) {
      map.set(entry.id, entry.parsed);
    }
    return map;
  }, [parsedPool]);

  const filteredBasesForCraft = useMemo(() => {
    if (!itemsPack?.itemBases) return [];
    const pred = getSlotBaseFilter(targetSlot);
    return Object.values(itemsPack.itemBases)
      .filter(pred)
      .sort((a, b) => (a.req?.level ?? 0) - (b.req?.level ?? 0) || a.name.localeCompare(b.name));
  }, [itemsPack, targetSlot]);

  const charmOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const cSlot of ['Charm 1', 'Charm 2', 'Charm 3'] as const) {
      const id = slots[cSlot];
      if (id !== undefined && parsedById.has(id)) {
        map.set(cSlot, idx++);
      }
    }
    return map;
  }, [slots, parsedById]);

  const equippedBeltCharmLimit = useMemo(() => {
    const beltId = slots['Belt'];
    if (beltId === undefined) return null;
    const beltParsed = parsedById.get(beltId);
    return beltParsed ? beltParsed.charmLimit : null;
  }, [slots, parsedById]);

  const activeCraftBase = useMemo(
    () => itemsPack?.itemBases?.[craftBaseName],
    [itemsPack, craftBaseName],
  );

  const partitionedPresets = useMemo(
    () => partitionPresetsForSlot(targetSlot),
    [targetSlot],
  );

  const affixByGroup = useMemo(() => {
    const map = new Map<string, NonNullable<ItemsPack['affixes']>[number]>();
    for (const affix of itemsPack?.affixes ?? []) {
      map.set(affix.group, affix);
    }
    return map;
  }, [itemsPack?.affixes]);

  const availablePrefixes = useMemo(
    () =>
      filterAffixesForBase(
        itemsPack?.affixes ?? [],
        activeCraftBase,
        'Prefix',
        affixFilterQuery,
      ),
    [itemsPack?.affixes, activeCraftBase, affixFilterQuery],
  );

  const availableSuffixes = useMemo(
    () =>
      filterAffixesForBase(
        itemsPack?.affixes ?? [],
        activeCraftBase,
        'Suffix',
        affixFilterQuery,
      ),
    [itemsPack?.affixes, activeCraftBase, affixFilterQuery],
  );

  const anointableNotables = useMemo<PassiveNode[]>(() => {
    if (!tree) return [];
    return Object.values(tree.nodes)
      .filter(
        (n) =>
          n.type === 'Notable' &&
          !n.ascendancyName &&
          Array.isArray(n.recipe) &&
          n.recipe.length > 0 &&
          Boolean(n.name),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [tree]);

  const filteredAnointNotables = useMemo(() => {
    const q = anointQuery.trim().toLowerCase();
    if (!q) return anointableNotables;
    return anointableNotables.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.stats.some((s) => s.toLowerCase().includes(q)) ||
        (n.recipe ?? []).some((r) => r.toLowerCase().includes(q)),
    );
  }, [anointableNotables, anointQuery]);

  const selectedUnique = useMemo(
    () => (itemsPack?.uniques ?? []).find((u) => u.id === selectedUniqueId) ?? null,
    [itemsPack?.uniques, selectedUniqueId],
  );

  const filteredUniques = useMemo(() => {
    const allUniques = itemsPack?.uniques ?? [];
    const q = uniqueSearchQuery.trim().toLowerCase();
    const matches: UniqueItemDef[] = [];
    for (const u of allUniques) {
      if (!uniqueShowAllSlots) {
        const baseDef = itemsPack?.itemBases?.[u.baseName];
        if (!isItemTypeAllowedInSlot(targetSlot, u.type, baseDef)) {
          continue;
        }
      }
      if (q.length > 0) {
        const hay = `${u.name} ${u.baseName} ${u.type} ${u.raw}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      matches.push(u);
    }
    return {
      totalCount: matches.length,
      items: matches.slice(0, 80),
    };
  }, [itemsPack?.uniques, itemsPack?.itemBases, uniqueSearchQuery, uniqueShowAllSlots, targetSlot]);

  const liveDraftRaw = useMemo(() => {
    return editorMode === 'paste'
      ? rawTextDraft
      : editorMode === 'unique'
        ? selectedUnique
          ? buildUniqueRaw(selectedUnique, selectedUniqueVariant, selectedUniqueVersion)
          : ''
        : buildItemRaw({
            rarity: craftRarity,
            title: craftTitle,
            baseName: craftBaseName,
            quality: craftQuality,
            socketCount: craftSockets,
            explicits: craftModsText.split(/\r?\n/),
          });
  }, [
    editorMode,
    rawTextDraft,
    selectedUnique,
    selectedUniqueVariant,
    selectedUniqueVersion,
    craftRarity,
    craftTitle,
    craftBaseName,
    craftQuality,
    craftSockets,
    craftModsText,
  ]);

  const livePreviewItem = useMemo(() => {
    if (!liveDraftRaw.trim()) return null;
    return parseItem(liveDraftRaw, itemsPack ?? undefined, targetSlot);
  }, [liveDraftRaw, itemsPack, targetSlot]);

  const candidateSlots = useMemo(
    () =>
      livePreviewItem
        ? getCandidateSlotsForItem(livePreviewItem, activeWeaponSet)
        : [],
    [livePreviewItem, activeWeaponSet],
  );

  const effectiveCompareSlot = useMemo(() => {
    if (!livePreviewItem) return targetSlot;
    if (isItemValidForSlot(livePreviewItem, targetSlot)) {
      if (
        activeWeaponSet === 2 &&
        (targetSlot === 'Weapon 1' || targetSlot === 'Weapon 2')
      ) {
        return `${targetSlot} Swap`;
      }
      return targetSlot;
    }
    return candidateSlots[0] ?? targetSlot;
  }, [livePreviewItem, targetSlot, activeWeaponSet, candidateSlots]);

  const upgradeDiff = useMemo(() => {
    if (!editorOpen || !tree || !skills || !liveDraftRaw.trim()) {
      return null;
    }
    return evaluateItemUpgrade({
      build,
      candidateRaw: liveDraftRaw,
      slot: effectiveCompareSlot,
      tree,
      skills,
      itemsPack: itemsPack ?? undefined,
      baselineSnapshot: snapshot ?? undefined,
    });
  }, [editorOpen, tree, skills, liveDraftRaw, build, effectiveCompareSlot, itemsPack, snapshot]);

  const openCreateDialogForSlot = (slotName: string) => {
    setEditingItemId(null);
    setComparingPoolItemId(null);
    setClipboardNotice(null);
    setTargetSlot(slotName);
    setEditorMode('paste');
    setUniqueSearchQuery('');
    setUniqueShowAllSlots(false);
    setSelectedUniqueId('');
    setSelectedUniqueVariant(1);
    setSelectedUniqueVersion(1);
    const candidateBases = itemsPack?.itemBases
      ? Object.values(itemsPack.itemBases).filter(getSlotBaseFilter(slotName))
      : [];
    const defaultBase = candidateBases[0]?.name ?? 'Crystal Focus';
    const isFlaskOrCharm = slotName.startsWith('Flask') || slotName.startsWith('Charm');
    setCraftRarity(isFlaskOrCharm ? 'MAGIC' : 'RARE');
    setCraftSockets(isFlaskOrCharm ? 0 : 1);
    setCraftBaseName(defaultBase);
    setSelectedPresetId('');
    setAffixFilterQuery('');
    setPrefixSlots(createEmptyAffixSlots());
    setSuffixSlots(createEmptyAffixSlots());
    setRawTextDraft(
      buildItemRaw({
        rarity: isFlaskOrCharm ? 'MAGIC' : 'RARE',
        ...(isFlaskOrCharm ? {} : { title: 'Storm Gear' }),
        baseName: defaultBase,
        quality: 20,
        socketCount: isFlaskOrCharm ? 0 : 1,
        explicits: isFlaskOrCharm
          ? []
          : ['+40 to maximum Energy Shield', '+30% to Lightning Resistance'],
      }),
    );
    setEditorOpen(true);
  };

  const syncAffixSlotsToModsText = (
    nextPrefixes: readonly SelectedAffixSlot[],
    nextSuffixes: readonly SelectedAffixSlot[],
    prevPrefixes: readonly SelectedAffixSlot[],
    prevSuffixes: readonly SelectedAffixSlot[],
  ) => {
    const allAffixes = itemsPack?.affixes ?? [];
    const prevPicked = resolveSelectedAffixLines(allAffixes, [...prevPrefixes, ...prevSuffixes]);
    const nextPicked = resolveSelectedAffixLines(allAffixes, [...nextPrefixes, ...nextSuffixes]);

    setSelectedPresetId('');
    if (prevPicked.length === 0) {
      setCraftModsText(nextPicked.join('\n'));
      return;
    }

    const prevSet = new Set(prevPicked);
    const manualLines = craftModsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !prevSet.has(l));
    setCraftModsText([...nextPicked, ...manualLines].join('\n'));
  };

  const handleApplyPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = CRAFT_ARCHETYPE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setCraftRarity('RARE');
    setCraftTitle(preset.itemTitle);
    setCraftBaseName(preset.baseName);
    setCraftQuality(20);
    setCraftSockets(preset.sockets);
    setPrefixSlots(createEmptyAffixSlots());
    setSuffixSlots(createEmptyAffixSlots());
    setCraftModsText(preset.mods.join('\n'));
  };

  const handleCraftBaseChange = (nextBaseName: string) => {
    setCraftBaseName(nextBaseName);
    const nextBase = itemsPack?.itemBases?.[nextBaseName];
    if (!nextBase) return;
    const baseTags = nextBase.tags ?? {};
    const filterSlot = (slot: SelectedAffixSlot): SelectedAffixSlot => {
      if (!slot.group) return slot;
      const affix = affixByGroup.get(slot.group);
      if (affix && affix.tags.some((t) => Boolean(baseTags[t]))) {
        return slot;
      }
      return { group: '', tierIndex: 0, rollPercent: 50 };
    };
    const nextPrefixes = prefixSlots.map(filterSlot) as [
      SelectedAffixSlot,
      SelectedAffixSlot,
      SelectedAffixSlot,
    ];
    const nextSuffixes = suffixSlots.map(filterSlot) as [
      SelectedAffixSlot,
      SelectedAffixSlot,
      SelectedAffixSlot,
    ];
    const hadAnyPicked = [...prefixSlots, ...suffixSlots].some((s) => Boolean(s.group));
    setPrefixSlots(nextPrefixes);
    setSuffixSlots(nextSuffixes);
    if (hadAnyPicked) {
      syncAffixSlotsToModsText(nextPrefixes, nextSuffixes, prefixSlots, suffixSlots);
    }
  };

  const handleUpdateAffixSlot = (
    kind: 'Prefix' | 'Suffix',
    slotIdx: number,
    patch: Partial<SelectedAffixSlot>,
  ) => {
    if (kind === 'Prefix') {
      const nextPrefixes = prefixSlots.map((slot, idx) =>
        idx === slotIdx ? { ...slot, ...patch } : slot,
      ) as [SelectedAffixSlot, SelectedAffixSlot, SelectedAffixSlot];
      setPrefixSlots(nextPrefixes);
      syncAffixSlotsToModsText(nextPrefixes, suffixSlots, prefixSlots, suffixSlots);
    } else {
      const nextSuffixes = suffixSlots.map((slot, idx) =>
        idx === slotIdx ? { ...slot, ...patch } : slot,
      ) as [SelectedAffixSlot, SelectedAffixSlot, SelectedAffixSlot];
      setSuffixSlots(nextSuffixes);
      syncAffixSlotsToModsText(prefixSlots, nextSuffixes, prefixSlots, suffixSlots);
    }
  };

  const handleClearAffixSlots = () => {
    const emptyPrefixes = createEmptyAffixSlots();
    const emptySuffixes = createEmptyAffixSlots();
    const hadAnyPicked = [...prefixSlots, ...suffixSlots].some((s) => Boolean(s.group));
    setPrefixSlots(emptyPrefixes);
    setSuffixSlots(emptySuffixes);
    if (hadAnyPicked) {
      syncAffixSlotsToModsText(emptyPrefixes, emptySuffixes, prefixSlots, suffixSlots);
    }
  };

  const openEditDialogForItem = (itemId: number, slotName: string) => {
    const existing = build.items[String(itemId)];
    if (!existing) return;
    setEditingItemId(itemId);
    setComparingPoolItemId(null);
    setClipboardNotice(null);
    setTargetSlot(slotName);
    setEditorMode('paste');
    setRawTextDraft(existing.raw);
    setEditorOpen(true);
  };

  const openCompareDialogForPoolItem = (itemId: number, raw: string, fallbackSlot: string) => {
    const parsed = parseItem(raw, itemsPack ?? undefined, fallbackSlot);
    const detectedSlot = getCandidateSlotsForItem(parsed, activeWeaponSet)[0] ?? fallbackSlot;
    setEditingItemId(null);
    setComparingPoolItemId(itemId);
    setClipboardNotice(null);
    setTargetSlot(detectedSlot);
    setEditorMode('paste');
    setRawTextDraft(raw);
    setEditorOpen(true);
  };

  const readClipboardItemText = async (): Promise<string | null> => {
    try {
      if (platform?.clipboard?.readText) {
        const text = await platform.clipboard.readText();
        if (text.trim().length > 0) return text;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        if (text.trim().length > 0) return text;
      }
    } catch {
      return null;
    }
    return null;
  };

  const handleEvaluateClipboard = async () => {
    const clipText = await readClipboardItemText();
    setEditingItemId(null);
    setComparingPoolItemId(null);
    setEditorMode('paste');
    if (clipText) {
      const parsed = parseItem(clipText, itemsPack ?? undefined);
      const detectedSlot =
        getCandidateSlotsForItem(parsed, activeWeaponSet)[0] ??
        (activeWeaponSet === 2 ? 'Weapon 1 Swap' : 'Weapon 1');
      setTargetSlot(detectedSlot);
      setRawTextDraft(clipText);
      setClipboardNotice(null);
    } else {
      setClipboardNotice('Clipboard empty or blocked — paste copied PoE 2 item text below.');
    }
    setEditorOpen(true);
  };

  const handleSaveEditor = () => {
    const finalRaw = liveDraftRaw.trim();
    if (!finalRaw) return;

    if (editingItemId !== null) {
      updateItem(editingItemId, finalRaw);
    } else if (
      comparingPoolItemId !== null &&
      build.items[String(comparingPoolItemId)]?.raw.trim() === finalRaw
    ) {
      const parsed = parseItem(finalRaw, itemsPack ?? undefined);
      const resolvedSlot = isItemValidForSlot(parsed, effectiveCompareSlot)
        ? effectiveCompareSlot
        : getCandidateSlotsForItem(parsed, activeWeaponSet)[0] ?? getPrimarySlot(parsed);
      equipItem(resolvedSlot, comparingPoolItemId);
    } else {
      const newId = addItem(finalRaw);
      const parsed = parseItem(finalRaw, itemsPack ?? undefined);
      const resolvedSlot = isItemValidForSlot(parsed, effectiveCompareSlot)
        ? effectiveCompareSlot
        : getCandidateSlotsForItem(parsed, activeWeaponSet)[0] ?? getPrimarySlot(parsed);
      equipItem(resolvedSlot, newId);
    }
    setComparingPoolItemId(null);
    setEditorOpen(false);
  };

  const handleSelectUniquePreset = (u: UniqueItemDef) => {
    setSelectedUniqueId(u.id);
    setSelectedUniqueVariant(u.variants?.length ?? 1);
    setSelectedUniqueVersion(u.versions?.length ?? 1);
  };

  const handleChangeSocketedRune = (
    itemId: number,
    parsed: ParsedItem,
    socketIdx: number,
    runeName: string,
  ) => {
    const nextRunes = Array.from(
      { length: Math.max(parsed.socketCount, parsed.runes.length, socketIdx + 1) },
      (_, idx) => (idx === socketIdx ? runeName : parsed.runes[idx] || 'None'),
    );
    const updatedRaw = updateItemRunesInRaw(parsed.raw, nextRunes);
    updateItem(itemId, updatedRaw);
  };

  const handleChangeAmuletAnoint = (
    itemId: number,
    parsed: ParsedItem,
    notableName: string | null,
  ) => {
    const updatedRaw = setAmuletAnoint(parsed.raw, notableName);
    updateItem(itemId, updatedRaw);
    setAnointPickerOpen(false);
  };

  return (
    <div className="flex flex-col gap-3 p-3 text-xs text-zinc-200">
      {/* Weapon Set Toggle */}
      <div className="rounded border border-zinc-800 bg-zinc-900/70 p-2">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            Active Weapon Set
          </span>
          <span className="text-[10px] text-zinc-400">Swaps gear & tree nodes</span>
        </div>
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={() => setActiveWeaponSet(1)}
            className={`inline-flex min-h-7 items-center justify-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold transition ${
              activeWeaponSet === 1
                ? 'border-red-500/60 bg-red-500/15 text-red-200'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Swords className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Weapon Set I</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveWeaponSet(2)}
            className={`inline-flex min-h-7 items-center justify-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold transition ${
              activeWeaponSet === 2
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Swords className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Weapon Set II</span>
          </button>
        </div>
      </div>

      {/* Equipped Slots */}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-1.5">
          <h2 className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            Equipped Slots
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleEvaluateClipboard()}
              title="Read copied PoE 2 item from clipboard and evaluate DPS / EHP upgrade diff"
              className="inline-flex min-h-6 items-center gap-1 rounded border border-sky-500/50 bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
            >
              <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
              <span>Evaluate Clipboard</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateDialogForSlot(activeWeaponSet === 2 ? 'Weapon 1 Swap' : 'Weapon 1')}
              className="inline-flex min-h-6 items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>Paste / Craft</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {visibleSlots.map((slotName) => {
            const itemId = slots[slotName];
            const parsed = itemId !== undefined ? parsedById.get(itemId) : undefined;
            const summaryBadges = parsed ? summarizeItemStats(parsed) : [];
            const charmOrderIdx = charmOrderMap.get(slotName);
            const isCharmLockedByBelt =
              charmOrderIdx !== undefined &&
              equippedBeltCharmLimit !== null &&
              charmOrderIdx >= equippedBeltCharmLimit;

            return (
              <div
                key={slotName}
                className="rounded border border-zinc-800/90 bg-zinc-900/60 p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
                    {slotName}
                  </span>
                  {parsed && itemId !== undefined ? (
                    <div className="flex items-center gap-1">
                      {SLOT_ACTIVE_CONFIG_KEYS[slotName] && (
                        <label
                          className="inline-flex cursor-pointer items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/30 px-1.5 py-0.5 text-[10px] text-emerald-200"
                          title={`Toggle ${slotName} active buff & stats`}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(
                              build.config?.[SLOT_ACTIVE_CONFIG_KEYS[slotName]!],
                            )}
                            onChange={(e) =>
                              setConfigValue(
                                SLOT_ACTIVE_CONFIG_KEYS[slotName]!,
                                e.target.checked,
                              )
                            }
                            className="h-3 w-3 rounded border-zinc-600 bg-zinc-900"
                          />
                          <span>Active</span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditDialogForItem(itemId, slotName)}
                        aria-label={`Edit ${parsed.name}`}
                        className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                      >
                        <Edit3 className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => equipItem(slotName, null)}
                        aria-label={`Unequip ${slotName}`}
                        className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-red-500/40 hover:text-red-300"
                      >
                        Unequip
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openCreateDialogForSlot(slotName)}
                      className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:border-amber-500/50 hover:text-amber-200"
                    >
                      <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Equip</span>
                    </button>
                  )}
                </div>

                {parsed && itemId !== undefined ? (
                  <div className="mt-1 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`truncate font-semibold ${
                          RARITY_STYLES[parsed.rarity].split(' ')[1] ?? 'text-zinc-200'
                        }`}
                      >
                        {parsed.name}
                      </span>
                      {summaryBadges.length > 0 && (
                        <div className="flex shrink-0 flex-wrap gap-1">
                          {summaryBadges.map((b) => (
                            <span
                              key={b}
                              className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200"
                            >
                              {b}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {parsed.socketCount > 0 && (
                      <div className="space-y-1 pt-1">
                        {Array.from({ length: parsed.socketCount }, (_, idx) => (
                          <RuneSocketPicker
                            key={idx}
                            slotName={slotName}
                            socketIndex={idx}
                            item={parsed}
                            itemsPack={itemsPack}
                            onSelectRune={(nextRune) =>
                              handleChangeSocketedRune(itemId, parsed, idx, nextRune)
                            }
                          />
                        ))}
                      </div>
                    )}

                    {slotName === 'Amulet' && tree && anointableNotables.length > 0 && (
                      (() => {
                        const currentAnoint =
                          parsed.allocatedPassives[0] ?? getItemAnointName(parsed.raw);
                        const resolvedAnoint = currentAnoint
                          ? resolveNotableByName(tree, currentAnoint)
                          : undefined;
                        return (
                          <div className="mt-1 space-y-1 rounded border border-teal-500/25 bg-teal-950/20 px-2 py-1.5">
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-teal-300/90">
                                    Anoint
                                  </span>
                                  <span
                                    className={`truncate text-[11px] font-medium ${
                                      currentAnoint ? 'text-teal-200' : 'text-zinc-500'
                                    }`}
                                  >
                                    {resolvedAnoint?.name ?? currentAnoint ?? 'None'}
                                  </span>
                                </div>
                                {resolvedAnoint?.recipe && resolvedAnoint.recipe.length > 0 && (
                                  <div className="mt-0.5 flex flex-wrap gap-1">
                                    {resolvedAnoint.recipe.map((emotion, idx) => (
                                      <span
                                        key={`${emotion}-${idx}`}
                                        className="rounded border border-teal-500/30 bg-zinc-950/70 px-1 py-0 text-[9px] text-teal-300/90"
                                      >
                                        {emotion}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setAnointPickerOpen((open) => !open)}
                                  className="rounded border border-teal-500/40 bg-zinc-950 px-1.5 py-0.5 text-[10px] font-medium text-teal-200 hover:border-teal-400 hover:bg-teal-950/60"
                                >
                                  {anointPickerOpen
                                    ? 'Close'
                                    : currentAnoint
                                      ? 'Change'
                                      : 'Anoint'}
                                </button>
                                {currentAnoint && (
                                  <button
                                    type="button"
                                    onClick={() => handleChangeAmuletAnoint(itemId, parsed, null)}
                                    title="Clear Amulet Anoint"
                                    className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
                                  >
                                    Clear
                                  </button>
                                )}
                              </div>
                            </div>

                            {anointPickerOpen && (
                              <div className="space-y-1.5 border-t border-teal-500/20 pt-1.5">
                                <div className="relative">
                                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
                                  <input
                                    type="text"
                                    value={anointQuery}
                                    onChange={(e) => setAnointQuery(e.target.value)}
                                    placeholder="Search notable, stat, or Distilled Emotion..."
                                    aria-label="Search Amulet Anoint Notable"
                                    className="w-full rounded border border-zinc-800 bg-zinc-950 py-1 pl-6 pr-2 text-[11px] text-zinc-200 placeholder-zinc-500 focus:border-teal-500 focus:outline-none"
                                  />
                                </div>
                                <div className="max-h-48 overflow-y-auto space-y-1 pr-0.5">
                                  {filteredAnointNotables.length === 0 ? (
                                    <div className="py-2 text-center text-[10px] text-zinc-500">
                                      No matching notables found.
                                    </div>
                                  ) : (
                                    filteredAnointNotables.slice(0, 60).map((node) => {
                                      const isSelected =
                                        currentAnoint?.toLowerCase() === node.name.toLowerCase();
                                      return (
                                        <button
                                          key={node.id}
                                          type="button"
                                          onClick={() =>
                                            handleChangeAmuletAnoint(itemId, parsed, node.name)
                                          }
                                          className={`flex w-full flex-col gap-0.5 rounded border px-2 py-1 text-left transition ${
                                            isSelected
                                              ? 'border-teal-500/60 bg-teal-950/50 text-teal-100'
                                              : 'border-zinc-800/80 bg-zinc-950/70 text-zinc-200 hover:border-teal-500/40 hover:bg-zinc-900'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-1.5">
                                            <span className="truncate text-[11px] font-semibold text-amber-200">
                                              {node.name}
                                            </span>
                                            <span className="shrink-0 text-[9px] text-teal-300/90">
                                              {(node.recipe ?? []).join(' · ')}
                                            </span>
                                          </div>
                                          {node.stats.length > 0 && (
                                            <div className="truncate text-[10px] text-sky-200/80">
                                              {node.stats.join('; ')}
                                            </div>
                                          )}
                                        </button>
                                      );
                                    })
                                  )}
                                  {filteredAnointNotables.length > 60 && (
                                    <div className="pt-0.5 text-center text-[9px] text-zinc-500">
                                      Showing first 60 of {filteredAnointNotables.length} notables — type to narrow
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()
                    )}

                    {parsed.unsupportedLines.length > 0 && (
                      <div
                        title={parsed.unsupportedLines.join('\n')}
                        className="mt-1 inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                        <span>{parsed.unsupportedLines.length} unparsed mod(s)</span>
                      </div>
                    )}
                    {isCharmLockedByBelt && (
                      <div
                        title={`Equipped Belt allows ${equippedBeltCharmLimit} Charm Slot(s); excess active Charms are ignored in calculation`}
                        className="mt-1 inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                        <span>
                          Locked (Belt: {equippedBeltCharmLimit} slot
                          {equippedBeltCharmLimit === 1 ? '' : 's'})
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-[10px] text-zinc-500">Empty slot</p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Build Item Pool */}
      {parsedPool.length > 0 && (
        <div className="border-t border-zinc-800 pt-2">
          <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Item Pool ({parsedPool.length})</span>
          </h3>
          <div className="space-y-1">
            {parsedPool.map(({ id, parsed }) => {
              const targetEquipSlot =
                activeWeaponSet === 2 && getPrimarySlot(parsed).startsWith('Weapon')
                  ? `${getPrimarySlot(parsed)} Swap`
                  : getPrimarySlot(parsed);
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded border border-zinc-800/70 bg-zinc-900/40 px-2 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-[11px] font-medium ${
                        RARITY_STYLES[parsed.rarity].split(' ')[1] ?? 'text-zinc-200'
                      }`}
                    >
                      {parsed.name}
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">
                      #{id} • {parsed.type} • {parsed.modList.length} mods
                    </p>
                    {parsed.unsupportedLines.length > 0 && (
                      <div
                        title={parsed.unsupportedLines.join('\n')}
                        className="mt-0.5 inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/35 px-1 py-0 text-[9px] text-amber-300"
                      >
                        <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-amber-400" aria-hidden="true" />
                        <span>{parsed.unsupportedLines.length} unparsed</span>
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {parsed.type !== 'Jewel' && (
                      <button
                        type="button"
                        onClick={() =>
                          openCompareDialogForPoolItem(id, parsed.raw, targetEquipSlot)
                        }
                        title="Preview +DPS / +EHP upgrade impact before equipping"
                        className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-950/40 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/50"
                      >
                        <Scale className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>Compare</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => equipItem(targetEquipSlot, id)}
                      className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700"
                    >
                      Equip
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteItem(id)}
                      aria-label={`Delete ${parsed.name}`}
                      className="rounded border border-zinc-800 bg-zinc-950 p-1 text-zinc-400 hover:border-red-500/40 hover:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Paste / Quick-Craft Item Modal */}
      <Dialog.Root open={editorOpen} onOpenChange={setEditorOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/75 backdrop-blur-xs" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[95vw] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-zinc-100 shadow-2xl focus:outline-none">
            <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-4 py-3">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <Dialog.Title className="text-sm font-semibold">
                  {editingItemId !== null ? `Edit Item #${editingItemId}` : `Create Item for ${targetSlot}`}
                </Dialog.Title>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close item editor"
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>

            <Dialog.Description className="sr-only">
              Paste raw Path of Exile 2 or PoB 2 item text, or craft a custom item from base types.
            </Dialog.Description>

            {editingItemId === null && (
              <div className="grid grid-cols-3 gap-1 border-b border-zinc-800 bg-zinc-950/60 p-2">
                <button
                  type="button"
                  onClick={() => setEditorMode('paste')}
                  className={`rounded border py-1.5 font-semibold ${
                    editorMode === 'paste'
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Paste Text
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('craft')}
                  className={`rounded border py-1.5 font-semibold ${
                    editorMode === 'craft'
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Quick Craft
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('unique')}
                  className={`rounded border py-1.5 font-semibold ${
                    editorMode === 'unique'
                      ? 'border-orange-500/60 bg-orange-500/20 text-orange-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Unique Presets ({itemsPack?.uniques?.length ?? 0})
                </button>
              </div>
            )}

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {editorMode === 'paste' ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-zinc-300">
                      Raw Item Text
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        const clipText = await readClipboardItemText();
                        if (clipText) {
                          setComparingPoolItemId(null);
                          setRawTextDraft(clipText);
                          setClipboardNotice(null);
                          const parsed = parseItem(clipText, itemsPack ?? undefined);
                          const detected = getCandidateSlotsForItem(parsed, activeWeaponSet)[0];
                          if (detected) setTargetSlot(detected);
                        } else {
                          setClipboardNotice('Clipboard empty or blocked — paste manually with Ctrl+V.');
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-950/40 px-2 py-0.5 text-[10px] font-medium text-sky-200 hover:bg-sky-900/50"
                    >
                      <ClipboardPaste className="h-3 w-3" aria-hidden="true" />
                      <span>Paste from Clipboard</span>
                    </button>
                  </div>
                  {clipboardNotice && (
                    <p className="rounded border border-amber-500/35 bg-amber-950/30 px-2 py-1 text-[10px] text-amber-200">
                      {clipboardNotice}
                    </p>
                  )}
                  <textarea
                    rows={8}
                    value={rawTextDraft}
                    onChange={(e) => {
                      setRawTextDraft(e.target.value);
                      if (clipboardNotice) setClipboardNotice(null);
                    }}
                    placeholder="Paste copied item text from Path of Exile 2 or Path of Building 2..."
                    className="w-full rounded border border-zinc-700 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              ) : editorMode === 'unique' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                        aria-hidden="true"
                      />
                      <label htmlFor={uniqueSearchId} className="sr-only">
                        Search unique items
                      </label>
                      <input
                        id={uniqueSearchId}
                        type="search"
                        value={uniqueSearchQuery}
                        onChange={(e) => setUniqueSearchQuery(e.target.value)}
                        placeholder={`Search ${uniqueShowAllSlots ? 'all' : targetSlot} uniques by name, base, or mod...`}
                        className="w-full rounded border border-zinc-700 bg-zinc-950 py-1.5 pr-2.5 pl-8 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        checked={uniqueShowAllSlots}
                        onChange={(e) => setUniqueShowAllSlots(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900 text-orange-500"
                      />
                      <span>All Slots</span>
                    </label>
                    <span className="font-mono text-[10px] text-zinc-400">
                      {filteredUniques.totalCount} found
                    </span>
                  </div>

                  <div className="max-h-52 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950/70 p-1.5">
                    {filteredUniques.items.length === 0 ? (
                      <div className="py-6 text-center text-[11px] text-zinc-500">
                        No unique items match your filter.
                      </div>
                    ) : (
                      filteredUniques.items.map((u) => {
                        const isSelected = u.id === selectedUniqueId;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => handleSelectUniquePreset(u)}
                            className={`flex w-full items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-left transition ${
                              isSelected
                                ? 'border-orange-500/60 bg-orange-950/35'
                                : 'border-transparent bg-zinc-900/60 hover:border-zinc-700 hover:bg-zinc-900'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-orange-300">
                                {u.name}
                              </div>
                              <div className="truncate text-[10px] text-zinc-400">
                                {u.baseName} • {u.type}
                                {u.league ? ` • ${u.league}` : ''}
                              </div>
                            </div>
                            {(u.variants?.length ?? 0) > 1 && (
                              <span className="shrink-0 rounded border border-orange-500/30 bg-orange-950/40 px-1.5 py-0.5 font-mono text-[9px] text-orange-200">
                                {u.variants!.length} variants
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {selectedUnique &&
                    ((selectedUnique.variants?.length ?? 0) > 1 ||
                      (selectedUnique.versions?.length ?? 0) > 1) && (
                      <div className="grid grid-cols-1 gap-2 rounded border border-orange-500/30 bg-orange-950/15 p-2.5 sm:grid-cols-2">
                        {(selectedUnique.variants?.length ?? 0) > 1 && (
                          <div>
                            <label
                              htmlFor={uniqueVariantId}
                              className="mb-1 block text-[10px] font-semibold tracking-wider text-orange-200 uppercase"
                            >
                              Variant
                            </label>
                            <select
                              id={uniqueVariantId}
                              value={selectedUniqueVariant}
                              onChange={(e) =>
                                setSelectedUniqueVariant(Number(e.target.value) || 1)
                              }
                              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100"
                            >
                              {selectedUnique.variants!.map((vLabel, idx) => (
                                <option key={`${vLabel}-${idx}`} value={idx + 1}>
                                  {idx + 1}: {vLabel}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {(selectedUnique.versions?.length ?? 0) > 1 && (
                          <div>
                            <label
                              htmlFor={uniqueVersionId}
                              className="mb-1 block text-[10px] font-semibold tracking-wider text-orange-200 uppercase"
                            >
                              Version
                            </label>
                            <select
                              id={uniqueVersionId}
                              value={selectedUniqueVersion}
                              onChange={(e) =>
                                setSelectedUniqueVersion(Number(e.target.value) || 1)
                              }
                              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100"
                            >
                              {selectedUnique.versions!.map((verLabel, idx) => (
                                <option key={`${verLabel}-${idx}`} value={idx + 1}>
                                  {idx + 1}: {verLabel}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Archetype Gear Presets */}
                  <div className="rounded border border-amber-500/30 bg-amber-950/20 p-2.5">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor={presetSelectId}
                        className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200"
                      >
                        <Wand2 className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                        <span>Archetype Gear Preset</span>
                      </label>
                      <span className="text-[10px] text-zinc-400">1-click template</span>
                    </div>
                    <select
                      id={presetSelectId}
                      value={selectedPresetId}
                      onChange={(e) => handleApplyPreset(e.target.value)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                    >
                      <option value="">Choose an archetype preset...</option>
                      {partitionedPresets.recommended.length > 0 && (
                        <optgroup label={`Recommended for ${targetSlot}`}>
                          {partitionedPresets.recommended.map((preset) => (
                            <option key={preset.id} value={preset.id}>
                              {preset.label} ({preset.baseName})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {partitionedPresets.others.length > 0 && (
                        <optgroup label="Other Slot Templates">
                          {partitionedPresets.others.map((preset) => (
                            <option key={preset.id} value={preset.id}>
                              {preset.label} ({preset.baseName})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor={craftNameId} className="mb-1 block text-[11px] text-zinc-400">
                        Item Name
                      </label>
                      <input
                        id={craftNameId}
                        type="text"
                        value={craftTitle}
                        onChange={(e) => setCraftTitle(e.target.value)}
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                      />
                    </div>
                    <div>
                      <label htmlFor={craftRarityId} className="mb-1 block text-[11px] text-zinc-400">
                        Rarity
                      </label>
                      <select
                        id={craftRarityId}
                        value={craftRarity}
                        onChange={(e) =>
                          setCraftRarity(e.target.value as 'RARE' | 'MAGIC' | 'NORMAL')
                        }
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                      >
                        <option value="RARE">Rare</option>
                        <option value="MAGIC">Magic</option>
                        <option value="NORMAL">Normal</option>
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label htmlFor={craftBaseId} className="mb-1 block text-[11px] text-zinc-400">
                        Base Type
                      </label>
                      <select
                        id={craftBaseId}
                        value={craftBaseName}
                        onChange={(e) => handleCraftBaseChange(e.target.value)}
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                      >
                        {filteredBasesForCraft.map((b) => (
                          <option key={b.name} value={b.name}>
                            {b.name} ({b.type}
                            {b.req?.level ? `, Lv ${b.req.level}` : ''})
                          </option>
                        ))}
                        {filteredBasesForCraft.length === 0 && (
                          <option value={craftBaseName}>{craftBaseName}</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={craftQualityId} className="mb-1 block text-[11px] text-zinc-400">
                        Quality (%)
                      </label>
                      <input
                        id={craftQualityId}
                        type="number"
                        min={0}
                        max={30}
                        value={craftQuality}
                        onChange={(e) => setCraftQuality(Number(e.target.value) || 0)}
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                      />
                    </div>
                    <div>
                      <label htmlFor={craftSocketsId} className="mb-1 block text-[11px] text-zinc-400">
                        Rune Sockets
                      </label>
                      <input
                        id={craftSocketsId}
                        type="number"
                        min={0}
                        max={4}
                        value={craftSockets}
                        onChange={(e) => setCraftSockets(Number(e.target.value) || 0)}
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                      />
                    </div>
                  </div>

                  {/* Structured Prefix / Suffix Affix Tier Picker */}
                  {(itemsPack?.affixes?.length ?? 0) > 0 && (
                    <div className="space-y-2 rounded border border-zinc-800 bg-zinc-950/70 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-zinc-200">
                          Prefix / Suffix Affix Picker
                        </span>
                        <div className="flex items-center gap-1.5">
                          <label htmlFor={affixSearchId} className="sr-only">
                            Filter craftable affixes
                          </label>
                          <input
                            id={affixSearchId}
                            type="search"
                            value={affixFilterQuery}
                            onChange={(e) => setAffixFilterQuery(e.target.value)}
                            placeholder="Filter affixes (Life, Speed, Spell...)"
                            className="w-48 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100 placeholder:text-zinc-500"
                          />
                          <button
                            type="button"
                            onClick={handleClearAffixSlots}
                            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300 hover:bg-zinc-800"
                          >
                            Clear Slots
                          </button>
                        </div>
                      </div>

                      {(['Prefix', 'Suffix'] as const).map((kind) => {
                        const slotList = kind === 'Prefix' ? prefixSlots : suffixSlots;
                        const filteredOptions =
                          kind === 'Prefix' ? availablePrefixes : availableSuffixes;

                        return (
                          <div key={kind} className="space-y-1">
                            <p className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                              {kind}es ({filteredOptions.length})
                            </p>
                            {slotList.map((slot, idx) => {
                              const pickedDef = slot.group
                                ? affixByGroup.get(slot.group)
                                : undefined;
                              const optionsForSelect =
                                pickedDef && !filteredOptions.some((a) => a.group === pickedDef.group)
                                  ? [pickedDef, ...filteredOptions]
                                  : filteredOptions;
                              const activeTier =
                                pickedDef?.tiers[slot.tierIndex] ?? pickedDef?.tiers[0];
                              const hasRange = activeTier
                                ? activeTier.statLines.some((l) => affixLineHasRange(l))
                                : false;

                              return (
                                <div
                                  key={`${kind}-${idx}`}
                                  className="grid grid-cols-12 items-center gap-1.5"
                                >
                                  <select
                                    aria-label={`${kind} ${idx + 1} Affix`}
                                    value={slot.group}
                                    onChange={(e) =>
                                      handleUpdateAffixSlot(kind, idx, {
                                        group: e.target.value,
                                        tierIndex: 0,
                                      })
                                    }
                                    className="col-span-6 min-w-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-100"
                                  >
                                    <option value="">
                                      -- {kind} {idx + 1} --
                                    </option>
                                    {optionsForSelect.map((affix) => (
                                      <option key={affix.group} value={affix.group}>
                                        {affix.affixName}: {affix.tiers[0]?.statLines[0] ?? affix.group}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    aria-label={`${kind} ${idx + 1} Tier`}
                                    disabled={!pickedDef}
                                    value={slot.tierIndex}
                                    onChange={(e) =>
                                      handleUpdateAffixSlot(kind, idx, {
                                        tierIndex: Number(e.target.value) || 0,
                                      })
                                    }
                                    className="col-span-3 min-w-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-200 disabled:opacity-40"
                                  >
                                    {pickedDef ? (
                                      pickedDef.tiers.map((t, tIdx) => (
                                        <option key={t.id} value={tIdx}>
                                          T{t.tier} (Lv {t.level})
                                        </option>
                                      ))
                                    ) : (
                                      <option value={0}>Tier</option>
                                    )}
                                  </select>

                                  <div className="col-span-3 flex items-center gap-1">
                                    <input
                                      type="range"
                                      aria-label={`${kind} ${idx + 1} Roll Percent`}
                                      min={0}
                                      max={100}
                                      disabled={!pickedDef || !hasRange}
                                      value={slot.rollPercent}
                                      onChange={(e) =>
                                        handleUpdateAffixSlot(kind, idx, {
                                          rollPercent: Number(e.target.value),
                                        })
                                      }
                                      className="h-1.5 w-full accent-amber-400 disabled:opacity-40"
                                    />
                                    <span className="w-8 shrink-0 text-right font-mono text-[10px] text-zinc-400">
                                      {pickedDef && hasRange ? `${slot.rollPercent}%` : '--'}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div>
                    <label htmlFor={craftModsId} className="mb-1 block text-[11px] text-zinc-400">
                      Modifier Lines (one per line)
                    </label>
                    <textarea
                      id={craftModsId}
                      rows={5}
                      value={craftModsText}
                      onChange={(e) => setCraftModsText(e.target.value)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-100"
                    />
                  </div>
                </div>
              )}

              {/* Live Parse Preview */}
              {livePreviewItem && (
                <div className="rounded border border-zinc-800 bg-zinc-950/80 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-200">
                      Parsed Preview: {livePreviewItem.name} ({livePreviewItem.type})
                    </span>
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {livePreviewItem.modList.length} active mods
                    </span>
                  </div>
                  {summarizeItemStats(livePreviewItem).length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {summarizeItemStats(livePreviewItem).map((b) => (
                        <span
                          key={b}
                          className="rounded border border-sky-500/30 bg-sky-950/30 px-1.5 py-0.5 font-mono text-[10px] text-sky-200"
                        >
                          {b}
                        </span>
                      ))}
                    </div>
                  )}
                  {livePreviewItem.unsupportedLines.length > 0 && (
                    <div className="mt-2 rounded border border-amber-500/40 bg-amber-950/30 p-2 text-[10px] text-amber-200">
                      <div className="flex items-center gap-1 font-semibold">
                        <AlertTriangle className="h-3 w-3 text-amber-400" aria-hidden="true" />
                        <span>Unrecognized lines ({livePreviewItem.unsupportedLines.length}):</span>
                      </div>
                      <ul className="mt-1 list-inside list-disc space-y-0.5 font-mono">
                        {livePreviewItem.unsupportedLines.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Live Upgrade Diff Preview */}
              {upgradeDiff && (
                <div className="rounded border border-sky-500/35 bg-slate-950/90 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Scale className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                      <span className="font-semibold text-sky-200">Upgrade Impact</span>
                      <span className="text-[11px] text-zinc-400">
                        vs. {upgradeDiff.replacedItemName ?? `Empty ${upgradeDiff.slot}`}
                      </span>
                    </div>
                    {candidateSlots.length > 1 ? (
                      <select
                        aria-label="Compare Slot"
                        value={upgradeDiff.slot}
                        onChange={(e) => setTargetSlot(e.target.value)}
                        className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200"
                      >
                        {candidateSlots.map((slotOpt) => (
                          <option key={slotOpt} value={slotOpt}>
                            Slot: {slotOpt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                        {upgradeDiff.slot}
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span
                      className={`rounded border px-2 py-1 font-mono text-[11px] font-semibold ${deltaToneClass(upgradeDiff.dpsDelta)}`}
                    >
                      DPS {formatSignedDelta(upgradeDiff.dpsDelta)} (
                      {formatSignedDelta(upgradeDiff.dpsPercent, '%', 1)})
                    </span>
                    {Math.abs(upgradeDiff.fullDpsDelta - upgradeDiff.dpsDelta) >= 0.1 && (
                      <span
                        className={`rounded border px-2 py-1 font-mono text-[11px] font-semibold ${deltaToneClass(upgradeDiff.fullDpsDelta)}`}
                      >
                        Full {formatSignedDelta(upgradeDiff.fullDpsDelta)} (
                        {formatSignedDelta(upgradeDiff.fullDpsPercent, '%', 1)})
                      </span>
                    )}
                    <span
                      className={`rounded border px-2 py-1 font-mono text-[11px] font-semibold ${deltaToneClass(upgradeDiff.ehpDelta)}`}
                    >
                      EHP {formatSignedDelta(upgradeDiff.ehpDelta, '', 0)} (
                      {formatSignedDelta(upgradeDiff.ehpPercent, '%', 1)})
                    </span>
                  </div>

                  {(() => {
                    const secondaryDeltas: Array<[string, number, string]> = [
                      ['Life', upgradeDiff.lifeDelta, ''],
                      ['ES', upgradeDiff.esDelta, ''],
                      ['Mana', upgradeDiff.manaDelta, ''],
                      ['Spirit', upgradeDiff.spiritDelta, ''],
                      ['AR', upgradeDiff.armourDelta, ''],
                      ['EV', upgradeDiff.evasionDelta, ''],
                      ['Block', upgradeDiff.blockDelta, '%'],
                      ['Deflect', upgradeDiff.deflectDelta, '%'],
                      ['Fire', upgradeDiff.fireResDelta, '%'],
                      ['Cold', upgradeDiff.coldResDelta, '%'],
                      ['Light', upgradeDiff.lightningResDelta, '%'],
                      ['Chaos', upgradeDiff.chaosResDelta, '%'],
                      ['Move', upgradeDiff.moveSpeedDelta, '%'],
                    ];
                    const nonZero = secondaryDeltas.filter(([, val]) => Math.abs(val) >= 0.1);
                    if (nonZero.length === 0) return null;
                    return (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {nonZero.map(([label, val, unit]) => (
                          <span
                            key={label}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${deltaToneClass(val)}`}
                          >
                            {label} {formatSignedDelta(val, unit, 1)}
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950 px-4 py-3">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={editorMode === 'unique' && !selectedUnique}
                onClick={handleSaveEditor}
                className="inline-flex items-center gap-1.5 rounded border border-amber-500/60 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {editingItemId !== null
                    ? 'Save Changes'
                    : comparingPoolItemId !== null &&
                        build.items[String(comparingPoolItemId)]?.raw.trim() ===
                          liveDraftRaw.trim()
                      ? `Equip to ${effectiveCompareSlot}`
                      : 'Create & Equip'}
                </span>
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
