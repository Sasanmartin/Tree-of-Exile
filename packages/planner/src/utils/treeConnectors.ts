import type { PassiveNode, PassiveTreePack } from '@poe2/core';

export interface PrecomputedArcConnector {
  kind: 'arc';
  nodeId1: number;
  nodeId2: number;
  ascendancyName?: string;
  startX: number;
  startY: number;
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  endAngle: number;
  ccw: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PrecomputedLineConnector {
  kind: 'line';
  nodeId1: number;
  nodeId2: number;
  ascendancyName?: string;
  startX: number;
  startY: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type PrecomputedTreeConnector = PrecomputedArcConnector | PrecomputedLineConnector;

export interface ClusterEffectAnchor {
  key: string;
  x: number;
  y: number;
  image: string;
  triggerNodeIds: number[];
  ascendancyName?: string;
  unlockConstraint?: PassiveNode['unlockConstraint'];
}

const AABB_MARGIN = 24;
const SOLO_CLUSTER_RADIUS = 490;

function normalizeAngleDiff(rawDiff: number): number {
  let diff = rawDiff;
  while (diff <= -Math.PI) diff += Math.PI * 2;
  while (diff > Math.PI) diff -= Math.PI * 2;
  return diff;
}

function angleInSweep(theta: number, startAngle: number, diff: number): boolean {
  const rel = normalizeAngleDiff(theta - startAngle);
  if (diff >= 0) {
    return (rel >= 0 ? rel : rel + Math.PI * 2) <= diff + 1e-6;
  }
  return (rel <= 0 ? rel : rel - Math.PI * 2) >= diff - 1e-6;
}

function buildArcConnector(
  node1: PassiveNode,
  node2: PassiveNode,
  cx: number,
  cy: number,
  r: number,
  ascendancyName: string | undefined,
): PrecomputedArcConnector {
  const startAngle = Math.atan2(node1.y - cy, node1.x - cx);
  const rawEndAngle = Math.atan2(node2.y - cy, node2.x - cx);
  const diff = normalizeAngleDiff(rawEndAngle - startAngle);
  const endAngle = startAngle + diff;
  const ccw = diff < 0;

  let minX = Math.min(node1.x, node2.x);
  let maxX = Math.max(node1.x, node2.x);
  let minY = Math.min(node1.y, node2.y);
  let maxY = Math.max(node1.y, node2.y);

  const cardinals = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  for (const angle of cardinals) {
    if (angleInSweep(angle, startAngle, diff)) {
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
  }

  return {
    kind: 'arc',
    nodeId1: node1.id,
    nodeId2: node2.id,
    ...(ascendancyName ? { ascendancyName } : {}),
    startX: node1.x,
    startY: node1.y,
    cx,
    cy,
    r,
    startAngle,
    endAngle,
    ccw,
    minX: minX - AABB_MARGIN,
    minY: minY - AABB_MARGIN,
    maxX: maxX + AABB_MARGIN,
    maxY: maxY + AABB_MARGIN,
  };
}

/**
 * Precomputes curved orbit arcs and straight connectors across all tree nodes
 * following upstream PoB 2 `PassiveTree.lua` (`BuildConnector`).
 */
export function buildTreeConnectors(tree: PassiveTreePack): PrecomputedTreeConnector[] {
  const connectors: PrecomputedTreeConnector[] = [];
  const seenPairs = new Set<string>();
  const orbitRadii = tree.constants.orbitRadii;

  for (const node1 of Object.values(tree.nodes)) {
    if (node1.type === 'OnlyImage' || node1.isOnlyImage || node1.type === 'ClassStart') {
      continue;
    }

    for (const conn of node1.connections ?? []) {
      const other = tree.nodes[String(conn.id)];
      if (
        !other ||
        other.id === node1.id ||
        other.type === 'OnlyImage' ||
        other.isOnlyImage ||
        other.type === 'ClassStart' ||
        (other.classesStart?.length ?? 0) > 0 ||
        (node1.classesStart?.length ?? 0) > 0
      ) {
        continue;
      }

      // PoB 2 skips connectors bridging main tree <-> ascendancy or between different ascendancies
      if (node1.ascendancyName !== other.ascendancyName) {
        continue;
      }

      const lo = node1.id < other.id ? node1.id : other.id;
      const hi = node1.id < other.id ? other.id : node1.id;
      const pairKey = `${lo}:${hi}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const ascendancyName = node1.ascendancyName;
      const connOrbit = conn.orbit ?? 0;

      if (connOrbit !== 0) {
        const orbit = Math.abs(connOrbit);
        const r = orbitRadii[orbit];
        const dx = other.x - node1.x;
        const dy = other.y - node1.y;
        const dist = Math.hypot(dx, dy);

        if (r !== undefined && r > 0 && dist > 1e-3 && dist < r * 2) {
          const perp = Math.sqrt(r * r - (dist * dist) / 4) * (connOrbit > 0 ? 1 : -1);
          const cx = node1.x + dx / 2 + perp * (dy / dist);
          const cy = node1.y + dy / 2 - perp * (dx / dist);
          connectors.push(buildArcConnector(node1, other, cx, cy, r, ascendancyName));
          continue;
        }
      } else if (
        node1.group === other.group &&
        node1.orbit === other.orbit &&
        node1.orbit > 0
      ) {
        const group = tree.groups[String(node1.group)];
        const r = orbitRadii[node1.orbit];
        if (group && r !== undefined && r > 0) {
          connectors.push(buildArcConnector(node1, other, group.x, group.y, r, ascendancyName));
          continue;
        }
      }

      connectors.push({
        kind: 'line',
        nodeId1: node1.id,
        nodeId2: other.id,
        ...(ascendancyName ? { ascendancyName } : {}),
        startX: node1.x,
        startY: node1.y,
        x1: node1.x,
        y1: node1.y,
        x2: other.x,
        y2: other.y,
        minX: Math.min(node1.x, other.x) - AABB_MARGIN,
        minY: Math.min(node1.y, other.y) - AABB_MARGIN,
        maxX: Math.max(node1.x, other.x) + AABB_MARGIN,
        maxY: Math.max(node1.y, other.y) + AABB_MARGIN,
      });
    }
  }

  return connectors;
}

/**
 * Resolves cluster background glow graphics (`activeEffectImage`) for both direct Notable/Normal
 * nodes and cluster-center `OnlyImage` watermarks, binding trigger Notable/Keystone IDs so
 * clusters illuminate whenever their main Notable is allocated or previewed.
 */
export function buildClusterEffectAnchors(tree: PassiveTreePack): ClusterEffectAnchor[] {
  const anchors: ClusterEffectAnchor[] = [];
  const allNodes = Object.values(tree.nodes);
  const notableAndKeystones = allNodes.filter(
    (n) => n.type === 'Notable' || n.isNotable || n.type === 'Keystone' || n.isKeystone,
  );

  for (const node of allNodes) {
    if (!node.activeEffectImage) continue;

    if (node.type === 'OnlyImage' || node.isOnlyImage) {
      const group = tree.groups[String(node.group)];
      let triggerNodes: PassiveNode[] = [];

      if (group) {
        const groupTargets = group.nodes
          .map((id) => tree.nodes[String(id)])
          .filter(
            (n): n is PassiveNode =>
              Boolean(
                n &&
                  (n.type === 'Notable' ||
                    n.isNotable ||
                    n.type === 'Keystone' ||
                    n.isKeystone),
              ),
          );
        const withoutOwnEffect = groupTargets.filter((n) => !n.activeEffectImage);
        triggerNodes = withoutOwnEffect.length > 0 ? withoutOwnEffect : groupTargets;
      }

      if (triggerNodes.length === 0) {
        const ascKey = node.ascendancyName ?? '';
        const nearby = notableAndKeystones.filter(
          (n) =>
            (n.ascendancyName ?? '') === ascKey &&
            Math.hypot(n.x - node.x, n.y - node.y) <= SOLO_CLUSTER_RADIUS,
        );
        const withoutOwnEffect = nearby.filter((n) => !n.activeEffectImage);
        triggerNodes = withoutOwnEffect.length > 0 ? withoutOwnEffect : nearby;
      }

      anchors.push({
        key: `only:${node.id}`,
        x: node.x,
        y: node.y,
        image: node.activeEffectImage,
        triggerNodeIds: triggerNodes.map((n) => n.id),
        ...(node.ascendancyName ? { ascendancyName: node.ascendancyName } : {}),
        ...(node.unlockConstraint ? { unlockConstraint: node.unlockConstraint } : {}),
      });
    } else {
      anchors.push({
        key: `node:${node.id}`,
        x: node.x,
        y: node.y,
        image: node.activeEffectImage,
        triggerNodeIds: [node.id],
        ...(node.ascendancyName ? { ascendancyName: node.ascendancyName } : {}),
        ...(node.unlockConstraint ? { unlockConstraint: node.unlockConstraint } : {}),
      });
    }
  }

  return anchors;
}
