import { parseItem } from '../calc/item';
import { parseModLine, parseModLines } from '../calc/modParser';
import { round, type ItemsPack, type Mod, type ParsedItem } from '../calc/types';
import type { StoredItem, TreeSpec } from '../schema/build';
import type { JewelRadiusDef, PassiveNode, PassiveTreePack } from '../schema/tree';
import { getNodeAttributeChoice } from './passiveSpec';

/**
 * Upstream PoB 2 `0_5` jewel radii (Data.lua#L668-L685 * PassiveTreeJewelDistanceMultiplier = 1.2).
 */
export const DEFAULT_JEWEL_RADII: readonly JewelRadiusDef[] = [
  { index: 1, label: 'Small', inner: 0, outer: 1200, color: '#bb6600' },
  { index: 2, label: 'Medium', inner: 0, outer: 1380, color: '#66ffcc' },
  { index: 3, label: 'Large', inner: 0, outer: 1560, color: '#3b82f6' },
  { index: 4, label: 'Very Large', inner: 0, outer: 1800, color: '#c100ff' },
  { index: 5, label: 'Very Small Ring', inner: 780, outer: 1140, color: '#d35400' },
  { index: 6, label: 'Small Ring', inner: 960, outer: 1320, color: '#66ffcc' },
  { index: 7, label: 'Medium-Small Ring', inner: 1140, outer: 1500, color: '#3b82f6' },
  { index: 8, label: 'Medium Ring', inner: 1320, outer: 1680, color: '#c100ff' },
  { index: 9, label: 'Medium-Large Ring', inner: 1500, outer: 1860, color: '#0b9300' },
  { index: 10, label: 'Large Ring', inner: 1680, outer: 2040, color: '#ffcc00' },
  { index: 11, label: 'Very Large Ring', inner: 1980, outer: 2340, color: '#ff6600' },
  { index: 12, label: 'Massive Ring', inner: 2160, outer: 2520, color: '#0099ff' },
];

export interface ResolvedJewelRadius extends JewelRadiusDef {
  socketNodeId: number;
  centerNodeId: number;
  centerMode: 'socket' | 'keystone';
  keystoneName?: string;
  allowsDisconnectedAllocation: boolean;
}

export interface NodesInJewelRadius {
  all: PassiveNode[];
  small: PassiveNode[];
  notables: PassiveNode[];
  keystones: PassiveNode[];
}

function getTreeRadii(tree: PassiveTreePack): readonly JewelRadiusDef[] {
  return tree.constants.jewelRadii && tree.constants.jewelRadii.length > 0
    ? tree.constants.jewelRadii
    : DEFAULT_JEWEL_RADII;
}

function findRadiusByLabel(
  tree: PassiveTreePack,
  label: string,
): JewelRadiusDef | undefined {
  const norm = label.trim().toLowerCase();
  return getTreeRadii(tree).find((r) => r.label.toLowerCase() === norm);
}

