import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type PassiveNode,
  type PassiveTreePack,
  countAllocNodes,
  createEmptyBuild,
  getCascadeRefundNodes,
  getNodeAllocMode,
  getNodeAttributeChoice,
} from '@poe2/core';
import { decodePob2Build, encodePob2Build } from '@poe2/pob2';
import { useBuildStore } from './buildStore';
import { useUiStore } from './uiStore';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const treePackPath = path.resolve(
  currentDir,
  '../../../../apps/desktop/public/packs/0_5/tree.json',
);

let tree: PassiveTreePack;
let sorcStartNodeId: number;

function isTraversableMainTreeNode(node: PassiveNode | undefined): node is PassiveNode {
  if (!node) return false;
  if (node.type === 'OnlyImage' || node.isOnlyImage) return false;
  if (node.type === 'ClassStart' || node.type === 'AscendClassStart' || node.isAscendancyStart) {
    return false;
  }
  if (node.ascendancyName) return false;
  return true;
}

describe('useBuildStore & useUiStore with real 0_5 tree pack', () => {
  beforeAll(() => {
    const raw = fs.readFileSync(treePackPath, 'utf-8');
    tree = JSON.parse(raw) as PassiveTreePack;
    const sorcClass = Object.values(tree.classes).find((c) => c.name === 'Sorceress');
    expect(sorcClass).toBeDefined();
    sorcStartNodeId = sorcClass!.startNodeId;
  });

  beforeEach(() => {
    const starter = createEmptyBuild({
      name: 'Stormweaver Starter',
      classId: 7,
      ascendancyId: 'Stormweaver',
      treeVersion: '0_5',
    });
    useBuildStore.getState().setBuild(starter, 'test-build');
    useBuildStore.getState().setClassAndAscendancy(tree, 7, 'Stormweaver');
    useBuildStore.temporal.getState().clear();

    useUiStore.setState({
      allocMode: 0,
      defaultAttribute: 'int',
      searchQuery: '',
      activeSearchMatchIndex: 0,
      hoveredNodeId: null,
      hoverScreenPos: null,
      attributePopover: null,
      compareModalOpen: false,
      pinnedComparison: null,
      importModalOpen: false,
      sidebarOpen: true,
      cameraTarget: null,
    });
  });

  it('allocates a multi-node path on the real 0_5 tree pack and updates point usage', () => {
    const startNode = tree.nodes[String(sorcStartNodeId)]!;
    expect(startNode).toBeDefined();

    // Find a 3-hop path out from Sorceress startNodeId
    const hop1Id = startNode.linkedId.find((id) => isTraversableMainTreeNode(tree.nodes[String(id)]))!;
    expect(hop1Id).toBeDefined();
    const hop1Node = tree.nodes[String(hop1Id)]!;

    const hop2Id = hop1Node.linkedId.find(
      (id) => id !== sorcStartNodeId && isTraversableMainTreeNode(tree.nodes[String(id)]),
    )!;
    expect(hop2Id).toBeDefined();
    const hop2Node = tree.nodes[String(hop2Id)]!;

    const hop3Id = hop2Node.linkedId.find(
      (id) =>
        id !== hop1Id &&
        id !== sorcStartNodeId &&
        isTraversableMainTreeNode(tree.nodes[String(id)]),
    )!;
    expect(hop3Id).toBeDefined();

    // Allocate hop3 directly; BFS should allocate the shortest path from startNode
    useBuildStore.getState().allocateNode(tree, hop3Id, 0, 'int');

    const spec = useBuildStore.getState().build.specs[0]!;
    expect(spec.nodes).toEqual([hop1Id, hop2Id, hop3Id]);

    const usage = countAllocNodes(tree, spec);
    expect(usage.used).toBe(3);
    expect(usage.normalPassives).toBe(3);
  });

  it('cascades node refunds when an upstream root neighbor is deallocated', () => {
    const startNode = tree.nodes[String(sorcStartNodeId)]!;
    const hop1Id = startNode.linkedId.find((id) => isTraversableMainTreeNode(tree.nodes[String(id)]))!;
    const hop1Node = tree.nodes[String(hop1Id)]!;
    const hop2Id = hop1Node.linkedId.find(
      (id) => id !== sorcStartNodeId && isTraversableMainTreeNode(tree.nodes[String(id)]),
    )!;

    useBuildStore.getState().allocateNode(tree, hop1Id, 0, 'int');
    useBuildStore.getState().allocateNode(tree, hop2Id, 0, 'int');

    const beforeRefundSpec = useBuildStore.getState().build.specs[0]!;
    expect(beforeRefundSpec.nodes).toContain(hop1Id);
    expect(beforeRefundSpec.nodes).toContain(hop2Id);

    const expectedCascade = getCascadeRefundNodes(tree, beforeRefundSpec, hop1Id);
    expect(expectedCascade).toContain(hop1Id);
    expect(expectedCascade).toContain(hop2Id);

    useBuildStore.getState().refundNode(tree, hop1Id);

    const afterRefundSpec = useBuildStore.getState().build.specs[0]!;
    expect(afterRefundSpec.nodes).not.toContain(hop1Id);
    expect(afterRefundSpec.nodes).not.toContain(hop2Id);
    expect(afterRefundSpec.nodes).toEqual([]);
  });

  it('allocates Weapon Set I and Weapon Set II nodes and tracks weaponSetMismatchWarning', () => {
    const startNode = tree.nodes[String(sorcStartNodeId)]!;
    const neighbors = startNode.linkedId.filter((id) =>
      isTraversableMainTreeNode(tree.nodes[String(id)]),
    );
    expect(neighbors.length).toBeGreaterThanOrEqual(2);

    const branch1NodeId = neighbors[0]!;
    const branch2NodeId = neighbors[1]!;

    // Allocate branch 1 in Weapon Set I (mode 1)
    useBuildStore.getState().allocateNode(tree, branch1NodeId, 1, 'int');
    let spec = useBuildStore.getState().build.specs[0]!;
    expect(spec.weaponSet1).toContain(branch1NodeId);
    let usage = countAllocNodes(tree, spec);
    expect(usage.weaponSet1Used).toBe(1);
    expect(usage.weaponSet2Used).toBe(0);
    expect(usage.weaponSetMismatchWarning).toBe(true);

    // Allocate branch 2 in Weapon Set II (mode 2)
    useBuildStore.getState().allocateNode(tree, branch2NodeId, 2, 'int');
    spec = useBuildStore.getState().build.specs[0]!;
    expect(spec.weaponSet2).toContain(branch2NodeId);
    usage = countAllocNodes(tree, spec);
    expect(usage.weaponSet1Used).toBe(1);
    expect(usage.weaponSet2Used).toBe(1);
    expect(usage.weaponSetMismatchWarning).toBe(false);
  });

  it('switches attribute choices on an isAttribute travel node', () => {
    const attrNode = Object.values(tree.nodes).find(
      (n) => n.isAttribute && isTraversableMainTreeNode(n),
    );
    expect(attrNode).toBeDefined();

    useBuildStore.getState().setNodeAttribute(tree, attrNode!.id, 'str');
    let spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAttributeChoice(spec, attrNode!.id)).toBe('str');
    expect(spec.attributeOverrides.str).toContain(attrNode!.id);

    useBuildStore.getState().setNodeAttribute(tree, attrNode!.id, 'dex');
    spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAttributeChoice(spec, attrNode!.id)).toBe('dex');
    expect(spec.attributeOverrides.str).not.toContain(attrNode!.id);
    expect(spec.attributeOverrides.dex).toContain(attrNode!.id);

    useBuildStore.getState().setNodeAttribute(tree, attrNode!.id, 'int');
    spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAttributeChoice(spec, attrNode!.id)).toBe('int');
    expect(spec.attributeOverrides.dex).not.toContain(attrNode!.id);
    expect(spec.attributeOverrides.int).toContain(attrNode!.id);

    useBuildStore.getState().setNodeAttribute(tree, attrNode!.id, null);
    spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAttributeChoice(spec, attrNode!.id)).toBeNull();
  });

  it('atomically allocates + overrides attribute travel nodes via quickSetAttributeNode and syncs XML', () => {
    const startNode = tree.nodes[String(sorcStartNodeId)]!;
    // Find a reachable isAttribute node near Sorceress start (within 3 hops)
    const visited = new Set<number>([startNode.id]);
    const queue: Array<{ id: number; depth: number }> = [{ id: startNode.id, depth: 0 }];
    let reachableAttrNode: PassiveNode | undefined;
    while (queue.length > 0 && !reachableAttrNode) {
      const { id, depth } = queue.shift()!;
      const cur = tree.nodes[String(id)];
      if (!cur) continue;
      if (id !== startNode.id && cur.isAttribute && isTraversableMainTreeNode(cur)) {
        reachableAttrNode = cur;
        break;
      }
      if (depth >= 4) continue;
      for (const nextId of cur.linkedId) {
        if (visited.has(nextId)) continue;
        visited.add(nextId);
        if (isTraversableMainTreeNode(tree.nodes[String(nextId)])) {
          queue.push({ id: nextId, depth: depth + 1 });
        }
      }
    }
    expect(reachableAttrNode).toBeDefined();
    const attrId = reachableAttrNode!.id;

    useBuildStore.temporal.getState().clear();
    useBuildStore.getState().quickSetAttributeNode(tree, attrId, 'dex', 0, 'int');

    let spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAllocMode(spec, attrId)).toBe(0);
    expect(getNodeAttributeChoice(spec, attrId)).toBe('dex');
    expect(spec.attributeOverrides.dex).toContain(attrId);

    // Single undo reverts both allocation and attribute override atomically
    useBuildStore.temporal.getState().undo();
    spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAllocMode(spec, attrId)).toBeNull();
    expect(getNodeAttributeChoice(spec, attrId)).toBeNull();

    // Redo restores both, then switch to Strength and round-trip via PoB 2 code
    useBuildStore.temporal.getState().redo();
    useBuildStore.getState().quickSetAttributeNode(tree, attrId, 'str', 0, 'int');
    spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAttributeChoice(spec, attrId)).toBe('str');
    expect(spec.attributeOverrides.str).toContain(attrId);
    expect(spec.attributeOverrides.dex).not.toContain(attrId);

    const decoded = decodePob2Build(encodePob2Build(useBuildStore.getState().build));
    expect(decoded.specs[0]!.attributeOverrides.str).toContain(attrId);

    // Refund cleans up override cleanly
    useBuildStore.getState().refundNode(tree, attrId);
    spec = useBuildStore.getState().build.specs[0]!;
    expect(getNodeAllocMode(spec, attrId)).toBeNull();
    expect(getNodeAttributeChoice(spec, attrId)).toBeNull();
  });

  it('supports Undo and Redo via useBuildStore.temporal', () => {
    const startNode = tree.nodes[String(sorcStartNodeId)]!;
    const hop1Id = startNode.linkedId.find((id) => isTraversableMainTreeNode(tree.nodes[String(id)]))!;

    useBuildStore.temporal.getState().clear();

    useBuildStore.getState().allocateNode(tree, hop1Id, 0, 'int');
    expect(useBuildStore.getState().build.specs[0]!.nodes).toContain(hop1Id);

    useBuildStore.getState().setLevel(72);
    expect(useBuildStore.getState().build.level).toBe(72);

    // Undo level change
    useBuildStore.temporal.getState().undo();
    expect(useBuildStore.getState().build.level).toBe(1);
    expect(useBuildStore.getState().build.specs[0]!.nodes).toContain(hop1Id);

    // Undo node allocation
    useBuildStore.temporal.getState().undo();
    expect(useBuildStore.getState().build.specs[0]!.nodes).not.toContain(hop1Id);

    // Redo node allocation
    useBuildStore.temporal.getState().redo();
    expect(useBuildStore.getState().build.specs[0]!.nodes).toContain(hop1Id);

    // Redo level change
    useBuildStore.temporal.getState().redo();
    expect(useBuildStore.getState().build.level).toBe(72);
  });

  it('converts an older treeVersion spec to 0_5 and produces a TreeVersionConversionReport', () => {
    const startNode = tree.nodes[String(sorcStartNodeId)]!;
    const hop1Id = startNode.linkedId.find((id) => isTraversableMainTreeNode(tree.nodes[String(id)]))!;
    const obsoleteNodeA = 999991;
    const obsoleteNodeB = 999992;

    const legacyBuild = createEmptyBuild({
      name: 'Legacy 0.4 Build',
      classId: 7,
      ascendancyId: 'Stormweaver',
      treeVersion: '0_4',
    });
    legacyBuild.specs[0]!.nodes = [sorcStartNodeId, hop1Id, obsoleteNodeA, obsoleteNodeB];
    legacyBuild.specs[0]!.weaponSet1 = [hop1Id, obsoleteNodeA];
    legacyBuild.specs[0]!.attributeOverrides.int = [hop1Id, obsoleteNodeB];

    useBuildStore.getState().setBuild(legacyBuild, 'legacy-id');
    expect(useBuildStore.getState().build.specs[0]!.treeVersion).toBe('0_4');

    const report = useBuildStore.getState().convertActiveSpecToTree(tree);
    expect(report).toEqual({
      previousVersion: '0_4',
      targetVersion: '0_5',
      keptCount: 2,
      droppedNodeIds: [obsoleteNodeA, obsoleteNodeB],
    });

    const updatedState = useBuildStore.getState();
    expect(updatedState.lastConversionReport).toEqual(report);

    const convertedSpec = updatedState.build.specs[0]!;
    expect(convertedSpec.treeVersion).toBe('0_5');
    expect(convertedSpec.nodes).toEqual([sorcStartNodeId, hop1Id]);
    expect(convertedSpec.weaponSet1).toEqual([hop1Id]);
    expect(convertedSpec.attributeOverrides.int).toEqual([hop1Id]);
  });

  it('manages multiple tree specs and UI store state', () => {
    useBuildStore.getState().addSpec('Bossing Spec');
    expect(useBuildStore.getState().build.specs).toHaveLength(2);
    expect(useBuildStore.getState().build.activeSpec).toBe(1);
    expect(useBuildStore.getState().build.specs[1]!.title).toBe('Bossing Spec');

    useBuildStore.getState().setActiveSpec(0);
    expect(useBuildStore.getState().build.activeSpec).toBe(0);

    useUiStore.getState().setAllocMode(2);
    useUiStore.getState().setDefaultAttribute('dex');
    useUiStore.getState().setSearchQuery('Lightning');
    useUiStore.getState().focusCameraOn(100, -200, 0.35);

    const ui = useUiStore.getState();
    expect(ui.allocMode).toBe(2);
    expect(ui.defaultAttribute).toBe('dex');
    expect(ui.searchQuery).toBe('Lightning');
    expect(ui.cameraTarget).toEqual({ x: 100, y: -200, zoom: 0.35, nonce: 1 });
  });

  it('adds, equips, updates, and deletes items with undo support', () => {
    const wandRaw = [
      'Rarity: RARE',
      'Tempest Spire',
      'Attuned Wand',
      'Implicits: 0',
      '40% increased Spell Damage',
      '+25 to Intelligence',
    ].join('\n');

    useBuildStore.temporal.getState().clear();
    const id1 = useBuildStore.getState().addItem(wandRaw);
    expect(id1).toBe(1);
    expect(useBuildStore.getState().build.items['1']?.raw).toBe(wandRaw);

    useBuildStore.getState().equipItem('Weapon 1', id1);
    expect(useBuildStore.getState().build.itemSets[0]?.slots['Weapon 1']).toBe(id1);

    useBuildStore.getState().setActiveWeaponSet(2);
    expect(useBuildStore.getState().build.activeWeaponSet).toBe(2);

    // Undo weapon set switch -> Set 1
    useBuildStore.temporal.getState().undo();
    expect(useBuildStore.getState().build.activeWeaponSet).toBe(1);

    // Delete item -> also clears slot reference
    useBuildStore.getState().deleteItem(id1);
    expect(useBuildStore.getState().build.items['1']).toBeUndefined();
    expect(useBuildStore.getState().build.itemSets[0]?.slots['Weapon 1']).toBeUndefined();
  });

  it('toggles build.config with undo/redo and manages Power Report UI store state', () => {
    useBuildStore.temporal.getState().clear();

    useBuildStore.getState().setConfigValue('enemyIsShocked', true);
    useBuildStore.getState().setConfigValue('enemyLevel', 85);
    expect(useBuildStore.getState().build.config['enemyIsShocked']).toBe(true);
    expect(useBuildStore.getState().build.config['enemyLevel']).toBe(85);

    useBuildStore.temporal.getState().undo();
    expect(useBuildStore.getState().build.config['enemyLevel']).toBeUndefined();
    expect(useBuildStore.getState().build.config['enemyIsShocked']).toBe(true);

    useBuildStore.temporal.getState().redo();
    expect(useBuildStore.getState().build.config['enemyLevel']).toBe(85);

    const ui = useUiStore.getState();
    ui.setSidebarTab('power');
    ui.setPowerReportMetric('ehp');
    ui.setPowerHeatmapEnabled(true);
    ui.setPowerNodeScores({
      1234: {
        nodeId: 1234,
        pathLength: 2,
        dpsDelta: 450,
        ehpDelta: 1200,
        lifeDelta: 80,
        esDelta: 150,
        manaDelta: 40,
      },
    });

    const updated = useUiStore.getState();
    expect(updated.sidebarTab).toBe('power');
    expect(updated.powerReportMetric).toBe('ehp');
    expect(updated.powerHeatmapEnabled).toBe(true);
    expect(updated.powerNodeScores[1234]?.ehpDelta).toBe(1200);

    updated.clearPowerNodeScores();
    expect(useUiStore.getState().powerNodeScores).toEqual({});

    // Jewel Socket assignment + undo/redo & UI jewel popover
    const jewelSocket = Object.values(tree.nodes).find(
      (n) => n.type === 'Socket' || n.isJewelSocket,
    )!;
    useBuildStore.temporal.getState().clear();
    useBuildStore.getState().setSocketJewel(jewelSocket.id, 42);
    expect(useBuildStore.getState().build.specs[0]!.sockets[String(jewelSocket.id)]).toBe(42);
    useBuildStore.temporal.getState().undo();
    expect(
      useBuildStore.getState().build.specs[0]!.sockets[String(jewelSocket.id)],
    ).toBeUndefined();

    ui.openJewelPopover({ nodeId: jewelSocket.id, screenX: 120, screenY: 240 });
    expect(useUiStore.getState().jewelPopover).toEqual({
      nodeId: jewelSocket.id,
      screenX: 120,
      screenY: 240,
    });
    ui.openJewelPopover(null);
    expect(useUiStore.getState().jewelPopover).toBeNull();

    // Search match cycling resets on query change and wraps cleanly
    ui.setSearchQuery('lightning');
    ui.stepSearchMatch(1, 3);
    expect(useUiStore.getState().activeSearchMatchIndex).toBe(1);
    ui.stepSearchMatch(-1, 3);
    expect(useUiStore.getState().activeSearchMatchIndex).toBe(0);
    ui.stepSearchMatch(-1, 3);
    expect(useUiStore.getState().activeSearchMatchIndex).toBe(2);
    ui.setSearchQuery('chaos');
    expect(useUiStore.getState().activeSearchMatchIndex).toBe(0);

    // Compare modal and pinned comparison target
    ui.setCompareModalOpen(true);
    expect(useUiStore.getState().compareModalOpen).toBe(true);
    ui.setPinnedComparison({
      label: 'Baseline Spec',
      build: useBuildStore.getState().build,
      specIndex: 0,
    });
    expect(useUiStore.getState().pinnedComparison?.label).toBe('Baseline Spec');
    ui.setPinnedComparison(null);
    expect(useUiStore.getState().pinnedComparison).toBeNull();
  });
});
