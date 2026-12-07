import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PassiveTreePackSchema,
  type AscendancyDef,
  type AttributeNodeOption,
  type ClassBackground,
  type ClassDef,
  type NodeOverlayDef,
  type PassiveNode,
  type PassiveNodeType,
  type PassiveTreeGroup,
  type PassiveTreePack,
  type RawNodeConnection,
  type SwitchableNodeOption,
  type TreeImageAnchor,
  type UnlockConstraint,
} from '../packages/core/src/schema/tree';

interface UpstreamPin {
  repository: string;
  commit: string;
  date: string;
  treeVersion: string;
}

interface RawAscendancy {
  id?: string;
  internalId: string;
  name: string;
  background?: TreeImageAnchor;
  replace?: string;
  replaceBy?: string;
}

interface RawClass {
  name: string;
  integerId: number;
  base_str: number;
  base_dex: number;
  base_int: number;
  ascendancies: RawAscendancy[];
  background?: {
    image: string;
    x: number;
    y: number;
    width: number;
    height: number;
    bg?: { width: number; height: number };
    active?: { width: number; height: number };
  };
}

interface RawGroup {
  x: number;
  y: number;
  orbits: number[];
  nodes: number[];
  isProxy?: boolean;
  background?: {
    image: string;
    isHalfImage?: boolean;
    offsetX?: number;
    offsetY?: number;
  };
}

interface RawNode {
  skill: number;
  stringId?: string;
  name?: string;
  icon?: string;
  stats?: string[];
  flavourText?: string | string[];
  recipe?: string[];
  group?: number;
  orbit?: number;
  orbitIndex?: number;
  connections?: RawNodeConnection[];
  classesStart?: string[];
  ascendancyName?: string;
  isAscendancyStart?: boolean;
  isNotable?: boolean;
  not?: boolean;
  isKeystone?: boolean;
  ks?: boolean;
  isJewelSocket?: boolean;
  containJewelSocket?: boolean;
  isAttribute?: boolean;
  isSwitchable?: boolean;
  isMultipleChoice?: boolean;
  isMultipleChoiceOption?: boolean;
  isFreeAllocate?: boolean;
  isOnlyImage?: boolean;
  activeEffectImage?: string;
  nodeOverlay?: NodeOverlayDef;
  options?: AttributeNodeOption[] | Record<string, SwitchableNodeOption>;
  unlockConstraint?: UnlockConstraint;
}

interface RawTreeData {
  tree?: string;
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
  constants: {
    orbitRadii: number[];
    skillsPerOrbit: number[];
    orbitAnglesByOrbit: number[][];
  };
  classes: RawClass[];
  groups: (RawGroup | null)[];
  nodes: Record<string, RawNode>;
  jewelSlots?: number[];
  nodeOverlay?: Record<string, NodeOverlayDef>;
}

function resolvePob2RepoPath(rootDir: string, treeVersion: string): string {
  const candidates = [
    process.env.POB2_PATH,
    path.resolve(rootDir, '../PathOfBuilding-PoE2'),
    '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/PathOfBuilding-PoE2',
    '/home/sasanmartin/.gemini/antigravity/scratch/PathOfBuilding-PoE2',
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    const treePath = path.join(candidate, 'src', 'TreeData', treeVersion, 'tree.json');
    if (fs.existsSync(treePath)) {
      return candidate;
    }
  }

  throw new Error(
    `Could not locate PoB 2 repository with src/TreeData/${treeVersion}/tree.json. Checked: ${candidates.join(', ')}`,
  );
}

/**
 * Determines node type using the exact precedence in PoB 2 `PassiveTree.lua` lines 225-287.
 */
function resolveNodeType(raw: RawNode): PassiveNodeType {
  if (raw.classesStart) {
    return 'ClassStart';
  }
  if (raw.isAscendancyStart) {
    return 'AscendClassStart';
  }
  if (raw.isOnlyImage) {
    return 'OnlyImage';
  }
  if (raw.isJewelSocket) {
    return 'Socket';
  }
  if (raw.ks || raw.isKeystone) {
    return 'Keystone';
  }
  if (raw.not || raw.isNotable) {
    return 'Notable';
  }
  return 'Normal';
}

