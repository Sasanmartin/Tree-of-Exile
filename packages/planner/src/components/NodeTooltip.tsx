import React, { useMemo } from 'react';
import {
  type AnointedNodeSource,
  type AttributeChoice,
  type CalcSnapshot,
  type NodeDeltaResult,
  type PassiveNode,
  type PassiveTreePack,
  getActiveClass,
  getDefaultAttributeForClass,
  getNodeAllocMode,
  getNodeAttributeChoice,
  parseModLines,
  resolveSwitchableNode,
} from '@poe2/core';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface HoveredNodeDeltaState {
  nodeId: number;
  pointCost: number;
  loading: boolean;
  result: NodeDeltaResult | null;
  baseline: CalcSnapshot | null;
}

export interface NodeTooltipProps {
  tree: PassiveTreePack;
  previewPathIds: number[];
  previewRefundIds: number[];
  hoveredDelta?: HoveredNodeDeltaState | null;
  anointedSource?: AnointedNodeSource | null;
}

function formatSignedDelta(value: number, fractionDigits = 0): string {
  const sign = value > 0 ? '+' : '';
  if (Math.abs(value) >= 1000 && fractionDigits === 0) {
    return `${sign}${Math.round(value).toLocaleString('en-US')}`;
  }
  const rounded =
    fractionDigits > 0 ? Number(value.toFixed(fractionDigits)) : Math.round(value);
  return `${sign}${rounded.toLocaleString('en-US')}`;
}

function formatPctDelta(delta: number, baselineVal: number): string {
  if (!Number.isFinite(baselineVal) || Math.abs(baselineVal) < 1e-6) return '';
  const pct = (delta / baselineVal) * 100;
  if (Math.abs(pct) < 0.05) return '';
  const sign = pct > 0 ? '+' : '';
  return ` (${sign}${pct.toFixed(1)}%)`;
}

type NodeBadgeType =
  | 'Keystone'
  | 'Notable'
  | 'Jewel Socket'
  | 'Attribute'
  | 'Ascendancy'
  | 'Normal';

function getNodeTypeBadge(node: PassiveNode): NodeBadgeType {
  if (node.type === 'Keystone' || node.isKeystone) return 'Keystone';
  if (node.type === 'Socket' || node.isJewelSocket) return 'Jewel Socket';
  if (node.isAttribute) return 'Attribute';
  if (node.type === 'Notable' || node.isNotable) return 'Notable';
  if (node.ascendancyName || node.type === 'AscendClassStart' || node.isAscendancyStart) {
    return 'Ascendancy';
  }
  return 'Normal';
}

function getBadgeStyle(badge: NodeBadgeType): string {
  switch (badge) {
    case 'Keystone':
      return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    case 'Notable':
      return 'bg-yellow-500/15 text-yellow-200 border-yellow-500/35';
    case 'Jewel Socket':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35';
    case 'Attribute':
      return 'bg-purple-500/15 text-purple-300 border-purple-500/35';
    case 'Ascendancy':
      return 'bg-orange-500/15 text-orange-300 border-orange-500/35';
    case 'Normal':
      return 'bg-slate-700/60 text-slate-300 border-slate-600/60';
  }
}

function getAttributeStatDisplay(choice: AttributeChoice): {
  statText: string;
  colorClass: string;
} {
  switch (choice) {
    case 'str':
      return { statText: '+5 to Strength', colorClass: 'text-red-400 font-medium' };
    case 'dex':
      return { statText: '+5 to Dexterity', colorClass: 'text-emerald-400 font-medium' };
    case 'int':
      return { statText: '+5 to Intelligence', colorClass: 'text-blue-400 font-medium' };
  }
}

