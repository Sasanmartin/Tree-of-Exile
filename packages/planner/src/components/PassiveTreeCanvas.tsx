import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, GitCompareArrows, Search, X } from 'lucide-react';
import {
  type AllocMode,
  type AscendancyDef,
  type AttributeChoice,
  type CalcSnapshot,
  type ClassDef,
  type ItemsPack,
  type NodeDeltaCandidate,
  type PassiveNode,
  type PassiveTreePack,
  type SkillsPack,
  type TreeSpec,
  calculateNodeDeltas,
  getActiveAscendancy,
  getActiveClass,
  getAllocationPath,
  getAscendancyStartNodeId,
  getCascadeRefundNodes,
  getDefaultAttributeForClass,
  getDisconnectedAllocatableSources,
  getEffectiveAllocMode,
  getNodeAllocMode,
  getNodeAttributeChoice,
  getNodesInJewelRadius,
  parseItem,
  resolveJewelRadiusDef,
  resolveSwitchableNode,
  type ResolvedJewelRadius,
} from '@poe2/core';
import type { Platform } from '../platform';
import { useBuildStore } from '../store/buildStore';
import {
  type PowerNodeScore,
  type PowerReportMetric,
  useUiStore,
} from '../store/uiStore';
import { matchesNodeQuery, parseNodeQuery, sortMatchedNodes } from '../utils/nodeSearch';
import { computePassiveTreeDiff } from '../utils/buildCompare';
import { type HoveredNodeDeltaState, NodeTooltip } from './NodeTooltip';
import { AttributeNodePopover } from './AttributeNodePopover';
import { JewelSocketPopover } from './JewelSocketPopover';