export function extractTreePack(rootDir: string): PassiveTreePack {
  const pinPath = path.join(rootDir, 'upstream', 'pob2.json');
  const pin = JSON.parse(fs.readFileSync(pinPath, 'utf8')) as UpstreamPin;

  const pob2Dir = resolvePob2RepoPath(rootDir, pin.treeVersion);
  const rawTreePath = path.join(pob2Dir, 'src', 'TreeData', pin.treeVersion, 'tree.json');
  const rawTree = JSON.parse(fs.readFileSync(rawTreePath, 'utf8')) as RawTreeData;

  const { orbitRadii, skillsPerOrbit, orbitAnglesByOrbit } = rawTree.constants;

  // 1. Initialize classes and lookup maps (mirrors PassiveTree.lua lines 102-138)
  const classes: Record<string, ClassDef> = {};
  const classByName = new Map<string, ClassDef>();
  const ascendancyByName = new Map<string, AscendancyDef>();

  for (const rawClass of rawTree.classes) {
    const ascendancies: AscendancyDef[] = rawClass.ascendancies.map((rawAsc, idx) => {
      const ascId = rawAsc.id ?? rawAsc.name;
      const ascDef: AscendancyDef = {
        id: ascId,
        internalId: rawAsc.internalId,
        name: rawAsc.name,
        ascendClassId: idx + 1,
        ...(rawAsc.background
          ? {
              background: {
                image: rawAsc.background.image,
                x: rawAsc.background.x,
                y: rawAsc.background.y,
                width: rawAsc.background.width,
                height: rawAsc.background.height,
              },
            }
          : {}),
        ...(rawAsc.replace ? { replace: rawAsc.replace } : {}),
        ...(rawAsc.replaceBy ? { replaceBy: rawAsc.replaceBy } : {}),
      };
      ascendancyByName.set(ascId, ascDef);
      ascendancyByName.set(rawAsc.name, ascDef);
      return ascDef;
    });

    const classBg: ClassBackground | undefined = rawClass.background
      ? {
          image: rawClass.background.image,
          x: rawClass.background.x,
          y: rawClass.background.y,
          width: rawClass.background.width,
          height: rawClass.background.height,
          ...(rawClass.background.bg
            ? {
                bgWidth: rawClass.background.bg.width,
                bgHeight: rawClass.background.bg.height,
              }
            : {}),
          ...(rawClass.background.active
            ? {
                activeWidth: rawClass.background.active.width,
                activeHeight: rawClass.background.active.height,
              }
            : {}),
        }
      : undefined;

    const classDef: ClassDef = {
      classId: rawClass.integerId,
      integerId: rawClass.integerId,
      name: rawClass.name,
      baseStr: rawClass.base_str,
      baseDex: rawClass.base_dex,
      baseInt: rawClass.base_int,
      startNodeId: -1,
      ascendancies,
      ...(classBg ? { background: classBg } : {}),
    };

    classes[String(rawClass.integerId)] = classDef;
    classByName.set(rawClass.name, classDef);
  }

  // 2. Build 1-based group dictionary from the 0-indexed rawTree.groups array
  const groups: Record<string, PassiveTreeGroup> = {};
  rawTree.groups.forEach((rawGroup, idx) => {
    if (!rawGroup) {
      return;
    }
    const groupId = idx + 1;
    const group: PassiveTreeGroup = {
      id: groupId,
      x: rawGroup.x,
      y: rawGroup.y,
      orbits: rawGroup.orbits,
      nodes: rawGroup.nodes,
      ...(rawGroup.isProxy !== undefined ? { isProxy: rawGroup.isProxy } : {}),
      ...(rawGroup.background !== undefined ? { background: rawGroup.background } : {}),
    };
    groups[String(groupId)] = group;
  });

  // 3. First pass over nodes: classify, compute coordinates, wire class/ascendancy startNodeIds
  const nodes: Record<string, PassiveNode> = {};
  const linkedSets = new Map<number, Set<number>>();

  for (const [key, rawNode] of Object.entries(rawTree.nodes)) {
    if (key === 'root') {
      continue;
    }

    const id = rawNode.skill;
    const type = resolveNodeType(rawNode);

    // Wire ClassStart & AscendClassStart startNodeId (PassiveTree.lua lines 226-245)
    if (type === 'ClassStart' && rawNode.classesStart) {
      for (const className of rawNode.classesStart) {
        const cls = classByName.get(className);
        if (cls) {
          cls.startNodeId = id;
        }
      }
    } else if (type === 'AscendClassStart') {
      if (rawNode.ascendancyName) {
        const asc = ascendancyByName.get(rawNode.ascendancyName);
        if (asc) {
          asc.startNodeId = id;
        }
      }
      if (rawNode.isSwitchable && rawNode.options && !Array.isArray(rawNode.options)) {
        for (const ascName of Object.keys(rawNode.options)) {
          const optAsc = ascendancyByName.get(ascName);
          if (optAsc) {
            optAsc.startNodeId = id;
          }
        }
      }
    }

    const groupId = rawNode.group ?? 0;
    const orbit = rawNode.orbit ?? 0;
    const orbitIndex = rawNode.orbitIndex ?? 0;
    const group = groups[String(groupId)];

    let angle = 0;
    let x = 0;
    let y = 0;

    if (group) {
      if (rawNode.ascendancyName) {
        group.ascendancyName = rawNode.ascendancyName;
      }
      if (rawNode.isAscendancyStart) {
        group.isAscendancyStart = true;
      }
      angle = orbitAnglesByOrbit[orbit]?.[orbitIndex] ?? 0;
      const orbitRadius = orbitRadii[orbit] ?? 0;
      x = group.x + Math.sin(angle) * orbitRadius;
      y = group.y - Math.cos(angle) * orbitRadius;
    }

    const flavourText =
      rawNode.flavourText === undefined
        ? undefined
        : Array.isArray(rawNode.flavourText)
          ? rawNode.flavourText
          : [rawNode.flavourText];

    let attributeOptions: AttributeNodeOption[] | undefined;
    let switchableOptions: Record<string, SwitchableNodeOption> | undefined;

    if (rawNode.isAttribute && Array.isArray(rawNode.options)) {
      attributeOptions = rawNode.options.map((opt) => ({
        id: opt.id,
        name: opt.name,
        stats: opt.stats,
        ...(opt.icon !== undefined ? { icon: opt.icon } : {}),
      }));
    } else if (rawNode.isSwitchable && rawNode.options && !Array.isArray(rawNode.options)) {
      switchableOptions = {};
      for (const [optKey, optVal] of Object.entries(rawNode.options)) {
        switchableOptions[optKey] = {
          ...(optVal.id !== undefined ? { id: optVal.id } : {}),
          ...(optVal.name !== undefined ? { name: optVal.name } : {}),
          ...(optVal.stats !== undefined ? { stats: optVal.stats } : {}),
          ...(optVal.ascendancyName !== undefined ? { ascendancyName: optVal.ascendancyName } : {}),
          ...(optVal.icon !== undefined ? { icon: optVal.icon } : {}),
        };
      }
    }

    const connections: RawNodeConnection[] = (rawNode.connections ?? []).map((conn) => ({
      id: conn.id,
      ...(conn.orbit !== undefined ? { orbit: conn.orbit } : {}),
    }));

    const node: PassiveNode = {
      id,
      ...(rawNode.stringId !== undefined ? { stringId: rawNode.stringId } : {}),
      name: rawNode.name ?? '',
      type,
      ...(rawNode.icon !== undefined ? { icon: rawNode.icon } : {}),
      stats: rawNode.stats ?? [],
      ...(flavourText !== undefined ? { flavourText } : {}),
      ...(rawNode.recipe && rawNode.recipe.length > 0 ? { recipe: rawNode.recipe } : {}),
      group: groupId,
      orbit,
      orbitIndex,
      angle,
      x,
      y,
      linkedId: [],
      connections,
      ...(rawNode.classesStart !== undefined ? { classesStart: rawNode.classesStart } : {}),
      ...(rawNode.ascendancyName !== undefined ? { ascendancyName: rawNode.ascendancyName } : {}),
      ...(rawNode.isAscendancyStart !== undefined
        ? { isAscendancyStart: rawNode.isAscendancyStart }
        : {}),
      ...(rawNode.isNotable !== undefined ? { isNotable: rawNode.isNotable } : {}),
      ...(rawNode.isKeystone !== undefined ? { isKeystone: rawNode.isKeystone } : {}),
      ...(rawNode.isJewelSocket !== undefined ? { isJewelSocket: rawNode.isJewelSocket } : {}),
      ...(rawNode.containJewelSocket !== undefined
        ? { containJewelSocket: rawNode.containJewelSocket }
        : {}),
      ...(rawNode.isAttribute !== undefined ? { isAttribute: rawNode.isAttribute } : {}),
      ...(rawNode.isSwitchable !== undefined ? { isSwitchable: rawNode.isSwitchable } : {}),
      ...(rawNode.isMultipleChoice !== undefined
        ? { isMultipleChoice: rawNode.isMultipleChoice }
        : {}),
      ...(rawNode.isMultipleChoiceOption !== undefined
        ? { isMultipleChoiceOption: rawNode.isMultipleChoiceOption }
        : {}),
      ...(rawNode.isFreeAllocate !== undefined ? { isFreeAllocate: rawNode.isFreeAllocate } : {}),
      ...(rawNode.isOnlyImage !== undefined ? { isOnlyImage: rawNode.isOnlyImage } : {}),
      ...(rawNode.activeEffectImage !== undefined
        ? { activeEffectImage: rawNode.activeEffectImage }
        : {}),
      ...(rawNode.nodeOverlay !== undefined ? { nodeOverlay: rawNode.nodeOverlay } : {}),
      ...(attributeOptions !== undefined ? { attributeOptions } : {}),
      ...(switchableOptions !== undefined ? { switchableOptions } : {}),
      ...(rawNode.unlockConstraint !== undefined
        ? { unlockConstraint: rawNode.unlockConstraint }
        : {}),
    };

    nodes[String(id)] = node;
    linkedSets.set(id, new Set<number>());
  }

  // 4. Second pass: build bidirectional linkedId lists (mirrors PassiveTree.lua lines 306-326)
  for (const node of Object.values(nodes)) {
    for (const connection of node.connections) {
      const other = nodes[String(connection.id)];
      if (!other) {
        continue;
      }
      if (node.type === 'OnlyImage' || other.type === 'OnlyImage') {
        continue;
      }
      if (node.id === other.id) {
        continue;
      }
      linkedSets.get(node.id)?.add(other.id);
      linkedSets.get(other.id)?.add(node.id);
    }
  }

  for (const node of Object.values(nodes)) {
    const set = linkedSets.get(node.id);
    node.linkedId = set ? Array.from(set).sort((a, b) => a - b) : [];
  }

  const pack: PassiveTreePack = {
    treeVersion: pin.treeVersion,
    upstreamCommit: pin.commit,
    bounds: {
      minX: rawTree.min_x,
      minY: rawTree.min_y,
      maxX: rawTree.max_x,
      maxY: rawTree.max_y,
    },
    constants: {
      orbitRadii,
      skillsPerOrbit,
      orbitAnglesByOrbit,
      // Ported from src/Modules/Data.lua#L668-L685 * Misc.PassiveTreeJewelDistanceMultiplier (1.2)
      jewelRadii: [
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
      ],
    },
    classes,
    secondaryAscendancies: [],
    jewelSlots: rawTree.jewelSlots ?? [],
    groups,
    nodes,
    ...(rawTree.nodeOverlay !== undefined ? { nodeOverlay: rawTree.nodeOverlay } : {}),
    pointBudgets: {
      maxLevelPoints: 99,
      maxWeaponSetPoints: 24,
      maxAscendancyPoints: 8,
      maxSecondaryAscendancyPoints: 8,
    },
  };

  return PassiveTreePackSchema.parse(pack);
}

const currentFilePath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === currentFilePath) {
  const rootDir = path.resolve(path.dirname(currentFilePath), '..');
  const validatedPack = extractTreePack(rootDir);

  const outPath = path.join(
    rootDir,
    'apps',
    'desktop',
    'public',
    'packs',
    validatedPack.treeVersion,
    'tree.json',
  );
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(validatedPack));

  const nodeList = Object.values(validatedPack.nodes);
  const typeCounts: Record<string, number> = {};
  for (const node of nodeList) {
    typeCounts[node.type] = (typeCounts[node.type] ?? 0) + 1;
  }

  console.log(
    `Extracted tree pack '${validatedPack.treeVersion}' (${validatedPack.upstreamCommit.slice(0, 7)}) -> ${outPath}`,
  );
  console.log(
    `Nodes: ${nodeList.length}, Groups: ${Object.keys(validatedPack.groups).length}, Classes: ${Object.keys(validatedPack.classes).length}`,
  );
  console.log('Node types:', typeCounts);
}
