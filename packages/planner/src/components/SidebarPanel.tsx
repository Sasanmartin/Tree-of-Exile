import React, { Suspense, useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  type AllocMode,
  type CalcSnapshot,
  type ItemsPack,
  type PassiveNode,
  type PassiveTreePack,
  type SkillsPack,
  createEmptyBuild,
  getNodeAllocMode,
  getNodeAttributeChoice,
  resolveSwitchableNode,
} from '@poe2/core';
import {
  AlertTriangle,
  Crosshair,
  Flame,
  FolderOpen,
  GitBranch,
  GitCompareArrows,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Platform, SavedBuildSummary } from '../platform';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';
import { matchesNodeQuery, parseNodeQuery, sortMatchedNodes } from '../utils/nodeSearch';
import { PowerReportPanel } from './PowerReportPanel';

const ConfigPanel = React.lazy(() =>
  import('./ConfigPanel').then((m) => ({ default: m.ConfigPanel })),
);
const ItemsPanel = React.lazy(() =>
  import('./ItemsPanel').then((m) => ({ default: m.ItemsPanel })),
);
const SkillsPanel = React.lazy(() =>
  import('./SkillsPanel').then((m) => ({ default: m.SkillsPanel })),
);

export interface SidebarPanelProps {
  tree: PassiveTreePack;
  skills?: SkillsPack | null;
  itemsPack?: ItemsPack | null;
  snapshot?: CalcSnapshot | null;
  platform: Platform;
}

type NodeFilter = 'all' | 'keystones' | 'notables' | 'allocated';

const FILTER_PILLS: ReadonlyArray<{ id: NodeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'keystones', label: 'Keystones' },
  { id: 'notables', label: 'Notables' },
  { id: 'allocated', label: 'Allocated' },
];

const MAX_DISPLAY_NODES = 80;

function formatAllocBadge(mode: AllocMode | null): {
  label: string;
  className: string;
} | null {
  if (mode === null) return null;
  if (mode === 1) {
    return {
      label: 'Set I',
      className: 'border-red-500/50 bg-red-500/15 text-red-300',
    };
  }
  if (mode === 2) {
    return {
      label: 'Set II',
      className: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
    };
  }
  return {
    label: 'Allocated',
    className: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
  };
}

