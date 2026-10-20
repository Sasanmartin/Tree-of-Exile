import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  PassiveTreePackSchema,
  createEmptyBuild,
  allocatePath,
  deallocateCascade,
  countAllocNodes,
  switchAttributeNode,
} from '../index';
import { encodePob2Build, decodePob2Build } from '@poe2/pob2';

const treePath = path.resolve(__dirname, '../../../../apps/desktop/public/packs/0_5/tree.json');
const rawTree = JSON.parse(fs.readFileSync(treePath, 'utf-8'));
const tree = PassiveTreePackSchema.parse(rawTree);

describe('Phase 1a End-to-End Integration (Real 0_5 Tree + PassiveSpec Port + PoB 2 Codec)', () => {
  it('allocates paths on the real PoE 2 0_5 tree, switches travel attributes, and round-trips through a PoB 2 share code', () => {
    // Find Sorceress class in real 0_5 tree
    const sorceress = Object.values(tree.classes).find(
      (c) => c.name === 'Sorceress' || c.ascendancies.some((a) => a.name === 'Stormweaver'),
    );
    expect(sorceress).toBeDefined();
    if (!sorceress) return;

    const startNode = tree.nodes[String(sorceress.startNodeId)];
    expect(startNode).toBeDefined();
    if (!startNode) return;

    // Pick a chain of 3 connected nodes starting from the Sorceress start node
    const firstHopId = startNode.linkedId.find((id) => {
      const n = tree.nodes[String(id)];
      return n && !n.ascendancyName && n.type !== 'ClassStart';
    });
    expect(firstHopId).toBeDefined();
    if (firstHopId === undefined) return;

    const firstHop = tree.nodes[String(firstHopId)]!;
    const secondHopId = firstHop.linkedId.find((id) => {
      const n = tree.nodes[String(id)];
      return n && id !== sorceress.startNodeId && !n.ascendancyName && n.type !== 'ClassStart';
    });
    expect(secondHopId).toBeDefined();
    if (secondHopId === undefined) return;

    const secondHop = tree.nodes[String(secondHopId)]!;
    const thirdHopId = secondHop.linkedId.find((id) => {
      const n = tree.nodes[String(id)];
      return (
        n &&
        id !== firstHopId &&
        id !== sorceress.startNodeId &&
        !n.ascendancyName &&
        n.type !== 'ClassStart' &&
        n.type !== 'Keystone' &&
        n.type !== 'Socket'
      );
    });
    expect(thirdHopId).toBeDefined();
    if (thirdHopId === undefined) return;

    const build = createEmptyBuild({
      name: 'Stormweaver Integration Test',
      classId: sorceress.integerId,
      ascendancyId: 'Stormweaver',
    });

    // 1. Allocate up to secondHop in Global mode (0)
    let spec = allocatePath(tree, build.specs[0]!, secondHopId, 0, 'int');
    expect(spec.nodes).toContain(firstHopId);
    expect(spec.nodes).toContain(secondHopId);

    // 2. Branch off to thirdHop in Weapon Set 1 mode (1)
    spec = allocatePath(tree, spec, thirdHopId, 1, 'int');
    expect(spec.weaponSet1).toContain(thirdHopId);

    // 3. Find any attribute node on the tree, allocate or switch it
    const attrNode = Object.values(tree.nodes).find((n) => n.isAttribute);
    expect(attrNode).toBeDefined();
    if (attrNode) {
      spec = {
        ...spec,
        nodes: [...spec.nodes, attrNode.id],
      };
      spec = switchAttributeNode(tree, spec, attrNode.id, 'dex');
      expect(spec.attributeOverrides.dex).toContain(attrNode.id);
    }

    // 4. Verify point counting
    const usage = countAllocNodes(tree, spec);
    expect(usage.weaponSet1Used).toBe(1);
    expect(usage.used).toBeGreaterThanOrEqual(3);

    // 5. Encode the build into a real PoB 2 share code and decode it back
    build.specs[0] = spec;
    const shareCode = encodePob2Build(build);
    expect(typeof shareCode).toBe('string');
    expect(shareCode.length).toBeGreaterThan(20);

    const decoded = decodePob2Build(shareCode);
    expect(decoded.specs[0]?.classId).toBe(sorceress.integerId);
    expect(decoded.specs[0]?.nodes).toEqual(expect.arrayContaining([firstHopId, secondHopId, thirdHopId]));
    expect(decoded.specs[0]?.weaponSet1).toEqual([thirdHopId]);
    if (attrNode) {
      expect(decoded.specs[0]?.attributeOverrides.dex).toContain(attrNode.id);
    }

    // 6. Refund the global trunk node (firstHopId) and verify the weaponSet1 branch cascades off
    const refundedSpec = deallocateCascade(tree, spec, firstHopId);
    expect(refundedSpec.nodes).not.toContain(firstHopId);
    expect(refundedSpec.nodes).not.toContain(secondHopId);
    expect(refundedSpec.nodes).not.toContain(thirdHopId);
    expect(refundedSpec.weaponSet1).toHaveLength(0);
  });
});
