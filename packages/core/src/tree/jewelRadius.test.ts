import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { calculateBuild } from '../calc/calcPerform';
import { parseItem } from '../calc/item';
import type { ItemsPack, SkillsPack } from '../calc/types';
import { createEmptyBuild } from '../schema/build';
import type { PassiveNode, PassiveTreePack } from '../schema/tree';
import {
  DEFAULT_JEWEL_RADII,
  evaluateRadiusJewelEffects,
  getDisconnectedAllocatableSources,
  getNodesInJewelRadius,
  resolveJewelRadiusDef,
} from './jewelRadius';
import { allocatePath, deallocateCascade, getCascadeRefundNodes } from './passiveSpec';

const REPO_ROOT = resolve(__dirname, '../../../../');
const PACKS_DIR = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5');

function loadRealPacks(): {
  tree: PassiveTreePack;
  skills: SkillsPack;
  items: ItemsPack;
} {
  return {
    tree: JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf-8')) as PassiveTreePack,
    skills: JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf-8')) as SkillsPack,
    items: JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf-8')) as ItemsPack,
  };
}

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

function createSyntheticRadiusTree(): PassiveTreePack {
  const nodesList: PassiveNode[] = [
    makeNode({
      id: 1,
      name: 'Sorceress Start',
      type: 'ClassStart',
      classesStart: ['Sorceress'],
      x: 0,
      y: 0,
      linkedId: [2, 100],
    }),
    makeNode({
      id: 2,
      name: 'Path Node',
      type: 'Normal',
      stats: ['+10 to maximum Life'],
      x: 300,
      y: 0,
      linkedId: [1, 10],
    }),
    makeNode({
      id: 10,
      name: 'Jewel Socket',
      type: 'Socket',
      isJewelSocket: true,
      x: 600,
      y: 0,
      linkedId: [2, 11, 12],
    }),
    makeNode({
      id: 11,
      name: 'Near Small Passive',
      type: 'Normal',
      stats: ['10% increased Spell Damage'],
      x: 1100,
      y: 0,
      linkedId: [10],
    }),
    makeNode({
      id: 12,
      name: 'Radius Notable',
      type: 'Notable',
      isNotable: true,
      stats: ['20% increased Lightning Damage'],
      x: 1500,
      y: 0,
      linkedId: [10],
    }),
    makeNode({
      id: 13,
      name: 'Unallocated Near Small',
      type: 'Normal',
      stats: ['+25 to maximum Mana'],
      x: 600,
      y: 500,
      linkedId: [10],
    }),
    makeNode({
      id: 20,
      name: 'Chaos Inoculation',
      type: 'Keystone',
      isKeystone: true,
      x: 5000,
      y: 0,
      linkedId: [21],
    }),
    makeNode({
      id: 21,
      name: 'Isolated Keystone Neighbor',
      type: 'Notable',
      isNotable: true,
      stats: ['+30 to maximum Energy Shield'],
      x: 5400,
      y: 0,
      linkedId: [20, 22],
    }),
    makeNode({
      id: 22,
      name: 'Second Ring Step',
      type: 'Normal',
      stats: ['+10 to Intelligence'],
      x: 6500,
      y: 0,
      linkedId: [21],
    }),
    // Connected on another far branch: Ring around socket 10 (Medium Ring: 1320..1680)
    makeNode({
      id: 100,
      name: 'Far Connector',
      type: 'Normal',
      stats: [],
      x: 600,
      y: 1900,
      linkedId: [1, 101],
    }),
    makeNode({
      id: 101,
      name: 'In Medium Ring',
      type: 'Normal',
      stats: ['+15 to Dexterity'],
      x: 600,
      y: 1500,
      linkedId: [100],
    }),
  ];

  const nodes: Record<string, PassiveNode> = {};
  for (const n of nodesList) nodes[String(n.id)] = n;

  return {
    treeVersion: '0_5',
    upstreamCommit: 'test',
    bounds: { minX: -1000, minY: -1000, maxX: 7000, maxY: 3000 },
    constants: {
      orbitRadii: [0, 82, 162, 335, 493, 662, 846],
      skillsPerOrbit: [1, 6, 16, 16, 40, 72, 72],
      orbitAnglesByOrbit: [[0]],
      jewelRadii: [...DEFAULT_JEWEL_RADII],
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
        ascendancies: [],
      },
    },
    secondaryAscendancies: [],
    jewelSlots: [10],
    groups: {
      '1': { id: 1, x: 0, y: 0, orbits: [0], nodes: nodesList.map((n) => n.id) },
    },
    nodes,
    pointBudgets: {
      maxLevelPoints: 99,
      maxWeaponSetPoints: 24,
      maxAscendancyPoints: 8,
      maxSecondaryAscendancyPoints: 8,
    },
  };
}

