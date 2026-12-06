import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PassiveTreePackSchema } from '@poe2/core';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '..');
const treePackPath = path.join(rootDir, 'apps', 'desktop', 'public', 'packs', '0_5', 'tree.json');

describe('extracted 0_5 passive tree pack', () => {
  const rawJson = JSON.parse(fs.readFileSync(treePackPath, 'utf8'));
  const pack = PassiveTreePackSchema.parse(rawJson);
  const nodeValues = Object.values(pack.nodes);

  it('validates against PassiveTreePackSchema and matches upstream pin metadata', () => {
    expect(pack.treeVersion).toBe('0_5');
    expect(pack.upstreamCommit).toBe('bb52d6b368307457eb9c54bb13f1829993d390b1');
    expect(Object.keys(pack.groups).length).toBe(1609);
    expect(pack.jewelSlots.length).toBe(31);
  });

  it('contains all 4,914 nodes with expected PoB 2 type and rule counts', () => {
    expect(nodeValues.length).toBe(4914);

    const countsByType: Record<string, number> = {};
    for (const node of nodeValues) {
      countsByType[node.type] = (countsByType[node.type] ?? 0) + 1;
    }

    expect(countsByType).toEqual({
      Normal: 3274,
      Notable: 1193,
      Keystone: 33,
      Socket: 18,
      ClassStart: 6,
      AscendClassStart: 22,
      OnlyImage: 368,
    });

    const attributeNodes = nodeValues.filter((n) => n.isAttribute);
    expect(attributeNodes.length).toBe(293);
    for (const attrNode of attributeNodes) {
      expect(attrNode.attributeOptions).toBeDefined();
      expect(attrNode.attributeOptions?.length).toBe(3);
    }

    const switchableNodes = nodeValues.filter((n) => n.isSwitchable);
    expect(switchableNodes.length).toBe(78);
    for (const swNode of switchableNodes) {
      expect(swNode.switchableOptions).toBeDefined();
    }

    const unlockNodes = nodeValues.filter((n) => n.unlockConstraint !== undefined);
    expect(unlockNodes.length).toBe(200);

    const freeAllocNodes = nodeValues.filter((n) => n.isFreeAllocate);
    expect(freeAllocNodes.length).toBe(3);
  });

  it('wires valid startNodeIds for all classes and ascendancies', () => {
    const classes = Object.values(pack.classes);
    expect(classes.length).toBe(8);

    for (const cls of classes) {
      expect(cls.startNodeId).toBeGreaterThan(0);
      const startNode = pack.nodes[String(cls.startNodeId)];
      expect(startNode).toBeDefined();
      expect(startNode?.type).toBe('ClassStart');
      expect(startNode?.classesStart).toContain(cls.name);
      expect(startNode?.linkedId.length).toBeGreaterThan(0);

      for (const asc of cls.ascendancies) {
        expect(asc.startNodeId).toBeDefined();
        const ascStartNode = pack.nodes[String(asc.startNodeId)];
        expect(ascStartNode).toBeDefined();
        expect(ascStartNode?.type).toBe('AscendClassStart');
      }
    }
  });

  it('maintains bidirectional linkedId adjacency lists and excludes OnlyImage nodes', () => {
    for (const cls of Object.values(pack.classes)) {
      const startNode = pack.nodes[String(cls.startNodeId)]!;
      for (const neighborId of startNode.linkedId) {
        const neighbor = pack.nodes[String(neighborId)];
        expect(neighbor).toBeDefined();
        expect(neighbor?.linkedId).toContain(startNode.id);
      }
    }

    for (const node of nodeValues) {
      if (node.type === 'OnlyImage') {
        expect(node.linkedId).toEqual([]);
        continue;
      }

      expect(node.linkedId).not.toContain(node.id);
      for (const neighborId of node.linkedId) {
        const neighbor = pack.nodes[String(neighborId)];
        expect(neighbor).toBeDefined();
        expect(neighbor?.type).not.toBe('OnlyImage');
        expect(neighbor?.linkedId).toContain(node.id);
      }
    }
  });

  it('computes finite world (x, y, angle) coordinates for all nodes', () => {
    for (const node of nodeValues) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(Number.isFinite(node.angle)).toBe(true);

      const group = pack.groups[String(node.group)];
      expect(group).toBeDefined();
      if (group) {
        const radius = pack.constants.orbitRadii[node.orbit] ?? 0;
        expect(node.x).toBeCloseTo(group.x + Math.sin(node.angle) * radius, 6);
        expect(node.y).toBeCloseTo(group.y - Math.cos(node.angle) * radius, 6);
      }
    }
  });

  it('preserves class/ascendancy backgrounds, Lich swap metadata, OnlyImage effects, and nodeOverlay', () => {
    const classes = Object.values(pack.classes);
    expect(classes.length).toBe(8);
    for (const cls of classes) {
      expect(cls.background).toBeDefined();
      expect(cls.background?.image).toBeTruthy();
      expect(cls.background?.width).toBeGreaterThan(0);
      for (const asc of cls.ascendancies) {
        expect(asc.background).toBeDefined();
        expect(asc.background?.image).toBeTruthy();
      }
    }

    const witch = classes.find((c) => c.name === 'Witch');
    const lich = witch?.ascendancies.find((a) => a.name === 'Lich');
    const abyssalLich = witch?.ascendancies.find((a) => a.name === 'Abyssal Lich');
    expect(lich?.replaceBy).toBe('Abyssal Lich');
    expect(abyssalLich?.replace).toBe('Lich');

    expect(pack.nodeOverlay).toBeDefined();
    expect(pack.nodeOverlay?.Normal).toBeDefined();
    expect(pack.nodeOverlay?.Notable).toBeDefined();
    expect(pack.nodeOverlay?.Keystone).toBeDefined();
    expect(pack.nodeOverlay?.Socket).toBeDefined();

    const onlyImageNodes = nodeValues.filter((n) => n.isOnlyImage);
    expect(onlyImageNodes.length).toBeGreaterThan(0);
    for (const node of onlyImageNodes) {
      expect(node.activeEffectImage).toBeTruthy();
    }
  });
});
