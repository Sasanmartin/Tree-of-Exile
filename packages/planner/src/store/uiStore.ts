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

export type SidebarTab = 'tree' | 'skills' | 'items' | 'builds';

export interface UiStoreState {
  allocMode: AllocMode;
  defaultAttribute: AttributeChoice;
  searchQuery: string;
  hoveredNodeId: number | null;
  hoverScreenPos: { x: number; y: number } | null;
  attributePopover: AttributePopoverTarget | null;
  importModalOpen: boolean;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  activeBreakdownStat: string | null;
  cameraTarget: CameraTarget | null;

  setAllocMode: (mode: AllocMode) => void;
  setDefaultAttribute: (attr: AttributeChoice) => void;
  setSearchQuery: (query: string) => void;
  setHoveredNode: (nodeId: number | null, screenPos?: { x: number; y: number } | null) => void;
  openAttributePopover: (target: AttributePopoverTarget | null) => void;
  setImportModalOpen: (open: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setActiveBreakdownStat: (stat: string | null) => void;
  focusCameraOn: (x: number, y: number, zoom?: number) => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  allocMode: 0,
  defaultAttribute: 'int',
  searchQuery: '',
  hoveredNodeId: null,
  hoverScreenPos: null,
  attributePopover: null,
  importModalOpen: false,
  sidebarOpen: true,
  sidebarTab: 'tree',
  activeBreakdownStat: null,
  cameraTarget: null,

  setAllocMode: (allocMode) => set({ allocMode }),
  setDefaultAttribute: (defaultAttribute) => set({ defaultAttribute }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setHoveredNode: (hoveredNodeId, hoverScreenPos = null) =>
    set({ hoveredNodeId, hoverScreenPos }),
  openAttributePopover: (attributePopover) => set({ attributePopover }),
  setImportModalOpen: (importModalOpen) => set({ importModalOpen }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setActiveBreakdownStat: (activeBreakdownStat) => set({ activeBreakdownStat }),
  focusCameraOn: (x, y, zoom) =>
    set((state) => ({
      cameraTarget: { x, y, zoom, nonce: (state.cameraTarget?.nonce ?? 0) + 1 },
    })),
}));
