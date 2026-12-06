/**
 * Path of Building 2 — Passive Spec Rules Port
 *
 * Structure-faithful, idiomatic TypeScript port of PoB 2's `PassiveSpec` graph,
 * allocation mode, dependency cascade, attribute override, and point accounting rules.
 *
 * Upstream reference: PathOfBuildingCommunity/PathOfBuilding-PoE2 @ bb52d6b368307457eb9c54bb13f1829993d390b1
 * Source files:
 *   - src/Classes/PassiveSpec.lua
 *   - src/Modules/Build.lua
 *
 * Licensed under the MIT License. See NOTICE in the repository root for attribution.
 */

import type { AllocMode, AttributeChoice, TreeSpec } from '../schema/build';
import type { AscendancyDef, ClassDef, PassiveNode, PassiveTreePack } from '../schema/tree';

export interface ExtraPointOptions {
  /** Bonus passive skill points beyond standard quest rewards (`mainOutput.ExtraPoints`). */
  extraPassivePoints?: number;
  /** Passive points converted to weapon set points (`mainOutput.PassivePointsToWeaponSetPoints`). */
  passivePointsToWeaponSetPoints?: number;
}

export interface PointUsage {
  /** Total main-tree allocated passive points (includes global, weaponSet1, and weaponSet2 nodes; excludes ClassStart and isFreeAllocate). */
  used: number;
  /** Primary ascendancy points used (excludes AscendClassStart, isFreeAllocate, and isMultipleChoiceOption). */
  ascUsed: number;
  /** Secondary ascendancy points used (excludes AscendClassStart, isFreeAllocate, and isMultipleChoiceOption). */
  secondaryAscUsed: number;
  /** Number of allocated jewel socket nodes on the tree. */
  sockets: number;
  /** Number of nodes allocated in Weapon Set 1 (`allocMode === 1`). */
  weaponSet1Used: number;
  /** Number of nodes allocated in Weapon Set 2 (`allocMode === 2`). */
  weaponSet2Used: number;
  /** Normal passive points consumed (`used - Math.min(weaponSet1Used, weaponSet2Used)`). */
  normalPassives: number;

  /** Maximum normal passive points budget (`maxLevelPoints + maxWeaponSetPoints + extraPassivePoints`). */
  usedMax: number;
  /** Maximum weapon set passive points budget (`maxWeaponSetPoints + passivePointsToWeaponSetPoints`). */
  weaponSetMax: number;
  /** Maximum primary ascendancy passive points budget (`maxAscendancyPoints`, default 8). */
  ascMax: number;
  /** Maximum secondary ascendancy passive points budget (`maxSecondaryAscendancyPoints`, default 8). */
  secondaryAscMax: number;

  /** Alias for `usedMax`. */
  maxNormalPassives: number;
  /** Alias for `weaponSetMax`. */
  maxWeaponSetPassives: number;
  /** Alias for `ascMax`. */
  maxAscendancyPassives: number;
  /** Alias for `secondaryAscMax`. */
  maxSecondaryAscendancyPassives: number;

  /** True when `normalPassives > usedMax`. */
  overNormalBudget: boolean;
  /** True when `weaponSet1Used > weaponSetMax`. */
  overWeaponSet1Budget: boolean;
  /** True when `weaponSet2Used > weaponSetMax`. */
  overWeaponSet2Budget: boolean;
  /** True when `ascUsed > ascMax`. */
  overAscendancyBudget: boolean;
  /** True when `secondaryAscUsed > secondaryAscMax`. */
  overSecondaryAscendancyBudget: boolean;
  /** True when neither weapon set exceeds budget, but `weaponSet1Used !== weaponSet2Used`. */
  weaponSetMismatchWarning: boolean;
}

/**
 * Checks whether a path in `allocMode` is allowed to traverse a node allocated in `nodeAllocMode`.
 * Normal allocation (`0`) can only use normal (`0`) nodes; weapon set allocation (`1` or `2`)
 * can use normal (`0`) nodes or nodes of its own weapon set.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L897-L901 @ bb52d6b
 */
export function canPathThroughAllocMode(allocMode: AllocMode, nodeAllocMode: AllocMode): boolean {
  return nodeAllocMode === 0 || (allocMode > 0 && nodeAllocMode === allocMode);
}

/**
 * Determines the effective allocation mode for `node` when allocating in `requestedMode`.
 * Keystones, jewel sockets, nodes containing a jewel socket, ascendancy nodes, start nodes,
 * and free-allocate nodes are always forced to `0` (global) even if `requestedMode` is `1` or `2`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1002-L1007 @ bb52d6b
 */
export function getEffectiveAllocMode(node: PassiveNode, requestedMode: AllocMode): AllocMode {
  if (
    Boolean(node.ascendancyName) ||
    node.type === 'Keystone' ||
    Boolean(node.isKeystone) ||
    node.type === 'Socket' ||
    Boolean(node.isJewelSocket) ||
    Boolean(node.containJewelSocket) ||
    node.type === 'ClassStart' ||
    node.type === 'AscendClassStart' ||
    Boolean(node.isAscendancyStart) ||
    Boolean(node.isFreeAllocate)
  ) {
    return 0;
  }
  return requestedMode;
}

/**
 * Returns the allocation mode (`0`, `1`, or `2`) of `nodeId` in `spec`, or `null` if not allocated.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L152-L160,L421-L423 @ bb52d6b
 */
