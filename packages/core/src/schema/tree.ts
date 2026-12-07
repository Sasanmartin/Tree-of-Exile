import { z } from 'zod';

/**
 * Node types derived during passive tree processing (mirrors `PassiveTree.lua` lines 224-295).
 */
export const PassiveNodeTypeSchema = z.enum([
  'Normal',
  'Notable',
  'Keystone',
  'Socket',
  'ClassStart',
  'AscendClassStart',
  'OnlyImage',
]);
export type PassiveNodeType = z.infer<typeof PassiveNodeTypeSchema>;

/**
 * Attribute option entry on an attribute travel node (`isAttribute: true`).
 */
export const AttributeNodeOptionSchema = z.object({
  id: z.number().int(),
  name: z.enum(['Strength', 'Dexterity', 'Intelligence']),
  stats: z.array(z.string()),
  icon: z.string().optional(),
});
export type AttributeNodeOption = z.infer<typeof AttributeNodeOptionSchema>;

/**
 * Switchable ascendancy/node option entry (`isSwitchable: true`).
 */
export const SwitchableNodeOptionSchema = z.object({
  id: z.number().int().optional(),
  name: z.string().optional(),
  stats: z.array(z.string()).optional(),
  ascendancyName: z.string().optional(),
  icon: z.string().optional(),
});
export type SwitchableNodeOption = z.infer<typeof SwitchableNodeOptionSchema>;

/**
 * Unlock constraint on a passive node (`unlockConstraint` in PoB 2 `tree.json`).
 */
export const UnlockConstraintSchema = z.object({
  ascendancy: z.string().optional(),
  nodes: z.array(z.number().int()),
});
export type UnlockConstraint = z.infer<typeof UnlockConstraintSchema>;

