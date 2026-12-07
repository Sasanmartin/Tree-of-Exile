import React, { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  type AttributeChoice,
  type CalcSnapshot,
  type PassiveTreePack,
  getActiveClass,
  getDefaultAttributeForClass,
  getNodeAllocMode,
  getNodeAttributeChoice,
} from '@poe2/core';
import { RotateCcw } from 'lucide-react';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface AttributeNodePopoverProps {
  tree: PassiveTreePack;
  snapshot?: CalcSnapshot | null;
}

const RADIAL_ATTRIBUTE_NODES: ReadonlyArray<{
  choice: AttributeChoice;
  label: string;
  shortLabel: 'STR' | 'DEX' | 'INT';
  badgeLetter: 'S' | 'D' | 'I';
  positionClass: string;
  ringClass: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    choice: 'str',
    label: 'Strength',
    shortLabel: 'STR',
    badgeLetter: 'S',
    // Top (12 o'clock)
    positionClass: 'left-1/2 top-1 -translate-x-1/2',
    ringClass:
      'border-red-500/45 bg-red-950/75 text-red-200 hover:border-red-400 hover:bg-red-900/80',
    activeClass:
      'border-red-400 bg-red-800/85 text-white ring-2 ring-red-400/70 shadow-[0_0_16px_rgba(248,113,113,0.45)]',
    dotClass: 'bg-red-500 text-white',
  },
  {
    choice: 'dex',
    label: 'Dexterity',
    shortLabel: 'DEX',
    badgeLetter: 'D',
    // Bottom-right (4 o'clock)
    positionClass: 'right-2 bottom-2',
    ringClass:
      'border-emerald-500/45 bg-emerald-950/75 text-emerald-200 hover:border-emerald-400 hover:bg-emerald-900/80',
    activeClass:
      'border-emerald-400 bg-emerald-800/85 text-white ring-2 ring-emerald-400/70 shadow-[0_0_16px_rgba(52,211,153,0.45)]',
    dotClass: 'bg-emerald-500 text-slate-950',
  },
  {
    choice: 'int',
    label: 'Intelligence',
    shortLabel: 'INT',
    badgeLetter: 'I',
    // Bottom-left (8 o'clock)
    positionClass: 'left-2 bottom-2',
    ringClass:
      'border-blue-500/45 bg-blue-950/75 text-blue-200 hover:border-blue-400 hover:bg-blue-900/80',
    activeClass:
      'border-blue-400 bg-blue-800/85 text-white ring-2 ring-blue-400/70 shadow-[0_0_16px_rgba(96,165,250,0.45)]',
    dotClass: 'bg-blue-500 text-white',
  },
];

