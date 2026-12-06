import React, { useId, useMemo, useState } from 'react';
import {
  type AllocMode,
  type AttributeChoice,
  type ClassDef,
  type PassiveTreePack,
  countAllocNodes,
  getActiveAscendancy,
  getActiveClass,
} from '@poe2/core';
import {
  AlertTriangle,
  Check,
  FileCode2,
  GitCompareArrows,
  Image as ImageIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Undo2,
} from 'lucide-react';
import type { Platform } from '../platform';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface TopToolbarProps {
  tree: PassiveTreePack;
  platform: Platform;
}

const ALLOC_MODES: ReadonlyArray<{
  mode: AllocMode;
  label: string;
  dotClass: string;
  activeClass: string;
}> = [
  {
    mode: 0,
    label: 'Global',
    dotClass: 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]',
    activeClass: 'bg-amber-500/20 text-amber-200 border-amber-500/60',
  },
  {
    mode: 1,
    label: 'Weapon Set I',
    dotClass: 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]',
    activeClass: 'bg-red-500/20 text-red-200 border-red-500/60',
  },
  {
    mode: 2,
    label: 'Weapon Set II',
    dotClass: 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]',
    activeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/60',
  },
];

const ATTRIBUTE_CHOICES: ReadonlyArray<{
  attr: AttributeChoice;
  label: string;
  dotClass: string;
  activeClass: string;
}> = [
  {
    attr: 'int',
    label: 'Int',
    dotClass: 'bg-sky-400',
    activeClass: 'bg-sky-500/20 text-sky-200 border-sky-500/60',
  },
  {
    attr: 'dex',
    label: 'Dex',
    dotClass: 'bg-emerald-400',
    activeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/60',
  },
  {
    attr: 'str',
    label: 'Str',
    dotClass: 'bg-red-400',
    activeClass: 'bg-red-500/20 text-red-200 border-red-500/60',
  },
];

