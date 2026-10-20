import { describe, expect, it } from 'vitest';
import { createEmptyBuild, type TreeSpec } from '../schema/build';
import type { PassiveNode, PassiveTreePack } from '../schema/tree';
import {
  allocate,
  allocatePath,
  canPathThroughAllocMode,
  countAllocNodes,
  deallocateCascade,
  findStartFromNode,
  getAllocationPath,
  getCascadeRefundNodes,
  getEffectiveAllocMode,
  getNodeAllocMode,
  getNodeAttributeChoice,
  pointUsage,
  previewPath,
  previewRefund,
  refund,
  resolveSwitchableNode,
  switchAttributeNode,
} from './passiveSpec';

function makeNode(partial: Partial<PassiveNode> & { id: number; name: string }): PassiveNode {
  return {
    type: 'Normal',
    stats: [],
    group: 1,
    orbit: 0,
    orbitIndex: 0,
    angle: 0,
    x: 0,
    y: 0,
    linkedId: [],
    connections: [],
    ...partial,
  };
}

function createSyntheticTreePack(): PassiveTreePack {
  const nodesList: PassiveNode[] = [
    // Class start nodes
    makeNode({
      id: 1,
      name: 'Sorceress Start',
      type: 'ClassStart',
      classesStart: ['Sorceress'],
      linkedId: [2, 10, 50, 99],
    }),
    makeNode({
      id: 900,
      name: 'Warrior Start',
      type: 'ClassStart',
      classesStart: ['Warrior'],
      linkedId: [50, 51],
    }),

    // Main-tree trunk & branches
    makeNode({ id: 2, name: 'Trunk 1', linkedId: [1, 3] }),
    makeNode({ id: 3, name: 'Trunk Hub', linkedId: [2, 4, 5, 6, 7, 8, 9] }),

    // Branch A: 3 -> 4 -> 14 -> 24 -> 34 -> 30
    makeNode({ id: 4, name: 'Branch A1', linkedId: [3, 14] }),
    makeNode({ id: 14, name: 'Branch A2', linkedId: [4, 24] }),
    makeNode({ id: 24, name: 'Branch A3 Notable', type: 'Notable', isNotable: true, linkedId: [14, 34] }),
    makeNode({ id: 34, name: 'Branch A4 Pre-Diamond', linkedId: [24, 30] }),

    // Branch B: 3 -> 5 -> 15 -> 25 -> 35 -> 30
    makeNode({ id: 5, name: 'Branch B1', linkedId: [3, 15] }),
    makeNode({ id: 15, name: 'Branch B2', linkedId: [5, 25] }),
    makeNode({ id: 25, name: 'Branch B3 Notable', type: 'Notable', isNotable: true, linkedId: [15, 35] }),
    makeNode({ id: 35, name: 'Branch B4 Pre-Diamond', linkedId: [25, 30] }),

    // Shared diamond convergence node
    makeNode({ id: 30, name: 'Diamond Tip', linkedId: [34, 35, 31] }),
    makeNode({ id: 31, name: 'Beyond Diamond', linkedId: [30] }),

    // Forced-global main-tree nodes attached to hub 3
    makeNode({
      id: 6,
      name: 'Chaos Inoculation',
      type: 'Keystone',
      isKeystone: true,
      linkedId: [3],
    }),
    makeNode({
      id: 7,
      name: 'Jewel Socket 1',
      type: 'Socket',
      isJewelSocket: true,
      linkedId: [3, 17],
    }),
    makeNode({ id: 17, name: 'Past Socket Node', linkedId: [7] }),
    makeNode({
      id: 8,
      name: 'Socketed Notable',
      type: 'Notable',
      isNotable: true,
      containJewelSocket: true,
      linkedId: [3],
    }),

    // Attribute travel nodes: 3 -> 9 -> 19
    makeNode({
      id: 9,
      name: 'Attribute Travel 1',
      isAttribute: true,
      attributeOptions: [
        { id: 9, name: 'Strength', stats: ['+5 to Strength'] },
        { id: 9, name: 'Dexterity', stats: ['+5 to Dexterity'] },
        { id: 9, name: 'Intelligence', stats: ['+5 to Intelligence'] },
      ],
      linkedId: [3, 19],
    }),
    makeNode({
      id: 19,
      name: 'Attribute Travel 2',
      isAttribute: true,
      attributeOptions: [
        { id: 19, name: 'Strength', stats: ['+5 to Strength'] },
        { id: 19, name: 'Dexterity', stats: ['+5 to Dexterity'] },
        { id: 19, name: 'Intelligence', stats: ['+5 to Intelligence'] },
      ],
      linkedId: [9],
    }),

    // Switchable class node attached to start 1
    makeNode({
      id: 10,
      name: 'Switchable Start Passive',
      isSwitchable: true,
      switchableOptions: {
        Sorceress: {
          id: 10,
          name: 'Spell Damage',
          stats: ['12% increased Spell Damage'],
        },
        Warrior: {
          id: 10,
          name: 'Melee Damage',
          stats: ['12% increased Melee Damage'],
        },
      },
      linkedId: [1],
    }),

    // Cross-class boundary nodes: 1 -> 50 -> 900 (Warrior Start) -> 51
    makeNode({ id: 50, name: 'Near Warrior Start', linkedId: [1, 900] }),
    makeNode({ id: 51, name: 'Behind Warrior Start', linkedId: [900] }),

    // Decorative image-only node: 1 -> 99 (OnlyImage) -> 98
    makeNode({
      id: 99,
      name: 'Mastery Artwork',
      type: 'OnlyImage',
      isOnlyImage: true,
      linkedId: [1, 98],
    }),
    makeNode({ id: 98, name: 'Unreachable Behind Image', linkedId: [99] }),

    // Primary Ascendancy: Stormweaver
    makeNode({
      id: 100,
      name: 'Stormweaver Start',
      type: 'AscendClassStart',
      isAscendancyStart: true,
      ascendancyName: 'Stormweaver',
      linkedId: [101, 110],
    }),
    makeNode({
      id: 101,
      name: 'Stormweaver Minor 1',
      ascendancyName: 'Stormweaver',
      linkedId: [100, 102],
    }),
    makeNode({
      id: 102,
      name: 'Tempest Caller',
      type: 'Notable',
      isNotable: true,
      ascendancyName: 'Stormweaver',
      linkedId: [101, 103],
    }),
    makeNode({
      id: 103,
      name: 'Gated Ascendancy Notable',
      type: 'Notable',
      isNotable: true,
      ascendancyName: 'Stormweaver',
      unlockConstraint: {
        ascendancy: 'Stormweaver',
        nodes: [101, 102],
      },
      linkedId: [102, 104],
    }),
    makeNode({
      id: 104,
      name: 'Beyond Gated Ascendancy',
      ascendancyName: 'Stormweaver',
      linkedId: [103],
    }),
    makeNode({
      id: 105,
      name: 'Free Ascendancy Bonus',
      ascendancyName: 'Stormweaver',
      isFreeAllocate: true,
      unlockConstraint: {
        ascendancy: 'Stormweaver',
        nodes: [102],
      },
      linkedId: [],
    }),

    // Multiple-choice ascendancy node + 3 exclusive option nodes
    makeNode({
      id: 110,
      name: 'Elemental Conflux Choice',
      type: 'Notable',
      isNotable: true,
      ascendancyName: 'Stormweaver',
      isMultipleChoice: true,
      linkedId: [100, 111, 112, 113],
    }),
    makeNode({
      id: 111,
      name: 'Choice: Lightning',
      ascendancyName: 'Stormweaver',
      isMultipleChoiceOption: true,
      linkedId: [110],
    }),
    makeNode({
      id: 112,
      name: 'Choice: Cold',
      ascendancyName: 'Stormweaver',
      isMultipleChoiceOption: true,
      linkedId: [110],
    }),
    makeNode({
      id: 113,
      name: 'Choice: Fire',
      ascendancyName: 'Stormweaver',
      isMultipleChoiceOption: true,
      linkedId: [110],
    }),

    // Other Primary Ascendancy: Chronomancer (to test ascendancy boundary isolation)
    makeNode({
      id: 200,
      name: 'Chronomancer Start',
      type: 'AscendClassStart',
      isAscendancyStart: true,
      ascendancyName: 'Chronomancer',
      linkedId: [201],
    }),
    makeNode({
      id: 201,
      name: 'Chronomancer Minor 1',
      ascendancyName: 'Chronomancer',
      linkedId: [200],
    }),

    // Secondary Ascendancy: Bloodline
    makeNode({
      id: 300,
      name: 'Bloodline Start',
      type: 'AscendClassStart',
      isAscendancyStart: true,
      ascendancyName: 'Bloodline',
      linkedId: [301],
    }),
    makeNode({ id: 301, name: 'Bloodline 1', ascendancyName: 'Bloodline', linkedId: [300, 302] }),
    makeNode({ id: 302, name: 'Bloodline 2', ascendancyName: 'Bloodline', linkedId: [301, 303] }),
    makeNode({ id: 303, name: 'Bloodline 3', ascendancyName: 'Bloodline', linkedId: [302, 304] }),
    makeNode({ id: 304, name: 'Bloodline 4', ascendancyName: 'Bloodline', linkedId: [303, 305] }),
    makeNode({ id: 305, name: 'Bloodline 5', ascendancyName: 'Bloodline', linkedId: [304, 306] }),
    makeNode({ id: 306, name: 'Bloodline 6', ascendancyName: 'Bloodline', linkedId: [305, 307] }),
    makeNode({ id: 307, name: 'Bloodline 7', ascendancyName: 'Bloodline', linkedId: [306, 308] }),
    makeNode({ id: 308, name: 'Bloodline 8', ascendancyName: 'Bloodline', linkedId: [307, 309] }),
    makeNode({ id: 309, name: 'Bloodline 9', ascendancyName: 'Bloodline', linkedId: [308] }),
  ];

  const nodesRecord: Record<string, PassiveNode> = {};
  for (const n of nodesList) {
    nodesRecord[String(n.id)] = n;
  }

  return {
    treeVersion: '0_5',
    upstreamCommit: 'bb52d6b368307457eb9c54bb13f1829993d390b1',
    bounds: { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 },
    constants: {
      orbitRadii: [0, 82, 162, 335, 493, 662, 846],
      skillsPerOrbit: [1, 12, 24, 24, 72, 72, 72],
      orbitAnglesByOrbit: [[0]],
    },
    classes: {
      '0': {
        classId: 0,
        integerId: 0,
        name: 'Sorceress',
        baseStr: 7,
        baseDex: 7,
        baseInt: 15,
        startNodeId: 1,
        ascendancies: [
          {
            id: 'Stormweaver',
            internalId: 'Stormweaver',
            name: 'Stormweaver',
            ascendClassId: 1,
            startNodeId: 100,
          },
          {
            id: 'Chronomancer',
            internalId: 'Chronomancer',
            name: 'Chronomancer',
            ascendClassId: 2,
            startNodeId: 200,
          },
        ],
      },
      '1': {
        classId: 1,
        integerId: 1,
        name: 'Warrior',
        baseStr: 15,
        baseDex: 7,
        baseInt: 7,
        startNodeId: 900,
        ascendancies: [],
      },
    },
    secondaryAscendancies: ['Bloodline'],
    jewelSlots: [7],
    groups: {
      '1': {
        id: 1,
        x: 0,
        y: 0,
        orbits: [0],
        nodes: nodesList.map((n) => n.id),
      },
    },
    nodes: nodesRecord,
    pointBudgets: {
      maxLevelPoints: 99,
      maxWeaponSetPoints: 24,
      maxAscendancyPoints: 8,
      maxSecondaryAscendancyPoints: 8,
    },
  };
}

