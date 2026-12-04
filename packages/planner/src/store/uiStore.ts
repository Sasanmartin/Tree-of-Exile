import { create } from 'zustand';
import type { AllocMode, AttributeChoice } from '@poe2/core';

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
  hoveredNodeId: number | null;
  hoverScreenPos: { x: number; y: number } | null;
  attributePopover: AttributePopoverTarget | null;
  jewelPopover: AttributePopoverTarget | null;
  importModalOpen: boolean;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  activeBreakdownStat: string | null;
  cameraTarget: CameraTarget | null;
  powerReportMetric: PowerReportMetric;
  powerHeatmapEnabled: boolean;
  powerNodeScores: Record<number, PowerNodeScore>;

  setAllocMode: (mode: AllocMode) => void;
  setDefaultAttribute: (attr: AttributeChoice) => void;
  setSearchQuery: (query: string) => void;
  setHoveredNode: (nodeId: number | null, screenPos?: { x: number; y: number } | null) => void;
  openAttributePopover: (target: AttributePopoverTarget | null) => void;
  openJewelPopover: (target: AttributePopoverTarget | null) => void;
  setImportModalOpen: (open: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setActiveBreakdownStat: (stat: string | null) => void;
  focusCameraOn: (x: number, y: number, zoom?: number) => void;
  setPowerReportMetric: (metric: PowerReportMetric) => void;
  setPowerHeatmapEnabled: (enabled: boolean) => void;
  setPowerNodeScores: (scores: Record<number, PowerNodeScore>) => void;
  clearPowerNodeScores: () => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  allocMode: 0,
  defaultAttribute: 'int',
  searchQuery: '',
  hoveredNodeId: null,
  hoverScreenPos: null,
  attributePopover: null,
  jewelPopover: null,
  importModalOpen: false,
  sidebarOpen: true,
  sidebarTab: 'tree',
  activeBreakdownStat: null,
  cameraTarget: null,
  powerReportMetric: 'dps',
  powerHeatmapEnabled: false,
  powerNodeScores: {},

  setAllocMode: (allocMode) => set({ allocMode }),
  setDefaultAttribute: (defaultAttribute) => set({ defaultAttribute }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setHoveredNode: (hoveredNodeId, hoverScreenPos = null) =>
    set({ hoveredNodeId, hoverScreenPos }),
  openAttributePopover: (attributePopover) => set({ attributePopover }),
  openJewelPopover: (jewelPopover) => set({ jewelPopover }),
  setImportModalOpen: (importModalOpen) => set({ importModalOpen }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setActiveBreakdownStat: (activeBreakdownStat) => set({ activeBreakdownStat }),
  focusCameraOn: (x, y, zoom) =>
    set((state) => ({
      cameraTarget: { x, y, zoom, nonce: (state.cameraTarget?.nonce ?? 0) + 1 },
    })),
  setPowerReportMetric: (powerReportMetric) => set({ powerReportMetric }),
  setPowerHeatmapEnabled: (powerHeatmapEnabled) => set({ powerHeatmapEnabled }),
  setPowerNodeScores: (powerNodeScores) => set({ powerNodeScores }),
  clearPowerNodeScores: () => set({ powerNodeScores: {} }),
}));