export interface PassiveTreeCanvasProps {
  tree: PassiveTreePack;
  skills?: SkillsPack | null;
  itemsPack?: ItemsPack | null;
  platform?: Platform;
  snapshot?: CalcSnapshot | null;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(34, 211, 238, ${alpha})`;
}

function getMetricDelta(
  score: PowerNodeScore,
  metric: PowerReportMetric,
): number {
  switch (metric) {
    case 'dps':
      return score.dpsDelta;
    case 'ehp':
      return score.ehpDelta;
    case 'life':
      return score.lifeDelta;
    case 'es':
      return score.esDelta;
    case 'mana':
      return score.manaDelta;
  }
}

function getHeatmapHaloColor(intensity: number): string {
  const clamped = Math.max(0, Math.min(1, intensity));
  if (clamped >= 0.7) {
    return `rgba(249, 115, 22, ${(0.55 + clamped * 0.35).toFixed(2)})`;
  }
  if (clamped >= 0.35) {
    return `rgba(245, 158, 11, ${(0.45 + clamped * 0.35).toFixed(2)})`;
  }
  return `rgba(16, 185, 129, ${(0.35 + clamped * 0.35).toFixed(2)})`;
}

const MIN_ZOOM = 0.03;
const MAX_ZOOM = 1.5;
const DEFAULT_ZOOM = 0.18;

interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

interface CanvasDimensions {
  cssWidth: number;
  cssHeight: number;
  physWidth: number;
  physHeight: number;
}

function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

function getNodeRadius(node: PassiveNode): number {
  if (node.type === 'ClassStart') return 42;
  if (node.type === 'AscendClassStart' || node.isAscendancyStart) return 32;
  if (node.type === 'Keystone' || node.isKeystone) return 34;
  if (node.type === 'Notable' || node.isNotable) return 24;
  if (node.type === 'Socket' || node.isJewelSocket) return 24;
  if (node.isAttribute) return 18;
  return 15;
}

function getEffectiveAscendancyName(
  tree: PassiveTreePack,
  spec: TreeSpec,
  node: PassiveNode,
): string | undefined {
  if (node.isSwitchable && node.switchableOptions) {
    const resolved = resolveSwitchableNode(tree, spec, node);
    if (resolved?.ascendancyName) {
      return resolved.ascendancyName;
    }
  }
  return node.ascendancyName;
}

function isNodeVisible(
  tree: PassiveTreePack,
  spec: TreeSpec,
  activeAsc: AscendancyDef | undefined,
  allocatedSet: ReadonlySet<number>,
  node: PassiveNode,
): boolean {
  if (node.type === 'OnlyImage' || node.isOnlyImage) {
    return false;
  }

  const ascName = getEffectiveAscendancyName(tree, spec, node);
  if (!ascName) {
    return true;
  }

  if (allocatedSet.has(node.id)) {
    return true;
  }

  if (activeAsc) {
    if (
      ascName === activeAsc.name ||
      ascName === activeAsc.id ||
      ascName === activeAsc.internalId
    ) {
      return true;
    }
  }

  if (spec.ascendancyId && ascName === spec.ascendancyId) {
    return true;
  }

  if (spec.secondaryAscendancyId > 0) {
    const secName = tree.secondaryAscendancies[spec.secondaryAscendancyId - 1];
    if (secName && ascName === secName) {
      return true;
    }
  }

  return false;
}

function getClassStartCoords(
  tree: PassiveTreePack,
  activeClass: ClassDef | undefined,
): { x: number; y: number } {
  if (activeClass) {
    const startNode = tree.nodes[String(activeClass.startNodeId)];
    if (startNode) {
      return { x: startNode.x, y: startNode.y };
    }
  }
  return { x: 0, y: 0 };
}

export function PassiveTreeCanvas({
  tree,
  skills,
  itemsPack,
  platform,
  snapshot,
}: PassiveTreeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const build = useBuildStore((s) => s.build);
  const allocateNode = useBuildStore((s) => s.allocateNode);
  const refundNode = useBuildStore((s) => s.refundNode);

  const allocMode = useUiStore((s) => s.allocMode);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);
  const searchQuery = useUiStore((s) => s.searchQuery);
  const activeSearchMatchIndex = useUiStore((s) => s.activeSearchMatchIndex);
  const hoveredNodeId = useUiStore((s) => s.hoveredNodeId);
  const jewelPopover = useUiStore((s) => s.jewelPopover);
  const cameraTarget = useUiStore((s) => s.cameraTarget);
  const pinnedComparison = useUiStore((s) => s.pinnedComparison);
  const powerHeatmapEnabled = useUiStore((s) => s.powerHeatmapEnabled);
  const powerReportMetric = useUiStore((s) => s.powerReportMetric);
  const powerNodeScores = useUiStore((s) => s.powerNodeScores);
  const setSearchQuery = useUiStore((s) => s.setSearchQuery);
  const setActiveSearchMatchIndex = useUiStore((s) => s.setActiveSearchMatchIndex);
  const setCompareModalOpen = useUiStore((s) => s.setCompareModalOpen);
  const setPinnedComparison = useUiStore((s) => s.setPinnedComparison);
  const setHoveredNode = useUiStore((s) => s.setHoveredNode);
  const focusCameraOn = useUiStore((s) => s.focusCameraOn);
  const openAttributePopover = useUiStore((s) => s.openAttributePopover);
  const openJewelPopover = useUiStore((s) => s.openJewelPopover);

  const [hoveredDelta, setHoveredDelta] = useState<HoveredNodeDeltaState | null>(null);
  const hoveredDeltaNonceRef = useRef(0);

  const spec = build.specs[build.activeSpec] ?? build.specs[0]!;
  const activeWeaponSet: 1 | 2 =
    snapshot?.activeWeaponSet ?? (build.activeWeaponSet === 2 ? 2 : 1);
  const activeClass = useMemo(() => getActiveClass(tree, spec), [tree, spec]);
  const activeAsc = useMemo(
    () => getActiveAscendancy(tree, spec, activeClass),
    [tree, spec, activeClass],
  );

  const [camera, setCamera] = useState<CameraState>(() => {
    const start = getClassStartCoords(tree, activeClass);
    return { x: start.x, y: start.y, zoom: DEFAULT_ZOOM };
  });

  const [dimensions, setDimensions] = useState<CanvasDimensions>({
    cssWidth: 800,
    cssHeight: 600,
    physWidth: 800,
    physHeight: 600,
  });

  // Recenter camera when active class changes
  const prevClassIdRef = useRef<number>(spec.classId);
  useEffect(() => {
    if (prevClassIdRef.current !== spec.classId) {
      prevClassIdRef.current = spec.classId;
      const start = getClassStartCoords(tree, activeClass);
      setCamera((prev) => ({ x: start.x, y: start.y, zoom: prev.zoom }));
    }
  }, [spec.classId, tree, activeClass]);

  // React to cameraTarget changes from useUiStore
  const lastCameraNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (cameraTarget && cameraTarget.nonce !== lastCameraNonceRef.current) {
      lastCameraNonceRef.current = cameraTarget.nonce;
      setCamera((prev) => ({
        x: cameraTarget.x,
        y: cameraTarget.y,
        zoom: cameraTarget.zoom !== undefined ? clampZoom(cameraTarget.zoom) : prev.zoom,
      }));
    }
  }, [cameraTarget]);

  // High-DPI ResizeObserver (created once on mount, outside render loop)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;

      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const dpc = entry.devicePixelContentBoxSize;
      const firstDpc = dpc && dpc.length > 0 ? dpc[0] : undefined;

      const physWidth = Math.max(
        1,
        firstDpc ? firstDpc.inlineSize : Math.round(entry.contentRect.width * dpr),
      );
      const physHeight = Math.max(
        1,
        firstDpc ? firstDpc.blockSize : Math.round(entry.contentRect.height * dpr),
      );
      const cssWidth = Math.max(1, entry.contentRect.width);
      const cssHeight = Math.max(1, entry.contentRect.height);

      if (canvas.width !== physWidth || canvas.height !== physHeight) {
        canvas.width = physWidth;
        canvas.height = physHeight;
      }

      setDimensions({ cssWidth, cssHeight, physWidth, physHeight });
    });

    const supportsDevicePixelBox =
      typeof ResizeObserverEntry !== 'undefined' &&
      'devicePixelContentBoxSize' in ResizeObserverEntry.prototype;

    if (supportsDevicePixelBox) {
      try {
        observer.observe(canvas, { box: 'device-pixel-content-box' });
      } catch {
        observer.observe(canvas);
      }
    } else {
      observer.observe(canvas);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  // Precompute allocated mode map (including active start nodes)
  const allocatedModeMap = useMemo(() => {
    const map = new Map<number, AllocMode>();
    const ws1Set = new Set(spec.weaponSet1);
    const ws2Set = new Set(spec.weaponSet2);

    if (activeClass) {
      map.set(activeClass.startNodeId, 0);
    }
    if (activeAsc?.startNodeId !== undefined) {
      map.set(activeAsc.startNodeId, 0);
    } else if (spec.ascendancyId) {
      const ascStartId = getAscendancyStartNodeId(tree, spec.ascendancyId);
      if (ascStartId !== undefined) {
        map.set(ascStartId, 0);
      }
    }

    for (const nodeId of spec.nodes) {
      const node = tree.nodes[String(nodeId)];
      if (!node || node.type === 'OnlyImage' || node.isOnlyImage) continue;
      const rawMode: AllocMode = ws1Set.has(nodeId) ? 1 : ws2Set.has(nodeId) ? 2 : 0;
      map.set(nodeId, getEffectiveAllocMode(node, rawMode));
    }
    return map;
  }, [tree, spec, activeClass, activeAsc]);

  const allocatedSet = useMemo(() => new Set(allocatedModeMap.keys()), [allocatedModeMap]);

  // Pinned comparison diff (+Added / -Removed)
  const { pinnedTreeDiff, addedDiffSet, removedDiffSet } = useMemo(() => {
    if (!pinnedComparison) {
      return {
        pinnedTreeDiff: null,
        addedDiffSet: new Set<number>(),
        removedDiffSet: new Set<number>(),
      };
    }
    const baseSpec =
      pinnedComparison.build.specs[pinnedComparison.specIndex] ?? pinnedComparison.build.specs[0];
    if (!baseSpec) {
      return {
        pinnedTreeDiff: null,
        addedDiffSet: new Set<number>(),
        removedDiffSet: new Set<number>(),
      };
    }
    const diff = computePassiveTreeDiff(tree, spec, baseSpec);
    return {
      pinnedTreeDiff: diff,
      addedDiffSet: new Set(diff.addedNodeIds),
      removedDiffSet: new Set(diff.removedNodeIds),
    };
  }, [tree, spec, pinnedComparison]);

  // Visible nodes list for current class & ascendancy
  const visibleNodes = useMemo(() => {
    const list: PassiveNode[] = [];
    for (const node of Object.values(tree.nodes)) {
      if (
        isNodeVisible(tree, spec, activeAsc, allocatedSet, node) ||
        (removedDiffSet.has(node.id) && !(node.type === 'OnlyImage' || node.isOnlyImage))
      ) {
        list.push(node);
      }
    }
    return list;
  }, [tree, spec, activeAsc, allocatedSet, removedDiffSet]);

  const visibleNodeIdSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes],
  );

  const maxHeatmapGain = useMemo(() => {
    if (!powerHeatmapEnabled) return 0;
    let max = 0;
    for (const score of Object.values(powerNodeScores)) {
      const val = getMetricDelta(score, powerReportMetric);
      if (val > max) max = val;
    }
    return max;
  }, [powerHeatmapEnabled, powerNodeScores, powerReportMetric]);

  const disconnectedSources = useMemo(
    () => getDisconnectedAllocatableSources(tree, spec, build.items, itemsPack ?? undefined),
    [tree, spec, build.items, itemsPack],
  );

  const activeRadiusOverlays = useMemo(() => {
    const overlays: Array<{
      resolved: ResolvedJewelRadius;
      centerX: number;
      centerY: number;
      inRadiusIds: Set<number>;
    }> = [];
    for (const [socketIdStr, itemId] of Object.entries(spec.sockets ?? {})) {
      const socketNodeId = Number(socketIdStr);
      if (!Number.isFinite(socketNodeId) || !allocatedModeMap.has(socketNodeId)) continue;
      if (!visibleNodeIdSet.has(socketNodeId)) continue;
      const stored = build.items?.[String(itemId)];
      if (!stored?.raw) continue;
      const parsed = parseItem(stored.raw, itemsPack ?? undefined, `Jewel ${socketNodeId}`);
      const resolved = resolveJewelRadiusDef(tree, socketNodeId, parsed);
      if (!resolved) continue;
      const centerNode = tree.nodes[String(resolved.centerNodeId)];
      if (!centerNode) continue;
      const nodesInRadius = getNodesInJewelRadius(tree, resolved.centerNodeId, resolved);
      overlays.push({
        resolved,
        centerX: centerNode.x,
        centerY: centerNode.y,
        inRadiusIds: new Set(nodesInRadius.all.map((n) => n.id)),
      });
    }
    return overlays;
  }, [tree, spec.sockets, allocatedModeMap, visibleNodeIdSet, build.items, itemsPack]);

  const focusedSocketId = useMemo(() => {
    if (jewelPopover?.nodeId !== undefined && jewelPopover?.nodeId !== null) {
      return jewelPopover.nodeId;
    }
    if (hoveredNodeId !== null && spec.sockets?.[String(hoveredNodeId)] !== undefined) {
      return hoveredNodeId;
    }
    return null;
  }, [jewelPopover, hoveredNodeId, spec.sockets]);

  const highlightedRadiusColorByNodeId = useMemo(() => {
    const map = new Map<number, string>();
    if (focusedSocketId === null) return map;
    const overlay = activeRadiusOverlays.find((o) => o.resolved.socketNodeId === focusedSocketId);
    if (!overlay) return map;
    for (const id of overlay.inRadiusIds) {
      map.set(id, overlay.resolved.color);
    }
    return map;
  }, [activeRadiusOverlays, focusedSocketId]);

  // Hover Path & Refund Previews (only recomputed when hoveredNodeId, spec, or allocMode changes)
  const { previewPathIds, previewRefundIds, previewPathSet, previewRefundSet } = useMemo(() => {
    if (hoveredNodeId === null) {
      return {
        previewPathIds: [] as number[],
        previewRefundIds: [] as number[],
        previewPathSet: new Set<number>(),
        previewRefundSet: new Set<number>(),
      };
    }

    const isAllocated = getNodeAllocMode(spec, hoveredNodeId) !== null;
    if (isAllocated) {
      const refundIds = getCascadeRefundNodes(
        tree,
        spec,
        hoveredNodeId,
        disconnectedSources,
      );
      return {
        previewPathIds: [] as number[],
        previewRefundIds: refundIds,
        previewPathSet: new Set<number>(),
        previewRefundSet: new Set<number>(refundIds),
      };
    } else {
      const pathIds = getAllocationPath(
        tree,
        spec,
        hoveredNodeId,
        allocMode,
        disconnectedSources,
      );
      return {
        previewPathIds: pathIds,
        previewRefundIds: [] as number[],
        previewPathSet: new Set<number>(pathIds),
        previewRefundSet: new Set<number>(),
      };
    }
  }, [tree, spec, hoveredNodeId, allocMode, disconnectedSources]);

  // Lazy debounced hovered-node delta computation using worker-cached cloneCalcEnv
  useEffect(() => {
    const nonce = ++hoveredDeltaNonceRef.current;

    if (hoveredNodeId === null || !skills) {
      setHoveredDelta(null);
      return;
    }

    const hoveredNode = tree.nodes[String(hoveredNodeId)];
    if (
      !hoveredNode ||
      hoveredNode.type === 'OnlyImage' ||
      hoveredNode.isOnlyImage ||
      hoveredNode.type === 'ClassStart' ||
      hoveredNode.type === 'AscendClassStart' ||
      hoveredNode.isAscendancyStart
    ) {
      setHoveredDelta(null);
      return;
    }

    const isAllocated = previewRefundIds.length > 0;
    const isReachableAdd = previewPathIds.length > 0;
    if (!isAllocated && !isReachableAdd) {
      setHoveredDelta(null);
      return;
    }

    const pointCost = isAllocated ? previewRefundIds.length : previewPathIds.length;
    const candidate: NodeDeltaCandidate = isAllocated
      ? { nodeId: hoveredNodeId, action: 'remove', pathNodeIds: previewRefundIds }
      : { nodeId: hoveredNodeId, action: 'add', pathNodeIds: previewPathIds };

    setHoveredDelta((prev) => ({
      nodeId: hoveredNodeId,
      pointCost,
      loading: true,
      result: prev?.nodeId === hoveredNodeId ? prev.result : null,
      baseline: snapshot ?? prev?.baseline ?? null,
    }));

    let cancelled = false;
    const timer = setTimeout(() => {
      const run = async () => {
        try {
          const report = platform?.calc?.calculateNodeDeltas
            ? await platform.calc.calculateNodeDeltas(
                build,
                [candidate],
                tree,
                skills,
                itemsPack ?? undefined,
              )
            : calculateNodeDeltas(
                build,
                [candidate],
                tree,
                skills,
                itemsPack ?? undefined,
              );
          if (cancelled || hoveredDeltaNonceRef.current !== nonce) return;
          setHoveredDelta({
            nodeId: hoveredNodeId,
            pointCost,
            loading: false,
            result: report.results[0] ?? null,
            baseline: report.baseline,
          });
        } catch {
          if (cancelled || hoveredDeltaNonceRef.current !== nonce) return;
          setHoveredDelta((prev) =>
            prev?.nodeId === hoveredNodeId ? { ...prev, loading: false } : prev,
          );
        }
      };
      void run();
    }, 60);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    hoveredNodeId,
    build,
    tree,
    skills,
    itemsPack,
    platform,
    snapshot,
    previewPathIds,
    previewRefundIds,
  ]);

  // Search Matches
  const parsedSearchQuery = useMemo(() => parseNodeQuery(searchQuery), [searchQuery]);

  const orderedSearchMatches = useMemo(() => {
    if (parsedSearchQuery.isEmpty) return [] as PassiveNode[];

    const matches: PassiveNode[] = [];
    for (const rawNode of visibleNodes) {
      if (
        rawNode.type === 'OnlyImage' ||
        rawNode.isOnlyImage ||
        rawNode.type === 'ClassStart' ||
        rawNode.type === 'AscendClassStart' ||
        rawNode.isAscendancyStart
      ) {
        continue;
      }
      const resolved = rawNode.isSwitchable
        ? (resolveSwitchableNode(tree, spec, rawNode) ?? rawNode)
        : rawNode;
      if (matchesNodeQuery(resolved, parsedSearchQuery, allocatedSet)) {
        matches.push(resolved);
      }
    }
    return sortMatchedNodes(matches);
  }, [tree, spec, visibleNodes, parsedSearchQuery, allocatedSet]);

  const searchMatchSet = useMemo(
    () => new Set(orderedSearchMatches.map((n) => n.id)),
    [orderedSearchMatches],
  );
  const safeSearchMatchIndex =
    orderedSearchMatches.length > 0
      ? ((activeSearchMatchIndex % orderedSearchMatches.length) + orderedSearchMatches.length) %
        orderedSearchMatches.length
      : 0;
  const activeMatchNode =
    orderedSearchMatches.length > 0 ? orderedSearchMatches[safeSearchMatchIndex]! : null;

  const handleCycleSearchMatch = useCallback(
    (delta: 1 | -1) => {
      if (orderedSearchMatches.length === 0) return;
      const total = orderedSearchMatches.length;
      const nextIndex = (((safeSearchMatchIndex + delta) % total) + total) % total;
      const target = orderedSearchMatches[nextIndex]!;
      setActiveSearchMatchIndex(nextIndex);
      focusCameraOn(target.x, target.y, Math.max(camera.zoom, 0.32));
      setHoveredNode(target.id);
    },
    [
      orderedSearchMatches,
      safeSearchMatchIndex,
      setActiveSearchMatchIndex,
      focusCameraOn,
      camera.zoom,
      setHoveredNode,
    ],
  );

  // Coordinate conversions
  const screenToWorld = useCallback(
    (screenX: number, screenY: number): { x: number; y: number } => {
      return {
        x: (screenX - dimensions.cssWidth / 2) / camera.zoom + camera.x,
        y: (screenY - dimensions.cssHeight / 2) / camera.zoom + camera.y,
      };
    },
    [camera, dimensions.cssWidth, dimensions.cssHeight],
  );

  // Hit-testing in world coordinates
  const findNodeAtScreenPos = useCallback(
    (clientX: number, clientY: number): PassiveNode | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const world = screenToWorld(localX, localY);

      const hitPadding = Math.max(4, 6 / camera.zoom);
      let bestNode: PassiveNode | null = null;
      let bestDist = Infinity;

      for (const node of visibleNodes) {
        const radius = getNodeRadius(node) + hitPadding;
        const dx = world.x - node.x;
        const dy = world.y - node.y;
        if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue;
        const dist = Math.hypot(dx, dy);
        if (dist <= radius && dist < bestDist) {
          bestDist = dist;
          bestNode = node;
        }
      }

      return bestNode;
    },
    [visibleNodes, screenToWorld, camera.zoom],
  );

  // Wheel zoom toward cursor
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const cursorSx = e.clientX - rect.left;
      const cursorSy = e.clientY - rect.top;

      const zoomFactor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      setCamera((prev) => {
        const nextZoom = clampZoom(prev.zoom * zoomFactor);
        if (nextZoom === prev.zoom) return prev;

        const cssW = Math.max(1, rect.width);
        const cssH = Math.max(1, rect.height);
        const worldX = (cursorSx - cssW / 2) / prev.zoom + prev.x;
        const worldY = (cursorSy - cssH / 2) / prev.zoom + prev.y;

        const nextX = worldX - (cursorSx - cssW / 2) / nextZoom;
        const nextY = worldY - (cursorSy - cssH / 2) / nextZoom;
        return { x: nextX, y: nextY, zoom: nextZoom };
      });
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, []);

  // Drag state
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCameraX: number;
    startCameraY: number;
    moved: boolean;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) {
      return;
    }

    if (e.button === 0 && e.shiftKey) {
      const hit = findNodeAtScreenPos(e.clientX, e.clientY);
      if (hit && hit.isAttribute) {
        e.preventDefault();
        openAttributePopover({
          nodeId: hit.id,
          screenX: e.clientX,
          screenY: e.clientY,
        });
        return;
      }
    }

    if (e.button === 0 || e.button === 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCameraX: camera.x,
        startCameraY: camera.y,
        moved: false,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag && drag.active && drag.pointerId === e.pointerId) {
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        setCamera((prev) => ({
          ...prev,
          x: drag.startCameraX - dx / prev.zoom,
          y: drag.startCameraY - dy / prev.zoom,
        }));
        if (hoveredNodeId !== null) {
          setHoveredNode(null, null);
        }
        return;
      }
    }

    const hit = findNodeAtScreenPos(e.clientX, e.clientY);
    if (hit) {
      setHoveredNode(hit.id, { x: e.clientX, y: e.clientY });
    } else if (hoveredNodeId !== null) {
      setHoveredNode(null, null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;

    if (!drag.moved && e.button === 0) {
      const hit = findNodeAtScreenPos(e.clientX, e.clientY);
      if (
        hit &&
        hit.type !== 'ClassStart' &&
        hit.type !== 'AscendClassStart' &&
        !hit.isAscendancyStart
      ) {
        const isAllocated = getNodeAllocMode(spec, hit.id) !== null;
        if (isAllocated) {
          refundNode(tree, hit.id);
        } else {
          allocateNode(tree, hit.id, allocMode, defaultAttribute);
        }
      }
    }
  };

  const handlePointerLeave = () => {
    if (hoveredNodeId !== null) {
      setHoveredNode(null, null);
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const hit = findNodeAtScreenPos(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.isAttribute) {
      openAttributePopover({
        nodeId: hit.id,
        screenX: e.clientX,
        screenY: e.clientY,
      });
      return;
    }
    if (hit.type === 'Socket' || hit.isJewelSocket) {
      openJewelPopover({
        nodeId: hit.id,
        screenX: e.clientX,
        screenY: e.clientY,
      });
    }
  };

  const handleZoomIn = () => {
    setCamera((prev) => ({ ...prev, zoom: clampZoom(prev.zoom * 1.25) }));
  };

  const handleZoomOut = () => {
    setCamera((prev) => ({ ...prev, zoom: clampZoom(prev.zoom / 1.25) }));
  };

  const handleResetCamera = () => {
    const start = getClassStartCoords(tree, activeClass);
    setCamera({ x: start.x, y: start.y, zoom: DEFAULT_ZOOM });
  };

  // Vector rendering on Canvas 2D
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { cssWidth, cssHeight, physWidth, physHeight } = dimensions;
    const dprX = physWidth / Math.max(1, cssWidth);
    const dprY = physHeight / Math.max(1, cssHeight);

    // Clear background in device space
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#070a12';
    ctx.fillRect(0, 0, physWidth, physHeight);

    // Subtle radial vignette in screen space
    const grad = ctx.createRadialGradient(
      physWidth / 2,
      physHeight / 2,
      Math.min(physWidth, physHeight) * 0.1,
      physWidth / 2,
      physHeight / 2,
      Math.max(physWidth, physHeight) * 0.75,
    );
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.35)');
    grad.addColorStop(1, 'rgba(2, 6, 23, 0.85)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, physWidth, physHeight);

    // Apply world-to-device transform
    const scaleX = camera.zoom * dprX;
    const scaleY = camera.zoom * dprY;
    const translateX = physWidth / 2 - camera.x * scaleX;
    const translateY = physHeight / 2 - camera.y * scaleY;
    ctx.setTransform(scaleX, 0, 0, scaleY, translateX, translateY);

    // Helper to stroke a single connection edge (arc or straight line)
    const traceEdgePath = (nodeA: PassiveNode, nodeB: PassiveNode) => {
      ctx.beginPath();
      if (nodeA.group === nodeB.group && nodeA.orbit === nodeB.orbit && nodeA.orbit > 0) {
        const group = tree.groups[String(nodeA.group)];
        const orbitRadius = tree.constants.orbitRadii[nodeA.orbit];
        if (group && orbitRadius !== undefined && orbitRadius > 0) {
          const a1 = Math.atan2(nodeA.y - group.y, nodeA.x - group.x);
          const a2 = Math.atan2(nodeB.y - group.y, nodeB.x - group.x);
          let diff = a2 - a1;
          while (diff <= -Math.PI) diff += Math.PI * 2;
          while (diff > Math.PI) diff -= Math.PI * 2;
          const counterclockwise = diff < 0;
          ctx.arc(group.x, group.y, orbitRadius, a1, a1 + diff, counterclockwise);
          return;
        }
      }
      ctx.moveTo(nodeA.x, nodeA.y);
      ctx.lineTo(nodeB.x, nodeB.y);
    };

    const firstPathNodeId = previewPathIds.length > 0 ? previewPathIds[0] : undefined;

    // 0. Render Socketed Jewel Radius Circles & Annulus Rings
    for (const overlay of activeRadiusOverlays) {
      const { resolved, centerX, centerY } = overlay;
      const isFocused = focusedSocketId === resolved.socketNodeId;
      const dash = Math.max(18, 8 / camera.zoom);
      const gap = Math.max(12, 5 / camera.zoom);
      const lineW = Math.max(5, (isFocused ? 2.6 : 1.7) / camera.zoom);

      ctx.save();
      if (resolved.inner > 0) {
        ctx.beginPath();
        ctx.arc(centerX, centerY, resolved.outer, 0, Math.PI * 2, false);
        ctx.arc(centerX, centerY, resolved.inner, 0, Math.PI * 2, true);
        ctx.fillStyle = hexToRgba(resolved.color, isFocused ? 0.14 : 0.07);
        ctx.fill('evenodd');

        ctx.setLineDash([dash, gap]);
        ctx.strokeStyle = hexToRgba(resolved.color, isFocused ? 0.88 : 0.48);
        ctx.lineWidth = lineW;

        ctx.beginPath();
        ctx.arc(centerX, centerY, resolved.outer, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(centerX, centerY, resolved.inner, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(centerX, centerY, resolved.outer, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(resolved.color, isFocused ? 0.11 : 0.05);
        ctx.fill();

        ctx.setLineDash([dash, gap]);
        ctx.strokeStyle = hexToRgba(resolved.color, isFocused ? 0.88 : 0.48);
        ctx.lineWidth = lineW;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 1. Render Connection Edges
    for (const nodeA of visibleNodes) {
      if (nodeA.type === 'ClassStart' || nodeA.type === 'OnlyImage' || nodeA.isOnlyImage) {
        continue;
      }

      for (const neighborId of nodeA.linkedId) {
        // Draw each undirected edge once
        if (neighborId <= nodeA.id) continue;
        if (!visibleNodeIdSet.has(neighborId)) continue;

        const nodeB = tree.nodes[String(neighborId)];
        if (
          !nodeB ||
          nodeB.type === 'ClassStart' ||
          nodeB.type === 'OnlyImage' ||
          nodeB.isOnlyImage
        ) {
          continue;
        }

        const isRefundEdge =
          previewRefundSet.has(nodeA.id) && previewRefundSet.has(nodeB.id);

        const isPathEdge =
          (previewPathSet.has(nodeA.id) && previewPathSet.has(nodeB.id)) ||
          (firstPathNodeId !== undefined &&
            ((nodeA.id === firstPathNodeId && allocatedModeMap.has(nodeB.id)) ||
              (nodeB.id === firstPathNodeId && allocatedModeMap.has(nodeA.id))));

        const modeA = allocatedModeMap.get(nodeA.id);
        const modeB = allocatedModeMap.get(nodeB.id);
        const isAllocatedEdge = modeA !== undefined && modeB !== undefined;

        traceEdgePath(nodeA, nodeB);
        ctx.setLineDash([]);

        if (isRefundEdge) {
          ctx.strokeStyle = '#f87171';
          ctx.lineWidth = Math.max(14, 5 / camera.zoom);
          ctx.stroke();
        } else if (isPathEdge) {
          const pathColor =
            allocMode === 1 ? '#f87171' : allocMode === 2 ? '#4ade80' : '#fde047';
          ctx.strokeStyle = pathColor;
          ctx.lineWidth = Math.max(12, 4 / camera.zoom);
          ctx.setLineDash([Math.max(18, 8 / camera.zoom), Math.max(12, 5 / camera.zoom)]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (isAllocatedEdge) {
          if (modeA === 1 || modeB === 1) {
            if (activeWeaponSet === 1) {
              ctx.strokeStyle = '#ef4444';
              ctx.lineWidth = Math.max(10, 3 / camera.zoom);
              ctx.stroke();
            } else {
              ctx.strokeStyle = 'rgba(239, 68, 68, 0.28)';
              ctx.lineWidth = Math.max(6, 1.8 / camera.zoom);
              ctx.setLineDash([Math.max(10, 4 / camera.zoom), Math.max(8, 3 / camera.zoom)]);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          } else if (modeA === 2 || modeB === 2) {
            if (activeWeaponSet === 2) {
              ctx.strokeStyle = '#22c55e';
              ctx.lineWidth = Math.max(10, 3 / camera.zoom);
              ctx.stroke();
            } else {
              ctx.strokeStyle = 'rgba(34, 197, 94, 0.28)';
              ctx.lineWidth = Math.max(6, 1.8 / camera.zoom);
              ctx.setLineDash([Math.max(10, 4 / camera.zoom), Math.max(8, 3 / camera.zoom)]);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          } else {
            ctx.strokeStyle = '#eab308';
            ctx.lineWidth = Math.max(10, 3 / camera.zoom);
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = Math.max(5, 1.4 / camera.zoom);
          ctx.stroke();
        }
      }
    }

    // 2. Render Nodes
    const fallbackClassAttr = getDefaultAttributeForClass(activeClass);

    for (const node of visibleNodes) {
      const r = getNodeRadius(node);
      const mode = allocatedModeMap.get(node.id);
      const isAllocated = mode !== undefined;
      const isPathPreview = previewPathSet.has(node.id);
      const isRefundPreview = previewRefundSet.has(node.id);
      const isSearchMatch = searchMatchSet.has(node.id);
      const isAddedDiff = addedDiffSet.has(node.id);
      const isRemovedDiff = removedDiffSet.has(node.id);
      const isHovered = hoveredNodeId === node.id;
      const highlightedRadiusColor = highlightedRadiusColorByNodeId.get(node.id);

      // Socketed Jewel Radius affected-node halo when socket is hovered or open
      if (highlightedRadiusColor) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + Math.max(6, 2.6 / camera.zoom), 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(highlightedRadiusColor, 0.72);
        ctx.lineWidth = Math.max(4, 1.8 / camera.zoom);
        ctx.stroke();
      }

      // Power Report Heatmap outer halo for unallocated scored nodes
      if (powerHeatmapEnabled && !isAllocated && maxHeatmapGain > 0) {
        const nodeScore = powerNodeScores[node.id];
        const metricGain = nodeScore
          ? getMetricDelta(nodeScore, powerReportMetric)
          : 0;
        if (metricGain > 0) {
          const intensity = metricGain / maxHeatmapGain;
          ctx.beginPath();
          ctx.arc(node.x, node.y, r + Math.max(9, 3.8 / camera.zoom), 0, Math.PI * 2);
          ctx.strokeStyle = getHeatmapHaloColor(intensity);
          ctx.lineWidth = Math.max(7, 3 / camera.zoom);
          ctx.stroke();
        }
      }

      // Zoom-invariant Search Match outer cyan beacon ring
      if (isSearchMatch) {
        const beaconR = r + Math.max(12, 14 / camera.zoom);
        ctx.beginPath();
        ctx.arc(node.x, node.y, beaconR + Math.max(2, 2 / camera.zoom), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(34, 211, 238, 0.16)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(node.x, node.y, beaconR, 0, Math.PI * 2);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = Math.max(7, 3 / camera.zoom);
        ctx.stroke();
      }

      // Active cycled search match outer gold target reticle
      if (activeMatchNode && activeMatchNode.id === node.id) {
        const reticleR = r + Math.max(20, 22 / camera.zoom);
        const tickLen = Math.max(10, 8 / camera.zoom);
        ctx.beginPath();
        ctx.arc(node.x, node.y, reticleR, 0, Math.PI * 2);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = Math.max(9, 3.8 / camera.zoom);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(node.x - reticleR - tickLen, node.y);
        ctx.lineTo(node.x - reticleR, node.y);
        ctx.moveTo(node.x + reticleR, node.y);
        ctx.lineTo(node.x + reticleR + tickLen, node.y);
        ctx.moveTo(node.x, node.y - reticleR - tickLen);
        ctx.lineTo(node.x, node.y - reticleR);
        ctx.moveTo(node.x, node.y + reticleR);
        ctx.lineTo(node.x, node.y + reticleR + tickLen);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = Math.max(7, 3 / camera.zoom);
        ctx.stroke();
      }

      // Pinned Build Comparison Diff Halos (+Added Emerald / -Removed Dashed Rose)
      if (isAddedDiff) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + Math.max(8, 5 / camera.zoom), 0, Math.PI * 2);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = Math.max(6, 2.6 / camera.zoom);
        ctx.stroke();
      } else if (isRemovedDiff) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + Math.max(8, 5 / camera.zoom), 0, Math.PI * 2);
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = Math.max(6, 2.6 / camera.zoom);
        ctx.setLineDash([Math.max(12, 5 / camera.zoom), Math.max(8, 3.5 / camera.zoom)]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Cascade Refund Preview outer bright red ring
      if (isRefundPreview) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + Math.max(7, 3 / camera.zoom), 0, Math.PI * 2);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = Math.max(6, 2.5 / camera.zoom);
        ctx.stroke();
      }

      // Determine fill & stroke colors
      let fillStyle = '#0f172a';
      let strokeStyle = '#475569';
      let strokeWidth = Math.max(3, 1.5 / camera.zoom);

      if (node.type === 'ClassStart') {
        const isActiveStart = activeClass?.startNodeId === node.id;
        fillStyle = isActiveStart ? '#422006' : '#090d16';
        strokeStyle = isActiveStart ? '#facc15' : '#334155';
        strokeWidth = Math.max(6, 2.5 / camera.zoom);
      } else if (node.type === 'AscendClassStart' || node.isAscendancyStart) {
        fillStyle = '#431407';
        strokeStyle = '#fb923c';
        strokeWidth = Math.max(5, 2 / camera.zoom);
      } else if (isRefundPreview) {
        fillStyle = 'rgba(127, 29, 29, 0.85)';
        strokeStyle = '#ef4444';
        strokeWidth = Math.max(5, 2.2 / camera.zoom);
      } else if (isAllocated) {
        if (mode === 1) {
          if (activeWeaponSet === 1) {
            fillStyle = '#7f1d1d';
            strokeStyle = '#ef4444';
            strokeWidth = Math.max(4.5, 2 / camera.zoom);
          } else {
            fillStyle = 'rgba(127, 29, 29, 0.32)';
            strokeStyle = 'rgba(239, 68, 68, 0.42)';
            strokeWidth = Math.max(3, 1.3 / camera.zoom);
          }
        } else if (mode === 2) {
          if (activeWeaponSet === 2) {
            fillStyle = '#14532d';
            strokeStyle = '#22c55e';
            strokeWidth = Math.max(4.5, 2 / camera.zoom);
          } else {
            fillStyle = 'rgba(20, 83, 45, 0.32)';
            strokeStyle = 'rgba(34, 197, 94, 0.42)';
            strokeWidth = Math.max(3, 1.3 / camera.zoom);
          }
        } else {
          fillStyle = '#713f12';
          strokeStyle = '#eab308';
          strokeWidth = Math.max(4.5, 2 / camera.zoom);
        }
      } else if (isPathPreview) {
        const effectivePreviewMode = getEffectiveAllocMode(node, allocMode);
        if (effectivePreviewMode === 1) {
          fillStyle = 'rgba(239, 68, 68, 0.35)';
          strokeStyle = '#f87171';
        } else if (effectivePreviewMode === 2) {
          fillStyle = 'rgba(34, 197, 94, 0.35)';
          strokeStyle = '#4ade80';
        } else {
          fillStyle = 'rgba(234, 179, 8, 0.35)';
          strokeStyle = '#fde047';
        }
        strokeWidth = Math.max(4, 1.8 / camera.zoom);
      } else {
        if (node.type === 'Keystone' || node.isKeystone) {
          fillStyle = '#1e1b4b';
          strokeStyle = '#a855f7';
        } else if (node.type === 'Notable' || node.isNotable) {
          fillStyle = '#1e293b';
          strokeStyle = '#94a3b8';
        } else if (node.type === 'Socket' || node.isJewelSocket) {
          fillStyle = '#083344';
          strokeStyle = '#06b6d4';
        } else {
          fillStyle = '#0f172a';
          strokeStyle = '#475569';
        }
      }

      if (isHovered) {
        strokeWidth = Math.max(6, 2.8 / camera.zoom);
      }

      // Draw node circle
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fillStyle;
      ctx.fill();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = strokeWidth;
      ctx.stroke();

      // Inner decorative ring for Keystones and Notables
      if (
        node.type === 'Keystone' ||
        node.isKeystone ||
        node.type === 'Notable' ||
        node.isNotable
      ) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r * 0.68, 0, Math.PI * 2);
        ctx.strokeStyle = isAllocated ? 'rgba(254, 240, 138, 0.5)' : 'rgba(148, 163, 184, 0.3)';
        ctx.lineWidth = Math.max(2, 1 / camera.zoom);
        ctx.stroke();
      }

      // Socketed Jewel cyan diamond marker
      if (
        (node.type === 'Socket' || node.isJewelSocket) &&
        spec.sockets[String(node.id)] !== undefined
      ) {
        const d = r * 0.48;
        ctx.beginPath();
        ctx.moveTo(node.x, node.y - d);
        ctx.lineTo(node.x + d, node.y);
        ctx.lineTo(node.x, node.y + d);
        ctx.lineTo(node.x - d, node.y);
        ctx.closePath();
        ctx.fillStyle = '#22d3ee';
        ctx.fill();
      }

      // Attribute Node "S" / "D" / "I" indicator when zoomed in (zoom > 0.12)
      if (node.isAttribute && camera.zoom > 0.12) {
        const chosenAttr: AttributeChoice =
          getNodeAttributeChoice(spec, node.id) ?? defaultAttribute ?? fallbackClassAttr;

        let letter = 'I';
        let letterColor = isAllocated ? '#60a5fa' : '#93c5fd';
        if (chosenAttr === 'str') {
          letter = 'S';
          letterColor = isAllocated ? '#f87171' : '#fca5a5';
        } else if (chosenAttr === 'dex') {
          letter = 'D';
          letterColor = isAllocated ? '#4ade80' : '#86efac';
        }

        ctx.fillStyle = letterColor;
        ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(letter, node.x, node.y + 1);
      }
    }
  }, [
    tree,
    spec,
    activeClass,
    visibleNodes,
    visibleNodeIdSet,
    allocatedModeMap,
    previewPathIds,
    previewPathSet,
    previewRefundSet,
    searchMatchSet,
    activeMatchNode,
    addedDiffSet,
    removedDiffSet,
    activeRadiusOverlays,
    focusedSocketId,
    highlightedRadiusColorByNodeId,
    hoveredNodeId,
    allocMode,
    activeWeaponSet,
    defaultAttribute,
    powerHeatmapEnabled,
    powerReportMetric,
    powerNodeScores,
    maxHeatmapGain,
    camera,
    dimensions,
  ]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950 select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onContextMenu={handleContextMenu}
        className="block h-full w-full cursor-grab active:cursor-grabbing touch-none"
      />

      {/* Floating Search Cycling HUD Pill */}
      {!parsedSearchQuery.isEmpty && (
        <div
          role="region"
          aria-label="Passive node search navigation"
          className="absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-slate-900/92 px-2.5 py-1.5 text-xs text-slate-100 shadow-xl backdrop-blur-md"
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-cyan-400" aria-hidden="true" />
          {orderedSearchMatches.length > 0 ? (
            <>
              <span className="font-mono text-[11px] font-semibold text-cyan-200">
                Match {safeSearchMatchIndex + 1} of {orderedSearchMatches.length}
              </span>
              {activeMatchNode && (
                <span className="max-w-44 truncate border-l border-slate-700/80 pl-1.5 text-[11px] text-amber-200">
                  {activeMatchNode.name || `Node #${activeMatchNode.id}`}
                </span>
              )}
              <div className="flex items-center gap-0.5 pl-1">
                <button
                  type="button"
                  onClick={() => handleCycleSearchMatch(-1)}
                  aria-label="Previous search match"
                  title="Previous match (Shift+Enter)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-700/80 bg-slate-800/80 text-slate-200 transition hover:border-cyan-400/60 hover:bg-slate-700 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleCycleSearchMatch(1)}
                  aria-label="Next search match"
                  title="Next match (Enter)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-700/80 bg-slate-800/80 text-slate-200 transition hover:border-cyan-400/60 hover:bg-slate-700 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <span className="font-mono text-[11px] font-medium text-amber-300">0 matches</span>
          )}
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            title="Clear search (Esc)"
            className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded border border-slate-800 bg-slate-950/70 text-slate-400 transition hover:border-slate-700 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Dismissible Pinned Comparison Diff Legend Banner */}
      {pinnedComparison && pinnedTreeDiff && (
        <div
          role="region"
          aria-label="Pinned passive tree comparison legend"
          className="absolute top-3 right-4 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-700/80 bg-slate-900/92 px-3 py-1.5 text-xs text-slate-100 shadow-xl backdrop-blur-md"
        >
          <GitCompareArrows className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
          <span className="max-w-44 truncate text-[11px] font-medium text-zinc-200">
            vs {pinnedComparison.label}
          </span>
          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
            +{pinnedTreeDiff.addedNodeIds.length} Added
          </span>
          <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300">
            -{pinnedTreeDiff.removedNodeIds.length} Removed
          </span>
          <button
            type="button"
            onClick={() => setCompareModalOpen(true)}
            className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            Table
          </button>
          <button
            type="button"
            onClick={() => setPinnedComparison(null)}
            aria-label="Dismiss pinned tree comparison"
            className="inline-flex h-5 w-5 items-center justify-center rounded border border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Floating Zoom & Reset Controls */}
      <div className="absolute bottom-4 right-4 z-10 flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 shadow-xl backdrop-blur-md">
        <button
          type="button"
          onClick={handleZoomOut}
          title="Zoom Out"
          className="flex h-7 w-7 items-center justify-center rounded border border-slate-700/80 bg-slate-800/80 text-sm font-bold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors"
        >
          -
        </button>
        <span className="min-w-[48px] text-center font-mono text-xs text-slate-300">
          {Math.round(camera.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={handleZoomIn}
          title="Zoom In"
          className="flex h-7 w-7 items-center justify-center rounded border border-slate-700/80 bg-slate-800/80 text-sm font-bold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors"
        >
          +
        </button>
        <div className="mx-0.5 h-4 w-px bg-slate-700/70" />
        <button
          type="button"
          onClick={handleResetCamera}
          title="Reset camera to active class start"
          className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 hover:border-amber-500/50 transition-colors"
        >
          Reset to Class Start
        </button>
      </div>

      {/* Node Hover Tooltip */}
      <NodeTooltip
        tree={tree}
        previewPathIds={previewPathIds}
        previewRefundIds={previewRefundIds}
        hoveredDelta={hoveredDelta}
      />

      {/* Attribute Override Popover */}
      <AttributeNodePopover tree={tree} />

      {/* Jewel Socket Popover */}
      <JewelSocketPopover tree={tree} itemsPack={itemsPack} />
    </div>
  );
}
