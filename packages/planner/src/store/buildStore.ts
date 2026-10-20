import { create } from 'zustand';
import { temporal } from 'zundo';
import {
  type AllocMode,
  type AttributeChoice,
  type Build,
  type PassiveTreePack,
  type TreeSpec,
  allocatePath,
  createEmptyBuild,
  deallocateCascade,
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
  resetActiveSpecNodes: (tree: PassiveTreePack) => void;
  convertActiveSpecToTree: (tree: PassiveTreePack) => TreeVersionConversionReport;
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

export const useBuildStore = create<BuildStoreState>()(
  temporal(
    (set, get) => ({
      buildId: 'default-build',
      build: createEmptyBuild({
        name: 'Stormweaver Arc Starter',
        classId: 3,
        ascendancyId: 'Stormweaver',
      }),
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
            // If only ascendancy changed, drop ascendancy nodes belonging to the old ascendancy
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
            allocatePath(tree, spec, targetNodeId, allocMode, defaultAttribute),
          ),
        })),

      refundNode: (tree, targetNodeId) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) =>
            deallocateCascade(tree, spec, targetNodeId),
          ),
        })),

      setNodeAttribute: (tree, nodeId, choice) =>
        set((state) => ({
          build: updateActiveSpec(state.build, (spec) =>
            switchAttributeNode(tree, spec, nodeId, choice),
          ),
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
    }),
    {
      partialize: (state) => ({ build: state.build }),
      limit: 50,
    },
  ),
);