export function getNodeAllocMode(spec: TreeSpec, nodeId: number): AllocMode | null {
  if (!spec.nodes.includes(nodeId)) {
    return null;
  }
  if (spec.weaponSet1.includes(nodeId)) {
    return 1;
  }
  if (spec.weaponSet2.includes(nodeId)) {
    return 2;
  }
  return 0;
}

/**
 * Returns the currently selected attribute override (`'str' | 'dex' | 'int'`) for `nodeId`, or `null`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L228-L237,L344-L365 @ bb52d6b
 */
export function getNodeAttributeChoice(spec: TreeSpec, nodeId: number): AttributeChoice | null {
  if (spec.attributeOverrides.str.includes(nodeId)) return 'str';
  if (spec.attributeOverrides.dex.includes(nodeId)) return 'dex';
  if (spec.attributeOverrides.int.includes(nodeId)) return 'int';
  return null;
}

/**
 * Determines the default travel attribute for a class based on its highest base attribute
 * (falling back to `'int'` on ties or when no class is found).
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1009-L1011 @ bb52d6b
 */
export function getDefaultAttributeForClass(activeClass?: ClassDef): AttributeChoice {
  if (!activeClass) return 'int';
  const { baseStr, baseDex, baseInt } = activeClass;
  if (baseInt >= baseStr && baseInt >= baseDex) return 'int';
  if (baseStr >= baseDex && baseStr >= baseInt) return 'str';
  return 'dex';
}

function getNode(tree: PassiveTreePack, nodeId: number): PassiveNode | undefined {
  return tree.nodes[String(nodeId)];
}

function isClassStartNode(node: PassiveNode): boolean {
  return node.type === 'ClassStart' || Boolean(node.classesStart && node.classesStart.length > 0);
}

function isAscendClassStartNode(node: PassiveNode): boolean {
  return node.type === 'AscendClassStart' || Boolean(node.isAscendancyStart);
}

/**
 * Resolves the active `ClassDef` for `spec.classId`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L186-L195,L689-L703 @ bb52d6b
 */
export function getActiveClass(tree: PassiveTreePack, spec: TreeSpec): ClassDef | undefined {
  const direct = tree.classes[String(spec.classId)];
  if (direct && (direct.classId === spec.classId || direct.integerId === spec.classId)) {
    return direct;
  }
  for (const cls of Object.values(tree.classes)) {
    if (cls.classId === spec.classId || cls.integerId === spec.classId) {
      return cls;
    }
  }
  return direct;
}

function matchesAscendancyIdentifier(asc: AscendancyDef, identifier: string): boolean {
  if (!identifier) return false;
  return (
    asc.id === identifier ||
    asc.internalId === identifier ||
    asc.name === identifier ||
    String(asc.ascendClassId) === identifier
  );
}

/**
 * Resolves the active primary `AscendancyDef` for `spec.ascendancyId`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L195-L202,L726-L740 @ bb52d6b
 */
export function getActiveAscendancy(
  tree: PassiveTreePack,
  spec: TreeSpec,
  activeClass?: ClassDef,
): AscendancyDef | undefined {
  if (!spec.ascendancyId) return undefined;
  const cls = activeClass ?? getActiveClass(tree, spec);
  if (cls) {
    const found = cls.ascendancies.find((a) => matchesAscendancyIdentifier(a, spec.ascendancyId));
    if (found) return found;
  }
  for (const c of Object.values(tree.classes)) {
    const found = c.ascendancies.find((a) => matchesAscendancyIdentifier(a, spec.ascendancyId));
    if (found) return found;
  }
  return undefined;
}

/**
 * Resolves a switchable node (`isSwitchable: true`) for the current class or ascendancy in `spec`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1518-L1526 @ bb52d6b
 */
export function resolveSwitchableNode(
  tree: PassiveTreePack,
  spec: TreeSpec,
  nodeOrId: PassiveNode | number,
): PassiveNode | undefined {
  const node = typeof nodeOrId === 'number' ? getNode(tree, nodeOrId) : nodeOrId;
  if (!node) return undefined;
  if (!node.isSwitchable || !node.switchableOptions) return node;

  const activeClass = getActiveClass(tree, spec);
  const activeAsc = getActiveAscendancy(tree, spec, activeClass);

  const candidateKeys: string[] = [];
  if (activeClass?.name) candidateKeys.push(activeClass.name);
  if (activeAsc?.name) candidateKeys.push(activeAsc.name);
  if (activeAsc?.id) candidateKeys.push(activeAsc.id);
  if (activeAsc?.internalId) candidateKeys.push(activeAsc.internalId);
  if (spec.ascendancyId) candidateKeys.push(spec.ascendancyId);

  for (const key of candidateKeys) {
    const opt = node.switchableOptions[key];
    if (opt) {
      return {
        ...node,
        name: opt.name ?? node.name,
        stats: opt.stats ?? node.stats,
        icon: opt.icon ?? node.icon,
        ascendancyName: opt.ascendancyName ?? node.ascendancyName,
      };
    }
  }
  return node;
}

/**
 * Finds the `AscendClassStart` node ID for a given ascendancy name or identifier.
 *
 * // Ported from src/Classes/PassiveTree.lua#L235-L244 @ bb52d6b
 */
