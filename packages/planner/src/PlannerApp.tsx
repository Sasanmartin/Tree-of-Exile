import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  type CalcSnapshot,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
  calculateBuild,
  getActiveClass,
} from '@poe2/core';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import {
  type GameData,
  type Platform,
  isCalcSupersededError,
} from './platform';
import { useBuildStore } from './store/buildStore';
import { useUiStore } from './store/uiStore';
import { TopToolbar } from './components/TopToolbar';
import { SidebarPanel } from './components/SidebarPanel';
import { PassiveTreeCanvas } from './components/PassiveTreeCanvas';
import { StatsBreakdownBar } from './components/StatsBreakdownBar';

const ImportExportModal = React.lazy(() =>
  import('./components/ImportExportModal').then((m) => ({
    default: m.ImportExportModal,
  })),
);
const BuildCompareModal = React.lazy(() =>
  import('./components/BuildCompareModal').then((m) => ({
    default: m.BuildCompareModal,
  })),
);

export interface PlannerAppProps {
  platform: Platform;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function PlannerApp({ platform }: PlannerAppProps) {
  const build = useBuildStore((s) => s.build);
  const importModalOpen = useUiStore((s) => s.importModalOpen);
  const compareModalOpen = useUiStore((s) => s.compareModalOpen);
  const [tree, setTree] = useState<PassiveTreePack | null>(null);
  const [skills, setSkills] = useState<SkillsPack | null>(null);
  const [itemsPack, setItemsPack] = useState<ItemsPack | null>(null);
  const [snapshot, setSnapshot] = useState<CalcSnapshot | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const calcSeqRef = useRef(0);
  const hasSnapshotRef = useRef(false);

  const loadPacks = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data: GameData = await (platform.repo.loadPack?.('0_5') ??
        (async () => {
          const [loadedTree, loadedSkills, loadedItems] = await Promise.all([
            platform.repo.loadTreePack('0_5'),
            platform.repo.loadSkillsPack
              ? platform.repo.loadSkillsPack('0_5').catch(() => null)
              : Promise.resolve(null),
            platform.repo.loadItemsPack
              ? platform.repo.loadItemsPack('0_5').catch(() => null)
              : Promise.resolve(null),
          ]);
          return {
            version: '0_5',
            tree: loadedTree,
            skills: loadedSkills,
            items: loadedItems,
          };
        })());

      if (seq !== loadSeqRef.current) return;

      // Ensure the initial starter spec's classId is valid in the loaded tree pack
      const state = useBuildStore.getState();
      const activeSpec =
        state.build.specs[state.build.activeSpec] ?? state.build.specs[0];
      if (activeSpec && !getActiveClass(data.tree, activeSpec)) {
        const classes = Object.values(data.tree.classes).sort(
          (a, b) => a.integerId - b.integerId,
        );
        const byAsc = activeSpec.ascendancyId
          ? classes.find((cls) =>
              cls.ascendancies.some(
                (a) =>
                  a.id === activeSpec.ascendancyId ||
                  a.name === activeSpec.ascendancyId ||
                  a.internalId === activeSpec.ascendancyId,
              ),
            )
          : undefined;
        const resolvedClass = byAsc ?? classes[0];
        if (resolvedClass) {
          state.setClassAndAscendancy(
            data.tree,
            resolvedClass.integerId,
            activeSpec.ascendancyId || resolvedClass.ascendancies[0]?.id || '',
          );
          useBuildStore.temporal.getState().clear();
        }
      }
      setTree(data.tree);
      setSkills(data.skills);
      setItemsPack(data.items);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load passive tree pack 0_5.',
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [platform.repo]);

  useEffect(() => {
    void loadPacks();
  }, [loadPacks]);

