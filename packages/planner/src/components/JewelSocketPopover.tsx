import React, { useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  type ItemsPack,
  type PassiveTreePack,
  getNodesInJewelRadius,
  parseItem,
  resolveJewelRadiusDef,
} from '@poe2/core';
import { Gem, Plus, Trash2 } from 'lucide-react';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface JewelSocketPopoverProps {
  tree: PassiveTreePack;
  itemsPack?: ItemsPack | null;
}

export const JewelSocketPopover: React.FC<JewelSocketPopoverProps> = ({
  tree,
  itemsPack,
}) => {
  const jewelPopover = useUiStore((s) => s.jewelPopover);
  const openJewelPopover = useUiStore((s) => s.openJewelPopover);
  const allocMode = useUiStore((s) => s.allocMode);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);

  const build = useBuildStore((s) => s.build);
  const allocateNode = useBuildStore((s) => s.allocateNode);
  const addItem = useBuildStore((s) => s.addItem);
  const setSocketJewel = useBuildStore((s) => s.setSocketJewel);

  const [newJewelRaw, setNewJewelRaw] = useState(
    'Rarity: RARE\nCobalt Jewel\nSapphire\nImplicits: 0\n15% increased Lightning Damage\n+12 to maximum Energy Shield',
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const spec = build.specs[build.activeSpec] ?? build.specs[0];
  const nodeId = jewelPopover?.nodeId ?? null;
  const node = nodeId !== null ? tree.nodes[String(nodeId)] : undefined;
  const isSocket = Boolean(node && (node.type === 'Socket' || node.isJewelSocket));
  const isOpen = Boolean(jewelPopover && isSocket && spec);

  const jewelPool = useMemo(() => {
    const out: Array<{ id: number; name: string; summary: string[] }> = [];
    for (const [idStr, stored] of Object.entries(build.items ?? {})) {
      const id = Number(idStr);
      if (!Number.isFinite(id) || !stored.raw) continue;
      const parsed = parseItem(stored.raw, itemsPack ?? undefined, 'Jewel');
      const lower = stored.raw.toLowerCase();
      if (
        parsed.type === 'Jewel' ||
        lower.includes('ruby') ||
        lower.includes('emerald') ||
        lower.includes('sapphire') ||
        lower.includes('diamond') ||
        lower.includes('jewel')
      ) {
        out.push({
          id,
          name: parsed.name,
          summary: parsed.explicitModLines.slice(0, 3).map((m) => m.line),
        });
      }
    }
    return out.sort((a, b) => a.id - b.id);
  }, [build.items, itemsPack]);

  const jewelTemplates = useMemo(() => {
    const out: Array<{ id: string; label: string; raw: string }> = [
      {
        id: 'sample-time-lost-ruby',
        label: 'Time-Lost Ruby (Medium Radius)',
        raw: 'Rarity: RARE\nTime-Lost Ruby\nRadius: Medium\nImplicits: 0\nSmall Passive Skills in Radius also grant +2% to Fire Resistance\nNotable Passive Skills in Radius also grant 8% increased Fire Damage',
      },
    ];
    const uniqueJewels = (itemsPack?.uniques ?? [])
      .filter((u) => u.type === 'Jewel')
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const u of uniqueJewels) {
      out.push({
        id: u.id,
        label: `${u.name} (${u.baseName})`,
        raw: u.raw,
      });
    }
    return out;
  }, [itemsPack]);

  const computeRadiusSummary = (rawText: string | undefined) => {
    if (nodeId === null || !rawText?.trim()) return null;
    const parsed = parseItem(rawText, itemsPack ?? undefined, `Jewel ${nodeId}`);
    const resolved = resolveJewelRadiusDef(tree, nodeId, parsed);
    if (!resolved) return null;
    const counts = getNodesInJewelRadius(tree, resolved.centerNodeId, resolved);
    return {
      label: resolved.label,
      color: resolved.color,
      keystoneName: resolved.centerMode === 'keystone' ? resolved.keystoneName : undefined,
      allowsDisconnectedAllocation: resolved.allowsDisconnectedAllocation,
      smallCount: counts.small.length,
      notableCount: counts.notables.length,
      keystoneCount: counts.keystones.length,
    };
  };

  const socketedItemId =
    spec && nodeId !== null ? spec.sockets[String(nodeId)] : undefined;
  const socketedJewel =
    socketedItemId !== undefined
      ? jewelPool.find((j) => j.id === socketedItemId)
      : undefined;
  const socketedRaw =
    socketedItemId !== undefined ? build.items?.[String(socketedItemId)]?.raw : undefined;
  const socketedRadiusSummary = useMemo(
    () => computeRadiusSummary(socketedRaw),
    [nodeId, socketedRaw, tree, itemsPack],
  );
  const draftRadiusSummary = useMemo(
    () => computeRadiusSummary(newJewelRaw),
    [nodeId, newJewelRaw, tree, itemsPack],
  );

  const ensureAllocatedAndSocket = (itemId: number | null) => {
    if (nodeId === null || !spec) return;
    if (itemId !== null && !spec.nodes.includes(nodeId)) {
      allocateNode(tree, nodeId, allocMode, defaultAttribute);
    }
    setSocketJewel(nodeId, itemId);
    openJewelPopover(null);
  };

  const handleAddAndSocket = () => {
    const trimmed = newJewelRaw.trim();
    if (!trimmed) return;
    const newId = addItem(trimmed);
    ensureAllocatedAndSocket(newId);
  };

  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) openJewelPopover(null);
      }}
    >
      <Popover.Anchor
        style={{
          position: 'fixed',
          left: jewelPopover?.screenX ?? 0,
          top: jewelPopover?.screenY ?? 0,
          width: 1,
          height: 1,
          pointerEvents: 'none',
        }}
      />
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="start"
          sideOffset={10}
          collisionPadding={16}
          onContextMenu={(e) => e.preventDefault()}
          className="z-50 w-72 rounded-lg border border-cyan-500/40 bg-slate-950/95 p-3 text-xs text-zinc-200 shadow-2xl backdrop-blur-md focus:outline-none"
        >
          <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-1.5">
              <Gem className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              <span className="font-semibold text-cyan-200">
                {node?.name || `Jewel Socket #${nodeId ?? ''}`}
              </span>
            </div>
            <span className="font-mono text-[10px] text-slate-500">#{nodeId}</span>
          </div>

          {socketedItemId !== undefined ? (
            <div className="mb-2.5 rounded border border-cyan-500/40 bg-cyan-950/30 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-cyan-100">
                  {socketedJewel?.name ?? `Item #${socketedItemId}`}
                </span>
                <button
                  type="button"
                  onClick={() => ensureAllocatedAndSocket(null)}
                  className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-950/40 px-1.5 py-0.5 text-[10px] text-red-300 hover:bg-red-900/50"
                >
                  <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Unsocket</span>
                </button>
              </div>
              {socketedJewel && socketedJewel.summary.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-[10px] text-sky-200">
                  {socketedJewel.summary.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
              {socketedRadiusSummary && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-cyan-500/20 pt-1 text-[10px] text-slate-300">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: socketedRadiusSummary.color }}
                  />
                  <span className="font-semibold text-cyan-200">
                    {socketedRadiusSummary.label}
                  </span>
                  {socketedRadiusSummary.keystoneName && (
                    <span className="text-amber-300">
                      @ {socketedRadiusSummary.keystoneName}
                    </span>
                  )}
                  <span className="text-slate-400">
                    ({socketedRadiusSummary.smallCount}S / {socketedRadiusSummary.notableCount}N
                    {socketedRadiusSummary.keystoneCount > 0
                      ? ` / ${socketedRadiusSummary.keystoneCount}K`
                      : ''}
                    )
                  </span>
                  {socketedRadiusSummary.allowsDisconnectedAllocation && (
                    <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-200">
                      Disconnected Alloc
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="mb-2 text-[11px] text-slate-400">Empty jewel socket</p>
          )}

          {jewelPool.length > 0 && (
            <div className="mb-2.5 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Jewels in Pool
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto">
                {jewelPool.map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => ensureAllocatedAndSocket(j.id)}
                    className={`w-full rounded border px-2 py-1 text-left transition ${
                      j.id === socketedItemId
                        ? 'border-cyan-400 bg-cyan-900/40 text-cyan-100'
                        : 'border-slate-800 bg-slate-900/80 text-slate-200 hover:border-cyan-500/50'
                    }`}
                  >
                    <div className="truncate text-[11px] font-medium">
                      #{j.id} {j.name}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5 border-t border-slate-800 pt-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Unique / Time-Lost Templates
            </div>
            <select
              value={selectedTemplateId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedTemplateId(id);
                const tpl = jewelTemplates.find((t) => t.id === id);
                if (tpl) setNewJewelRaw(tpl.raw);
              }}
              className="w-full rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-slate-100"
            >
              <option value="">-- Choose a Jewel Template --</option>
              {jewelTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.label}
                </option>
              ))}
            </select>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Paste & Socket New Jewel
            </div>
            <textarea
              rows={4}
              value={newJewelRaw}
              onChange={(e) => setNewJewelRaw(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-900 p-1.5 font-mono text-[10px] text-slate-100"
            />
            {draftRadiusSummary && (
              <div className="flex flex-wrap items-center gap-1.5 rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-[10px] text-slate-300">
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: draftRadiusSummary.color }}
                />
                <span className="font-semibold text-cyan-200">{draftRadiusSummary.label}</span>
                {draftRadiusSummary.keystoneName && (
                  <span className="text-amber-300">@ {draftRadiusSummary.keystoneName}</span>
                )}
                <span className="text-slate-400">
                  ({draftRadiusSummary.smallCount}S / {draftRadiusSummary.notableCount}N
                  {draftRadiusSummary.keystoneCount > 0
                    ? ` / ${draftRadiusSummary.keystoneCount}K`
                    : ''}
                  )
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={handleAddAndSocket}
              className="inline-flex w-full items-center justify-center gap-1 rounded border border-cyan-500/50 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/30"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>Create & Socket Jewel</span>
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