export const NodeTooltip: React.FC<NodeTooltipProps> = ({
  tree,
  previewPathIds,
  previewRefundIds,
  hoveredDelta,
  anointedSource,
}) => {
  const hoveredNodeId = useUiStore((s) => s.hoveredNodeId);
  const hoverScreenPos = useUiStore((s) => s.hoverScreenPos);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);
  const build = useBuildStore((s) => s.build);
  const spec = build.specs[build.activeSpec] ?? build.specs[0];

  const rawHoveredNode =
    hoveredNodeId !== null ? tree.nodes[String(hoveredNodeId)] : undefined;
  const resolvedTooltipNode =
    rawHoveredNode && spec && rawHoveredNode.isSwitchable
      ? (resolveSwitchableNode(tree, spec, rawHoveredNode) ?? rawHoveredNode)
      : rawHoveredNode;

  const unsupportedStatLines = useMemo(() => {
    if (!resolvedTooltipNode || resolvedTooltipNode.isAttribute || resolvedTooltipNode.stats.length === 0) {
      return new Set<string>();
    }
    const parsed = parseModLines(resolvedTooltipNode.stats, `Node: ${resolvedTooltipNode.name}`);
    return new Set(parsed.unsupported.map((u) => u.line));
  }, [resolvedTooltipNode]);

  if (hoveredNodeId === null || !hoverScreenPos || !spec) {
    return null;
  }

  const rawNode = rawHoveredNode;
  if (!rawNode || rawNode.type === 'OnlyImage' || rawNode.isOnlyImage) {
    return null;
  }

  const node = resolvedTooltipNode ?? rawNode;

  const typeBadge = getNodeTypeBadge(node);
  const allocMode = getNodeAllocMode(spec, node.id);

  let allocLabel = 'Unallocated';
  let allocStyle = 'bg-slate-800/80 text-slate-400 border-slate-700';
  if (allocMode === 0) {
    allocLabel = 'Allocated (Global)';
    allocStyle = 'bg-yellow-500/15 text-yellow-300 border-yellow-500/40';
  } else if (allocMode === 1) {
    allocLabel = 'Allocated (Weapon Set I)';
    allocStyle = 'bg-red-500/15 text-red-300 border-red-500/40';
  } else if (allocMode === 2) {
    allocLabel = 'Allocated (Weapon Set II)';
    allocStyle = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  }

  const activeClass = getActiveClass(tree, spec);
  const effectiveAttrChoice: AttributeChoice =
    getNodeAttributeChoice(spec, node.id) ??
    defaultAttribute ??
    getDefaultAttributeForClass(activeClass);

  // Clamp tooltip position inside viewport bounds
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1920;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 1080;
  const tooltipWidth = 340;
  const tooltipHeight = 240;
  const offset = 18;

  const clampedX = Math.max(
    12,
    Math.min(hoverScreenPos.x + offset, viewportW - tooltipWidth - 16),
  );
  const clampedY = Math.max(
    12,
    Math.min(hoverScreenPos.y + offset, viewportH - tooltipHeight - 16),
  );

  return (
    <div
      className="fixed z-50 w-80 max-w-[340px] pointer-events-none select-none rounded-lg border border-amber-500/30 bg-slate-950/95 shadow-2xl backdrop-blur-md overflow-hidden"
      style={{
        left: `${clampedX}px`,
        top: `${clampedY}px`,
      }}
    >
      {/* Header */}
      <div className="border-b border-slate-800/90 bg-gradient-to-r from-slate-900 via-slate-900/95 to-slate-950 px-3.5 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <h4 className="font-semibold text-sm text-amber-100 leading-snug">
            {node.name || `Node #${node.id}`}
          </h4>
          <span
            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${getBadgeStyle(typeBadge)}`}
          >
            {typeBadge}
          </span>
          {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${allocStyle}`}
          >
            {allocLabel}
          </span>
          {anointedSource && (
            <span className="inline-flex items-center rounded border border-teal-400/50 bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-medium text-teal-200">
              Anointed
            </span>
          )}
          {node.ascendancyName && (
            <span className="inline-flex items-center rounded border border-orange-500/30 bg-orange-950/40 px-1.5 py-0.5 text-[10px] text-orange-300">
              {node.ascendancyName}
            </span>
          )}
          <span className="ml-auto text-[10px] font-mono text-slate-500">#{node.id}</span>
          {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
        {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>

      {/* Body: Stats & Flavour */}
      <div className="px-3.5 py-2.5 space-y-2">
        {node.isAttribute ? (
          <div className="space-y-1.5">
            <div className={`text-xs ${getAttributeStatDisplay(effectiveAttrChoice).colorClass}`}>
              {getAttributeStatDisplay(effectiveAttrChoice).statText}
              {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
            <div className="text-[11px] text-slate-400">
              Right-click or Shift-click to switch attribute (+5 Str / Dex / Int)
              {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
            {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
        ) : node.type === 'Socket' || node.isJewelSocket ? (
          <div className="space-y-1.5">
            {spec.sockets[String(node.id)] !== undefined ? (
              <div className="text-xs font-medium text-cyan-300">
                Socketed Jewel #{spec.sockets[String(node.id)]}
                {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
            ) : (
              <div className="text-xs italic text-slate-400">Empty Jewel Socket</div>
            )}
            <div className="text-[11px] text-slate-400">
              Right-click to socket or unsocket a Jewel
              {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
            {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
        ) : node.stats.length > 0 ? (
          <ul className="space-y-1">
            {node.stats.map((stat, idx) => {
              const isUnsupported = unsupportedStatLines.has(stat);
              return (
                <li
                  key={idx}
                  className={`flex items-start justify-between gap-1.5 text-xs leading-relaxed ${
                    isUnsupported ? 'text-amber-300/95' : 'text-sky-200/95'
                  }`}
                >
                  <span>{stat}</span>
                  {isUnsupported && (
                    <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-500/40 bg-amber-950/50 px-1 py-0 text-[9px] font-semibold text-amber-300">
                      <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                      Unparsed
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="text-xs italic text-slate-500">No explicit modifiers</div>
        )}

        {/* Lazy Stat Impact Preview */}
        {hoveredDelta && hoveredDelta.nodeId === node.id && (
          <div className="border-t border-slate-800/80 pt-2">
            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>
                Stat Impact
                {hoveredDelta.pointCost > 1 ? ` (${hoveredDelta.pointCost} pts)` : ''}
              </span>
              {hoveredDelta.loading && (
                <Loader2 className="h-3 w-3 animate-spin text-amber-400" aria-hidden="true" />
              )}
              {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
            {hoveredDelta.loading && !hoveredDelta.result ? (
              <p className="text-[11px] text-slate-400">Calculating impact...</p>
            ) : hoveredDelta.result ? (
              (() => {
                const { result, baseline, pointCost } = hoveredDelta;
                const rows: Array<{
                  label: string;
                  delta: number;
                  pct: string;
                  perPoint: string;
                }> = [];
                const pushRow = (
                  label: string,
                  delta: number,
                  baseVal: number,
                  digits = 0,
                ) => {
                  if (Math.abs(delta) < 0.05) return;
                  rows.push({
                    label,
                    delta,
                    pct: formatPctDelta(delta, baseVal),
                    perPoint:
                      pointCost > 1
                        ? ` · ${formatSignedDelta(delta / pointCost, digits)}/pt`
                        : '',
                  });
                };
                pushRow('DPS', result.dpsDelta, baseline?.totalDps ?? 0, 1);
                pushRow('EHP', result.ehpDelta, baseline?.effectiveHealthPool ?? 0, 0);
                pushRow('Life', result.lifeDelta, baseline?.life ?? 0, 0);
                pushRow('ES', result.esDelta, baseline?.energyShield ?? 0, 0);
                pushRow('Mana', result.manaDelta, baseline?.mana ?? 0, 0);

                if (rows.length === 0) {
                  return (
                    <p className="text-[11px] text-slate-500">
                      No direct change to tracked DPS/Defence pools
                    </p>
                  );
                }

                return (
                  <div className="grid grid-cols-1 gap-0.5 font-mono text-[11px]">
                    {rows.map((row) => (
                      <div key={row.label} className="flex items-center justify-between gap-2">
                        <span className="text-slate-400">{row.label}</span>
                        <span
                          className={
                            row.delta > 0 ? 'text-emerald-400' : 'text-rose-400'
                          }
                        >
                          {formatSignedDelta(row.delta, row.label === 'DPS' ? 1 : 0)}
                          {row.pct}
                          {row.perPoint && (
                            <span className="text-[10px] text-slate-400">{row.perPoint}</span>
                          )}
                        </span>
                        {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
                    ))}
                    {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
                );
              })()
            ) : null}
            {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
        )}

        {node.recipe && node.recipe.length > 0 && (
          <div className="border-t border-slate-800/80 pt-2">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-teal-300/80">
              Anoint Recipe (Distilled)
            </div>
            <div className="flex flex-wrap gap-1">
              {node.recipe.map((emotion, idx) => (
                <span
                  key={`${emotion}-${idx}`}
                  className="rounded border border-teal-500/35 bg-teal-950/35 px-1.5 py-0.5 text-[10px] font-medium text-teal-200"
                >
                  {emotion}
                </span>
              ))}
            </div>
          </div>
        )}

        {node.flavourText && node.flavourText.length > 0 && (
          <div className="border-t border-slate-800/80 pt-2 text-[11px] italic text-amber-400/80 leading-relaxed">
            {node.flavourText.map((line, idx) => (
              <p key={idx}>{line}</p>
            ))}
            {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
        )}
        {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>

      {/* Action Footer */}
      {allocMode === null && previewPathIds.length > 0 && (
        <div className="border-t border-slate-800/90 bg-slate-900/90 px-3.5 py-2 text-[11px] font-medium text-amber-300">
          Click to allocate ({previewPathIds.length} point{previewPathIds.length === 1 ? '' : 's'})
          {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
      )}

      {allocMode !== null && previewRefundIds.length > 0 && (
        <div className="border-t border-red-900/50 bg-red-950/40 px-3.5 py-2 text-[11px] font-medium text-red-400">
          Click to refund ({previewRefundIds.length} node
          {previewRefundIds.length === 1 ? '' : 's'} including dependents)
          {anointedSource && (
          <div className="mt-1.5 text-[11px] text-teal-200/90">
            Granted via <span className="font-medium text-teal-100">{anointedSource.itemName}</span> ({anointedSource.sourceSlot})
          </div>
        )}
      </div>
      )}
    </div>
  );
};