export const AttributeNodePopover: React.FC<AttributeNodePopoverProps> = ({ tree, snapshot }) => {
  const attributePopover = useUiStore((s) => s.attributePopover);
  const openAttributePopover = useUiStore((s) => s.openAttributePopover);
  const allocMode = useUiStore((s) => s.allocMode);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);

  const build = useBuildStore((s) => s.build);
  const quickSetAttributeNode = useBuildStore((s) => s.quickSetAttributeNode);
  const refundNode = useBuildStore((s) => s.refundNode);

  const [hoveredChoice, setHoveredChoice] = useState<AttributeChoice | null>(null);

  const spec = build.specs[build.activeSpec] ?? build.specs[0];
  const nodeId = attributePopover?.nodeId ?? null;
  const node = nodeId !== null ? tree.nodes[String(nodeId)] : undefined;

  const isOpen = Boolean(attributePopover && node && spec);

  const currentChoice: AttributeChoice | null =
    spec && nodeId !== null ? getNodeAttributeChoice(spec, nodeId) : null;
  const isAllocated =
    spec && nodeId !== null ? getNodeAllocMode(spec, nodeId) !== null : false;
  const activeClass = spec ? getActiveClass(tree, spec) : undefined;
  const effectiveChoice: AttributeChoice =
    currentChoice ?? defaultAttribute ?? getDefaultAttributeForClass(activeClass);

  const handleSelectAttribute = (choice: AttributeChoice) => {
    if (nodeId === null || !spec) return;
    quickSetAttributeNode(tree, nodeId, choice, allocMode, defaultAttribute);
    setHoveredChoice(null);
    openAttributePopover(null);
  };

  const handleRefundNode = () => {
    if (nodeId === null || !spec || !isAllocated) return;
    refundNode(tree, nodeId);
    setHoveredChoice(null);
    openAttributePopover(null);
  };

  const getProjectedAttr = (
    choice: AttributeChoice,
    baseVal: number,
  ): { value: number; delta: number } => {
    if (!hoveredChoice) {
      return { value: baseVal, delta: 0 };
    }
    const previousContribution = isAllocated && effectiveChoice === choice ? 5 : 0;
    const nextContribution = hoveredChoice === choice ? 5 : 0;
    const delta = nextContribution - previousContribution;
    return { value: Math.max(0, baseVal + delta), delta };
  };

  const baseStr = snapshot?.str ?? 0;
  const baseDex = snapshot?.dex ?? 0;
  const baseInt = snapshot?.int ?? 0;
  const projStr = getProjectedAttr('str', baseStr);
  const projDex = getProjectedAttr('dex', baseDex);
  const projInt = getProjectedAttr('int', baseInt);

  const displayedChoice = hoveredChoice ?? (isAllocated ? effectiveChoice : null);
  const displayedShort =
    displayedChoice === 'str'
      ? '+5 STR'
      : displayedChoice === 'dex'
        ? '+5 DEX'
        : displayedChoice === 'int'
          ? '+5 INT'
          : 'Select';

  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          setHoveredChoice(null);
          openAttributePopover(null);
        }
      }}
    >
      <Popover.Anchor
        style={{
          position: 'fixed',
          left: attributePopover?.screenX ?? 0,
          top: attributePopover?.screenY ?? 0,
          width: 1,
          height: 1,
          pointerEvents: 'none',
        }}
      />
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="center"
          sideOffset={12}
          collisionPadding={16}
          onContextMenu={(e) => e.preventDefault()}
          className="z-50 w-60 rounded-xl border border-amber-500/40 bg-slate-950/95 p-3 shadow-2xl backdrop-blur-md focus:outline-none"
        >
          {/* Compact Header */}
          <div className="mb-2 flex items-center justify-between border-b border-slate-800/90 pb-1.5">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-amber-200">
                {node?.name ?? 'Attribute Travel'}
              </div>
              <div className="text-[10px] text-slate-400">
                Hotkeys: <span className="font-mono text-slate-300">S / D / I</span>
                {isAllocated ? ' · R refund' : ''}
              </div>
            </div>
            <span className="shrink-0 font-mono text-[10px] text-slate-500">#{nodeId}</span>
          </div>

          {/* Radial S / D / I Triangle Orbit */}
          <div className="relative mx-auto my-2 h-36 w-44">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-slate-700/70"
            />
            <div className="pointer-events-none absolute left-1/2 top-[54%] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border border-slate-700/80 bg-slate-900/95 px-2 py-1 text-center shadow-inner">
              <span className="text-[10px] font-bold tracking-wider text-amber-200">
                {displayedShort}
              </span>
            </div>

            {RADIAL_ATTRIBUTE_NODES.map((opt) => {
              const isSelected = isAllocated && effectiveChoice === opt.choice;
              return (
                <button
                  key={opt.choice}
                  type="button"
                  onClick={() => handleSelectAttribute(opt.choice)}
                  onMouseEnter={() => setHoveredChoice(opt.choice)}
                  onMouseLeave={() => setHoveredChoice(null)}
                  aria-label={`${opt.label} (+5 ${opt.shortLabel})`}
                  title={`${opt.label} (+5 ${opt.shortLabel}) [Key: ${opt.badgeLetter}]`}
                  className={`absolute flex h-12 w-12 flex-col items-center justify-center rounded-full border transition-all ${opt.positionClass} ${
                    isSelected ? opt.activeClass : opt.ringClass
                  }`}
                >
                  <span className="text-sm font-extrabold leading-none">{opt.badgeLetter}</span>
                  <span className="mt-0.5 text-[9px] font-semibold tracking-wider opacity-90">
                    {opt.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Live Attribute Totals Strip */}
          {snapshot && (
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg border border-slate-800/90 bg-slate-900/75 px-2 py-1.5 text-center font-mono text-[10px]">
              <div>
                <div className="text-[9px] font-semibold text-red-400">STR</div>
                <div className="font-bold text-slate-100">
                  {projStr.value}
                  {projStr.delta !== 0 && (
                    <span className={projStr.delta > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {projStr.delta > 0 ? ` +${projStr.delta}` : ` ${projStr.delta}`}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[9px] font-semibold text-emerald-400">DEX</div>
                <div className="font-bold text-slate-100">
                  {projDex.value}
                  {projDex.delta !== 0 && (
                    <span className={projDex.delta > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {projDex.delta > 0 ? ` +${projDex.delta}` : ` ${projDex.delta}`}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[9px] font-semibold text-blue-400">INT</div>
                <div className="font-bold text-slate-100">
                  {projInt.value}
                  {projInt.delta !== 0 && (
                    <span className={projInt.delta > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {projInt.delta > 0 ? ` +${projInt.delta}` : ` ${projInt.delta}`}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Refund Action when Allocated */}
          {isAllocated && (
            <button
              type="button"
              onClick={handleRefundNode}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] font-medium text-rose-200 transition hover:border-rose-400/70 hover:bg-rose-900/50"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Refund Node (R)</span>
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