export const TreeImageAnchorSchema = z.object({
  image: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export type TreeImageAnchor = z.infer<typeof TreeImageAnchorSchema>;

export const ClassBackgroundSchema = TreeImageAnchorSchema.extend({
  bgWidth: z.number().optional(),
  bgHeight: z.number().optional(),
  activeWidth: z.number().optional(),
  activeHeight: z.number().optional(),
});
export type ClassBackground = z.infer<typeof ClassBackgroundSchema>;

export const GroupBackgroundSchema = z.object({
  image: z.string(),
  isHalfImage: z.boolean().optional(),
  offsetX: z.number().optional(),
  offsetY: z.number().optional(),
});
export type GroupBackground = z.infer<typeof GroupBackgroundSchema>;

export const NodeOverlayDefSchema = z.object({
  alloc: z.string(),
  path: z.string(),
  unalloc: z.string(),
});
export type NodeOverlayDef = z.infer<typeof NodeOverlayDefSchema>;

/**
 * Raw connection entry from `tree.json` (`node.connections`).
 */
export const RawNodeConnectionSchema = z.object({
  id: z.number().int(),
  orbit: z.number().int().optional(),
});
export type RawNodeConnection = z.infer<typeof RawNodeConnectionSchema>;

/**
 * Normalized Passive Node in our extracted `tree.json` pack.
 * Contains pre-computed world `(x, y)` coordinates, bidirectional `linkedId` adjacency list,
 * and all rule flags needed by the ported `PassiveSpec` graph logic.
 */
export const PassiveNodeSchema = z.object({
  id: z.number().int(),
  stringId: z.string().optional(),
  name: z.string(),
  type: PassiveNodeTypeSchema,
  icon: z.string().optional(),
  stats: z.array(z.string()),
  flavourText: z.array(z.string()).optional(),
  recipe: z.array(z.string()).optional(),
  group: z.number().int(),
  orbit: z.number().int(),
  orbitIndex: z.number().int(),
  /** Pre-computed orbit angle in radians (`orbitAnglesByOrbit[orbit][orbitIndex]`). */
  angle: z.number(),
  /** Pre-computed world X coordinate (`group.x + sin(angle) * orbitRadius`). */
  x: z.number(),
  /** Pre-computed world Y coordinate (`group.y - cos(angle) * orbitRadius`). */
  y: z.number(),
  /** Bidirectional graph adjacency list of node IDs (excludes `OnlyImage` nodes and self-loops, mirrors `PassiveTree.lua` `node.linkedId`). */
  linkedId: z.array(z.number().int()),
  /** Raw connection descriptors with orbit curvature info for rendering arcs. */
  connections: z.array(RawNodeConnectionSchema),

  // Rule & classification flags from PoB 2 `tree.json` / `PassiveTree.lua`:
  classesStart: z.array(z.string()).optional(),
  ascendancyName: z.string().optional(),
  isAscendancyStart: z.boolean().optional(),
  isNotable: z.boolean().optional(),
  isKeystone: z.boolean().optional(),
  isJewelSocket: z.boolean().optional(),
  containJewelSocket: z.boolean().optional(),
  isAttribute: z.boolean().optional(),
  isSwitchable: z.boolean().optional(),
  isMultipleChoice: z.boolean().optional(),
  isMultipleChoiceOption: z.boolean().optional(),
  isFreeAllocate: z.boolean().optional(),
  isOnlyImage: z.boolean().optional(),
  activeEffectImage: z.string().optional(),
  nodeOverlay: NodeOverlayDefSchema.optional(),
  attributeOptions: z.array(AttributeNodeOptionSchema).optional(),
  switchableOptions: z.record(z.string(), SwitchableNodeOptionSchema).optional(),
  unlockConstraint: UnlockConstraintSchema.optional(),
});
export type PassiveNode = z.infer<typeof PassiveNodeSchema>;

export const PassiveTreeGroupSchema = z.object({
  id: z.number().int(),
  x: z.number(),
  y: z.number(),
  orbits: z.array(z.number().int()),
  nodes: z.array(z.number().int()),
  isProxy: z.boolean().optional(),
  ascendancyName: z.string().optional(),
  isAscendancyStart: z.boolean().optional(),
  background: GroupBackgroundSchema.optional(),
});
export type PassiveTreeGroup = z.infer<typeof PassiveTreeGroupSchema>;

export const AscendancyDefSchema = z.object({
  id: z.string(),
  internalId: z.string(),
  name: z.string(),
  ascendClassId: z.number().int(),
  startNodeId: z.number().int().optional(),
  background: TreeImageAnchorSchema.optional(),
  replace: z.string().optional(),
  replaceBy: z.string().optional(),
});
export type AscendancyDef = z.infer<typeof AscendancyDefSchema>;

export const ClassDefSchema = z.object({
  classId: z.number().int(),
  integerId: z.number().int(),
  name: z.string(),
  baseStr: z.number().int(),
  baseDex: z.number().int(),
  baseInt: z.number().int(),
  startNodeId: z.number().int(),
  ascendancies: z.array(AscendancyDefSchema),
  background: ClassBackgroundSchema.optional(),
});
export type ClassDef = z.infer<typeof ClassDefSchema>;

export const JewelRadiusDefSchema = z.object({
  index: z.number().int(),
  label: z.string(),
  inner: z.number(),
  outer: z.number(),
  color: z.string(),
});
export type JewelRadiusDef = z.infer<typeof JewelRadiusDefSchema>;

export const PassiveTreeConstantsSchema = z.object({
  orbitRadii: z.array(z.number()),
  skillsPerOrbit: z.array(z.number().int()),
  orbitAnglesByOrbit: z.array(z.array(z.number())),
  jewelRadii: z.array(JewelRadiusDefSchema).optional(),
});
export type PassiveTreeConstants = z.infer<typeof PassiveTreeConstantsSchema>;

export const PassiveTreePackSchema = z.object({
  treeVersion: z.string(),
  upstreamCommit: z.string(),
  bounds: z.object({
    minX: z.number(),
    minY: z.number(),
    maxX: z.number(),
    maxY: z.number(),
  }),
  constants: PassiveTreeConstantsSchema,
  classes: z.record(z.string(), ClassDefSchema),
  secondaryAscendancies: z.array(z.string()).default([]),
  jewelSlots: z.array(z.number().int()),
  groups: z.record(z.string(), PassiveTreeGroupSchema),
  nodes: z.record(z.string(), PassiveNodeSchema),
  nodeOverlay: z.record(z.string(), NodeOverlayDefSchema).optional(),
  pointBudgets: z.object({
    maxLevelPoints: z.number().int().default(99),
    maxWeaponSetPoints: z.number().int().default(24),
    maxAscendancyPoints: z.number().int().default(8),
    maxSecondaryAscendancyPoints: z.number().int().default(8),
  }),
});
export type PassiveTreePack = z.infer<typeof PassiveTreePackSchema>;
