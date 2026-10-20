import React from 'react';
import {
  type AttributeChoice,
  type PassiveNode,
  type PassiveTreePack,
  getActiveClass,
  getDefaultAttributeForClass,
  getNodeAllocMode,
  getNodeAttributeChoice,
  resolveSwitchableNode,
} from '@poe2/core';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface NodeTooltipProps {
  tree: PassiveTreePack;
  previewPathIds: number[];
  previewRefundIds: number[];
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
}) => {
  const hoveredNodeId = useUiStore((s) => s.hoveredNodeId);
  const hoverScreenPos = useUiStore((s) => s.hoverScreenPos);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);
  const build = useBuildStore((s) => s.build);
  const spec = build.specs[build.activeSpec] ?? build.specs[0];

  if (hoveredNodeId === null || !hoverScreenPos || !spec) {
    return null;
  }

  const rawNode = tree.nodes[String(hoveredNodeId)];
  if (!rawNode || rawNode.type === 'OnlyImage' || rawNode.isOnlyImage) {
    return null;
  }

  const node = rawNode.isSwitchable
    ? (resolveSwitchableNode(tree, spec, rawNode) ?? rawNode)
    : rawNode;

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
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${allocStyle}`}
          >
            {allocLabel}
          </span>
          {node.ascendancyName && (
            <span className="inline-flex items-center rounded border border-orange-500/30 bg-orange-950/40 px-1.5 py-0.5 text-[10px] text-orange-300">
              {node.ascendancyName}
            </span>
          )}
          <span className="ml-auto text-[10px] font-mono text-slate-500">#{node.id}</span>
        </div>
      </div>

      {/* Body: Stats & Flavour */}
      <div className="px-3.5 py-2.5 space-y-2">
        {node.isAttribute ? (
          <div className="space-y-1.5">
            <div className={`text-xs ${getAttributeStatDisplay(effectiveAttrChoice).colorClass}`}>
              {getAttributeStatDisplay(effectiveAttrChoice).statText}
            </div>
            <div className="text-[11px] text-slate-400">
              Right-click or Shift-click to switch attribute (+5 Str / Dex / Int)
            </div>
          </div>
        ) : node.stats.length > 0 ? (
          <ul className="space-y-1">
            {node.stats.map((stat, idx) => (
              <li key={idx} className="text-xs text-sky-200/95 leading-relaxed">
                {stat}
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-xs italic text-slate-500">No explicit modifiers</div>
        )}

        {node.flavourText && node.flavourText.length > 0 && (
          <div className="border-t border-slate-800/80 pt-2 text-[11px] italic text-amber-400/80 leading-relaxed">
            {node.flavourText.map((line, idx) => (
              <p key={idx}>{line}</p>
            ))}
          </div>
        )}
      </div>

      {/* Action Footer */}
      {allocMode === null && previewPathIds.length > 0 && (
        <div className="border-t border-slate-800/90 bg-slate-900/90 px-3.5 py-2 text-[11px] font-medium text-amber-300">
          Click to allocate ({previewPathIds.length} point{previewPathIds.length === 1 ? '' : 's'})
        </div>
      )}

      {allocMode !== null && previewRefundIds.length > 0 && (
        <div className="border-t border-red-900/50 bg-red-950/40 px-3.5 py-2 text-[11px] font-medium text-red-400">
          Click to refund ({previewRefundIds.length} node
          {previewRefundIds.length === 1 ? '' : 's'} including dependents)
        </div>
      )}
    </div>
  );
};
