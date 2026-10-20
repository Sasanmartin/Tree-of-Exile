import React from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  type AttributeChoice,
  type PassiveTreePack,
  getActiveClass,
  getDefaultAttributeForClass,
  getNodeAllocMode,
  getNodeAttributeChoice,
} from '@poe2/core';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface AttributeNodePopoverProps {
  tree: PassiveTreePack;
}

const ATTRIBUTE_OPTIONS: ReadonlyArray<{
  choice: AttributeChoice;
  label: string;
  statText: string;
  badgeLetter: string;
  buttonClass: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    choice: 'str',
    label: 'Strength',
    statText: '+5 to Strength',
    badgeLetter: 'S',
    buttonClass:
      'border-red-500/30 bg-red-950/30 text-red-200 hover:bg-red-900/50 hover:border-red-400/60',
    activeClass: 'border-red-400 bg-red-900/60 text-red-100 ring-1 ring-red-400/60',
    dotClass: 'bg-red-500 text-white',
  },
  {
    choice: 'dex',
    label: 'Dexterity',
    statText: '+5 to Dexterity',
    badgeLetter: 'D',
    buttonClass:
      'border-emerald-500/30 bg-emerald-950/30 text-emerald-200 hover:bg-emerald-900/50 hover:border-emerald-400/60',
    activeClass: 'border-emerald-400 bg-emerald-900/60 text-emerald-100 ring-1 ring-emerald-400/60',
    dotClass: 'bg-emerald-500 text-slate-950',
  },
  {
    choice: 'int',
    label: 'Intelligence',
    statText: '+5 to Intelligence',
    badgeLetter: 'I',
    buttonClass:
      'border-blue-500/30 bg-blue-950/30 text-blue-200 hover:bg-blue-900/50 hover:border-blue-400/60',
    activeClass: 'border-blue-400 bg-blue-900/60 text-blue-100 ring-1 ring-blue-400/60',
    dotClass: 'bg-blue-500 text-white',
  },
];

export const AttributeNodePopover: React.FC<AttributeNodePopoverProps> = ({ tree }) => {
  const attributePopover = useUiStore((s) => s.attributePopover);
  const openAttributePopover = useUiStore((s) => s.openAttributePopover);
  const allocMode = useUiStore((s) => s.allocMode);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);

  const build = useBuildStore((s) => s.build);
  const allocateNode = useBuildStore((s) => s.allocateNode);
  const setNodeAttribute = useBuildStore((s) => s.setNodeAttribute);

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

    if (!isAllocated) {
      allocateNode(tree, nodeId, allocMode, defaultAttribute);
    }
    setNodeAttribute(tree, nodeId, choice);
    openAttributePopover(null);
  };

  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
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
          align="start"
          sideOffset={10}
          collisionPadding={16}
          onContextMenu={(e) => e.preventDefault()}
          className="z-50 w-64 rounded-lg border border-amber-500/40 bg-slate-950/95 p-3 shadow-2xl backdrop-blur-md focus:outline-none"
        >
          <div className="mb-2.5 flex items-center justify-between border-b border-slate-800 pb-2">
            <div>
              <div className="text-xs font-semibold text-amber-200">
                {node?.name ?? 'Attribute Node'}
              </div>
              <div className="text-[10px] text-slate-400">
                {isAllocated ? 'Switch allocated attribute' : 'Allocate & choose attribute'}
              </div>
            </div>
            <span className="font-mono text-[10px] text-slate-500">#{nodeId}</span>
          </div>

          <div className="space-y-1.5">
            {ATTRIBUTE_OPTIONS.map((opt) => {
              const isSelected = effectiveChoice === opt.choice;
              return (
                <button
                  key={opt.choice}
                  type="button"
                  onClick={() => handleSelectAttribute(opt.choice)}
                  className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                    isSelected ? opt.activeClass : opt.buttonClass
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${opt.dotClass}`}
                  >
                    {opt.badgeLetter}
                  </span>
                  <div className="flex-1">
                    <div className="font-semibold leading-tight">{opt.statText}</div>
                    <div className="text-[10px] opacity-75">{opt.label}</div>
                  </div>
                  {isSelected && (
                    <span className="text-[10px] font-semibold uppercase tracking-wider opacity-90">
                      Active
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