function collectActiveJewelLines(parsedJewel: ParsedItem): string[] {
  const out: string[] = [];
  for (const entry of [
    ...parsedJewel.enchantModLines,
    ...parsedJewel.implicitModLines,
    ...parsedJewel.explicitModLines,
  ]) {
    if (entry.disabled) continue;
    for (const sub of entry.line.split(/\r?\n/)) {
      const t = sub.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

function findKeystoneNodeByName(
  tree: PassiveTreePack,
  keystoneName: string,
): PassiveNode | undefined {
  const target = keystoneName.trim().toLowerCase();
  for (const node of Object.values(tree.nodes)) {
    if ((node.isKeystone || node.type === 'Keystone') && node.name.trim().toLowerCase() === target) {
      return node;
    }
  }
  return undefined;
}

/**
 * Resolves the spatial center, inner/outer world radius, color, and disconnected-allocation rule
 * for any socketed PoE 2 jewel. Returns `null` if the jewel has no radius effect or metadata.
 */
export function resolveJewelRadiusDef(
  tree: PassiveTreePack,
  socketNodeId: number,
  parsedJewel: ParsedItem,
): ResolvedJewelRadius | null {
  if (parsedJewel.type !== 'Jewel' && parsedJewel.jewelRadius === undefined) {
    return null;
  }

  const lines = collectActiveJewelLines(parsedJewel);
  let keystoneName: string | undefined;
  let allowsDisconnectedAllocation = false;
  let ringLabel = parsedJewel.jewelRadius?.ringLabel;
  let upgradedTo = parsedJewel.jewelRadius?.upgradedTo;

  for (const line of lines) {
    const fnMatch =
      /^passives in radius of (.+?) can be allocated without being connected to your tree$/i.exec(
        line,
      );
    if (fnMatch) {
      keystoneName = fnMatch[1]!.trim();
      allowsDisconnectedAllocation = true;
      continue;
    }
    if (/^passives in radius can be allocated without being connected to your tree$/i.test(line)) {
      allowsDisconnectedAllocation = true;
      continue;
    }
    const ringMatch = /^(?:only )?affects passives in (.+ ring)$/i.exec(line);
    if (ringMatch) {
      ringLabel = ringMatch[1]!.trim();
      continue;
    }
    const upgMatch = /^upgrades? radius to (large|very large)$/i.exec(line);
    if (upgMatch) {
      upgradedTo = upgMatch[1]!.toLowerCase() === 'very large' ? 'Very Large' : 'Large';
    }
  }

  let centerNodeId = socketNodeId;
  let centerMode: 'socket' | 'keystone' = 'socket';
  if (keystoneName) {
    const ksNode = findKeystoneNodeByName(tree, keystoneName);
    if (!ksNode) return null;
    centerNodeId = ksNode.id;
    centerMode = 'keystone';
  }

  const resolvedLabel =
    ringLabel ??
    upgradedTo ??
    (parsedJewel.jewelRadius?.label && parsedJewel.jewelRadius.label.toLowerCase() !== 'variable'
      ? parsedJewel.jewelRadius.label
      : undefined);

  if (!resolvedLabel) {
    return null;
  }

  const radiusDef = findRadiusByLabel(tree, resolvedLabel);
  if (!radiusDef) {
    return null;
  }

  return {
    ...radiusDef,
    socketNodeId,
    centerNodeId,
    centerMode,
    ...(keystoneName ? { keystoneName } : {}),
    allowsDisconnectedAllocation,
  };
}

/**
 * Returns all valid passive nodes strictly within `[radiusDef.inner, radiusDef.outer]`
 * Euclidean distance of `centerNodeId`. Mirrors `PassiveTree.lua#L380-L396`.
 */
export function getNodesInJewelRadius(
  tree: PassiveTreePack,
  centerNodeId: number,
  radiusDef: Pick<JewelRadiusDef, 'inner' | 'outer'>,
): NodesInJewelRadius {
  const center = tree.nodes[String(centerNodeId)];
  const empty: NodesInJewelRadius = { all: [], small: [], notables: [], keystones: [] };
  if (!center) return empty;

  const minX = center.x - radiusDef.outer;
  const maxX = center.x + radiusDef.outer;
  const minY = center.y - radiusDef.outer;
  const maxY = center.y + radiusDef.outer;
  const innerSq = radiusDef.inner * radiusDef.inner;
  const outerSq = radiusDef.outer * radiusDef.outer;

  const all: PassiveNode[] = [];
  const small: PassiveNode[] = [];
  const notables: PassiveNode[] = [];
  const keystones: PassiveNode[] = [];

  for (const node of Object.values(tree.nodes)) {
    if (node.id === centerNodeId) continue;
    if (
      node.type === 'OnlyImage' ||
      node.isOnlyImage ||
      node.type === 'ClassStart' ||
      node.type === 'AscendClassStart' ||
      node.isAscendancyStart ||
      Boolean(node.ascendancyName)
    ) {
      continue;
    }
    const group = tree.groups[String(node.group)];
    if (!group || group.isProxy || group.ascendancyName) continue;
    if (node.x < minX || node.x > maxX || node.y < minY || node.y > maxY) continue;

    const dx = node.x - center.x;
    const dy = node.y - center.y;
    const distSq = dx * dx + dy * dy;
    if (distSq > outerSq || distSq < innerSq) continue;

    all.push(node);
    if (node.type === 'Keystone' || node.isKeystone) {
      keystones.push(node);
    } else if (node.type === 'Notable' || node.isNotable) {
      notables.push(node);
    } else if (node.type === 'Normal') {
      small.push(node);
    }
  }

  return { all, small, notables, keystones };
}

/**
 * Computes per-socket sets of nodes that can be allocated without a tree connection
 * (e.g. `From Nothing` around its target Keystone or `Controlled Metamorphosis` in its Ring).
 */
export function getDisconnectedAllocatableSources(
  tree: PassiveTreePack,
  spec: TreeSpec | undefined,
  items: Record<string, StoredItem> | undefined,
  itemsPack?: ItemsPack,
): Map<number, Set<number>> {
  const bySocket = new Map<number, Set<number>>();
  if (!spec?.sockets || !items) return bySocket;

  const allocatedSet = new Set(spec.nodes);
  for (const [socketIdStr, itemId] of Object.entries(spec.sockets)) {
    const socketNodeId = Number(socketIdStr);
    if (!Number.isFinite(socketNodeId) || !allocatedSet.has(socketNodeId)) continue;
    const stored = items[String(itemId)];
    if (!stored?.raw) continue;
    const parsedJewel = parseItem(stored.raw, itemsPack, `Jewel ${socketNodeId}`);
    const resolved = resolveJewelRadiusDef(tree, socketNodeId, parsedJewel);
    if (!resolved || !resolved.allowsDisconnectedAllocation) continue;

    const inRadius = getNodesInJewelRadius(tree, resolved.centerNodeId, resolved);
    const nodeIds = new Set<number>();
    for (const n of inRadius.all) {
      if (n.type !== 'Socket' && !n.isJewelSocket) {
        nodeIds.add(n.id);
      }
    }
    if (nodeIds.size > 0) {
      bySocket.set(socketNodeId, nodeIds);
    }
  }
  return bySocket;
}

export function getDisconnectedAllocatableNodes(
  tree: PassiveTreePack,
  spec: TreeSpec | undefined,
  items: Record<string, StoredItem> | undefined,
  itemsPack?: ItemsPack,
): Set<number> {
  const combined = new Set<number>();
  for (const nodeSet of getDisconnectedAllocatableSources(tree, spec, items, itemsPack).values()) {
    for (const id of nodeSet) {
      combined.add(id);
    }
  }
  return combined;
}

function getNodeModLines(node: PassiveNode, spec?: TreeSpec): string[] {
  if (node.isAttribute) {
    const choice = spec ? getNodeAttributeChoice(spec, node.id) : null;
    if (choice === 'str') return ['+5 to Strength'];
    if (choice === 'dex') return ['+5 to Dexterity'];
    if (choice === 'int') return ['+5 to Intelligence'];
    return [];
  }
  return node.stats ?? [];
}

function scaleAndCollectMods(
  lines: string[],
  multiplier: number,
  source: string,
  out: Mod[],
): void {
  const parsed = parseModLines(lines, source);
  for (const m of parsed.mods) {
    if (typeof m.value === 'number' && multiplier !== 1) {
      out.push({
        ...m,
        value: round(m.value * multiplier, 4),
      });
    } else {
      out.push(m);
    }
  }
}

/**
 * Evaluates spatial radius jewel modifiers (`Time-Lost`, `Against the Darkness`,
 * `% increased effect in Radius`, `Grants all bonuses of Unallocated Small Passives`,
 * `Allocated Small Passives grant nothing`) and `Grand Spectrum` counts for all
 * allocated socketed jewels.
 */
export function evaluateRadiusJewelEffects(params: {
  tree: PassiveTreePack;
  spec: TreeSpec;
  activeNodeIds: ReadonlySet<number>;
  socketedJewels: Array<{ socketNodeId: number; parsedJewel: ParsedItem }>;
}): Mod[] {
  const { tree, spec, activeNodeIds, socketedJewels } = params;
  const resultMods: Mod[] = [];

  const grandSpectrumCount = socketedJewels.filter(
    (j) => activeNodeIds.has(j.socketNodeId) && j.parsedJewel.name.toLowerCase().includes('grand spectrum'),
  ).length;

  for (const { socketNodeId, parsedJewel } of socketedJewels) {
    if (!activeNodeIds.has(socketNodeId)) continue;

    const lines = collectActiveJewelLines(parsedJewel);
    const jewelSource = `Jewel Radius: ${parsedJewel.name}`;

    // Handle Grand Spectrum per-jewel scaling
    if (grandSpectrumCount > 0) {
      for (const line of lines) {
        const gsMatch = /^(.+?) per socketed grand spectrum$/i.exec(line);
        if (gsMatch) {
          const baseStat = parseModLine(gsMatch[1]!.trim(), `Tree: Jewel (${parsedJewel.name})`);
          if (baseStat.supported) {
            for (const m of baseStat.mods) {
              resultMods.push({
                ...m,
                value:
                  typeof m.value === 'number' ? round(m.value * grandSpectrumCount, 4) : m.value,
              });
            }
          }
        }
      }
    }

    const resolved = resolveJewelRadiusDef(tree, socketNodeId, parsedJewel);
    if (!resolved) continue;

    const inRadius = getNodesInJewelRadius(tree, resolved.centerNodeId, resolved);
    const allocatedSmall = inRadius.small.filter((n) => activeNodeIds.has(n.id));
    const allocatedNotable = inRadius.notables.filter((n) => activeNodeIds.has(n.id));
    const unallocatedSmall = inRadius.small.filter((n) => !activeNodeIds.has(n.id));

    for (const line of lines) {
      const alsoGrantMatch =
        /^(small|notable) passive skills in radius also grant (.+)$/i.exec(line);
      if (alsoGrantMatch) {
        const isSmall = alsoGrantMatch[1]!.toLowerCase() === 'small';
        const count = isSmall ? allocatedSmall.length : allocatedNotable.length;
        if (count > 0) {
          const statRes = parseModLine(
            alsoGrantMatch[2]!.trim(),
            `${jewelSource} (${count} ${isSmall ? 'Small' : 'Notable'})`,
          );
          if (statRes.supported) {
            for (const m of statRes.mods) {
              resultMods.push({
                ...m,
                value: typeof m.value === 'number' ? round(m.value * count, 4) : m.value,
              });
            }
          }
        }
        continue;
      }

      const effMatch =
        /^(?:(small|notable|all)\s+)?passive skills in radius (?:also )?have (\d+(?:\.\d+)?)% (increased|reduced) effect$/i.exec(
          line,
        );
      if (effMatch) {
        const scope = (effMatch[1] ?? 'all').toLowerCase();
        const deltaPct =
          Number(effMatch[2]) * (effMatch[3]!.toLowerCase() === 'reduced' ? -1 : 1);
        const mult = deltaPct / 100;
        if (mult !== 0) {
          const targetNodes =
            scope === 'small'
              ? allocatedSmall
              : scope === 'notable'
                ? allocatedNotable
                : [...allocatedSmall, ...allocatedNotable];
          for (const node of targetNodes) {
            const nodeLines = getNodeModLines(node, spec);
            if (nodeLines.length > 0) {
              scaleAndCollectMods(nodeLines, mult, `${jewelSource} (${node.name || node.id})`, resultMods);
            }
          }
        }
        continue;
      }

      if (/^grants all bonuses of unallocated small passive skills in radius$/i.test(line)) {
        for (const node of unallocatedSmall) {
          const nodeLines = getNodeModLines(node, spec);
          if (nodeLines.length > 0) {
            scaleAndCollectMods(nodeLines, 1, `${jewelSource} (${node.name || node.id})`, resultMods);
          }
        }
        continue;
      }

      if (/^allocated small passive skills in radius grant nothing$/i.test(line)) {
        for (const node of allocatedSmall) {
          const nodeLines = getNodeModLines(node, spec);
          if (nodeLines.length > 0) {
            scaleAndCollectMods(nodeLines, -1, `${jewelSource} (Nullified ${node.name || node.id})`, resultMods);
          }
        }
      }
    }
  }

  return resultMods;
}