export function TopToolbar({ tree, platform }: TopToolbarProps) {
  const buildId = useBuildStore((s) => s.buildId);
  const build = useBuildStore((s) => s.build);
  const setBuildName = useBuildStore((s) => s.setBuildName);
  const setLevel = useBuildStore((s) => s.setLevel);
  const setActiveSpec = useBuildStore((s) => s.setActiveSpec);
  const addSpec = useBuildStore((s) => s.addSpec);
  const setClassAndAscendancy = useBuildStore((s) => s.setClassAndAscendancy);
  const setActiveWeaponSet = useBuildStore((s) => s.setActiveWeaponSet);
  const resetActiveSpecNodes = useBuildStore((s) => s.resetActiveSpecNodes);

  const allocMode = useUiStore((s) => s.allocMode);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  const pinnedComparison = useUiStore((s) => s.pinnedComparison);
  const treeArtEnabled = useUiStore((s) => s.treeArtEnabled);
  const setAllocMode = useUiStore((s) => s.setAllocMode);
  const setDefaultAttribute = useUiStore((s) => s.setDefaultAttribute);
  const setImportModalOpen = useUiStore((s) => s.setImportModalOpen);
  const setCompareModalOpen = useUiStore((s) => s.setCompareModalOpen);
  const setSidebarOpen = useUiStore((s) => s.setSidebarOpen);
  const toggleTreeArt = useUiStore((s) => s.toggleTreeArt);

  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const nameInputId = useId();
  const levelInputId = useId();
  const classSelectId = useId();
  const ascendancySelectId = useId();
  const specSelectId = useId();

  const activeSpecIndex = Math.min(Math.max(0, build.activeSpec), build.specs.length - 1);
  const activeSpec = build.specs[activeSpecIndex] ?? build.specs[0]!;

  const sortedClasses = useMemo<ClassDef[]>(() => {
    return Object.values(tree.classes).sort((a, b) => a.integerId - b.integerId);
  }, [tree.classes]);

  const activeClass = useMemo<ClassDef | undefined>(() => {
    const direct = getActiveClass(tree, activeSpec);
    if (direct) return direct;
    if (activeSpec.ascendancyId) {
      const byAsc = sortedClasses.find((cls) =>
        cls.ascendancies.some(
          (a) =>
            a.id === activeSpec.ascendancyId ||
            a.name === activeSpec.ascendancyId ||
            a.internalId === activeSpec.ascendancyId,
        ),
      );
      if (byAsc) return byAsc;
    }
    return sortedClasses[0];
  }, [tree, activeSpec, sortedClasses]);

  const activeAscendancy = useMemo(() => {
    return getActiveAscendancy(tree, activeSpec, activeClass);
  }, [tree, activeSpec, activeClass]);

  const usage = useMemo(() => {
    return countAllocNodes(tree, activeSpec);
  }, [tree, activeSpec]);

  const handleClassChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextClassId = Number(e.target.value);
    const nextClass = sortedClasses.find((c) => c.integerId === nextClassId);
    const defaultAscId = nextClass?.ascendancies[0]?.id ?? '';
    setClassAndAscendancy(tree, nextClassId, defaultAscId);
  };

  const handleAscendancyChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextAscId = e.target.value;
    const classId = activeClass?.integerId ?? activeSpec.classId;
    setClassAndAscendancy(tree, classId, nextAscId);
  };

  const handleAllocModeSelect = (mode: AllocMode) => {
    setAllocMode(mode);
    if (mode === 1 || mode === 2) {
      setActiveWeaponSet(mode);
    }
  };

  const handleSaveBuild = async () => {
    try {
      setSaveStatus('saving');
      await platform.builds.save(buildId, build);
      setSaveStatus('saved');
      setTimeout(() => {
        setSaveStatus((prev) => (prev === 'saved' ? 'idle' : prev));
      }, 2000);
    } catch {
      setSaveStatus('error');
      setTimeout(() => {
        setSaveStatus((prev) => (prev === 'error' ? 'idle' : prev));
      }, 3000);
    }
  };

  return (
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/95 px-3 py-2 text-xs text-zinc-200 backdrop-blur-sm">
      {/* Left section: Sidebar toggle, Build Name, Level, Class, Ascendancy, Spec */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-pressed={sidebarOpen}
          aria-label="Toggle sidebar panel"
          className="inline-flex min-h-6 min-w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        >
          {sidebarOpen ? (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {/* Build Name */}
        <div className="flex items-center gap-1.5">
          <label htmlFor={nameInputId} className="sr-only">
            Build Name
          </label>
          <input
            id={nameInputId}
            type="text"
            value={build.name}
            onChange={(e) => setBuildName(e.target.value)}
            aria-label="Build Name"
            className="w-44 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-100 focus:border-amber-500/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          />
        </div>

        {/* Level */}
        <div className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5">
          <label htmlFor={levelInputId} className="text-[11px] font-medium text-zinc-400">
            Lv
          </label>
          <input
            id={levelInputId}
            type="number"
            min={1}
            max={100}
            value={build.level}
            onChange={(e) => setLevel(Number(e.target.value) || 1)}
            className="w-12 bg-transparent py-0.5 text-center text-xs font-semibold text-amber-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          />
        </div>

        {/* Class Selector */}
        <div className="flex items-center gap-1">
          <label htmlFor={classSelectId} className="sr-only">
            Character Class
          </label>
          <select
            id={classSelectId}
            aria-label="Character Class"
            value={activeClass?.integerId ?? activeSpec.classId}
            onChange={handleClassChange}
            className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            {sortedClasses.map((cls) => (
              <option key={cls.integerId} value={cls.integerId}>
                {cls.name}
              </option>
            ))}
          </select>
        </div>

        {/* Ascendancy Selector */}
        <div className="flex items-center gap-1">
          <label htmlFor={ascendancySelectId} className="sr-only">
            Ascendancy
          </label>
          <select
            id={ascendancySelectId}
            aria-label="Ascendancy"
            value={activeAscendancy?.id ?? activeSpec.ascendancyId ?? ''}
            onChange={handleAscendancyChange}
            className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs font-medium text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            <option value="">None</option>
            {(activeClass?.ascendancies ?? []).map((asc) => (
              <option key={asc.id} value={asc.id}>
                {asc.name}
              </option>
            ))}
          </select>
        </div>

        {/* Tree Spec Selector + New Spec button */}
        <div className="flex items-center gap-1">
          <label htmlFor={specSelectId} className="sr-only">
            Tree Spec
          </label>
          <select
            id={specSelectId}
            aria-label="Tree Spec"
            value={activeSpecIndex}
            onChange={(e) => setActiveSpec(Number(e.target.value))}
            className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            {build.specs.map((spec, idx) => (
              <option key={idx} value={idx}>
                {spec.title || `Spec ${idx + 1}`}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => addSpec()}
            className="inline-flex min-h-6 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            <span>+ New Spec</span>
          </button>
        </div>
      </div>

      {/* Center section: Allocation Mode + Default Travel Attribute */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Allocation Mode Selector */}
        <div
          role="group"
          aria-label="Allocation Mode"
          className="inline-flex items-center rounded border border-zinc-800 bg-zinc-900/90 p-0.5"
        >
          {ALLOC_MODES.map(({ mode, label, dotClass, activeClass }) => {
            const isActive = allocMode === mode;
            const shortcut = mode === 0 ? '0' : mode === 1 ? '1' : '2';
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleAllocModeSelect(mode)}
                title={`${label} allocation mode (Shortcut: ${shortcut})`}
                className={`inline-flex min-h-6 items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                  isActive
                    ? activeClass
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
                <span>{label}</span>
                <kbd className="rounded bg-zinc-950/70 px-1 text-[9px] font-mono text-zinc-400">
                  {shortcut}
                </kbd>
              </button>
            );
          })}
        </div>

        {/* Active Weapon Set Quick Swap */}
        <button
          type="button"
          onClick={() => setActiveWeaponSet(build.activeWeaponSet === 2 ? 1 : 2)}
          aria-pressed={build.activeWeaponSet === 2}
          title="Toggle Active Weapon Set I / II (Shortcut: X)"
          className={`inline-flex min-h-6 items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
            build.activeWeaponSet === 2
              ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
              : 'border-red-500/60 bg-red-500/20 text-red-200 hover:bg-red-500/30'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              build.activeWeaponSet === 2 ? 'bg-emerald-400' : 'bg-red-400'
            }`}
            aria-hidden="true"
          />
          <span>{build.activeWeaponSet === 2 ? 'Active: Set II' : 'Active: Set I'}</span>
          <kbd className="rounded bg-zinc-950/70 px-1 text-[9px] font-mono text-zinc-300">
            X
          </kbd>
        </button>

        {/* Default Travel Attribute Selector */}
        <div
          role="group"
          aria-label="Default Travel Attribute"
          className="inline-flex items-center gap-0.5 rounded border border-zinc-800 bg-zinc-900/90 p-0.5"
        >
          <span className="px-1.5 text-[10px] uppercase tracking-wider text-zinc-400">
            Travel +5:
          </span>
          {ATTRIBUTE_CHOICES.map(({ attr, label, dotClass, activeClass }) => {
            const isActive = defaultAttribute === attr;
            return (
              <button
                key={attr}
                type="button"
                aria-pressed={isActive}
                onClick={() => setDefaultAttribute(attr)}
                className={`inline-flex min-h-6 items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
                  isActive
                    ? activeClass
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right section: Point Budgets + Undo/Redo/Reset + Import/Export + Save */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Point Budget Counters */}
        <div className="flex flex-wrap items-center gap-1.5 rounded border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-[11px]">
          <span
            className={`font-medium ${
              usage.overNormalBudget ? 'font-bold text-red-400' : 'text-amber-200'
            }`}
          >
            Passives: {usage.normalPassives} / {usage.usedMax}
          </span>
          <span className="text-zinc-700" aria-hidden="true">
            |
          </span>
          <span
            className={`font-medium ${
              usage.overWeaponSet1Budget ? 'font-bold text-red-400' : 'text-red-300'
            }`}
          >
            Set I: {usage.weaponSet1Used} / {usage.weaponSetMax}
          </span>
          <span className="text-zinc-700" aria-hidden="true">
            |
          </span>
          <span
            className={`font-medium ${
              usage.overWeaponSet2Budget ? 'font-bold text-red-400' : 'text-emerald-300'
            }`}
          >
            Set II: {usage.weaponSet2Used} / {usage.weaponSetMax}
          </span>
          <span className="text-zinc-700" aria-hidden="true">
            |
          </span>
          <span
            className={`font-medium ${
              usage.overAscendancyBudget ? 'font-bold text-red-400' : 'text-purple-300'
            }`}
          >
            Ascendancy: {usage.ascUsed} / {usage.ascMax}
          </span>

          {usage.weaponSetMismatchWarning && (
            <span
              className="ml-1 inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
              title="Weapon Set I and Weapon Set II have different point counts"
            >
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              <span>Set I ≠ II</span>
            </span>
          )}

          {/* Screen-reader polite live region announcing point usage changes */}
          <span aria-live="polite" aria-atomic="true" className="sr-only">
            {`Passives: ${usage.normalPassives} of ${usage.usedMax}, Set I: ${usage.weaponSet1Used} of ${usage.weaponSetMax}, Set II: ${usage.weaponSet2Used} of ${usage.weaponSetMax}, Ascendancy: ${usage.ascUsed} of ${usage.ascMax}${
              usage.weaponSetMismatchWarning ? ', Warning: Weapon Set point mismatch' : ''
            }`}
          </span>
        </div>

        {/* Art / Vector Mode Toggle & Undo / Redo / Reset Tree */}
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={toggleTreeArt}
            aria-pressed={treeArtEnabled}
            title={
              treeArtEnabled
                ? 'Showing original PoE 2 tree & ascendancy artwork (click for schematic vector mode)'
                : 'Showing schematic vector mode (click for original PoE 2 artwork)'
            }
            className={`inline-flex min-h-6 items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400 ${
              treeArtEnabled
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
            }`}
          >
            <ImageIcon className="h-3 w-3" aria-hidden="true" />
            <span>{treeArtEnabled ? 'Art' : 'Vector'}</span>
          </button>
          <button
            type="button"
            onClick={() => useBuildStore.temporal.getState().undo()}
            aria-label="Undo"
            className="inline-flex min-h-6 min-w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => useBuildStore.temporal.getState().redo()}
            aria-label="Redo"
            className="inline-flex min-h-6 min-w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => resetActiveSpecNodes(tree)}
            className="inline-flex min-h-6 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-red-500/50 hover:bg-red-950/40 hover:text-red-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset Tree</span>
          </button>
        </div>

        {/* Compare, Import / Export PoB 2 & Save Build */}
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCompareModalOpen(true)}
            title="Compare builds or tree specs"
            className="inline-flex min-h-6 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-amber-500/50 hover:bg-zinc-800 hover:text-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            <GitCompareArrows className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            <span>Compare</span>
            {pinnedComparison && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-400"
                aria-label="Tree diff pinned"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex min-h-6 items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:border-amber-400/70 hover:bg-amber-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import / Export PoB 2</span>
          </button>

          <button
            type="button"
            onClick={handleSaveBuild}
            className="inline-flex min-h-6 items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:border-emerald-400/70 hover:bg-emerald-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-400"
          >
            {saveStatus === 'saved' ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{saveStatus === 'saving' ? 'Saving...' : 'Save Build'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