  // Run live calculations whenever `build`, `tree`, `skills`, or `itemsPack` changes
  useEffect(() => {
    if (!tree || !skills) return;
    let cancelled = false;
    const seq = ++calcSeqRef.current;
    setIsCalculating(true);

    const run = async () => {
      try {
        const nextSnapshot = platform.calc
          ? await platform.calc.calculateBuild(
              build,
              tree,
              skills,
              itemsPack ?? undefined,
            )
          : calculateBuild(build, tree, skills, itemsPack ?? undefined);
        if (!cancelled && seq === calcSeqRef.current) {
          hasSnapshotRef.current = true;
          setSnapshot(nextSnapshot);
        }
      } catch (err) {
        if (cancelled || isCalcSupersededError(err)) {
          return;
        }
        // Ignore transient calculation errors
      } finally {
        if (!cancelled && seq === calcSeqRef.current) {
          setIsCalculating(false);
        }
      }
    };

    const delayMs = hasSnapshotRef.current ? 40 : 0;
    const timer = setTimeout(() => {
      if (!cancelled) {
        void run();
      }
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [build, tree, skills, itemsPack, platform.calc]);

  // Global keyboard shortcuts: Undo (Ctrl/Meta+Z), Redo (Ctrl+Y / Ctrl/Meta+Shift+Z), Search (/ or Ctrl/Meta+F)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const editable = isEditableElement(e.target);
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Search focus: Ctrl/Meta+F or '/' (when not typing in an input)
      if ((mod && key === 'f') || (!mod && !editable && e.key === '/')) {
        e.preventDefault();
        const ui = useUiStore.getState();
        if (!ui.sidebarOpen) {
          ui.setSidebarOpen(true);
        }
        if (ui.sidebarTab !== 'tree') {
          ui.setSidebarTab('tree');
        }
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>(
            'input[data-search-input="planner-node-search"]',
          );
          if (input) {
            input.focus();
            input.select();
          }
        });
        return;
      }

      if (editable) return;

      // Redo: Ctrl+Y or Ctrl/Meta+Shift+Z
      if ((mod && key === 'y') || (mod && e.shiftKey && key === 'z')) {
        e.preventDefault();
        useBuildStore.temporal.getState().redo();
        return;
      }

      // Undo: Ctrl/Meta+Z (without Shift)
      if (mod && !e.shiftKey && key === 'z') {
        e.preventDefault();
        useBuildStore.temporal.getState().undo();
        return;
      }

      if (!mod && !e.altKey) {
        if (key === '0') {
          e.preventDefault();
          useUiStore.getState().setAllocMode(0);
          return;
        }
        if (key === '1') {
          e.preventDefault();
          useUiStore.getState().setAllocMode(1);
          useBuildStore.getState().setActiveWeaponSet(1);
          return;
        }
        if (key === '2') {
          e.preventDefault();
          useUiStore.getState().setAllocMode(2);
          useBuildStore.getState().setActiveWeaponSet(2);
          return;
        }
        if (key === 'x') {
          e.preventDefault();
          const curSet = useBuildStore.getState().build.activeWeaponSet;
          const nextSet: 1 | 2 = curSet === 2 ? 1 : 2;
          useBuildStore.getState().setActiveWeaponSet(nextSet);
          const curMode = useUiStore.getState().allocMode;
          if (curMode === 1 || curMode === 2) {
            useUiStore.getState().setAllocMode(nextSet);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  if (loading) {
    return (
      <main className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-zinc-950 text-zinc-200">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" aria-hidden="true" />
        <p className="text-sm font-medium text-zinc-300">
          Loading Path of Exile 2 Passive Tree, Skills & Items (0.5)...
        </p>
      </main>
    );
  }

  if (error || !tree) {
    return (
      <main className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-zinc-950 p-6 text-zinc-200">
        <div
          role="alert"
          className="flex max-w-md flex-col items-center gap-3 rounded-lg border border-red-500/40 bg-red-950/30 p-6 text-center"
        >
          <AlertCircle className="h-8 w-8 text-red-400" aria-hidden="true" />
          <h1 className="text-base font-semibold text-red-200">
            Unable to Load Passive Tree Pack
          </h1>
          <p className="text-xs text-red-200/80">{error ?? 'Tree pack unavailable.'}</p>
          <button
            type="button"
            onClick={() => void loadPacks()}
            className="inline-flex min-h-6 items-center gap-1.5 rounded border border-red-400/50 bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-100 transition hover:bg-red-500/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <TopToolbar tree={tree} platform={platform} />
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <SidebarPanel
          tree={tree}
          skills={skills}
          itemsPack={itemsPack}
          snapshot={snapshot}
          platform={platform}
        />
        <main className="relative min-h-0 flex-1 overflow-hidden">
          <PassiveTreeCanvas
            tree={tree}
            skills={skills}
            itemsPack={itemsPack}
            platform={platform}
            snapshot={snapshot}
          />
        </main>
      </div>
      <StatsBreakdownBar snapshot={snapshot} isCalculating={isCalculating} />
      {importModalOpen && (
        <Suspense fallback={null}>
          <ImportExportModal platform={platform} />
        </Suspense>
      )}
      {compareModalOpen && (
        <Suspense fallback={null}>
          <BuildCompareModal
            tree={tree}
            skills={skills}
            itemsPack={itemsPack}
            snapshot={snapshot}
            platform={platform}
          />
        </Suspense>
      )}
    </div>
  );
}
