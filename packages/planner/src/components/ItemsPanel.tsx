import React, { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  buildItemRaw,
  EQUIPMENT_SLOTS,
  filterRunesForItem,
  getPrimarySlot,
  isItemValidForSlot,
  parseItem,
  updateItemRunesInRaw,
  type ItemBaseDef,
  type ItemsPack,
  type ParsedItem,
} from '@poe2/core';
import {
  AlertTriangle,
  Check,
  Edit3,
  Package,
  Plus,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import { useBuildStore } from '../store/buildStore';

export interface ItemsPanelProps {
  itemsPack?: ItemsPack | null;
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
  if (parsed.armourData) {
    if (parsed.armourData.energyShield > 0) badges.push(`${parsed.armourData.energyShield} ES`);
    if (parsed.armourData.armour > 0) badges.push(`${parsed.armourData.armour} AR`);
    if (parsed.armourData.evasion > 0) badges.push(`${parsed.armourData.evasion} EV`);
    if (parsed.armourData.blockChance > 0) badges.push(`${parsed.armourData.blockChance}% Block`);
  }
  return badges;
}

function getSlotBaseFilter(slotName: string): (base: ItemBaseDef) => boolean {
  const s = slotName.replace(/ Swap$/, '');
  return (b) => {
    if (s === 'Weapon 1') {
      return (
        Boolean(b.weapon) ||
        b.type === 'Wand' ||
        b.type === 'Sceptre' ||
        b.type === 'Staff'
      );
    }
    if (s === 'Weapon 2') {
      return (
        b.type === 'Focus' ||
        b.type === 'Shield' ||
        b.type === 'Quiver' ||
        b.type === 'Sceptre' ||
        b.type === 'Wand' ||
        Boolean(b.tags?.['onehand'])
      );
    }
    if (s === 'Ring 1' || s === 'Ring 2') return b.type === 'Ring';
    if (s === 'Flask 1' || s === 'Flask 2') return b.type === 'Flask';
    if (s === 'Charm 1' || s === 'Charm 2' || s === 'Charm 3') return b.type === 'Charm';
    return b.type === s;
  };
}

const SLOT_ACTIVE_CONFIG_KEYS: Record<string, string> = {
  'Flask 1': 'flask1Active',
  'Flask 2': 'flask2Active',
  'Charm 1': 'charm1Active',
  'Charm 2': 'charm2Active',
  'Charm 3': 'charm3Active',
};

export function ItemsPanel({ itemsPack }: ItemsPanelProps) {
  const build = useBuildStore((s) => s.build);
  const setActiveWeaponSet = useBuildStore((s) => s.setActiveWeaponSet);
  const addItem = useBuildStore((s) => s.addItem);
  const updateItem = useBuildStore((s) => s.updateItem);
  const deleteItem = useBuildStore((s) => s.deleteItem);
  const equipItem = useBuildStore((s) => s.equipItem);
  const setConfigValue = useBuildStore((s) => s.setConfigValue);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'paste' | 'craft'>('paste');
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [targetSlot, setTargetSlot] = useState<string>('Weapon 1');
  const [rawTextDraft, setRawTextDraft] = useState('');

  // Quick-craft form state
  const [craftRarity, setCraftRarity] = useState<'RARE' | 'MAGIC' | 'NORMAL'>('RARE');
  const [craftTitle, setCraftTitle] = useState('Custom Gear');
  const [craftBaseName, setCraftBaseName] = useState('Crystal Focus');
  const [craftQuality, setCraftQuality] = useState(20);
  const [craftSockets, setCraftSockets] = useState(1);
  const [craftModsText, setCraftModsText] = useState(
    '+40 to maximum Energy Shield\n60% increased Spell Damage\n+30% to Lightning Resistance',
  );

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

  const livePreviewItem = useMemo(() => {
    const raw =
      editorMode === 'paste'
        ? rawTextDraft
        : buildItemRaw({
            rarity: craftRarity,
            title: craftTitle,
            baseName: craftBaseName,
            quality: craftQuality,
            socketCount: craftSockets,
            explicits: craftModsText.split(/\r?\n/),
          });
    if (!raw.trim()) return null;
    return parseItem(raw, itemsPack ?? undefined, targetSlot);
  }, [
    editorMode,
    rawTextDraft,
    craftRarity,
    craftTitle,
    craftBaseName,
    craftQuality,
    craftSockets,
    craftModsText,
    itemsPack,
    targetSlot,
  ]);

  const openCreateDialogForSlot = (slotName: string) => {
    setEditingItemId(null);
    setTargetSlot(slotName);
    setEditorMode('paste');
    const candidateBases = itemsPack?.itemBases
      ? Object.values(itemsPack.itemBases).filter(getSlotBaseFilter(slotName))
      : [];
    const defaultBase = candidateBases[0]?.name ?? 'Crystal Focus';
    setCraftBaseName(defaultBase);
    setRawTextDraft(
      buildItemRaw({
        rarity: 'RARE',
        title: 'Storm Gear',
        baseName: defaultBase,
        quality: 20,
        socketCount: 1,
        explicits: ['+40 to maximum Energy Shield', '+30% to Lightning Resistance'],
      }),
    );
    setEditorOpen(true);
  };

  const openEditDialogForItem = (itemId: number, slotName: string) => {
    const existing = build.items[String(itemId)];
    if (!existing) return;
    setEditingItemId(itemId);
    setTargetSlot(slotName);
    setEditorMode('paste');
    setRawTextDraft(existing.raw);
    setEditorOpen(true);
  };

  const handleSaveEditor = () => {
    const finalRaw =
      editorMode === 'paste'
        ? rawTextDraft.trim()
        : buildItemRaw({
            rarity: craftRarity,
            title: craftTitle,
            baseName: craftBaseName,
            quality: craftQuality,
            socketCount: craftSockets,
            explicits: craftModsText.split(/\r?\n/),
          });

    if (!finalRaw) return;

    if (editingItemId !== null) {
      updateItem(editingItemId, finalRaw);
    } else {
      const newId = addItem(finalRaw);
      const parsed = parseItem(finalRaw, itemsPack ?? undefined);
      const resolvedSlot = isItemValidForSlot(parsed, targetSlot)
        ? targetSlot
        : getPrimarySlot(parsed);
      equipItem(resolvedSlot, newId);
    }
    setEditorOpen(false);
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
        <div className="mb-1.5 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            Equipped Slots
          </h2>
          <button
            type="button"
            onClick={() => openCreateDialogForSlot(activeWeaponSet === 2 ? 'Weapon 1 Swap' : 'Weapon 1')}
            className="inline-flex min-h-6 items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            <span>Paste / Craft Item</span>
          </button>
        </div>

        <div className="space-y-1.5">
          {visibleSlots.map((slotName) => {
            const itemId = slots[slotName];
            const parsed = itemId !== undefined ? parsedById.get(itemId) : undefined;
            const summaryBadges = parsed ? summarizeItemStats(parsed) : [];
            const eligibleRunes = parsed ? filterRunesForItem(parsed, itemsPack ?? undefined) : [];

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
                        {Array.from({ length: parsed.socketCount }, (_, idx) => {
                          const currentRune = parsed.runes[idx] || 'None';
                          return (
                            <div key={idx} className="flex items-center gap-1.5">
                              <Sparkles className="h-3 w-3 shrink-0 text-cyan-400" aria-hidden="true" />
                              <select
                                aria-label={`${slotName} Socket ${idx + 1} Rune`}
                                value={currentRune}
                                onChange={(e) =>
                                  handleChangeSocketedRune(itemId, parsed, idx, e.target.value)
                                }
                                className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200"
                              >
                                <option value="None">Empty Rune Socket</option>
                                {eligibleRunes.map((rName) => (
                                  <option key={rName} value={rName}>
                                    {rName}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>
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
              <div className="grid grid-cols-2 gap-1 border-b border-zinc-800 bg-zinc-950/60 p-2">
                <button
                  type="button"
                  onClick={() => setEditorMode('paste')}
                  className={`rounded border py-1.5 font-semibold ${
                    editorMode === 'paste'
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  Paste PoE 2 / PoB Text
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('craft')}
                  className={`rounded border py-1.5 font-semibold ${
                    editorMode === 'craft'
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                  }`}
                >
                  Quick Craft Base
                </button>
              </div>
            )}

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {editorMode === 'paste' ? (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-300">
                    Raw Item Text
                  </label>
                  <textarea
                    rows={10}
                    value={rawTextDraft}
                    onChange={(e) => setRawTextDraft(e.target.value)}
                    placeholder="Paste copied item text from Path of Exile 2 or Path of Building 2..."
                    className="w-full rounded border border-zinc-700 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Item Name</label>
                    <input
                      type="text"
                      value={craftTitle}
                      onChange={(e) => setCraftTitle(e.target.value)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Rarity</label>
                    <select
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
                    <label className="mb-1 block text-[11px] text-zinc-400">Base Type</label>
                    <select
                      value={craftBaseName}
                      onChange={(e) => setCraftBaseName(e.target.value)}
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
                    <label className="mb-1 block text-[11px] text-zinc-400">Quality (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={craftQuality}
                      onChange={(e) => setCraftQuality(Number(e.target.value) || 0)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Rune Sockets</label>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      value={craftSockets}
                      onChange={(e) => setCraftSockets(Number(e.target.value) || 0)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-[11px] text-zinc-400">
                      Modifier Lines (one per line)
                    </label>
                    <textarea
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
                onClick={handleSaveEditor}
                className="inline-flex items-center gap-1.5 rounded border border-amber-500/60 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{editingItemId !== null ? 'Save Changes' : 'Create & Equip'}</span>
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
