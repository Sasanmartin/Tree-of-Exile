import { create } from 'zustand';
import type { AllocMode, AttributeChoice, Build } from '@poe2/core';

export interface ComparisonTarget {
  label: string;
  build: Build;
  specIndex: number;
}

export interface CameraTarget {
  x: number;
  y: number;
  zoom?: number;
  nonce: number;
}

export interface AttributePopoverTarget {
  nodeId: number;
  screenX: number;
  screenY: number;
}

export type SidebarTab = 'tree' | 'skills' | 'items' | 'config' | 'power' | 'builds';

export type PowerReportMetric = 'dps' | 'ehp' | 'life' | 'es' | 'mana';

export interface PowerNodeScore {
  nodeId: number;
  pathLength: number;
  dpsDelta: number;
  ehpDelta: number;
  lifeDelta: number;
  esDelta: number;
  manaDelta: number;
}

export interface UiStoreState {
  allocMode: AllocMode;
  defaultAttribute: AttributeChoice;
  searchQuery: string;
  activeSearchMatchIndex: number;
  hoveredNodeId: number | null;
  hoverScreenPos: { x: number; y: number } | null;
  attributePopover: AttributePopoverTarget | null;
  jewelPopover: AttributePopoverTarget | null;
  importModalOpen: boolean;
  compareModalOpen: boolean;
  pinnedComparison: ComparisonTarget | null;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  activeBreakdownStat: string | null;
  cameraTarget: CameraTarget | null;
  treeArtEnabled: boolean;
  powerReportMetric: PowerReportMetric;
  powerHeatmapEnabled: boolean;
  powerNodeScores: Record<number, PowerNodeScore>;

  setAllocMode: (mode: AllocMode) => void;
  setDefaultAttribute: (attr: AttributeChoice) => void;
  setSearchQuery: (query: string) => void;
  setActiveSearchMatchIndex: (index: number) => void;
  stepSearchMatch: (delta: 1 | -1, total: number) => void;
  setHoveredNode: (nodeId: number | null, screenPos?: { x: number; y: number } | null) => void;
  openAttributePopover: (target: AttributePopoverTarget | null) => void;
  openJewelPopover: (target: AttributePopoverTarget | null) => void;
  setImportModalOpen: (open: boolean) => void;
  setCompareModalOpen: (open: boolean) => void;
  setPinnedComparison: (target: ComparisonTarget | null) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setActiveBreakdownStat: (stat: string | null) => void;
  focusCameraOn: (x: number, y: number, zoom?: number) => void;
  setTreeArtEnabled: (enabled: boolean) => void;
  toggleTreeArt: () => void;
  setPowerReportMetric: (metric: PowerReportMetric) => void;
  setPowerHeatmapEnabled: (enabled: boolean) => void;
  setPowerNodeScores: (scores: Record<number, PowerNodeScore>) => void;
  clearPowerNodeScores: () => void;
}

const TREE_ART_STORAGE_KEY = 'poe2-planner:tree-art-enabled';

function readInitialTreeArtEnabled(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(TREE_ART_STORAGE_KEY);
      if (raw === 'false') return false;
      if (raw === 'true') return true;
    }
  } catch {
    // ignore storage access failures
  }
  return true;
}

export const useUiStore = create<UiStoreState>((set) => ({
  allocMode: 0,
  defaultAttribute: 'int',
  searchQuery: '',
  activeSearchMatchIndex: 0,
  hoveredNodeId: null,
  hoverScreenPos: null,
  attributePopover: null,
  jewelPopover: null,
  importModalOpen: false,
  compareModalOpen: false,
  pinnedComparison: null,
  sidebarOpen: true,
  sidebarTab: 'tree',
  activeBreakdownStat: null,
  cameraTarget: null,
  treeArtEnabled: readInitialTreeArtEnabled(),
  powerReportMetric: 'dps',
  powerHeatmapEnabled: false,
  powerNodeScores: {},

  setAllocMode: (allocMode) => set({ allocMode }),
  setDefaultAttribute: (defaultAttribute) => set({ defaultAttribute }),
  setSearchQuery: (searchQuery) => set({ searchQuery, activeSearchMatchIndex: 0 }),
  setActiveSearchMatchIndex: (activeSearchMatchIndex) => set({ activeSearchMatchIndex }),
  stepSearchMatch: (delta, total) =>
    set((state) => ({
      activeSearchMatchIndex:
        total <= 0 ? 0 : (((state.activeSearchMatchIndex + delta) % total) + total) % total,
    })),
  setHoveredNode: (hoveredNodeId, hoverScreenPos = null) =>
    set({ hoveredNodeId, hoverScreenPos }),
  openAttributePopover: (attributePopover) => set({ attributePopover }),
  openJewelPopover: (jewelPopover) => set({ jewelPopover }),
  setImportModalOpen: (importModalOpen) => set({ importModalOpen }),
  setCompareModalOpen: (compareModalOpen) => set({ compareModalOpen }),
  setPinnedComparison: (pinnedComparison) => set({ pinnedComparison }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setActiveBreakdownStat: (activeBreakdownStat) => set({ activeBreakdownStat }),
  focusCameraOn: (x, y, zoom) =>
    set((state) => ({
      cameraTarget: { x, y, zoom, nonce: (state.cameraTarget?.nonce ?? 0) + 1 },
    })),
  setTreeArtEnabled: (treeArtEnabled) => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(TREE_ART_STORAGE_KEY, String(treeArtEnabled));
      }
    } catch {
      // ignore storage access failures
    }
    set({ treeArtEnabled });
  },
  toggleTreeArt: () =>
    set((state) => {
      const next = !state.treeArtEnabled;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(TREE_ART_STORAGE_KEY, String(next));
        }
      } catch {
        // ignore storage access failures
      }
      return { treeArtEnabled: next };
    }),
  setPowerReportMetric: (powerReportMetric) => set({ powerReportMetric }),
  setPowerHeatmapEnabled: (powerHeatmapEnabled) => set({ powerHeatmapEnabled }),
  setPowerNodeScores: (powerNodeScores) => set({ powerNodeScores }),
  clearPowerNodeScores: () => set({ powerNodeScores: {} }),
}));