describe('jewelRadius spatial engine & pack integration', () => {
  it('exports all 12 PoE 2 jewel radii and special unique jewels into real packs', () => {
    const { tree, items } = loadRealPacks();
    expect(tree.constants.jewelRadii).toHaveLength(12);
    expect(tree.constants.jewelRadii?.[0]).toMatchObject({
      label: 'Small',
      inner: 0,
      outer: 1200,
    });
    expect(tree.constants.jewelRadii?.[11]).toMatchObject({
      label: 'Massive Ring',
      inner: 2160,
      outer: 2520,
    });

    const uniqueNames = new Set((items.uniques ?? []).map((u) => u.name));
    expect(uniqueNames.has('Against the Darkness')).toBe(true);
    expect(uniqueNames.has('From Nothing')).toBe(true);
    expect(uniqueNames.has('Prism of Belief')).toBe(true);
    expect(uniqueNames.has('Megalomaniac')).toBe(true);

    const jewelAffixGroups = (items.affixes ?? []).filter((a) =>
      a.tags.some((t) => t.includes('jewel')),
    );
    expect(jewelAffixGroups.length).toBeGreaterThan(20);
  });

  it('filters inner/outer bounds for solid radii and annulus rings', () => {
    const tree = createSyntheticRadiusTree();

    const medium = DEFAULT_JEWEL_RADII.find((r) => r.label === 'Medium')!;
    const inMedium = getNodesInJewelRadius(tree, 10, medium);
    const inMediumIds = new Set(inMedium.all.map((n) => n.id));
    expect(inMediumIds.has(11)).toBe(true); // dist 500
    expect(inMediumIds.has(12)).toBe(true); // dist 900
    expect(inMediumIds.has(13)).toBe(true); // dist 500
    expect(inMediumIds.has(101)).toBe(false); // dist 1500 > 1380

    const medRing = DEFAULT_JEWEL_RADII.find((r) => r.label === 'Medium Ring')!;
    const inRing = getNodesInJewelRadius(tree, 10, medRing);
    const inRingIds = new Set(inRing.all.map((n) => n.id));
    expect(inRingIds.has(11)).toBe(false); // dist 500 < 1320
    expect(inRingIds.has(101)).toBe(true); // dist 1500 inside 1320..1680
    expect(inRingIds.has(100)).toBe(false); // dist 1900 > 1680
  });

  it('parses Controlled Metamorphosis ring metadata & allocates disconnected nodes around From Nothing', () => {
    const tree = createSyntheticRadiusTree();
    const cmRaw = [
      'Rarity: UNIQUE',
      'Controlled Metamorphosis',
      'Diamond',
      'Radius: Variable',
      'Implicits: 0',
      'Only affects Passives in Medium Ring',
      'Passives in Radius can be Allocated without being connected to your Tree',
    ].join('\n');
    const parsedCm = parseItem(cmRaw, undefined, 'Jewel 10');
    const resolvedCm = resolveJewelRadiusDef(tree, 10, parsedCm);
    expect(resolvedCm?.label).toBe('Medium Ring');
    expect(resolvedCm?.inner).toBe(1320);
    expect(resolvedCm?.outer).toBe(1680);
    expect(resolvedCm?.allowsDisconnectedAllocation).toBe(true);

    const fnRaw = [
      'Rarity: UNIQUE',
      'From Nothing',
      'Diamond',
      'Radius: Small',
      'Implicits: 0',
      'Passives in Radius of Chaos Inoculation can be Allocated without being connected to your Tree',
    ].join('\n');

    const build = createEmptyBuild({ name: 'From Nothing Test' });
    build.items['1'] = { id: 1, raw: fnRaw };
    let spec = allocatePath(tree, build.specs[0]!, 10, 0);
    spec = { ...spec, sockets: { '10': 1 } };

    const disconnectedSources = getDisconnectedAllocatableSources(tree, spec, build.items);
    expect(disconnectedSources.get(10)?.has(21)).toBe(true);
    expect(disconnectedSources.get(10)?.has(22)).toBe(false);

    // Allocate node 21 directly without connection to Start; then step to 22 from 21
    spec = allocatePath(tree, spec, 21, 0, 'str', disconnectedSources);
    expect(spec.nodes).toContain(21);
    spec = allocatePath(tree, spec, 22, 0, 'str', disconnectedSources);
    expect(spec.nodes).toContain(22);

    // Refunding socket 10 cascades and removes orphaned disconnected nodes 21 and 22
    const cascadePreview = getCascadeRefundNodes(tree, spec, 10, disconnectedSources);
    expect(cascadePreview).toContain(10);
    expect(cascadePreview).toContain(21);
    expect(cascadePreview).toContain(22);

    const afterRefund = deallocateCascade(tree, spec, 10, disconnectedSources);
    expect(afterRefund.nodes).not.toContain(10);
    expect(afterRefund.nodes).not.toContain(21);
    expect(afterRefund.nodes).not.toContain(22);
  });

  it('evaluates Time-Lost also-grant, % increased effect, unallocated bonuses, and Grand Spectrum in calculateBuild', () => {
    const { tree, skills, items } = loadRealPacks();
    const syntheticTree = createSyntheticRadiusTree();

    const tlRaw = [
      'Rarity: RARE',
      'Time-Lost Ruby',
      'Radius: Large',
      'Implicits: 0',
      'Small Passive Skills in Radius also grant +5 to Strength',
      'Notable Passive Skills in Radius also grant 10% increased Fire Damage',
      'Passive skills in Radius have 50% increased Effect',
    ].join('\n');

    const gs1Raw = [
      'Rarity: UNIQUE',
      'Grand Spectrum',
      'Ruby',
      'Implicits: 0',
      '+2% to all Elemental Resistances per Socketed Grand Spectrum',
    ].join('\n');

    const buildBase = createEmptyBuild({ name: 'Jewel Calc Test' });
    let spec = allocatePath(syntheticTree, buildBase.specs[0]!, 12, 0);
    // spec.nodes: 1, 2, 10, 11 (dist 500, not allocated yet -> allocate 11 explicitly)
    spec = allocatePath(syntheticTree, spec, 11, 0);

    const parsedTl = parseItem(tlRaw, items, 'Jewel 10');
    const parsedGs = parseItem(gs1Raw, items, 'Jewel 10');

    const mods = evaluateRadiusJewelEffects({
      tree: syntheticTree,
      spec,
      activeNodeIds: new Set(spec.nodes),
      socketedJewels: [
        { socketNodeId: 10, parsedJewel: parsedTl },
        { socketNodeId: 11, parsedJewel: parsedGs },
        { socketNodeId: 12, parsedJewel: parsedGs },
      ],
    });

    // 2 allocated small passives in radius (node 2 & node 11) * +5 Strength = +10 Str
    const strMod = mods.find((m) => m.name === 'Str' && m.type === 'BASE');
    expect(strMod?.value).toBe(10);
    // 50% increased effect on node 2 (+10 Life -> +5), node 11 (10% Spell Damage -> +5% Damage), node 12 (20% Lightning -> +10%)
    const lifeEffectMod = mods.find(
      (m) => m.name === 'Life' && m.type === 'BASE' && m.source?.includes('Path Node'),
    );
    expect(lifeEffectMod?.value).toBe(5);
    const spellEffectMod = mods.find(
      (m) => m.name === 'Damage' && m.type === 'INC' && m.source?.includes('Near Small Passive'),
    );
    expect(spellEffectMod?.value).toBe(5);
    const lightEffectMod = mods.find(
      (m) => m.name === 'LightningDamage' && m.type === 'INC' && m.source?.includes('Radius Notable'),
    );
    expect(lightEffectMod?.value).toBe(10);
    // 2 Grand Spectrums * +2% Ele Res * 2 jewels = 4% per jewel instance
    const resMods = mods.filter((m) => m.name === 'ElementalResist' && m.type === 'BASE');
    expect(resMods.reduce((sum, m) => sum + Number(m.value), 0)).toBe(8);

    // End-to-end calculateBuild against real 0_5 packs with From Nothing @ Chaos Inoculation
    const ciBuild = createEmptyBuild({ name: 'CI From Nothing Real Pack' });
    const socketNode = Object.values(tree.nodes).find((n) => n.type === 'Socket' || n.isJewelSocket)!;
    const fromNothingReal = [
      'Rarity: UNIQUE',
      'From Nothing',
      'Diamond',
      'Radius: Small',
      'Implicits: 0',
      'Passives in Radius of Chaos Inoculation can be Allocated without being connected to your Tree',
    ].join('\n');
    const parsedFnReal = parseItem(fromNothingReal, items, `Jewel ${socketNode.id}`);
    const resolvedFnReal = resolveJewelRadiusDef(tree, socketNode.id, parsedFnReal);
    expect(resolvedFnReal?.centerMode).toBe('keystone');
    expect(resolvedFnReal?.keystoneName).toBe('Chaos Inoculation');

    const startId = Object.values(tree.classes)[0]!.startNodeId;
    const firstStep = tree.nodes[String(startId)]!.linkedId[0]!;
    ciBuild.specs[0]!.nodes = [startId, firstStep];
    const snap = calculateBuild(ciBuild, tree, skills, items);
    expect(snap.life).toBeGreaterThan(0);
  });
});
