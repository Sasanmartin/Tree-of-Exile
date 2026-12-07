import { create } from 'zustand';
import { temporal } from 'zundo';
import {
  type AllocMode,
  type AttributeChoice,
  type Build,
  type Gem,
  type PassiveTreePack,
  type SkillGroup,
  type SkillSet,
  type TreeSpec,
  allocatePath,
  createEmptyBuild,
  deallocateCascade,
  getDisconnectedAllocatableSources,
  getNodeAllocMode,
  switchAttributeNode,
} from '@poe2/core';

export interface TreeVersionConversionReport {
  previousVersion: string;
  targetVersion: string;
  keptCount: number;
  droppedNodeIds: number[];
}

export interface BuildStoreState {
  buildId: string;
  build: Build;
  lastConversionReport: TreeVersionConversionReport | null;

  setBuild: (build: Build, buildId?: string) => void;
  setBuildName: (name: string) => void;
  setLevel: (level: number) => void;
  setActiveWeaponSet: (set: 1 | 2) => void;
  setActiveSpec: (index: number) => void;
  addSpec: (title?: string) => void;
  setClassAndAscendancy: (tree: PassiveTreePack, classId: number, ascendancyId?: string) => void;
  allocateNode: (
    tree: PassiveTreePack,
    targetNodeId: number,
    allocMode: AllocMode,
    defaultAttribute?: AttributeChoice,
  ) => void;
  refundNode: (tree: PassiveTreePack, targetNodeId: number) => void;
  setNodeAttribute: (
    tree: PassiveTreePack,
    nodeId: number,
    choice: AttributeChoice | null,
  ) => void;
  quickSetAttributeNode: (
    tree: PassiveTreePack,
    nodeId: number,
    choice: AttributeChoice,
    allocMode: AllocMode,
    defaultAttribute?: AttributeChoice,
  ) => void;
  resetActiveSpecNodes: (tree: PassiveTreePack) => void;
  convertActiveSpecToTree: (tree: PassiveTreePack) => TreeVersionConversionReport;

  // Phase 2: Skills & Config actions
  setMainSocketGroup: (groupIndexOneBased: number) => void;
  addSkillGroup: (group?: Partial<SkillGroup>) => void;
  removeSkillGroup: (groupIndex: number) => void;
  updateSkillGroup: (groupIndex: number, patch: Partial<SkillGroup>) => void;
  addGemToGroup: (groupIndex: number, gem: Gem) => void;
  updateGemInGroup: (groupIndex: number, gemIndex: number, patch: Partial<Gem>) => void;
  removeGemFromGroup: (groupIndex: number, gemIndex: number) => void;
  setConfigValue: (key: string, value: number | boolean | string | undefined) => void;

  // Phase 3: Items & ItemSet actions
  addItem: (raw: string) => number;
  updateItem: (itemId: number, raw: string) => void;
  deleteItem: (itemId: number) => void;
  equipItem: (slotName: string, itemId: number | null) => void;
  setActiveItemSet: (index: number) => void;
  addItemSet: (title?: string) => void;
  setSocketJewel: (nodeId: number, itemId: number | null) => void;
}

function updateActiveSpec(build: Build, updater: (spec: TreeSpec) => TreeSpec): Build {
  const index = Math.min(Math.max(0, build.activeSpec), build.specs.length - 1);
  const current = build.specs[index];
  if (!current) return build;
  const nextSpecs = [...build.specs];
  nextSpecs[index] = updater(current);
  return {
    ...build,
    specs: nextSpecs,
  };
}

function updateActiveSkillSet(build: Build, updater: (skillSet: SkillSet) => SkillSet): Build {
  const sets = build.skillSets.length > 0 ? build.skillSets : [{ id: 1, title: 'Default', groups: [] }];
  const index = Math.min(Math.max(0, build.activeSkillSet), sets.length - 1);
  const current = sets[index]!;
  const nextSets = [...sets];
  nextSets[index] = updater(current);
  return {
    ...build,
    skillSets: nextSets,
  };
}

