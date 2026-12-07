import { z } from 'zod';

/**
 * Unmapped PoB 2 XML attributes and child elements preserved for lossless round-tripping.
 */
export const UnknownXmlSchema = z.object({
  attrs: z.record(z.string(), z.string()).optional(),
  children: z.array(z.unknown()).optional(),
});

export type UnknownXml = z.infer<typeof UnknownXmlSchema>;

/**
 * Allocation mode for passive tree nodes (mirrors PoB 2's `allocMode`):
 * 0 = Global (standard passive points)
 * 1 = Weapon Set 1
 * 2 = Weapon Set 2
 */
export const AllocModeSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
export type AllocMode = z.infer<typeof AllocModeSchema>;

export const AttributeChoiceSchema = z.enum(['str', 'dex', 'int']);
export type AttributeChoice = z.infer<typeof AttributeChoiceSchema>;

export const AttributeOverridesSchema = z.object({
  str: z.array(z.number().int()),
  dex: z.array(z.number().int()),
  int: z.array(z.number().int()),
});
export type AttributeOverrides = z.infer<typeof AttributeOverridesSchema>;

/**
 * A single Passive Tree Spec (mirrors PoB 2's `<Spec>` element in `<Tree>`).
 */
export const TreeSpecSchema = z.object({
  title: z.string().optional(),
  treeVersion: z.string().default('0_5'),
  classId: z.number().int(),
  ascendancyId: z.string().default(''),
  secondaryAscendancyId: z.number().int().default(0),
  /** All allocated node IDs (includes global, weaponSet1, weaponSet2, and ascendancy nodes). */
  nodes: z.array(z.number().int()),
  /** Subset of `nodes` allocated in Weapon Set 1 (`allocMode === 1`). */
  weaponSet1: z.array(z.number().int()),
  /** Subset of `nodes` allocated in Weapon Set 2 (`allocMode === 2`). */
  weaponSet2: z.array(z.number().int()),
  /** Attribute travel node selections (`<Overrides><AttributeOverride .../></Overrides>`). */
  attributeOverrides: AttributeOverridesSchema,
  /** Mastery node ID -> selected effect ID (`{masteryId,effectId}`). */
  masteryEffects: z.record(z.string(), z.number().int()).default({}),
  /** Jewel socket node ID -> Item ID in `build.items`. */
  sockets: z.record(z.string(), z.number().int()).default({}),
  /** Node ID -> user note text (`<Notes><Note nodeId="...">...</Note></Notes>`). */
  nodeNotes: z.record(z.string(), z.string()).default({}),
  unknown: UnknownXmlSchema.optional(),
});
export type TreeSpec = z.infer<typeof TreeSpecSchema>;

/**
 * Stored item in the build's item pool (`<Items><Item id="...">raw text</Item></Items>`).
 * Raw PoB-format item text is the source of truth.
 */
export const StoredItemSchema = z.object({
  id: z.number().int(),
  raw: z.string(),
  unknown: UnknownXmlSchema.optional(),
});
export type StoredItem = z.infer<typeof StoredItemSchema>;

/**
 * Equipment slot mapping for an Item Set (`<ItemSet>`).
 */
export const ItemSetSchema = z.object({
  id: z.string().optional(),
  title: z.string().optional(),
  useSecondWeaponSet: z.boolean().optional(),
  /** Slot name (e.g. "Weapon 1", "Body Armour") -> Item ID in `build.items`. */
  slots: z.record(z.string(), z.number().int()).default({}),
  unknown: UnknownXmlSchema.optional(),
});
export type ItemSet = z.infer<typeof ItemSetSchema>;

export const GemSchema = z.object({
  gemId: z.string(),
  skillId: z.string().optional(),
  nameSpec: z.string().optional(),
  level: z.number().int().min(1).default(1),
  quality: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
  statSetIndex: z.number().int().min(1).optional(),
  unknown: UnknownXmlSchema.optional(),
});
export type Gem = z.infer<typeof GemSchema>;

export const SkillWeaponSetSchema = z.union([z.literal('auto'), z.literal(1), z.literal(2)]);
export type SkillWeaponSet = z.infer<typeof SkillWeaponSetSchema>;

export const SkillGroupSchema = z.object({
  label: z.string().optional(),
  enabled: z.boolean().default(true),
  slot: z.string().optional(),
  mainActiveSkill: z.number().int().optional(),
  includeInFullDPS: z.boolean().optional(),
  groupCount: z.number().int().min(1).optional(),
  weaponSet: SkillWeaponSetSchema.optional(),
  gems: z.array(GemSchema).default([]),
  unknown: UnknownXmlSchema.optional(),
});
export type SkillGroup = z.infer<typeof SkillGroupSchema>;

export const SkillSetSchema = z.object({
  id: z.number().int().optional(),
  title: z.string().optional(),
  groups: z.array(SkillGroupSchema).default([]),
  unknown: UnknownXmlSchema.optional(),
});
export type SkillSet = z.infer<typeof SkillSetSchema>;

/**
 * Top-level Build document (native JSON format, 1:1 aligned with PoB 2's data model).
 */
export const BuildSchema = z.object({
  schema: z.literal(1),
  game: z.literal('poe2'),
  upstream: z.string(),
  name: z.string().default('Unnamed Build'),
  level: z.number().int().min(1).max(100).default(1),
  activeWeaponSet: z.union([z.literal(1), z.literal(2)]).default(1),
  items: z.record(z.string(), StoredItemSchema).default({}),
  specs: z.array(TreeSpecSchema).min(1),
  activeSpec: z.number().int().min(0).default(0),
  itemSets: z.array(ItemSetSchema).default([{ slots: {} }]),
  activeItemSet: z.number().int().min(0).default(0),
  skillSets: z.array(SkillSetSchema).default([{ groups: [] }]),
  activeSkillSet: z.number().int().min(0).default(0),
  mainSocketGroup: z.number().int().min(1).default(1),
  config: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
  notes: z.string().optional(),
  unknown: UnknownXmlSchema.optional(),
});
export type Build = z.infer<typeof BuildSchema>;

/**
 * Helper to create a clean starter Build.
 */
export function createEmptyBuild(params?: {
  name?: string;
  classId?: number;
  ascendancyId?: string;
  treeVersion?: string;
  upstream?: string;
}): Build {
  return {
    schema: 1,
    game: 'poe2',
    upstream: params?.upstream ?? 'bb52d6b368307457eb9c54bb13f1829993d390b1',
    name: params?.name ?? 'New Build',
    level: 1,
    activeWeaponSet: 1,
    items: {},
    specs: [
      {
        title: 'Default',
        treeVersion: params?.treeVersion ?? '0_5',
        classId: params?.classId ?? 0,
        ascendancyId: params?.ascendancyId ?? '',
        secondaryAscendancyId: 0,
        nodes: [],
        weaponSet1: [],
        weaponSet2: [],
        attributeOverrides: { str: [], dex: [], int: [] },
        masteryEffects: {},
        sockets: {},
        nodeNotes: {},
      },
    ],
    activeSpec: 0,
    itemSets: [{ title: 'Default', slots: {} }],
    activeItemSet: 0,
    skillSets: [{ id: 1, title: 'Default', groups: [] }],
    activeSkillSet: 0,
    mainSocketGroup: 1,
    config: {},
  };
}