export function SidebarPanel({
  tree,
  skills,
  itemsPack,
  snapshot,
  platform,
}: SidebarPanelProps) {
  const buildId = useBuildStore((s) => s.buildId);
  const build = useBuildStore((s) => s.build);
  const lastConversionReport = useBuildStore((s) => s.lastConversionReport);
  const setBuild = useBuildStore((s) => s.setBuild);
  const allocateNode = useBuildStore((s) => s.allocateNode);
  const refundNode = useBuildStore((s) => s.refundNode);
  const convertActiveSpecToTree = useBuildStore((s) => s.convertActiveSpecToTree);

  const allocMode = useUiStore((s) => s.allocMode);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);
  const searchQuery = useUiStore((s) => s.searchQuery);
  const activeSearchMatchIndex = useUiStore((s) => s.activeSearchMatchIndex);
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const sidebarTab = useUiStore((s) => s.sidebarTab);
  const hoveredNodeId = useUiStore((s) => s.hoveredNodeId);
  const setSearchQuery = useUiStore((s) => s.setSearchQuery);
  const setActiveSearchMatchIndex = useUiStore((s) => s.setActiveSearchMatchIndex);
  const setCompareModalOpen = useUiStore((s) => s.setCompareModalOpen);
  const setPinnedComparison = useUiStore((s) => s.setPinnedComparison);
  const setSidebarTab = useUiStore((s) => s.setSidebarTab);
  const setHoveredNode = useUiStore((s) => s.setHoveredNode);
  const focusCameraOn = useUiStore((s) => s.focusCameraOn);

  const [activeFilter, setActiveFilter] = useState<NodeFilter>('all');
  const [savedBuilds, setSavedBuilds] = useState<SavedBuildSummary[]>([]);
  const [loadingBuilds, setLoadingBuilds] = useState(false);

  const searchInputId = useId();

  const activeSpecIndex = Math.min(Math.max(0, build.activeSpec), build.specs.length - 1);
  const activeSpec = build.specs[activeSpecIndex] ?? build.specs[0]!;

  const allocatedSet = useMemo(() => new Set(activeSpec.nodes), [activeSpec.nodes]);

  const refreshSavedBuilds = useCallback(async () => {
    try {
      setLoadingBuilds(true);
      const list = await platform.builds.list();
      setSavedBuilds(list);
    } catch {
      // Ignore storage list errors in restricted environments
    } finally {
      setLoadingBuilds(false);
    }
  }, [platform.builds]);

  useEffect(() => {
    void refreshSavedBuilds();
  }, [refreshSavedBuilds, buildId, build.name]);

  const searchableNodes = useMemo<PassiveNode[]>(() => {
    const result: PassiveNode[] = [];
    for (const rawNode of Object.values(tree.nodes)) {
      if (
        rawNode.type === 'OnlyImage' ||
        rawNode.isOnlyImage ||
        rawNode.type === 'ClassStart' ||
        rawNode.type === 'AscendClassStart' ||
        rawNode.isAscendancyStart
      ) {
        continue;
      }
      const resolved = resolveSwitchableNode(tree, activeSpec, rawNode) ?? rawNode;
      result.push(resolved);
    }
    result.sort((a, b) => {
      const rank = (n: PassiveNode) =>
        n.type === 'Keystone' || n.isKeystone
          ? 0
          : n.type === 'Notable' || n.isNotable
            ? 1
            : 2;
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
    return result;
  }, [tree, activeSpec]);

  const parsedQuery = useMemo(() => parseNodeQuery(searchQuery), [searchQuery]);

  const filteredNodes = useMemo(() => {
    const matches: PassiveNode[] = [];

    for (const node of searchableNodes) {
      if (activeFilter === 'keystones' && node.type !== 'Keystone' && !node.isKeystone) {
        continue;
      }
      if (activeFilter === 'notables' && node.type !== 'Notable' && !node.isNotable) {
        continue;
      }
      if (activeFilter === 'allocated' && !allocatedSet.has(node.id)) {
        continue;
      }

      if (!parsedQuery.isEmpty && !matchesNodeQuery(node, parsedQuery, allocatedSet)) {
        continue;
      }

      matches.push(node);
    }

    const sortedMatches = sortMatchedNodes(matches);

    return {
      totalCount: sortedMatches.length,
      allMatches: sortedMatches,
      items: sortedMatches.slice(0, MAX_DISPLAY_NODES),
    };
  }, [searchableNodes, activeFilter, allocatedSet, parsedQuery]);

  const handleFocusNode = (node: PassiveNode) => {
    focusCameraOn(node.x, node.y, 0.35);
    setHoveredNode(node.id);
  };

  const handleToggleNodeAllocation = (node: PassiveNode) => {
    if (allocatedSet.has(node.id)) {
      refundNode(tree, node.id);
    } else {
      allocateNode(tree, node.id, allocMode, defaultAttribute);
    }
  };

  const handleCreateNewBuild = () => {
    const defaultClass =
      Object.values(tree.classes).find((c) => c.name === 'Sorceress') ??
      Object.values(tree.classes).sort((a, b) => a.integerId - b.integerId)[0];
    const classId = defaultClass?.integerId ?? 7;
    const ascendancyId = defaultClass?.ascendancies[0]?.id ?? '';
    const empty = createEmptyBuild({
      name: 'New Build',
      classId,
      ascendancyId,
      treeVersion: tree.treeVersion,
      upstream: tree.upstreamCommit,
    });
    if (defaultClass) {
      empty.specs[0]!.nodes = [defaultClass.startNodeId];
    }
    const newId = `build-${Date.now()}`;
    setBuild(empty, newId);
  };

  const handleLoadSavedBuild = async (id: string) => {
    const loaded = await platform.builds.load(id);
    if (loaded) {
      setBuild(loaded, id);
    }
  };

  const handleCompareSavedBuild = async (id: string) => {
    const loaded = await platform.builds.load(id);
    if (loaded) {
      const specIndex = Math.min(
        Math.max(0, loaded.activeSpec),
        Math.max(0, loaded.specs.length - 1),
      );
      setPinnedComparison({
        label: loaded.name,
        build: loaded,
        specIndex,
      });
      setCompareModalOpen(true);
    }
  };

  const handleDeleteSavedBuild = async (id: string) => {
    await platform.builds.remove(id);
    await refreshSavedBuilds();
  };

  if (!sidebarOpen) {
    return null;
  }

  const versionMismatch = activeSpec.treeVersion !== tree.treeVersion;
  const unsupportedCount = snapshot?.unsupportedLineCount ?? 0;
  const isTreeTabActive =
    sidebarTab !== 'skills' &&
    sidebarTab !== 'items' &&
    sidebarTab !== 'config' &&
    sidebarTab !== 'power';

  return (
    <aside
      aria-label="Build Planner Sidebar"
      className="flex h-full w-80 shrink-0 flex-col border-r border-zinc-800 bg-zinc-950/95 text-xs text-zinc-200"
    >
      {/* Top Tab Switcher: Tree, Skills, Items, Config, Power */}
      <div
        role="tablist"
        aria-label="Sidebar sections"
        className="grid grid-cols-5 gap-1 border-b border-zinc-800 bg-zinc-950 p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={isTreeTabActive}
          onClick={() => setSidebarTab('tree')}
          className={`inline-flex min-h-7 items-center justify-center gap-1 rounded border px-1 py-1 text-[10px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
            isTreeTabActive
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <GitBranch className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Tree</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'skills'}
          onClick={() => setSidebarTab('skills')}
          className={`inline-flex min-h-7 items-center justify-center gap-1 rounded border px-1 py-1 text-[10px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
            sidebarTab === 'skills'
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Skills</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'items'}
          onClick={() => setSidebarTab('items')}
          className={`inline-flex min-h-7 items-center justify-center gap-1 rounded border px-1 py-1 text-[10px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
            sidebarTab === 'items'
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <Shield className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Items</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'config'}
          onClick={() => setSidebarTab('config')}
          className={`relative inline-flex min-h-7 items-center justify-center gap-1 rounded border px-1 py-1 text-[10px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
            sidebarTab === 'config'
              ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <Sliders className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Config</span>
          {unsupportedCount > 0 && (
            <span
              title={`${unsupportedCount} unsupported modifier line(s)`}
              className="rounded-full bg-amber-500/30 px-1 font-mono text-[9px] text-amber-200"
            >
              {unsupportedCount}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'power'}
          onClick={() => setSidebarTab('power')}
          className={`inline-flex min-h-7 items-center justify-center gap-1 rounded border px-1 py-1 text-[10px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
            sidebarTab === 'power'
              ? 'border-orange-500/60 bg-orange-500/15 text-orange-200'
              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Power</span>
        </button>
      </div>

      {/* 1. Tree Version Warning Banner & Conversion Report */}
      {versionMismatch && (
        <div
          role="alert"
          className="m-3 mb-0 rounded-md border border-amber-500/50 bg-amber-950/40 p-3 text-amber-100"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div className="flex-1 space-y-2">
              <p className="font-semibold text-amber-200">
                Tree Version Mismatch ({activeSpec.treeVersion} → {tree.treeVersion})
              </p>
              <p className="text-[11px] leading-relaxed text-amber-200/80">
                This spec was created for tree version{' '}
                <code className="rounded bg-amber-900/60 px-1 py-0.5 font-mono">
                  {activeSpec.treeVersion}
                </code>{' '}
                while passive tree pack{' '}
                <code className="rounded bg-amber-900/60 px-1 py-0.5 font-mono">
                  {tree.treeVersion}
                </code>{' '}
                is currently loaded.
              </p>
              <button
                type="button"
                onClick={() => convertActiveSpecToTree(tree)}
                className="inline-flex min-h-6 w-full items-center justify-center gap-1.5 rounded border border-amber-400/60 bg-amber-500/20 px-2.5 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Convert to {tree.treeVersion} Tree</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {lastConversionReport && (
        <div
          role="status"
          aria-live="polite"
          className="m-3 mb-0 rounded-md border border-sky-500/40 bg-sky-950/30 p-2.5 text-[11px] text-sky-100"
        >
          <p className="font-semibold text-sky-200">
            Converted {lastConversionReport.previousVersion} → {lastConversionReport.targetVersion}
          </p>
          <p className="mt-0.5 text-sky-200/80">
            Kept <strong>{lastConversionReport.keptCount}</strong> nodes.{' '}
            {lastConversionReport.droppedNodeIds.length > 0 ? (
              <span>
                Dropped {lastConversionReport.droppedNodeIds.length}:{' '}
                <code className="font-mono text-[10px]">
                  {lastConversionReport.droppedNodeIds.join(', ')}
                </code>
              </span>
            ) : (
              <span>No nodes dropped.</span>
            )}
          </p>
        </div>
      )}

      {sidebarTab === 'skills' && skills ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<div className="p-4 text-xs text-zinc-400">Loading panel...</div>}>
            <SkillsPanel skills={skills} snapshot={snapshot} />
          </Suspense>
        </div>
      ) : sidebarTab === 'items' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<div className="p-4 text-xs text-zinc-400">Loading panel...</div>}>
            <ItemsPanel
              tree={tree}
              skills={skills}
              itemsPack={itemsPack}
              snapshot={snapshot}
              platform={platform}
            />
          </Suspense>
        </div>
      ) : sidebarTab === 'config' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<div className="p-4 text-xs text-zinc-400">Loading panel...</div>}>
            <ConfigPanel snapshot={snapshot} />
          </Suspense>
        </div>
      ) : sidebarTab === 'power' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <PowerReportPanel
            tree={tree}
            skills={skills}
            itemsPack={itemsPack}
            platform={platform}
          />
        </div>
      ) : (
        <>
          {/* 2. Node Search & Accessible Keyboard List */}
          <div className="flex min-h-0 flex-1 flex-col border-b border-zinc-800 p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Passive Node Explorer
              </h2>
              <span className="text-[10px] text-zinc-400">
                {filteredNodes.totalCount} matches
              </span>
            </div>

            {/* Search Input */}
            <div className="relative mb-2">
              <label htmlFor={searchInputId} className="sr-only">
                Search passive nodes by name or stat
              </label>
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                id={searchInputId}
                data-search-input="planner-node-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    if (searchQuery) {
                      e.preventDefault();
                      setSearchQuery('');
                    }
                    return;
                  }
                  if (e.key === 'Enter' && filteredNodes.allMatches.length > 0) {
                    e.preventDefault();
                    const matches = filteredNodes.allMatches;
                    const total = matches.length;
                    const curIdx = ((activeSearchMatchIndex % total) + total) % total;
                    let nextIdx = curIdx;
                    if (e.shiftKey) {
                      nextIdx = (((curIdx - 1) % total) + total) % total;
                    } else if (hoveredNodeId === matches[curIdx]!.id) {
                      nextIdx = (curIdx + 1) % total;
                    }
                    const target = matches[nextIdx]!;
                    setActiveSearchMatchIndex(nextIdx);
                    focusCameraOn(target.x, target.y, 0.35);
                    setHoveredNode(target.id);
                  }
                }}
                placeholder={'Search nodes, "phrases", a | b, type:keystone... (/)'}
                className="w-full rounded border border-zinc-800 bg-zinc-900 py-1.5 pl-8 pr-7 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear node search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-zinc-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Filter Pills */}
            <div
              role="group"
              aria-label="Filter passive nodes"
              className="mb-2 grid grid-cols-4 gap-1"
            >
              {FILTER_PILLS.map((pill) => {
                const isActive = activeFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(pill.id)}
                    className={`min-h-6 rounded border px-1.5 py-1 text-[11px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                      isActive
                        ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <p className="mb-1.5 text-[10px] text-zinc-400">
              <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 font-mono text-[9px]">
                Enter
              </kbd>{' '}
              /{' '}
              <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 font-mono text-[9px]">
                Shift+Enter
              </kbd>{' '}
              cycle matches •{' '}
              <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 font-mono text-[9px]">
                Space
              </kbd>{' '}
              allocate
            </p>

            {/* Scrollable Node List (capped to top 80 results) */}
            <ul
              role="list"
              aria-label="Matching passive nodes"
              className="flex-1 space-y-1 overflow-y-auto pr-1"
            >
              {filteredNodes.items.map((node) => {
                const nodeAllocMode = getNodeAllocMode(activeSpec, node.id);
                const badge = formatAllocBadge(nodeAllocMode);
                const isHovered = hoveredNodeId === node.id;
                const attrChoice = node.isAttribute
                  ? getNodeAttributeChoice(activeSpec, node.id)
                  : null;

                const primaryStat =
                  node.stats[0] ??
                  (node.isAttribute
                    ? attrChoice
                      ? `+5 to ${attrChoice.toUpperCase()}`
                      : '+5 to Selected Attribute'
                    : node.type);

                const typeColor =
                  node.type === 'Keystone' || node.isKeystone
                    ? 'text-amber-300'
                    : node.type === 'Notable' || node.isNotable
                      ? 'text-sky-300'
                      : 'text-zinc-200';

                return (
                  <li key={node.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-pressed={nodeAllocMode !== null}
                      onClick={() => handleFocusNode(node)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleFocusNode(node);
                        } else if (e.key === ' ') {
                          e.preventDefault();
                        }
                      }}
                      onKeyUp={(e) => {
                        if (e.key === ' ') {
                          e.preventDefault();
                          handleToggleNodeAllocation(node);
                        }
                      }}
                      className={`group flex w-full cursor-pointer flex-col gap-0.5 rounded border p-2 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                        isHovered
                          ? 'border-amber-500/60 bg-zinc-800/90'
                          : nodeAllocMode !== null
                            ? 'border-amber-500/30 bg-zinc-900/90 hover:border-amber-500/50'
                            : 'border-zinc-800/80 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className={`truncate font-semibold ${typeColor}`}>
                          {node.name || `Node #${node.id}`}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                            {node.type}
                          </span>
                          {badge && (
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] text-zinc-400">{primaryStat}</span>
                        <Crosshair
                          className="h-3 w-3 shrink-0 text-zinc-500 opacity-0 transition group-hover:opacity-100"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  </li>
                );
              })}

              {filteredNodes.items.length === 0 && (
                <li className="py-6 text-center text-zinc-400">
                  No passive nodes match your filter.
                </li>
              )}
            </ul>
          </div>

          {/* 3. Saved Builds Manager */}
          <div className="flex h-48 shrink-0 flex-col p-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Saved Builds
              </h2>
              <button
                type="button"
                onClick={handleCreateNewBuild}
                className="inline-flex min-h-6 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>New Build</span>
              </button>
            </div>

            <ul
              role="list"
              aria-label="Saved builds"
              className="flex-1 space-y-1.5 overflow-y-auto pr-1"
            >
              {savedBuilds.map((item) => {
                const isCurrent = item.id === buildId;
                return (
                  <li
                    key={item.id}
                    className={`flex items-center justify-between gap-2 rounded border p-2 ${
                      isCurrent
                        ? 'border-amber-500/40 bg-amber-950/20'
                        : 'border-zinc-800 bg-zinc-900/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-zinc-200">{item.name}</p>
                      <p className="truncate text-[10px] text-zinc-400">
                        Lv {item.level} {item.ascendancyId || `Class ${item.classId}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCompareSavedBuild(item.id)}
                        aria-label={`Compare current build against ${item.name}`}
                        title={`Compare against ${item.name}`}
                        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded border border-zinc-700 bg-zinc-900 p-1 text-amber-300 hover:border-amber-500/50 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        <GitCompareArrows className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLoadSavedBuild(item.id)}
                        aria-label={`Load build ${item.name}`}
                        className="inline-flex min-h-6 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        <FolderOpen className="h-3 w-3" aria-hidden="true" />
                        <span>Load</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedBuild(item.id)}
                        aria-label={`Delete build ${item.name}`}
                        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 hover:border-red-500/40 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}

              {!loadingBuilds && savedBuilds.length === 0 && (
                <li className="py-4 text-center text-[11px] text-zinc-400">
                  No saved builds yet. Click <strong>Save Build</strong> in the toolbar to store
                  your current build.
                </li>
              )}
            </ul>
          </div>
        </>
      )}
    </aside>
  );
}