function createInitialStormweaverBuild(): Build {
  const base = createEmptyBuild({
    name: 'Stormweaver Arc Starter',
    classId: 3,
    ascendancyId: 'Stormweaver',
  });
  return {
    ...base,
    skillSets: [
      {
        id: 1,
        title: 'Default',
        groups: [
          {
            label: 'Main Arc Setup',
            enabled: true,
            mainActiveSkill: 1,
            gems: [
              {
                gemId: 'Arc',
                skillId: 'ArcPlayer',
                nameSpec: 'Arc',
                level: 1,
                quality: 0,
                enabled: true,
              },
            ],
          },
        ],
      },
    ],
    mainSocketGroup: 1,
  };
}

export const useBuildStore = create<BuildStoreState>()(
  temporal(
    (set, get) => ({
      buildId: 'default-build',
      build: createInitialStormweaverBuild(),
      lastConversionReport: null,

      setBuild: (build, buildId) =>
        set((state) => ({
          build,
          buildId: buildId ?? state.buildId,
          lastConversionReport: null,
        })),

      setBuildName: (name) =>
        set((state) => ({
          build: { ...state.build, name },
        })),

      setLevel: (level) =>
        set((state) => ({
          build: { ...state.build, level: Math.min(100, Math.max(1, Math.round(level))) },
        })),

      setActiveWeaponSet: (activeWeaponSet) =>
        set((state) => ({
          build: { ...state.build, activeWeaponSet },
        })),

      setActiveSpec: (index) =>
        set((state) => ({
          build: {
            ...state.build,
            activeSpec: Math.min(Math.max(0, index), state.build.specs.length - 1),
          },
        })),

      addSpec: (title) =>
        set((state) => {
          const active = state.build.specs[state.build.activeSpec] ?? state.build.specs[0]!;
          const newSpec: TreeSpec = {
            title: title ?? `Spec ${state.build.specs.length + 1}`,
            treeVersion: active.treeVersion,
            classId: active.classId,
            ascendancyId: active.ascendancyId,
            secondaryAscendancyId: active.secondaryAscendancyId,
            nodes: [],
            weaponSet1: [],
            weaponSet2: [],
            attributeOverrides: { str: [], dex: [], int: [] },
            masteryEffects: {},
            sockets: {},
            nodeNotes: {},
          };
          return {
            build: {
              ...state.build,
              specs: [...state.build.specs, newSpec],
              activeSpec: state.build.specs.length,
            },
          };
        }),

      setClassAndAscendancy: (tree, classId, ascendancyId = '') =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) => {
            const classChanged = spec.classId !== classId;
            const classDef = Object.values(tree.classes).find(
              (c) => c.integerId === classId || c.classId === classId,
            );
            const startNodes = classDef ? [classDef.startNodeId] : [];
            if (classChanged) {
              return {
                ...spec,
                classId,
                ascendancyId,
                nodes: startNodes,
                weaponSet1: [],
                weaponSet2: [],
                attributeOverrides: { str: [], dex: [], int: [] },
              };
            }
            const keptNodes = spec.nodes.filter((id) => {
              const node = tree.nodes[String(id)];
              return !node?.ascendancyName;
            });
            return {
              ...spec,
              ascendancyId,
              nodes: keptNodes,
            };
          }),
        })),

      allocateNode: (tree, targetNodeId, allocMode, defaultAttribute) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) =>
            allocatePath(
              tree,
              spec,
              targetNodeId,
              allocMode,
              defaultAttribute,
              getDisconnectedAllocatableSources(tree, spec, state.build.items),
            ),
          ),
        })),

      refundNode: (tree, targetNodeId) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) =>
            deallocateCascade(
              tree,
              spec,
              targetNodeId,
              getDisconnectedAllocatableSources(tree, spec, state.build.items),
            ),
          ),
        })),

      setNodeAttribute: (tree, nodeId, choice) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) =>
            switchAttributeNode(tree, spec, nodeId, choice),
          ),
        })),

      quickSetAttributeNode: (tree, nodeId, choice, allocMode, defaultAttribute) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) => {
            const isAllocated = getNodeAllocMode(spec, nodeId) !== null;
            const allocatedSpec = isAllocated
              ? spec
              : allocatePath(
                  tree,
                  spec,
                  nodeId,
                  allocMode,
                  defaultAttribute,
                  getDisconnectedAllocatableSources(tree, spec, state.build.items),
                );
            if (getNodeAllocMode(allocatedSpec, nodeId) === null) {
              return allocatedSpec;
            }
            return switchAttributeNode(tree, allocatedSpec, nodeId, choice);
          }),
        })),

      resetActiveSpecNodes: (tree) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) => {
            const classDef = Object.values(tree.classes).find(
              (c) => c.integerId === spec.classId || c.classId === spec.classId,
            );
            return {
              ...spec,
              nodes: classDef ? [classDef.startNodeId] : [],
              weaponSet1: [],
              weaponSet2: [],
              attributeOverrides: { str: [], dex: [], int: [] },
            };
          }),
        })),

      convertActiveSpecToTree: (tree) => {
        const state = get();
        const spec = state.build.specs[state.build.activeSpec] ?? state.build.specs[0]!;
        const keptNodes: number[] = [];
        const droppedNodeIds: number[] = [];

        for (const id of spec.nodes) {
          const node = tree.nodes[String(id)];
          if (node && !node.isOnlyImage) {
            keptNodes.push(id);
          } else {
            droppedNodeIds.push(id);
          }
        }
        const keptSet = new Set(keptNodes);
        const report: TreeVersionConversionReport = {
          previousVersion: spec.treeVersion,
          targetVersion: tree.treeVersion,
          keptCount: keptNodes.length,
          droppedNodeIds,
        };

        set({
          lastConversionReport: report,
          build: updateActiveSpec(state.build, (s) => ({
            ...s,
            treeVersion: tree.treeVersion,
            nodes: keptNodes,
            weaponSet1: s.weaponSet1.filter((id) => keptSet.has(id)),
            weaponSet2: s.weaponSet2.filter((id) => keptSet.has(id)),
            attributeOverrides: {
              str: s.attributeOverrides.str.filter((id) => keptSet.has(id)),
              dex: s.attributeOverrides.dex.filter((id) => keptSet.has(id)),
              int: s.attributeOverrides.int.filter((id) => keptSet.has(id)),
            },
          })),
        });

        return report;
      },

      setMainSocketGroup: (groupIndexOneBased) =>
        set((state) => ({
          build: {
            ...state.build,
            mainSocketGroup: Math.max(1, groupIndexOneBased),
          },
        })),

      addSkillGroup: (group) =>
        set((state) => ({
          build: updateActiveSkillSet(state.build, (skillSet) => ({
            ...skillSet,
            groups: [
              ...skillSet.groups,
              {
                label: group?.label ?? `Skill Group ${skillSet.groups.length + 1}`,
                enabled: group?.enabled ?? true,
                slot: group?.slot,
                mainActiveSkill: group?.mainActiveSkill ?? 1,
                gems: group?.gems ?? [],
              },
            ],
          })),
        })),

      removeSkillGroup: (groupIndex) =>
        set((state) => ({
          build: updateActiveSkillSet(state.build, (skillSet) => {
            const nextGroups = skillSet.groups.filter((_, idx) => idx !== groupIndex);
            return {
              ...skillSet,
              groups: nextGroups,
            };
          }),
        })),

      updateSkillGroup: (groupIndex, patch) =>
        set((state) => ({
          build: updateActiveSkillSet(state.build, (skillSet) => {
            const nextGroups = [...skillSet.groups];
            const current = nextGroups[groupIndex];
            if (!current) return skillSet;
            nextGroups[groupIndex] = { ...current, ...patch };
            return { ...skillSet, groups: nextGroups };
          }),
        })),

      addGemToGroup: (groupIndex, gem) =>
        set((state) => ({
          build: updateActiveSkillSet(state.build, (skillSet) => {
            const nextGroups = [...skillSet.groups];
            const current = nextGroups[groupIndex];
            if (!current) return skillSet;
            nextGroups[groupIndex] = {
              ...current,
              gems: [...current.gems, gem],
            };
            return { ...skillSet, groups: nextGroups };
          }),
        })),

      updateGemInGroup: (groupIndex, gemIndex, patch) =>
        set((state) => ({
          build: updateActiveSkillSet(state.build, (skillSet) => {
            const nextGroups = [...skillSet.groups];
            const currentGroup = nextGroups[groupIndex];
            if (!currentGroup) return skillSet;
            const nextGems = [...currentGroup.gems];
            const currentGem = nextGems[gemIndex];
            if (!currentGem) return skillSet;
            nextGems[gemIndex] = { ...currentGem, ...patch };
            nextGroups[groupIndex] = { ...currentGroup, gems: nextGems };
            return { ...skillSet, groups: nextGroups };
          }),
        })),

      removeGemFromGroup: (groupIndex, gemIndex) =>
        set((state) => ({
          build: updateActiveSkillSet(state.build, (skillSet) => {
            const nextGroups = [...skillSet.groups];
            const currentGroup = nextGroups[groupIndex];
            if (!currentGroup) return skillSet;
            nextGroups[groupIndex] = {
              ...currentGroup,
              gems: currentGroup.gems.filter((_, idx) => idx !== gemIndex),
            };
            return { ...skillSet, groups: nextGroups };
          }),
        })),

      setConfigValue: (key, value) =>
        set((state) => {
          const nextConfig = { ...state.build.config };
          if (value === undefined) {
            delete nextConfig[key];
          } else {
            nextConfig[key] = value;
          }
          return {
            build: {
              ...state.build,
              config: nextConfig,
            },
          };
        }),

      addItem: (raw) => {
        const existingIds = Object.keys(get().build.items ?? {})
          .map((k) => Number(k))
          .filter((n) => Number.isFinite(n));
        const nextId = existingIds.length > 0 ? Math.max(...existingIds) + 1 : 1;
        set((state) => ({
          build: {
            ...state.build,
            items: {
              ...state.build.items,
              [String(nextId)]: { id: nextId, raw },
            },
          },
        }));
        return nextId;
      },

      updateItem: (itemId, raw) =>
        set((state) => {
          const existing = state.build.items?.[String(itemId)];
          if (!existing) return state;
          return {
            build: {
              ...state.build,
              items: {
                ...state.build.items,
                [String(itemId)]: { ...existing, raw },
              },
            },
          };
        }),

      deleteItem: (itemId) =>
        set((state) => {
          const nextItems = { ...state.build.items };
          delete nextItems[String(itemId)];
          const nextItemSets = state.build.itemSets.map((itemSet) => {
            const nextSlots: Record<string, number> = {};
            for (const [slotName, id] of Object.entries(itemSet.slots)) {
              if (id !== itemId) {
                nextSlots[slotName] = id;
              }
            }
            return { ...itemSet, slots: nextSlots };
          });
          return {
            build: {
              ...state.build,
              items: nextItems,
              itemSets: nextItemSets,
            },
          };
        }),

      equipItem: (slotName, itemId) =>
        set((state) => {
          const sets =
            state.build.itemSets.length > 0 ? state.build.itemSets : [{ slots: {} }];
          const idx = Math.min(
            Math.max(0, state.build.activeItemSet),
            sets.length - 1,
          );
          const currentSet = sets[idx]!;
          const nextSlots = { ...currentSet.slots };
          if (itemId === null) {
            delete nextSlots[slotName];
          } else {
            nextSlots[slotName] = itemId;
          }
          const nextSets = [...sets];
          nextSets[idx] = { ...currentSet, slots: nextSlots };
          return {
            build: {
              ...state.build,
              itemSets: nextSets,
            },
          };
        }),

      setActiveItemSet: (index) =>
        set((state) => ({
          build: {
            ...state.build,
            activeItemSet: Math.min(
              Math.max(0, index),
              Math.max(0, state.build.itemSets.length - 1),
            ),
          },
        })),

      addItemSet: (title) =>
        set((state) => ({
          build: {
            ...state.build,
            itemSets: [
              ...state.build.itemSets,
              {
                title: title ?? `Gear Set ${state.build.itemSets.length + 1}`,
                slots: {},
              },
            ],
            activeItemSet: state.build.itemSets.length,
          },
        })),

      setSocketJewel: (nodeId, itemId) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) => {
            const nextSockets = { ...spec.sockets };
            if (itemId === null) {
              delete nextSockets[String(nodeId)];
            } else {
              nextSockets[String(nodeId)] = itemId;
            }
            return {
              ...spec,
              sockets: nextSockets,
            };
          }),
        })),
    }),
    {
      partialize: (state) => ({ build: state.build }),
      limit: 50,
    },
  ),
);
