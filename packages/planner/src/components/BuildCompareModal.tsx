import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  calculateBuild,
  type Build,
  type CalcSnapshot,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';
import {
  decodePob2Build,
  parsePob2Xml,
  Pob2CodecError,
} from '@poe2/pob2';
import {
  AlertCircle,
  Download,
  GitCompareArrows,
  Loader2,
  Pin,
  X,
} from 'lucide-react';
import {
  isCalcSupersededError,
  type Platform,
  type SavedBuildSummary,
} from '../platform';
import { useBuildStore } from '../store/buildStore';
import { type ComparisonTarget, useUiStore } from '../store/uiStore';
import {
  computeDefenceDeltas,
  computeOffenceDeltas,
  computePassiveTreeDiff,
  type StatDeltaRow,
} from '../utils/buildCompare';

export interface BuildCompareModalProps {
  tree: PassiveTreePack;
  skills?: SkillsPack | null;
  itemsPack?: ItemsPack | null;
  snapshot?: CalcSnapshot | null;
  platform: Platform;
}

type BaselineMode = 'spec' | 'saved' | 'import';

function formatStatValue(value: number, decimals: number, unit: StatDeltaRow['unit']): string {
  const fixed = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  const num = Number(fixed);
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${formatted}${unit}`;
}

function formatDeltaText(row: StatDeltaRow): { text: string; className: string } {
  const threshold = row.decimals > 0 ? 0.005 : 0.5;
  if (Math.abs(row.absDelta) < threshold) {
    return { text: '0', className: 'text-zinc-500' };
  }

  const sign = row.absDelta > 0 ? '+' : '';
  const absStr = `${sign}${formatStatValue(row.absDelta, row.decimals, row.unit)}`;
  const pctStr =
    row.pctDelta !== null
      ? ` (${row.pctDelta > 0 ? '+' : ''}${row.pctDelta.toFixed(1)}%)`
      : '';

  const isPositiveOutcome = row.invertGood ? row.absDelta < 0 : row.absDelta > 0;
  return {
    text: `${absStr}${pctStr}`,
    className: isPositiveOutcome ? 'text-emerald-300' : 'text-rose-300',
  };
}

function DeltaTableSection({
  caption,
  captionId,
  rows,
}: {
  caption: string;
  captionId: string;
  rows: readonly StatDeltaRow[];
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
      className="overflow-x-auto rounded border border-zinc-800 bg-zinc-900/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
    >
      <table className="w-full border-collapse text-left text-xs">
        <caption
          id={captionId}
          className="border-b border-zinc-800 bg-zinc-950/90 px-3 py-2 text-left text-[11px] font-semibold tracking-wider text-amber-200 uppercase"
        >
          {caption}
        </caption>
        <thead className="sticky top-0 z-10 bg-zinc-950 text-[11px] text-zinc-400">
          <tr>
            <th scope="col" className="border-b border-zinc-800 px-3 py-1.5 font-medium">
              Stat
            </th>
            <th scope="col" className="border-b border-zinc-800 px-3 py-1.5 text-right font-medium">
              Baseline (B)
            </th>
            <th scope="col" className="border-b border-zinc-800 px-3 py-1.5 text-right font-medium">
              Current (A)
            </th>
            <th scope="col" className="border-b border-zinc-800 px-3 py-1.5 text-right font-medium">
              Delta (A − B)
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/70">
          {rows.map((row) => {
            const delta = formatDeltaText(row);
            return (
              <tr key={row.key} className="hover:bg-zinc-900/70">
                <th
                  scope="row"
                  className="sticky left-0 bg-zinc-950/95 px-3 py-1.5 font-medium text-zinc-200 whitespace-nowrap"
                >
                  {row.label}
                </th>
                <td className="px-3 py-1.5 text-right font-mono text-zinc-400 tabular-nums whitespace-nowrap">
                  {formatStatValue(row.baseline, row.decimals, row.unit)}
                </td>
                <td className="px-3 py-1.5 text-right font-mono text-zinc-100 tabular-nums whitespace-nowrap">
                  {formatStatValue(row.current, row.decimals, row.unit)}
                </td>
                <td
                  className={`px-3 py-1.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${delta.className}`}
                >
                  {delta.text}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function BuildCompareModal({
  tree,
  skills,
  itemsPack,
  snapshot,
  platform,
}: BuildCompareModalProps) {
  const build = useBuildStore((s) => s.build);
  const compareModalOpen = useUiStore((s) => s.compareModalOpen);
  const pinnedComparison = useUiStore((s) => s.pinnedComparison);
  const setCompareModalOpen = useUiStore((s) => s.setCompareModalOpen);
  const setPinnedComparison = useUiStore((s) => s.setPinnedComparison);
  const focusCameraOn = useUiStore((s) => s.focusCameraOn);
  const setHoveredNode = useUiStore((s) => s.setHoveredNode);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const calcSeqRef = useRef(0);
  const wasOpenRef = useRef(false);

  const titleId = useId();
  const specSelectId = useId();
  const savedSelectId = useId();
  const savedSpecSelectId = useId();
  const importCodeId = useId();
  const offenceCaptionId = useId();
  const defenceCaptionId = useId();

  const activeSpecIndex = Math.min(Math.max(0, build.activeSpec), build.specs.length - 1);
  const activeSpec = build.specs[activeSpecIndex] ?? build.specs[0]!;

  const [baselineMode, setBaselineMode] = useState<BaselineMode>('spec');
  const [selectedSpecIdx, setSelectedSpecIdx] = useState<number>(() =>
    build.specs.length > 1 ? (activeSpecIndex === 0 ? 1 : 0) : 0,
  );
  const [savedBuilds, setSavedBuilds] = useState<SavedBuildSummary[]>([]);
  const [selectedSavedId, setSelectedSavedId] = useState<string>('');
  const [loadedSavedBuild, setLoadedSavedBuild] = useState<Build | null>(null);
  const [loadedSavedSpecIdx, setLoadedSavedSpecIdx] = useState<number>(0);

  const [importDraft, setImportDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importedBaseline, setImportedBaseline] = useState<ComparisonTarget | null>(null);

  const [baselineSnapshot, setBaselineSnapshot] = useState<CalcSnapshot | null>(null);
  const [isCalculatingBaseline, setIsCalculatingBaseline] = useState(false);

  // Synchronize React store `compareModalOpen` with native `<dialog>` top-layer modal
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (compareModalOpen) {
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [compareModalOpen]);

  // Fallback light-dismiss for runtimes without `<dialog closedby="any">` support
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  // Initialize baseline selection & fetch saved builds when modal opens
  useEffect(() => {
    if (!compareModalOpen) {
      wasOpenRef.current = false;
      return;
    }

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    let cancelled = false;

    const init = async () => {
      if (justOpened) {
        if (pinnedComparison) {
          if (pinnedComparison.build === build) {
            setBaselineMode('spec');
            setSelectedSpecIdx(pinnedComparison.specIndex);
          } else {
            setBaselineMode('saved');
            setLoadedSavedBuild(pinnedComparison.build);
            setLoadedSavedSpecIdx(pinnedComparison.specIndex);
          }
        } else {
          const fallbackSpecIdx =
            build.specs.length > 1 ? (activeSpecIndex === 0 ? 1 : 0) : 0;
          setSelectedSpecIdx(fallbackSpecIdx);
        }
      }

      try {
        const list = await platform.builds.list();
        if (cancelled) return;
        setSavedBuilds(list);
        if (justOpened && pinnedComparison && pinnedComparison.build !== build) {
          const matched = list.find((item) => item.name === pinnedComparison.label);
          if (matched) {
            setSelectedSavedId(matched.id);
          }
        } else if (!selectedSavedId && list.length > 0) {
          const firstSavedId = list[0]!.id;
          setSelectedSavedId(firstSavedId);
          const loaded = await platform.builds.load(firstSavedId);
          if (!cancelled && loaded) {
            setLoadedSavedBuild(loaded);
            setLoadedSavedSpecIdx(
              Math.min(Math.max(0, loaded.activeSpec), Math.max(0, loaded.specs.length - 1)),
            );
          }
        }
      } catch {
        // Ignore storage errors in restricted hosts
      }
    };

    void init();
    return () => {
      cancelled = true;
    };
  }, [compareModalOpen, pinnedComparison, build, activeSpecIndex, platform.builds, selectedSavedId]);

  const handleSelectSavedBuild = async (id: string) => {
    setSelectedSavedId(id);
    if (!id) {
      setLoadedSavedBuild(null);
      return;
    }
    const loaded = await platform.builds.load(id);
    if (loaded) {
      setLoadedSavedBuild(loaded);
      setLoadedSavedSpecIdx(
        Math.min(Math.max(0, loaded.activeSpec), Math.max(0, loaded.specs.length - 1)),
      );
    }
  };

  const handleLoadImportedBaseline = () => {
    setImportError(null);
    const trimmed = importDraft.trim();
    if (!trimmed) {
      setImportError('Paste a PoB 2 Share Code or raw <PathOfBuilding2> XML.');
      return;
    }
    try {
      const parsed = trimmed.startsWith('<')
        ? parsePob2Xml(trimmed)
        : decodePob2Build(trimmed);
      const specIndex = Math.min(
        Math.max(0, parsed.activeSpec),
        Math.max(0, parsed.specs.length - 1),
      );
      setImportedBaseline({
        label: parsed.name || 'Imported Baseline',
        build: parsed,
        specIndex,
      });
    } catch (err) {
      if (err instanceof Pob2CodecError) {
        setImportError(`[${err.code}] ${err.message}`);
      } else if (err instanceof Error) {
        setImportError(err.message);
      } else {
        setImportError('Failed to decode PoB 2 share code / XML.');
      }
    }
  };

  const activeTarget = useMemo<ComparisonTarget | null>(() => {
    if (baselineMode === 'spec') {
      const idx = Math.min(Math.max(0, selectedSpecIdx), Math.max(0, build.specs.length - 1));
      const spec = build.specs[idx];
      if (!spec) return null;
      return {
        label: spec.title || `Spec ${idx + 1}`,
        build,
        specIndex: idx,
      };
    }

    if (baselineMode === 'saved') {
      if (!loadedSavedBuild) return null;
      const idx = Math.min(
        Math.max(0, loadedSavedSpecIdx),
        Math.max(0, loadedSavedBuild.specs.length - 1),
      );
      const specTitle = loadedSavedBuild.specs[idx]?.title;
      return {
        label:
          loadedSavedBuild.specs.length > 1 && specTitle
            ? `${loadedSavedBuild.name} (${specTitle})`
            : loadedSavedBuild.name,
        build: loadedSavedBuild,
        specIndex: idx,
      };
    }

    return importedBaseline;
  }, [
    baselineMode,
    selectedSpecIdx,
    build,
    loadedSavedBuild,
    loadedSavedSpecIdx,
    importedBaseline,
  ]);

  const currentSnapshot = useMemo<CalcSnapshot | null>(() => {
    if (snapshot) return snapshot;
    if (!skills) return null;
    try {
      return calculateBuild(build, tree, skills, itemsPack ?? undefined);
    } catch {
      return null;
    }
  }, [snapshot, build, tree, skills, itemsPack]);

  // Calculate baseline snapshot whenever modal is open and activeTarget changes
  useEffect(() => {
    if (!compareModalOpen || !activeTarget || !skills) {
      setBaselineSnapshot(null);
      setIsCalculatingBaseline(false);
      return;
    }

    let cancelled = false;
    const seq = ++calcSeqRef.current;
    setIsCalculatingBaseline(true);

    const baselineBuildForCalc: Build = {
      ...activeTarget.build,
      activeSpec: activeTarget.specIndex,
    };

    const run = async () => {
      try {
        const result = platform.calc
          ? await platform.calc.calculateBuild(
              baselineBuildForCalc,
              tree,
              skills,
              itemsPack ?? undefined,
            )
          : calculateBuild(baselineBuildForCalc, tree, skills, itemsPack ?? undefined);
        if (!cancelled && seq === calcSeqRef.current) {
          setBaselineSnapshot(result);
        }
      } catch (err) {
        if (cancelled || isCalcSupersededError(err)) return;
        setBaselineSnapshot(null);
      } finally {
        if (!cancelled && seq === calcSeqRef.current) {
          setIsCalculatingBaseline(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [compareModalOpen, activeTarget, tree, skills, itemsPack, platform.calc]);

  const treeDiff = useMemo(() => {
    if (!activeTarget) return null;
    const baseSpec =
      activeTarget.build.specs[activeTarget.specIndex] ?? activeTarget.build.specs[0];
    if (!baseSpec) return null;
    return computePassiveTreeDiff(tree, activeSpec, baseSpec);
  }, [tree, activeSpec, activeTarget]);

  const offenceRows = useMemo(() => {
    if (!currentSnapshot || !baselineSnapshot) return [];
    return computeOffenceDeltas(currentSnapshot, baselineSnapshot);
  }, [currentSnapshot, baselineSnapshot]);

  const defenceRows = useMemo(() => {
    if (!currentSnapshot || !baselineSnapshot) return [];
    return computeDefenceDeltas(currentSnapshot, baselineSnapshot);
  }, [currentSnapshot, baselineSnapshot]);

  const isCurrentTargetPinned = Boolean(
    pinnedComparison &&
      activeTarget &&
      pinnedComparison.label === activeTarget.label &&
      pinnedComparison.specIndex === activeTarget.specIndex &&
      pinnedComparison.build.name === activeTarget.build.name,
  );

  const handleTogglePin = () => {
    if (!activeTarget) return;
    if (isCurrentTargetPinned) {
      setPinnedComparison(null);
    } else {
      setPinnedComparison(activeTarget);
    }
  };

  const handleJumpToNode = (nodeId: number) => {
    const node = tree.nodes[String(nodeId)];
    if (!node) return;
    focusCameraOn(node.x, node.y, 0.35);
    setHoveredNode(node.id);
    setCompareModalOpen(false);
  };

  const handleDialogClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    setCompareModalOpen(false);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleDialogClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="m-auto max-h-[90vh] w-[95vw] max-w-4xl flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 p-0 text-xs text-zinc-100 shadow-2xl open:flex"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-4 border-b border-zinc-800 bg-zinc-950 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <GitCompareArrows className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <div>
            <h1 id={titleId} className="text-sm font-semibold text-amber-200">
              Compare Builds & Tree Specs
            </h1>
            <p className="text-[11px] text-zinc-400">
              Comparing <strong>Current (A)</strong>: {build.name} ({activeSpec.title || `Spec ${activeSpecIndex + 1}`})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!activeTarget}
            aria-pressed={isCurrentTargetPinned}
            onClick={handleTogglePin}
            className={`inline-flex min-h-7 items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 disabled:opacity-40 ${
              isCurrentTargetPinned
                ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-500/50 hover:text-amber-200'
            }`}
          >
            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isCurrentTargetPinned ? 'Pinned on Canvas' : 'Pin Tree Diff on Canvas'}</span>
          </button>

          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close comparison dialog"
            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {/* Baseline Selector Controls */}
        <section
          aria-label="Baseline selector"
          className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
              Baseline Target (B)
            </span>
            <div role="group" aria-label="Baseline source" className="inline-flex gap-1">
              {(
                [
                  { id: 'spec', label: 'Current Build Spec' },
                  { id: 'saved', label: 'Saved Build' },
                  { id: 'import', label: 'PoB 2 Code / XML' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={baselineMode === tab.id}
                  onClick={() => setBaselineMode(tab.id)}
                  className={`rounded border px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    baselineMode === tab.id
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {baselineMode === 'spec' && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={specSelectId} className="text-[11px] font-medium text-zinc-300">
                Compare against Spec:
              </label>
              <select
                id={specSelectId}
                autoFocus
                value={selectedSpecIdx}
                onChange={(e) => setSelectedSpecIdx(Number(e.target.value) || 0)}
                className="min-w-56 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                {build.specs.map((spec, idx) => (
                  <option key={idx} value={idx}>
                    {spec.title || `Spec ${idx + 1}`} ({spec.nodes.length} nodes)
                    {idx === activeSpecIndex ? ' [Current]' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {baselineMode === 'saved' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor={savedSelectId} className="text-[11px] font-medium text-zinc-300">
                  Saved Build:
                </label>
                <select
                  id={savedSelectId}
                  value={selectedSavedId}
                  onChange={(e) => void handleSelectSavedBuild(e.target.value)}
                  className="min-w-52 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <option value="">Select a saved build...</option>
                  {savedBuilds.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} (Lv {item.level} {item.ascendancyId || `Class ${item.classId}`})
                    </option>
                  ))}
                </select>
              </div>

              {loadedSavedBuild && loadedSavedBuild.specs.length > 0 && (
                <div className="flex items-center gap-2">
                  <label
                    htmlFor={savedSpecSelectId}
                    className="text-[11px] font-medium text-zinc-300"
                  >
                    Spec:
                  </label>
                  <select
                    id={savedSpecSelectId}
                    value={loadedSavedSpecIdx}
                    onChange={(e) => setLoadedSavedSpecIdx(Number(e.target.value) || 0)}
                    className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                  >
                    {loadedSavedBuild.specs.map((sp, idx) => (
                      <option key={idx} value={idx}>
                        {sp.title || `Spec ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {savedBuilds.length === 0 && !loadedSavedBuild && (
                <span className="text-[11px] text-zinc-400">
                  No saved builds found yet — use Save Build in the toolbar or import a PoB 2 code.
                </span>
              )}
            </div>
          )}

          {baselineMode === 'import' && (
            <div className="space-y-2">
              <label htmlFor={importCodeId} className="block text-[11px] font-medium text-zinc-300">
                Paste PoB 2 Share Code or Raw XML
              </label>
              <div className="flex gap-2">
                <textarea
                  id={importCodeId}
                  rows={2}
                  value={importDraft}
                  onChange={(e) => {
                    setImportDraft(e.target.value);
                    if (importError) setImportError(null);
                  }}
                  placeholder="Paste share code (eNrt...) or <PathOfBuilding2> XML..."
                  className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                />
                <button
                  type="button"
                  onClick={handleLoadImportedBaseline}
                  className="inline-flex shrink-0 items-center gap-1.5 self-start rounded border border-amber-500/60 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Load Baseline</span>
                </button>
              </div>
              {importError && (
                <div
                  role="alert"
                  className="flex items-center gap-1.5 rounded border border-red-500/50 bg-red-950/40 px-2.5 py-1.5 text-[11px] text-red-200"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                  <span>{importError}</span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Passive Tree Diff Summary */}
        {treeDiff && activeTarget && (
          <section
            aria-label="Passive tree diff summary"
            className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold tracking-wider text-zinc-300 uppercase">
                Passive Tree Diff (vs {activeTarget.label})
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300">
                  +{treeDiff.addedNodeIds.length} Added
                </span>
                <span className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-300">
                  -{treeDiff.removedNodeIds.length} Removed
                </span>
                <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-zinc-300">
                  {treeDiff.sharedNodeIds.length} Shared
                </span>
                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">
                  Net {treeDiff.netPointDelta >= 0 ? '+' : ''}
                  {treeDiff.netPointDelta} pts
                </span>
              </div>
            </div>

            {(treeDiff.addedKeystonesAndNotables.length > 0 ||
              treeDiff.removedKeystonesAndNotables.length > 0) && (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {treeDiff.addedKeystonesAndNotables.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-semibold text-emerald-300 uppercase">
                      + Added Keystones & Notables
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {treeDiff.addedKeystonesAndNotables.map((entry) => (
                        <button
                          key={`add-${entry.id}`}
                          type="button"
                          onClick={() => handleJumpToNode(entry.id)}
                          className="rounded border border-emerald-500/40 bg-emerald-950/40 px-2 py-0.5 text-[11px] text-emerald-200 transition hover:bg-emerald-900/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                        >
                          {entry.type === 'Keystone' ? '★ ' : ''}
                          {entry.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {treeDiff.removedKeystonesAndNotables.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-semibold text-rose-300 uppercase">
                      - Removed Keystones & Notables
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {treeDiff.removedKeystonesAndNotables.map((entry) => (
                        <button
                          key={`rem-${entry.id}`}
                          type="button"
                          onClick={() => handleJumpToNode(entry.id)}
                          className="rounded border border-rose-500/40 bg-rose-950/40 px-2 py-0.5 text-[11px] text-rose-200 transition hover:bg-rose-900/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                        >
                          {entry.type === 'Keystone' ? '★ ' : ''}
                          {entry.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Loading / Empty / Stat Delta Tables */}
        {isCalculatingBaseline && (
          <div className="flex items-center justify-center gap-2 py-8 text-zinc-300">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" aria-hidden="true" />
            <span>Calculating baseline snapshot...</span>
          </div>
        )}

        {!isCalculatingBaseline && !activeTarget && (
          <p className="rounded border border-zinc-800 bg-zinc-900/40 px-4 py-6 text-center text-zinc-400">
            Select a spec, saved build, or load a PoB 2 share code above to compare stats.
          </p>
        )}

        {!isCalculatingBaseline && activeTarget && currentSnapshot && baselineSnapshot && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <DeltaTableSection
              caption="Offence Deltas"
              captionId={offenceCaptionId}
              rows={offenceRows}
            />
            <DeltaTableSection
              caption="Defence & Pool Deltas"
              captionId={defenceCaptionId}
              rows={defenceRows}
            />
          </div>
        )}
      </div>
    </dialog>
  );
}
