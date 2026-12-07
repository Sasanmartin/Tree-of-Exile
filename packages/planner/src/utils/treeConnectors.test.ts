import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PassiveNode, PassiveTreePack } from '@poe2/core';
import { buildClusterEffectAnchors, buildTreeConnectors } from './treeConnectors';

function makeMinimalTree(nodes: PassiveNode[], groups: PassiveTreePack['groups'] = {}): PassiveTreePack {
  const nodeMap: Record<string, PassiveNode> = {};
  for (const n of nodes) {
    nodeMap[String(n.id)] = n;
  }
  return {
    treeVersion: 'test',
    upstreamCommit: 'test',
    bounds: { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 },
    classes: {},
    secondaryAscendancies: [],
    groups,
    nodes: nodeMap,
    jewelSlots: [],
    constants: {
      skillsPerOrbit: [1, 12, 24, 24, 72],
      orbitRadii: [0, 82, 162, 335, 493],
      orbitAnglesByOrbit: [[0], [0], [0], [0], [0]],
    },
    pointBudgets: {
      maxLevelPoints: 99,
      maxWeaponSetPoints: 24,
      maxAscendancyPoints: 8,
      maxSecondaryAscendancyPoints: 8,
    },
  };
}

function makeNode(partial: Partial<PassiveNode> & Pick<PassiveNode, 'id' | 'x' | 'y'>): PassiveNode {
  return {
    name: `Node ${partial.id}`,
    type: 'Normal',
    stats: [],
    group: 1,
    orbit: 0,
    orbitIndex: 0,
    angle: 0,
    linkedId: [],
    connections: [],
    ...partial,
  };
}

describe('treeConnectors & clusterEffectAnchors', () => {
  it('builds opposite cross-group orbit arcs passing through both endpoints at exact radius', () => {
    const n1 = makeNode({
      id: 1,
      group: 1,
      x: 0,
      y: 0,
      connections: [{ id: 2, orbit: 3 }, { id: 3, orbit: -3 }],
    });
    const n2 = makeNode({ id: 2, group: 2, x: 300, y: 0 });
    const n3 = makeNode({ id: 3, group: 3, x: 300, y: 0 });
    const tree = makeMinimalTree([n1, n2, n3]);

    const conns = buildTreeConnectors(tree);
    expect(conns).toHaveLength(2);
    const posArc = conns.find((c) => c.nodeId2 === 2);
    const negArc = conns.find((c) => c.nodeId2 === 3);
    expect(posArc?.kind).toBe('arc');
    expect(negArc?.kind).toBe('arc');
    if (posArc?.kind === 'arc' && negArc?.kind === 'arc') {
      expect(posArc.r).toBe(335);
      expect(posArc.cy).toBeLessThan(0);
      expect(negArc.cy).toBeGreaterThan(0);
      // Center distance to both endpoints matches r
      expect(Math.hypot(n1.x - posArc.cx, n1.y - posArc.cy)).toBeCloseTo(335, 6);
      expect(Math.hypot(n2.x - posArc.cx, n2.y - posArc.cy)).toBeCloseTo(335, 6);
      expect(Math.hypot(n3.x - negArc.cx, n3.y - negArc.cy)).toBeCloseTo(335, 6);
    }
  });

  it('builds same-group same-orbit arcs and straight lines across groups with orbit 0', () => {
    const group = { id: 1, x: 100, y: 100, orbits: [2], nodes: [1, 2] };
    const n1 = makeNode({
      id: 1,
      group: 1,
      orbit: 2,
      x: 100,
      y: 100 - 162,
      connections: [{ id: 2, orbit: 0 }, { id: 3, orbit: 0 }],
    });
    const n2 = makeNode({ id: 2, group: 1, orbit: 2, x: 100 + 162, y: 100 });
    const n3 = makeNode({ id: 3, group: 2, orbit: 0, x: 500, y: 400 });
    const tree = makeMinimalTree([n1, n2, n3], { '1': group });

    const conns = buildTreeConnectors(tree);
    const arcConn = conns.find((c) => c.nodeId2 === 2);
    const lineConn = conns.find((c) => c.nodeId2 === 3);
    expect(arcConn?.kind).toBe('arc');
    if (arcConn?.kind === 'arc') {
      expect(arcConn.cx).toBe(100);
      expect(arcConn.cy).toBe(100);
      expect(arcConn.r).toBe(162);
    }
    expect(lineConn?.kind).toBe('line');
  });

  it('precomputes curved arcs and cluster glow triggers cleanly on real 0_5 tree data', () => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const treePath = path.resolve(
      currentDir,
      '../../../../apps/desktop/public/packs/0_5/tree.json',
    );
    const tree = JSON.parse(fs.readFileSync(treePath, 'utf8')) as PassiveTreePack;

    const conns = buildTreeConnectors(tree);
    const arcs = conns.filter((c) => c.kind === 'arc');
    expect(conns.length).toBeGreaterThan(5000);
    expect(arcs.length).toBeGreaterThan(2500);
    for (const c of conns) {
      expect(Number.isFinite(c.minX)).toBe(true);
      expect(Number.isFinite(c.maxY)).toBe(true);
    }

    const anchors = buildClusterEffectAnchors(tree);
    const directAnchors = anchors.filter((a) => a.key.startsWith('node:'));
    const onlyImgAnchors = anchors.filter((a) => a.key.startsWith('only:'));
    expect(directAnchors.length).toBeGreaterThanOrEqual(260);
    expect(onlyImgAnchors.length).toBe(368);
    expect(onlyImgAnchors.filter((a) => a.triggerNodeIds.length > 0).length).toBeGreaterThan(350);
  });
});
