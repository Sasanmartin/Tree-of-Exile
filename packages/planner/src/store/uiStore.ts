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

export interface UiStoreState {
  allocMode: AllocMode;
  defaultAttribute: AttributeChoice;
  searchQuery: string;
  hoveredNodeId: number | null;
  hoverScreenPos: { x: number; y: number } | null;
  attributePopover: AttributePopoverTarget | null;
  importModalOpen: boolean;
  sidebarOpen: boolean;
  cameraTarget: CameraTarget | null;

  setAllocMode: (mode: AllocMode) => void;
  setDefaultAttribute: (attr: AttributeChoice) => void;
  setSearchQuery: (query: string) => void;
  setHoveredNode: (nodeId: number | null, screenPos?: { x: number; y: number } | null) => void;
  openAttributePopover: (target: AttributePopoverTarget | null) => void;
  setImportModalOpen: (open: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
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
  cameraTarget: null,

  setAllocMode: (allocMode) => set({ allocMode }),
  setDefaultAttribute: (defaultAttribute) => set({ defaultAttribute }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setHoveredNode: (hoveredNodeId, hoverScreenPos = null) =>
    set({ hoveredNodeId, hoverScreenPos }),
  openAttributePopover: (attributePopover) => set({ attributePopover }),
  setImportModalOpen: (importModalOpen) => set({ importModalOpen }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  focusCameraOn: (x, y, zoom) =>
    set((state) => ({
      cameraTarget: { x, y, zoom, nonce: (state.cameraTarget?.nonce ?? 0) + 1 },
    })),
}));