function createStarterSpec(overrides?: Partial<TreeSpec>): TreeSpec {
  const build = createEmptyBuild({ classId: 0, ascendancyId: 'Stormweaver' });
  return {
    ...build.specs[0]!,
    secondaryAscendancyId: 1,
    ...overrides,
  };
}

describe('passiveSpec — PoB 2 PassiveSpec rules port', () => {
  const tree = createSyntheticTreePack();

  describe('1. Weapon-set & global pathing isolation (canPathThroughAllocMode & getAllocationPath)', () => {
    it('enforces canPathThroughAllocMode matrix matching PassiveSpec.lua#L897-L901', () => {
      // Global (0) can only path through Global (0)
      expect(canPathThroughAllocMode(0, 0)).toBe(true);
      expect(canPathThroughAllocMode(0, 1)).toBe(false);
      expect(canPathThroughAllocMode(0, 2)).toBe(false);

      // Weapon Set 1 (1) can path through Global (0) and Weapon Set 1 (1), not Set 2 (2)
      expect(canPathThroughAllocMode(1, 0)).toBe(true);
      expect(canPathThroughAllocMode(1, 1)).toBe(true);
      expect(canPathThroughAllocMode(1, 2)).toBe(false);

      // Weapon Set 2 (2) can path through Global (0) and Weapon Set 2 (2), not Set 1 (1)
      expect(canPathThroughAllocMode(2, 0)).toBe(true);
      expect(canPathThroughAllocMode(2, 1)).toBe(false);
      expect(canPathThroughAllocMode(2, 2)).toBe(true);
    });

    it('prevents global nodes from pathing through weapon-set nodes, and prevents sets 1 and 2 from pathing through each other', () => {
      let spec = createStarterSpec();

      // Allocate Trunk 1 (node 2) and Trunk Hub (node 3) in Weapon Set 1
      spec = allocatePath(tree, spec, 3, 1);
      expect(spec.nodes).toEqual([2, 3]);
      expect(spec.weaponSet1).toEqual([2, 3]);
      expect(getNodeAllocMode(spec, 2)).toBe(1);
      expect(getNodeAllocMode(spec, 3)).toBe(1);

      // Global (mode 0) cannot path through Weapon Set 1 nodes (2, 3) to reach Branch A1 (node 4)
      expect(getAllocationPath(tree, spec, 4, 0)).toEqual([]);

      // Weapon Set 2 (mode 2) cannot path through Weapon Set 1 nodes (2, 3) to reach Branch A1 (node 4)
      expect(getAllocationPath(tree, spec, 4, 2)).toEqual([]);

      // Weapon Set 1 (mode 1) CAN path from node 3 (mode 1) to Branch A1 (node 4)
      expect(getAllocationPath(tree, spec, 4, 1)).toEqual([4]);
      spec = allocatePath(tree, spec, 4, 1);
      expect(getNodeAllocMode(spec, 4)).toBe(1);
    });

    it('allows both weapon sets to branch from a global trunk and prefers mode 0 roots on distance ties', () => {
      let spec = createStarterSpec();

      // Allocate Trunk 1 (2) and Hub (3) globally (mode 0)
      spec = allocatePath(tree, spec, 3, 0);

      // Allocate Branch A (4 -> 14 -> 24) in Weapon Set 1 (mode 1) — note node 24 has LOWER ID than 25
      spec = allocatePath(tree, spec, 24, 1);
      // Allocate Branch B (5 -> 15 -> 25) in Global (mode 0) — note node 25 has HIGHER ID than 24
      spec = allocatePath(tree, spec, 25, 0);

      // Node 30 is 2 hops away from both 24 (mode 1, via 34) and 25 (mode 0, via 35).
      // When pathing to 30 in mode 1, both roots 24 (mode 1) and 25 (mode 0) are compatible and equidistant,
      // and mode 0 root (25 -> 35 -> 30) is preferred on ties over mode 1 root (24 -> 34 -> 30)!
      const pathTo30 = getAllocationPath(tree, spec, 30, 1);
      expect(pathTo30).toEqual([35, 30]);

      // Meanwhile in mode 2, root 24 (mode 1) is incompatible, so mode 2 also paths via 25 (mode 0)
      expect(getAllocationPath(tree, spec, 30, 2)).toEqual([35, 30]);
    });

    it('excludes OnlyImage nodes and forbids crossing ClassStart or ascendancy boundaries', () => {
      const spec = createStarterSpec();

      // Node 99 is OnlyImage; node 98 is only connected via 99
      expect(getAllocationPath(tree, spec, 99, 0)).toEqual([]);
      expect(getAllocationPath(tree, spec, 98, 0)).toEqual([]);

      // Node 50 is reachable from Sorceress Start (1), but Warrior Start (900) and node 51 behind it cannot be pathed
      expect(getAllocationPath(tree, spec, 50, 0)).toEqual([50]);
      expect(getAllocationPath(tree, spec, 900, 0)).toEqual([]);
      expect(getAllocationPath(tree, spec, 51, 0)).toEqual([]);

      // Chronomancer ascendancy node (201) cannot be pathed when active ascendancy is Stormweaver
      expect(getAllocationPath(tree, spec, 201, 0)).toEqual([]);
    });
  });

  describe('2. Forced global allocation (Keystones, Jewel Sockets, containJewelSocket, Ascendancy)', () => {
    it('forces Keystones, Sockets, containJewelSocket, and Ascendancy nodes to mode 0 even when requested in mode 1 or 2', () => {
      let spec = createStarterSpec();

      // Verify getEffectiveAllocMode directly
      expect(getEffectiveAllocMode(tree.nodes['6']!, 1)).toBe(0); // Keystone
      expect(getEffectiveAllocMode(tree.nodes['6']!, 2)).toBe(0);
      expect(getEffectiveAllocMode(tree.nodes['7']!, 1)).toBe(0); // Socket
      expect(getEffectiveAllocMode(tree.nodes['8']!, 2)).toBe(0); // containJewelSocket
      expect(getEffectiveAllocMode(tree.nodes['101']!, 1)).toBe(0); // Ascendancy
      expect(getEffectiveAllocMode(tree.nodes['4']!, 1)).toBe(1); // Normal node keeps mode 1
      expect(getEffectiveAllocMode(tree.nodes['4']!, 2)).toBe(2); // Normal node keeps mode 2

      // Allocate global trunk to Hub (3)
      spec = allocatePath(tree, spec, 3, 0);

      // Allocate Keystone (6) in Weapon Set 1 (mode 1) -> forced to global (0)
      spec = allocatePath(tree, spec, 6, 1);
      expect(spec.nodes).toContain(6);
      expect(spec.weaponSet1).not.toContain(6);
      expect(spec.weaponSet2).not.toContain(6);
      expect(getNodeAllocMode(spec, 6)).toBe(0);

      // Allocate Jewel Socket (7) and node beyond it (17) in Weapon Set 2 (mode 2)
      // Socket (7) is forced to global (0), while normal node (17) gets Weapon Set 2 (2)
      spec = allocatePath(tree, spec, 17, 2);
      expect(getNodeAllocMode(spec, 7)).toBe(0);
      expect(getNodeAllocMode(spec, 17)).toBe(2);

      // Allocate containJewelSocket Notable (8) in Weapon Set 1 (mode 1) -> forced to global (0)
      spec = allocatePath(tree, spec, 8, 1);
      expect(getNodeAllocMode(spec, 8)).toBe(0);

      // Allocate Ascendancy path (101 -> 102) in Weapon Set 1 (mode 1) -> forced to global (0)
      spec = allocatePath(tree, spec, 102, 1);
      expect(getNodeAllocMode(spec, 101)).toBe(0);
      expect(getNodeAllocMode(spec, 102)).toBe(0);
      expect(spec.weaponSet1).not.toContain(101);
      expect(spec.weaponSet1).not.toContain(102);
    });
  });

  describe('3. Auto-cascade refund (getCascadeRefundNodes & deallocateCascade)', () => {
    it('cascades dependent Weapon Set 1, Weapon Set 2, and Global branches when a global trunk node is refunded', () => {
      let spec = createStarterSpec();

      // Global trunk: 1 -> 2 -> 3
      spec = allocatePath(tree, spec, 3, 0);
      // Weapon Set 1 branch: 3 -> 4 -> 14
      spec = allocatePath(tree, spec, 14, 1);
      // Weapon Set 2 branch: 3 -> 5 -> 15
      spec = allocatePath(tree, spec, 15, 2);
      // Global Keystone on hub 3: node 6
      spec = allocatePath(tree, spec, 6, 0);
      // Attribute node on hub 3: node 9 -> 19
      spec = allocatePath(tree, spec, 19, 0, 'dex');
      // Independent branch from start: 1 -> 50
      spec = allocatePath(tree, spec, 50, 0);

      // Previewing refund on Trunk 1 (node 2) should include 2, 3, WS1 (4, 14), WS2 (5, 15), Keystone (6), Attribute (9, 19)
      // but NOT node 50 (which connects directly to Start 1).
      const cascade = getCascadeRefundNodes(tree, spec, 2);
      expect(cascade[0]).toBe(2);
      expect(new Set(cascade)).toEqual(new Set([2, 3, 4, 14, 5, 15, 6, 9, 19]));
      expect(cascade).not.toContain(50);

      // Execute cascade deallocation
      const nextSpec = deallocateCascade(tree, spec, 2);
      expect(nextSpec.nodes).toEqual([50]);
      expect(nextSpec.weaponSet1).toEqual([]);
      expect(nextSpec.weaponSet2).toEqual([]);
      expect(nextSpec.attributeOverrides).toEqual({ str: [], dex: [], int: [] });
    });

    it('preserves diamond nodes when an alternate valid path in compatible mode exists, but cascades when the mode-compatible path is broken', () => {
      let spec = createStarterSpec();

      // Allocate global diamond: 1 -> 2 -> 3 -> (4 -> 14 -> 24 -> 34) and (5 -> 15 -> 25 -> 35) -> 30
      spec = allocatePath(tree, spec, 34, 0);
      spec = allocatePath(tree, spec, 5, 0);
      spec = allocatePath(tree, spec, 25, 0);
      spec = allocatePath(tree, spec, 35, 0);
      spec = allocatePath(tree, spec, 30, 0);
      expect(findStartFromNode(tree, spec, 30)).toBe(true);

      // Refunding node 4 on Branch A in a closed undirected mode-0 loop only refunds node 4 itself,
      // because 14, 24, 34, and 30 remain connected to Start via 30 -> 35 -> 25 -> 15 -> 5 -> 3!
      const refundBranchA = getCascadeRefundNodes(tree, spec, 4);
      expect(refundBranchA).toEqual([4]);
      expect(refundBranchA).not.toContain(30);

      // Now test when Branch B is Weapon Set 1 (mode 1), while Branch A and node 30 are Global (mode 0)!
      let mixedSpec = createStarterSpec();
      mixedSpec = allocatePath(tree, mixedSpec, 3, 0);
      mixedSpec = allocatePath(tree, mixedSpec, 35, 1); // Branch B (5, 15, 25, 35) in mode 1
      mixedSpec = allocatePath(tree, mixedSpec, 30, 0); // paths via Branch A (4, 14, 24, 34, 30) in mode 0 because mode 0 cannot path through mode 1!

      // Because node 30 is Global (mode 0), it CANNOT rely on Branch B (mode 1) to reach Start!
      // Refunding node 4 on Global Branch A MUST cascade 4, 14, 24, 34, AND 30!
      const mixedCascade = getCascadeRefundNodes(tree, mixedSpec, 4);
      expect(new Set(mixedCascade)).toEqual(new Set([4, 14, 24, 34, 30]));
    });
  });

  describe('4. Point accounting & budget warnings (countAllocNodes)', () => {
    it('computes normalPassives = used - min(ws1, ws2), socket counts, and budget warnings matching Build.lua', () => {
      let spec = createStarterSpec();

      // Allocate 2 global trunk nodes (2, 3), 1 keystone (6), 1 socket (7), 1 notable with socket (8) = 5 global main-tree nodes
      spec = allocatePath(tree, spec, 3, 0);
      spec = allocatePath(tree, spec, 6, 0);
      spec = allocatePath(tree, spec, 7, 0);
      spec = allocatePath(tree, spec, 8, 0);

      // Allocate 3 nodes in Weapon Set 1 (4, 14, 24)
      spec = allocatePath(tree, spec, 24, 1);
      // Allocate 2 nodes in Weapon Set 2 (5, 15)
      spec = allocatePath(tree, spec, 15, 2);

      // Allocate 2 primary ascendancy nodes (101, 102) + 1 free-allocate ascendancy node (105)
      spec = allocatePath(tree, spec, 102, 0);
      spec = allocatePath(tree, spec, 105, 0);
      // Allocate 1 multiple-choice ascendancy parent (110) + 1 multiple-choice option (111)
      // Note: 110 costs 1 asc point; 111 (isMultipleChoiceOption) costs 0 asc points; 105 (isFreeAllocate) costs 0 points
      spec = allocatePath(tree, spec, 111, 0);

      // Allocate 3 secondary ascendancy nodes (301, 302, 303)
      spec = allocatePath(tree, spec, 303, 0);

      const usage = countAllocNodes(tree, spec);
      // used = 5 global + 3 ws1 + 2 ws2 = 10 main-tree nodes
      expect(usage.used).toBe(10);
      expect(usage.weaponSet1Used).toBe(3);
      expect(usage.weaponSet2Used).toBe(2);
      // normalPassives = 10 - min(3, 2) = 8
      expect(usage.normalPassives).toBe(8);
      expect(usage.sockets).toBe(1); // node 7 is type 'Socket'
      expect(usage.ascUsed).toBe(3); // 101, 102, 110 (excludes 105 isFreeAllocate and 111 isMultipleChoiceOption)
      expect(usage.secondaryAscUsed).toBe(3); // 301, 302, 303

      // Budgets: usedMax = 99 + 24 = 123, weaponSetMax = 24, ascMax = 8, secondaryAscMax = 8
      expect(usage.usedMax).toBe(123);
      expect(usage.weaponSetMax).toBe(24);
      expect(usage.ascMax).toBe(8);
      expect(usage.secondaryAscMax).toBe(8);
      expect(usage.overNormalBudget).toBe(false);
      expect(usage.overWeaponSet1Budget).toBe(false);
      expect(usage.overWeaponSet2Budget).toBe(false);
      expect(usage.overAscendancyBudget).toBe(false);
      expect(usage.overSecondaryAscendancyBudget).toBe(false);
      // ws1 (3) !== ws2 (2) and neither is over budget -> weaponSetMismatchWarning is true
      expect(usage.weaponSetMismatchWarning).toBe(true);
    });

    it('triggers budget exceeded flags and honors extraPoints options', () => {
      // Allocate 9 secondary ascendancy nodes (301..309) -> exceeds maxSecondaryAscendancyPoints (8)
      let spec = createStarterSpec();
      spec = allocatePath(tree, spec, 309, 0);

      const usage = countAllocNodes(tree, spec, {
        extraPassivePoints: 2,
        passivePointsToWeaponSetPoints: 4,
      });
      expect(usage.secondaryAscUsed).toBe(9);
      expect(usage.overSecondaryAscendancyBudget).toBe(true);
      expect(usage.usedMax).toBe(99 + 24 + 2);
      expect(usage.weaponSetMax).toBe(24 + 4);
      expect(usage.weaponSetMismatchWarning).toBe(false);

      // Test tight weaponSetMax budget
      const tightTree: PassiveTreePack = {
        ...tree,
        pointBudgets: {
          maxLevelPoints: 5,
          maxWeaponSetPoints: 2,
          maxAscendancyPoints: 2,
          maxSecondaryAscendancyPoints: 8,
        },
      };
      let overSpec = createStarterSpec();
      overSpec = allocatePath(tightTree, overSpec, 3, 0); // 2, 3 (2 global)
      overSpec = allocatePath(tightTree, overSpec, 24, 1); // 4, 14, 24 (3 ws1 > max 2)
      overSpec = allocatePath(tightTree, overSpec, 102, 0); // 101, 102 (2 asc)
      overSpec = allocatePath(tightTree, overSpec, 110, 0); // 110 (3rd asc > max 2)

      const overUsage = countAllocNodes(tightTree, overSpec);
      expect(overUsage.overWeaponSet1Budget).toBe(true);
      expect(overUsage.overWeaponSet2Budget).toBe(false);
      expect(overUsage.overAscendancyBudget).toBe(true);
      // When overWeaponSet1Budget is true, weaponSetMismatchWarning is suppressed just like Build.lua#L1075
      expect(overUsage.weaponSetMismatchWarning).toBe(false);
    });
  });

  describe('5. Attribute overrides & switchAttributeNode', () => {
    it('applies default attribute when allocating attribute travel nodes and switches cleanly via switchAttributeNode', () => {
      let spec = createStarterSpec();

      // Sorceress has highest baseInt (15), so allocating path 1 -> 2 -> 3 -> 9 -> 19 without defaultAttribute
      // defaults to 'int' for attribute nodes 9 and 19.
      spec = allocatePath(tree, spec, 9, 0);
      expect(getNodeAttributeChoice(spec, 9)).toBe('int');
      expect(spec.attributeOverrides).toEqual({
        str: [],
        dex: [],
        int: [9],
      });

      // Allocate node 19 with explicit defaultAttribute = 'str'; existing override on 9 stays 'int'
      spec = allocatePath(tree, spec, 19, 0, 'str');
      expect(getNodeAttributeChoice(spec, 9)).toBe('int');
      expect(getNodeAttributeChoice(spec, 19)).toBe('str');
      expect(spec.attributeOverrides).toEqual({
        str: [19],
        dex: [],
        int: [9],
      });

      // Switch node 9 from 'int' to 'dex' via switchAttributeNode
      spec = switchAttributeNode(tree, spec, 9, 'dex');
      expect(getNodeAttributeChoice(spec, 9)).toBe('dex');
      expect(spec.attributeOverrides).toEqual({
        str: [19],
        dex: [9],
        int: [],
      });

      // Switch node 9 to 'str'
      spec = switchAttributeNode(tree, spec, 9, 'str');
      expect(spec.attributeOverrides).toEqual({
        str: [19, 9],
        dex: [],
        int: [],
      });

      // Calling switchAttributeNode on a non-attribute node (e.g. node 3) is a no-op
      const unchanged = switchAttributeNode(tree, spec, 3, 'dex');
      expect(unchanged).toBe(spec);

      // Refunding node 19 removes 19 from attributeOverrides.str while keeping 9
      spec = deallocateCascade(tree, spec, 19);
      expect(spec.attributeOverrides).toEqual({
        str: [9],
        dex: [],
        int: [],
      });
    });
  });

  describe('6. unlockConstraint, isFreeAllocate, isMultipleChoiceOption, and isSwitchable nodes', () => {
    it('enforces unlockConstraint on pathing and cascades unlockConstraint dependents when prerequisites are refunded', () => {
      let spec = createStarterSpec();

      // Node 103 requires [101, 102] in unlockConstraint.nodes.
      // Before 101 and 102 are allocated, 103 and 104 cannot be pathed!
      expect(getAllocationPath(tree, spec, 103, 0)).toEqual([]);
      expect(getAllocationPath(tree, spec, 104, 0)).toEqual([]);
      // Free-allocate node 105 also requires [102]
      expect(getAllocationPath(tree, spec, 105, 0)).toEqual([]);

      // Allocate 101 -> 102 is still not allocated, so 103 and 105 remain locked
      spec = allocatePath(tree, spec, 101, 0);
      expect(getAllocationPath(tree, spec, 103, 0)).toEqual([]);
      expect(getAllocationPath(tree, spec, 105, 0)).toEqual([]);

      // Allocate 102 -> now [101, 102] are allocated, unlocking 103, 104, and free-allocate 105!
      spec = allocatePath(tree, spec, 102, 0);
      expect(getAllocationPath(tree, spec, 103, 0)).toEqual([103]);
      expect(getAllocationPath(tree, spec, 104, 0)).toEqual([103, 104]);
      expect(getAllocationPath(tree, spec, 105, 0)).toEqual([105]);

      spec = allocatePath(tree, spec, 104, 0);
      spec = allocatePath(tree, spec, 105, 0);
      expect(spec.nodes).toEqual([101, 102, 103, 104, 105]);
      expect(findStartFromNode(tree, spec, 104)).toBe(true);
      expect(findStartFromNode(tree, spec, 105)).toBe(true);

      // Refunding prerequisite 102 cascades 102, 103, 104, AND disconnected unlockConstraint dependent 105!
      const cascade = getCascadeRefundNodes(tree, spec, 102);
      expect(new Set(cascade)).toEqual(new Set([102, 103, 104, 105]));
      spec = deallocateCascade(tree, spec, 102);
      expect(spec.nodes).toEqual([101]);
    });

    it('enforces mutual exclusivity among sibling isMultipleChoiceOption nodes under an isMultipleChoice parent', () => {
      let spec = createStarterSpec();

      // Allocate Choice: Lightning (111) via parent 110
      spec = allocatePath(tree, spec, 111, 0);
      expect(spec.nodes).toEqual([110, 111]);

      // Allocating sibling Choice: Cold (112) automatically deallocates 111
      spec = allocatePath(tree, spec, 112, 0);
      expect(spec.nodes).toContain(110);
      expect(spec.nodes).toContain(112);
      expect(spec.nodes).not.toContain(111);

      // Allocating sibling Choice: Fire (113) automatically deallocates 112
      spec = allocatePath(tree, spec, 113, 0);
      expect(spec.nodes).toEqual([110, 113]);

      // Refunding parent 110 cascades the active option 113
      spec = deallocateCascade(tree, spec, 110);
      expect(spec.nodes).toEqual([]);
    });

    it('resolves isSwitchable nodes based on the active class and exposes thin wrapper aliases', () => {
      const sorcSpec = createStarterSpec({ classId: 0 });
      const warSpec = createStarterSpec({ classId: 1 });

      const sorcNode10 = resolveSwitchableNode(tree, sorcSpec, 10);
      expect(sorcNode10?.name).toBe('Spell Damage');
      expect(sorcNode10?.stats).toEqual(['12% increased Spell Damage']);

      const warNode10 = resolveSwitchableNode(tree, warSpec, 10);
      expect(warNode10?.name).toBe('Melee Damage');
      expect(warNode10?.stats).toEqual(['12% increased Melee Damage']);

      // Verify thin wrapper aliases match core functions
      expect(previewPath(tree, sorcSpec, 3, 0)).toEqual([2, 3]);
      const allocated = allocate(tree, sorcSpec, 3, 0);
      expect(previewRefund(tree, allocated, 2)).toEqual([2, 3]);
      expect(pointUsage(tree, allocated).used).toBe(2);
      expect(refund(tree, allocated, 2).nodes).toEqual([]);
    });
  });
});