export function getAscendancyStartNodeId(
  tree: PassiveTreePack,
  ascendancyIdentifier: string,
): number | undefined {
  if (!ascendancyIdentifier) return undefined;
  for (const cls of Object.values(tree.classes)) {
    for (const asc of cls.ascendancies) {
      if (matchesAscendancyIdentifier(asc, ascendancyIdentifier) && asc.startNodeId !== undefined) {
        return asc.startNodeId;
      }
    }
  }
  for (const node of Object.values(tree.nodes)) {
    if (
      isAscendClassStartNode(node) &&
      (node.ascendancyName === ascendancyIdentifier ||
        Boolean(node.switchableOptions && node.switchableOptions[ascendancyIdentifier]))
    ) {
      return node.id;
    }
  }
  return undefined;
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

function isAscendancyAllowedForSpec(
  tree: PassiveTreePack,
  spec: TreeSpec,
  ascendancyName: string,
  allocatedNodeIds: ReadonlySet<number>,
): boolean {
  // Secondary ascendancies are allowed when present in tree.secondaryAscendancies
  if (tree.secondaryAscendancies.includes(ascendancyName)) {
    if (spec.secondaryAscendancyId <= 0) {
      return true;
    }
    const selectedSecondary = tree.secondaryAscendancies[spec.secondaryAscendancyId - 1];
    return !selectedSecondary || selectedSecondary === ascendancyName;
  }

  // If no primary ascendancyId is restricted on the spec, allow any ascendancy on the tree
  if (!spec.ascendancyId) {
    return true;
  }

  const activeAsc = getActiveAscendancy(tree, spec);
  if (activeAsc) {
    if (
      activeAsc.name === ascendancyName ||
      activeAsc.id === ascendancyName ||
      activeAsc.internalId === ascendancyName
    ) {
      return true;
    }
  }
  if (spec.ascendancyId === ascendancyName) {
    return true;
  }

  // Also allow if the ascendancy's start node is explicitly in spec.nodes
  const startId = getAscendancyStartNodeId(tree, ascendancyName);
  if (startId !== undefined && allocatedNodeIds.has(startId)) {
    return true;
  }

  return false;
}

/**
 * Checks whether all prerequisite nodes in `node.unlockConstraint.nodes` are allocated.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L931-L946 @ bb52d6b
 */
function areUnlockConstraintsMet(
  allocatedSet: ReadonlySet<number>,
  node: PassiveNode,
): boolean {
  if (!node.unlockConstraint || node.unlockConstraint.nodes.length === 0) {
    return true;
  }
  for (const reqNodeId of node.unlockConstraint.nodes) {
    if (!allocatedSet.has(reqNodeId)) {
      return false;
    }
  }
  return true;
}

/**
 * Builds the map of allocated node ID -> effective `AllocMode` for `spec`,
 * optionally excluding a set of node IDs and including active start nodes.
 */
function buildAllocatedModeMap(
  tree: PassiveTreePack,
  spec: TreeSpec,
  excludeIds?: ReadonlySet<number>,
): Map<number, AllocMode> {
  const ws1Set = new Set(spec.weaponSet1);
  const ws2Set = new Set(spec.weaponSet2);
  const modeMap = new Map<number, AllocMode>();

  const activeClass = getActiveClass(tree, spec);
  if (activeClass && (!excludeIds || !excludeIds.has(activeClass.startNodeId))) {
    if (getNode(tree, activeClass.startNodeId)) {
      modeMap.set(activeClass.startNodeId, 0);
    }
  }

  const activeAsc = getActiveAscendancy(tree, spec, activeClass);
  if (activeAsc?.startNodeId !== undefined && (!excludeIds || !excludeIds.has(activeAsc.startNodeId))) {
    if (getNode(tree, activeAsc.startNodeId)) {
      modeMap.set(activeAsc.startNodeId, 0);
    }
  } else if (spec.ascendancyId) {
    const ascStartId = getAscendancyStartNodeId(tree, spec.ascendancyId);
    if (ascStartId !== undefined && (!excludeIds || !excludeIds.has(ascStartId))) {
      if (getNode(tree, ascStartId)) {
        modeMap.set(ascStartId, 0);
      }
    }
  }

  if (spec.secondaryAscendancyId > 0) {
    const secAscName = tree.secondaryAscendancies[spec.secondaryAscendancyId - 1];
    if (secAscName) {
      const secStartId = getAscendancyStartNodeId(tree, secAscName);
      if (secStartId !== undefined && (!excludeIds || !excludeIds.has(secStartId))) {
        if (getNode(tree, secStartId)) {
          modeMap.set(secStartId, 0);
        }
      }
    }
  }

  for (const nodeId of spec.nodes) {
    if (excludeIds?.has(nodeId)) continue;
    const node = getNode(tree, nodeId);
    if (!node || node.type === 'OnlyImage' || node.isOnlyImage) continue;
    const rawMode: AllocMode = ws1Set.has(nodeId) ? 1 : ws2Set.has(nodeId) ? 2 : 0;
    const effectiveMode = getEffectiveAllocMode(node, rawMode);
    modeMap.set(nodeId, effectiveMode);

    // If an ascendancy node is allocated, ensure its AscendClassStart is also present as a mode-0 start root
    const ascName = getEffectiveAscendancyName(tree, spec, node);
    if (ascName) {
      const ascStartId = getAscendancyStartNodeId(tree, ascName);
      if (ascStartId !== undefined && (!excludeIds || !excludeIds.has(ascStartId))) {
        if (getNode(tree, ascStartId)) {
          modeMap.set(ascStartId, 0);
        }
      }
    }
  }

  return modeMap;
}

export type DisconnectedAllocatableInput =
  | ReadonlySet<number>
  | ReadonlyMap<number, ReadonlySet<number>>;

function isNodeDisconnectedAllocatable(
  disconnected: DisconnectedAllocatableInput | undefined,
  nodeId: number,
  excludedSources?: ReadonlySet<number>,
): boolean {
  if (!disconnected) return false;
  if (disconnected instanceof Set) {
    return (disconnected as ReadonlySet<number>).has(nodeId);
  }
  for (const [sourceSocketId, nodeSet] of (disconnected as ReadonlyMap<number, ReadonlySet<number>>).entries()) {
    if (excludedSources?.has(sourceSocketId)) continue;
    if (nodeSet.has(nodeId)) return true;
  }
  return false;
}

/**
 * Internal reachability helper operating on a precomputed `allocatedModes` map.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1094-L1125 @ bb52d6b
 */
function canNodeReachStartInMap(
  tree: PassiveTreePack,
  spec: TreeSpec,
  allocatedModes: ReadonlyMap<number, AllocMode>,
  nodeId: number,
  modeOverride?: AllocMode,
  disconnectedAllocatable?: DisconnectedAllocatableInput,
  excludedDisconnectedSources?: ReadonlySet<number>,
): boolean {
  const startNode = getNode(tree, nodeId);
  if (!startNode || startNode.type === 'OnlyImage' || startNode.isOnlyImage) {
    return false;
  }

  const allocatedSet = new Set(allocatedModes.keys());
  if (!areUnlockConstraintsMet(allocatedSet, startNode)) {
    return false;
  }

  const mode: AllocMode = modeOverride ?? allocatedModes.get(nodeId) ?? 0;
  const startAscName = getEffectiveAscendancyName(tree, spec, startNode);

  // Ascendancy node reachability
  if (startAscName) {
    if (!isAscendancyAllowedForSpec(tree, spec, startAscName, allocatedSet)) {
      return false;
    }
    if (startNode.isFreeAllocate || isAscendClassStartNode(startNode)) {
      return true;
    }
    const targetAscStartId = getAscendancyStartNodeId(tree, startAscName);

    const visited = new Set<number>([nodeId]);
    const queue: number[] = [nodeId];
    let head = 0;

    while (head < queue.length) {
      const currId = queue[head++]!;
      const currNode = getNode(tree, currId);
      if (!currNode) continue;

      for (const otherId of currNode.linkedId) {
        if (visited.has(otherId)) continue;
        const otherNode = getNode(tree, otherId);
        if (!otherNode || otherNode.type === 'OnlyImage' || otherNode.isOnlyImage) continue;

        const otherIsTargetAscStart =
          (targetAscStartId !== undefined && otherId === targetAscStartId) ||
          (isAscendClassStartNode(otherNode) &&
            (getEffectiveAscendancyName(tree, spec, otherNode) === startAscName ||
              Boolean(otherNode.switchableOptions?.[startAscName])));

        if (otherIsTargetAscStart) {
          return true;
        }

        const otherAscName = getEffectiveAscendancyName(tree, spec, otherNode);
        if (otherAscName !== startAscName) continue;
        if (!allocatedModes.has(otherId)) continue;

        const otherMode = allocatedModes.get(otherId)!;
        if (!canPathThroughAllocMode(mode, otherMode)) continue;
        if (!areUnlockConstraintsMet(allocatedSet, otherNode)) continue;

        if (otherNode.isFreeAllocate) {
          return true;
        }

        visited.add(otherId);
        queue.push(otherId);
      }
    }

    return false;
  }

  // Main-tree node reachability
  const activeClass = getActiveClass(tree, spec);
  const classStartNodeId = activeClass?.startNodeId;
  if (startNode.isFreeAllocate) {
    return true;
  }
  if (classStartNodeId !== undefined && nodeId === classStartNodeId) {
    return true;
  }
  if (isClassStartNode(startNode)) {
    return classStartNodeId !== undefined && nodeId === classStartNodeId;
  }
  if (
    isNodeDisconnectedAllocatable(disconnectedAllocatable, nodeId, excludedDisconnectedSources)
  ) {
    return true;
  }

  const visited = new Set<number>([nodeId]);
  const queue: number[] = [nodeId];
  let head = 0;

  while (head < queue.length) {
    const currId = queue[head++]!;
    const currNode = getNode(tree, currId);
    if (!currNode) continue;

    for (const otherId of currNode.linkedId) {
      if (visited.has(otherId)) continue;
      const otherNode = getNode(tree, otherId);
      if (!otherNode || otherNode.type === 'OnlyImage' || otherNode.isOnlyImage) continue;

      if (classStartNodeId !== undefined && otherId === classStartNodeId) {
        return true;
      }

      // Cannot traverse through other classes' start nodes or into ascendancies
      if (isClassStartNode(otherNode) || isAscendClassStartNode(otherNode)) continue;
      if (getEffectiveAscendancyName(tree, spec, otherNode)) continue;
      if (!allocatedModes.has(otherId)) continue;

      const otherMode = allocatedModes.get(otherId)!;
      if (!canPathThroughAllocMode(mode, otherMode)) continue;
      if (!areUnlockConstraintsMet(allocatedSet, otherNode)) continue;
      if (
        isNodeDisconnectedAllocatable(disconnectedAllocatable, otherId, excludedDisconnectedSources)
      ) {
        return true;
      }

      visited.add(otherId);
      queue.push(otherId);
    }
  }

  return false;
}

/**
 * Verifies whether `nodeId` can reach its valid start node (`ClassStart` for main tree,
 * `AscendClassStart` or `isFreeAllocate` for ascendancy) through allocated nodes that
 * satisfy `canPathThroughAllocMode` and `unlockConstraint`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1094-L1125 @ bb52d6b
 */
export function findStartFromNode(
  tree: PassiveTreePack,
  spec: TreeSpec,
  nodeId: number,
  allocMode?: AllocMode,
  disconnectedAllocatable?: DisconnectedAllocatableInput,
): boolean {
  const allocatedModes = buildAllocatedModeMap(tree, spec);
  if (!allocatedModes.has(nodeId) && allocMode === undefined) {
    return false;
  }
  return canNodeReachStartInMap(
    tree,
    spec,
    allocatedModes,
    nodeId,
    allocMode,
    disconnectedAllocatable,
  );
}

/**
 * Computes the shortest valid allocation path (BFS) from existing compatible allocated roots
 * to `targetNodeId` (including `targetNodeId` at the end, excluding already-allocated root nodes).
 *
 * Prefers mode `0` roots on distance ties just like `PassiveSpec.lua#L1435`, and respects
 * `OnlyImage` exclusion, ascendancy boundaries, `ClassStart` boundaries, and `unlockConstraint`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L903-L986,L1404-L1473 @ bb52d6b
 */
export function getAllocationPath(
  tree: PassiveTreePack,
  spec: TreeSpec,
  targetNodeId: number,
  allocMode: AllocMode,
  disconnectedAllocatable?: DisconnectedAllocatableInput,
): number[] {
  const targetNode = getNode(tree, targetNodeId);
  if (!targetNode || targetNode.type === 'OnlyImage' || targetNode.isOnlyImage) {
    return [];
  }
  if (isClassStartNode(targetNode) || isAscendClassStartNode(targetNode)) {
    return [];
  }

  const allocatedModes = buildAllocatedModeMap(tree, spec);
  const allocatedSet = new Set(allocatedModes.keys());

  // Target node's own unlockConstraint must be satisfied by currently allocated nodes
  if (!areUnlockConstraintsMet(allocatedSet, targetNode)) {
    return [];
  }

  const targetAscName = getEffectiveAscendancyName(tree, spec, targetNode);
  if (targetAscName && !isAscendancyAllowedForSpec(tree, spec, targetAscName, allocatedSet)) {
    return [];
  }

  // If target is already allocated in a compatible mode, no new nodes need to be allocated
  if (allocatedModes.has(targetNodeId)) {
    const existingMode = allocatedModes.get(targetNodeId)!;
    if (canPathThroughAllocMode(allocMode, existingMode)) {
      return [];
    }
    // Cannot overwrite an already-allocated node from an incompatible weapon set mode
    return [];
  }

  // Ensure the target ascendancy's start node is available as a mode-0 root when allowed
  if (targetAscName) {
    const ascStartId = getAscendancyStartNodeId(tree, targetAscName);
    if (ascStartId !== undefined && getNode(tree, ascStartId)) {
      allocatedModes.set(ascStartId, 0);
      allocatedSet.add(ascStartId);
    }
  }

  // Free-allocate nodes or nodes within From Nothing / Controlled Metamorphosis radius can be allocated directly
  if (
    targetNode.isFreeAllocate ||
    (!targetAscName && isNodeDisconnectedAllocatable(disconnectedAllocatable, targetNodeId))
  ) {
    return [targetNodeId];
  }

  // Seed BFS queue with compatible allocated roots, placing mode 0 roots before mode 1/2 roots
  // so ties in path length always prefer mode 0 roots (PassiveSpec.lua#L1435).
  const mode0Roots: number[] = [];
  const weaponSetRoots: number[] = [];

  for (const [rootId, rootMode] of allocatedModes.entries()) {
    const rootNode = getNode(tree, rootId);
    if (!rootNode || rootNode.type === 'OnlyImage' || rootNode.isOnlyImage) continue;
    if (!canPathThroughAllocMode(allocMode, rootMode)) continue;
    if (!areUnlockConstraintsMet(allocatedSet, rootNode)) continue;

    const rootAscName = getEffectiveAscendancyName(tree, spec, rootNode);
    const isTargetAscStart =
      targetAscName !== undefined &&
      isAscendClassStartNode(rootNode) &&
      (rootAscName === targetAscName || Boolean(rootNode.switchableOptions?.[targetAscName]));

    if (targetAscName) {
      if (rootAscName !== targetAscName && !isTargetAscStart) continue;
    } else {
      if (rootAscName || isAscendClassStartNode(rootNode)) continue;
    }

    if (rootMode === 0) {
      mode0Roots.push(rootId);
    } else {
      weaponSetRoots.push(rootId);
    }
  }

  mode0Roots.sort((a, b) => a - b);
  weaponSetRoots.sort((a, b) => a - b);

  const queue: number[] = [...mode0Roots, ...weaponSetRoots];
  const visited = new Set<number>(queue);
  const prev = new Map<number, number>();
  let head = 0;

  while (head < queue.length) {
    const currId = queue[head++]!;
    if (currId === targetNodeId) {
      const path: number[] = [];
      let step: number | undefined = targetNodeId;
      while (step !== undefined && prev.has(step)) {
        path.push(step);
        step = prev.get(step);
      }
      path.reverse();
      return path;
    }

    const currNode = getNode(tree, currId);
    if (!currNode) continue;
    if (!areUnlockConstraintsMet(allocatedSet, currNode)) continue;

    // Sort neighbors deterministically while preserving adjacency semantics
    for (const otherId of currNode.linkedId) {
      if (visited.has(otherId)) continue;
      const otherNode = getNode(tree, otherId);
      if (!otherNode || otherNode.type === 'OnlyImage' || otherNode.isOnlyImage) continue;
      if (isClassStartNode(otherNode) || isAscendClassStartNode(otherNode)) continue;

      const otherAscName = getEffectiveAscendancyName(tree, spec, otherNode);
      if ((otherAscName ?? '') !== (targetAscName ?? '')) continue;

      if (!areUnlockConstraintsMet(allocatedSet, otherNode)) continue;

      if (allocatedModes.has(otherId)) {
        const otherMode = allocatedModes.get(otherId)!;
        if (!canPathThroughAllocMode(allocMode, otherMode)) {
          continue;
        }
      }

      visited.add(otherId);
      prev.set(otherId, currId);
      queue.push(otherId);
    }
  }

  return [];
}

/**
 * Computes the full set of currently allocated nodes (including `targetNodeId` itself and
 * any dependent `global`, `weaponSet1`, `weaponSet2`, or `ascendancy` nodes, plus any nodes
 * whose `unlockConstraint` depends on removed nodes) that would lose reachability to their
 * start node if `targetNodeId` were deallocated.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1048-L1060,L1592-L1601,L1840-L2009 @ bb52d6b
 */
export function getCascadeRefundNodes(
  tree: PassiveTreePack,
  spec: TreeSpec,
  targetNodeId: number,
  disconnectedAllocatable?: DisconnectedAllocatableInput,
): number[] {
  if (!spec.nodes.includes(targetNodeId)) {
    return [];
  }
  const targetNode = getNode(tree, targetNodeId);
  if (targetNode && (isClassStartNode(targetNode) || isAscendClassStartNode(targetNode))) {
    return [];
  }

  // Record which modes each allocated node could reach start with prior to removing targetNodeId.
  // This ensures forced-global nodes (e.g. a Socket or Keystone allocated at the tip of a weapon-set branch)
  // cascade when their supporting weapon-set branch is removed, without falsely cascading on unrelated edits.
  const initialModes = buildAllocatedModeMap(tree, spec);
  const initialSupportedModes = new Map<number, AllocMode[]>();

  for (const nodeId of spec.nodes) {
    const node = getNode(tree, nodeId);
    if (!node || node.type === 'OnlyImage' || node.isOnlyImage) continue;
    const effectiveMode = initialModes.get(nodeId) ?? 0;

    if (effectiveMode !== 0) {
      initialSupportedModes.set(nodeId, [effectiveMode]);
    } else if (
      canNodeReachStartInMap(tree, spec, initialModes, nodeId, 0, disconnectedAllocatable)
    ) {
      initialSupportedModes.set(nodeId, [0]);
    } else {
      const fallbackModes: AllocMode[] = [];
      if (canNodeReachStartInMap(tree, spec, initialModes, nodeId, 1, disconnectedAllocatable)) {
        fallbackModes.push(1);
      }
      if (canNodeReachStartInMap(tree, spec, initialModes, nodeId, 2, disconnectedAllocatable)) {
        fallbackModes.push(2);
      }
      initialSupportedModes.set(nodeId, fallbackModes.length > 0 ? fallbackModes : [0]);
    }
  }

  const removedIds = new Set<number>([targetNodeId]);
  let changed = true;

  while (changed) {
    changed = false;
    const currentModes = buildAllocatedModeMap(tree, spec, removedIds);

    for (const nodeId of spec.nodes) {
      if (removedIds.has(nodeId)) continue;
      const node = getNode(tree, nodeId);
      if (!node || node.type === 'OnlyImage' || node.isOnlyImage) {
        removedIds.add(nodeId);
        changed = true;
        continue;
      }
      if (isClassStartNode(node) || isAscendClassStartNode(node)) {
        continue;
      }

      const requiredModes = initialSupportedModes.get(nodeId) ?? [currentModes.get(nodeId) ?? 0];
      const stillReachable = requiredModes.some((m) =>
        canNodeReachStartInMap(
          tree,
          spec,
          currentModes,
          nodeId,
          m,
          disconnectedAllocatable,
          removedIds,
        ),
      );

      if (!stillReachable) {
        removedIds.add(nodeId);
        changed = true;
      }
    }
  }

  const orderedResult: number[] = [targetNodeId];
  for (const nodeId of spec.nodes) {
    if (nodeId !== targetNodeId && removedIds.has(nodeId)) {
      orderedResult.push(nodeId);
    }
  }
  return orderedResult;
}

/**
 * Updates `spec.attributeOverrides.str / dex / int` for an attribute travel node (`isAttribute: true`).
 * Passing `choice = null` clears any attribute override for `nodeId`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L2751-L2762 @ bb52d6b
 */
export function switchAttributeNode(
  tree: PassiveTreePack,
  spec: TreeSpec,
  nodeId: number,
  choice: AttributeChoice | null,
): TreeSpec {
  const node = getNode(tree, nodeId);
  if (choice !== null && (!node || !node.isAttribute)) {
    return spec;
  }

  const str = spec.attributeOverrides.str.filter((id) => id !== nodeId);
  const dex = spec.attributeOverrides.dex.filter((id) => id !== nodeId);
  const int = spec.attributeOverrides.int.filter((id) => id !== nodeId);

  if (choice === 'str') str.push(nodeId);
  else if (choice === 'dex') dex.push(nodeId);
  else if (choice === 'int') int.push(nodeId);

  return {
    ...spec,
    attributeOverrides: { str, dex, int },
  };
}

/**
 * Finds sibling `isMultipleChoiceOption` node IDs that share a `isMultipleChoice` parent
 * (via `linkedId` or `unlockConstraint.nodes`) with `optionNode` so they can be deallocated
 * when `optionNode` is allocated.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1016-L1031 @ bb52d6b
 */
function getExclusiveMultipleChoiceSiblings(
  tree: PassiveTreePack,
  allocatedSet: ReadonlySet<number>,
  optionNode: PassiveNode,
): number[] {
  if (!optionNode.isMultipleChoiceOption) {
    return [];
  }

  const parentIds = new Set<number>();
  for (const neighborId of optionNode.linkedId) {
    const neighbor = getNode(tree, neighborId);
    if (neighbor && neighbor.isMultipleChoice && allocatedSet.has(neighborId) && neighborId !== optionNode.id) {
      parentIds.add(neighborId);
    }
  }
  if (optionNode.unlockConstraint) {
    for (const reqId of optionNode.unlockConstraint.nodes) {
      const reqNode = getNode(tree, reqId);
      if (reqNode && reqNode.isMultipleChoice && allocatedSet.has(reqId) && reqId !== optionNode.id) {
        parentIds.add(reqId);
      }
    }
  }

  const siblings = new Set<number>();
  for (const parentId of parentIds) {
    const parentNode = getNode(tree, parentId);
    if (!parentNode) continue;
    for (const candidateId of parentNode.linkedId) {
      if (candidateId === optionNode.id || !allocatedSet.has(candidateId)) continue;
      const candidate = getNode(tree, candidateId);
      if (candidate?.isMultipleChoiceOption) {
        siblings.add(candidateId);
      }
    }
  }

  // Also check any allocated isMultipleChoiceOption nodes whose unlockConstraint references a parent in parentIds
  if (parentIds.size > 0) {
    for (const allocId of allocatedSet) {
      if (allocId === optionNode.id) continue;
      const allocNode = getNode(tree, allocId);
      if (
        allocNode?.isMultipleChoiceOption &&
        allocNode.unlockConstraint?.nodes.some((id) => parentIds.has(id))
      ) {
        siblings.add(allocId);
      }
    }
  }

  return Array.from(siblings);
}

/**
 * Returns a new `TreeSpec` with all nodes along `getAllocationPath(tree, spec, targetNodeId, allocMode)`
 * allocated using `getEffectiveAllocMode(node, allocMode)`.
 *
 * - Newly allocated attribute nodes (`isAttribute: true`) without an existing override are recorded
 *   under `defaultAttribute` (defaulting to the class's highest base attribute or `'int'`).
 * - Enforces `isMultipleChoiceOption` / `isMultipleChoice` sibling exclusivity (`PassiveSpec.lua#L1016-L1031`).
 *
 * // Ported from src/Classes/PassiveSpec.lua#L988-L1035 @ bb52d6b
 */
export function allocatePath(
  tree: PassiveTreePack,
  spec: TreeSpec,
  targetNodeId: number,
  allocMode: AllocMode,
  defaultAttribute?: AttributeChoice,
  disconnectedAllocatable?: DisconnectedAllocatableInput,
): TreeSpec {
  const path = getAllocationPath(tree, spec, targetNodeId, allocMode, disconnectedAllocatable);
  if (path.length === 0) {
    return spec;
  }

  const activeClass = getActiveClass(tree, spec);
  const resolvedAttr: AttributeChoice = defaultAttribute ?? getDefaultAttributeForClass(activeClass);

  const nodesSet = new Set(spec.nodes);
  const ws1Set = new Set(spec.weaponSet1);
  const ws2Set = new Set(spec.weaponSet2);
  let nextSpec: TreeSpec = {
    ...spec,
    nodes: [...spec.nodes],
    weaponSet1: [...spec.weaponSet1],
    weaponSet2: [...spec.weaponSet2],
    attributeOverrides: {
      str: [...spec.attributeOverrides.str],
      dex: [...spec.attributeOverrides.dex],
      int: [...spec.attributeOverrides.int],
    },
  };

  for (const pathNodeId of path) {
    const pathNode = getNode(tree, pathNodeId);
    if (!pathNode) continue;

    const effectiveMode = getEffectiveAllocMode(pathNode, allocMode);
    nodesSet.add(pathNodeId);
    ws1Set.delete(pathNodeId);
    ws2Set.delete(pathNodeId);
    if (effectiveMode === 1) {
      ws1Set.add(pathNodeId);
    } else if (effectiveMode === 2) {
      ws2Set.add(pathNodeId);
    }

    if (pathNode.isAttribute && getNodeAttributeChoice(nextSpec, pathNodeId) === null) {
      nextSpec = switchAttributeNode(tree, nextSpec, pathNodeId, resolvedAttr);
    }

    if (pathNode.isMultipleChoiceOption) {
      const siblingsToRemove = getExclusiveMultipleChoiceSiblings(tree, nodesSet, pathNode);
      for (const sibId of siblingsToRemove) {
        nodesSet.delete(sibId);
        ws1Set.delete(sibId);
        ws2Set.delete(sibId);
        nextSpec = switchAttributeNode(tree, nextSpec, sibId, null);
      }
    }
  }

  return {
    ...nextSpec,
    nodes: Array.from(nodesSet),
    weaponSet1: Array.from(ws1Set),
    weaponSet2: Array.from(ws2Set),
  };
}

/**
 * Returns a new `TreeSpec` with all nodes in `getCascadeRefundNodes(tree, spec, targetNodeId)`
 * removed from `nodes`, `weaponSet1`, `weaponSet2`, `attributeOverrides`, and `masteryEffects`.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1037-L1060 @ bb52d6b
 */
export function deallocateCascade(
  tree: PassiveTreePack,
  spec: TreeSpec,
  targetNodeId: number,
  disconnectedAllocatable?: DisconnectedAllocatableInput,
): TreeSpec {
  const refundNodes = getCascadeRefundNodes(tree, spec, targetNodeId, disconnectedAllocatable);
  if (refundNodes.length === 0) {
    return spec;
  }

  const refundSet = new Set(refundNodes);
  const nextMasteryEffects = { ...spec.masteryEffects };
  for (const id of refundSet) {
    delete nextMasteryEffects[String(id)];
  }

  return {
    ...spec,
    nodes: spec.nodes.filter((id) => !refundSet.has(id)),
    weaponSet1: spec.weaponSet1.filter((id) => !refundSet.has(id)),
    weaponSet2: spec.weaponSet2.filter((id) => !refundSet.has(id)),
    attributeOverrides: {
      str: spec.attributeOverrides.str.filter((id) => !refundSet.has(id)),
      dex: spec.attributeOverrides.dex.filter((id) => !refundSet.has(id)),
      int: spec.attributeOverrides.int.filter((id) => !refundSet.has(id)),
    },
    masteryEffects: nextMasteryEffects,
  };
}

/**
 * Counts allocated passive, weapon-set, socket, ascendancy, and secondary-ascendancy points
 * and evaluates budget limits and warnings.
 *
 * // Ported from src/Classes/PassiveSpec.lua#L1063-L1090 @ bb52d6b
 * // Ported from src/Modules/Build.lua#L1026-L1085 @ bb52d6b
 */
export function countAllocNodes(
  tree: PassiveTreePack,
  spec: TreeSpec,
  extraPoints?: ExtraPointOptions,
): PointUsage {
  let used = 0;
  let ascUsed = 0;
  let secondaryAscUsed = 0;
  let sockets = 0;
  let weaponSet1Used = 0;
  let weaponSet2Used = 0;

  const ws1Set = new Set(spec.weaponSet1);
  const ws2Set = new Set(spec.weaponSet2);
  const secondaryAscSet = new Set(tree.secondaryAscendancies);
  const uniqueAllocNodeIds = new Set(spec.nodes);

  for (const nodeId of uniqueAllocNodeIds) {
    const node = getNode(tree, nodeId);
    if (!node || node.type === 'OnlyImage' || node.isOnlyImage) continue;

    const rawMode: AllocMode = ws1Set.has(nodeId) ? 1 : ws2Set.has(nodeId) ? 2 : 0;
    const effectiveMode = getEffectiveAllocMode(node, rawMode);
    const ascName = getEffectiveAscendancyName(tree, spec, node);

    if (!isClassStartNode(node) && !isAscendClassStartNode(node) && !node.isFreeAllocate) {
      if (ascName) {
        if (!node.isMultipleChoiceOption) {
          if (secondaryAscSet.has(ascName)) {
            secondaryAscUsed += 1;
          } else {
            ascUsed += 1;
          }
        }
      } else {
        used += 1;
      }

      if (node.type === 'Socket' || node.isJewelSocket) {
        sockets += 1;
      }

      if (effectiveMode === 1) {
        weaponSet1Used += 1;
      } else if (effectiveMode === 2) {
        weaponSet2Used += 1;
      }
    }
  }

  const extra = extraPoints?.extraPassivePoints ?? 0;
  const extraWeaponSets = extraPoints?.passivePointsToWeaponSetPoints ?? 0;

  const maxLevelPoints = tree.pointBudgets?.maxLevelPoints ?? 99;
  const maxWeaponSets = tree.pointBudgets?.maxWeaponSetPoints ?? 24;
  const ascMax = tree.pointBudgets?.maxAscendancyPoints ?? 8;
  const secondaryAscMax = tree.pointBudgets?.maxSecondaryAscendancyPoints ?? 8;

  const usedMax = maxLevelPoints + maxWeaponSets + extra;
  const weaponSetMax = maxWeaponSets + extraWeaponSets;
  const normalPassives = used - Math.min(weaponSet1Used, weaponSet2Used);

  const overNormalBudget = normalPassives > usedMax;
  const overWeaponSet1Budget = weaponSet1Used > weaponSetMax;
  const overWeaponSet2Budget = weaponSet2Used > weaponSetMax;
  const overAscendancyBudget = ascUsed > ascMax;
  const overSecondaryAscendancyBudget = secondaryAscUsed > secondaryAscMax;
  const weaponSetMismatchWarning =
    !overWeaponSet1Budget && !overWeaponSet2Budget && weaponSet1Used !== weaponSet2Used;

  return {
    used,
    ascUsed,
    secondaryAscUsed,
    sockets,
    weaponSet1Used,
    weaponSet2Used,
    normalPassives,
    usedMax,
    weaponSetMax,
    ascMax,
    secondaryAscMax,
    maxNormalPassives: usedMax,
    maxWeaponSetPassives: weaponSetMax,
    maxAscendancyPassives: ascMax,
    maxSecondaryAscendancyPassives: secondaryAscMax,
    overNormalBudget,
    overWeaponSet1Budget,
    overWeaponSet2Budget,
    overAscendancyBudget,
    overSecondaryAscendancyBudget,
    weaponSetMismatchWarning,
  };
}

// Thin typed wrapper aliases for planner UI consumption (§6 of handoff doc)
export const previewPath = getAllocationPath;
export const previewRefund = getCascadeRefundNodes;
export const allocate = allocatePath;
export const refund = deallocateCascade;
export const pointUsage = countAllocNodes;
