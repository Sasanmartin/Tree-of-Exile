import { describe, expect, it } from 'vitest';
import type { PassiveNode } from '@poe2/core';
import { matchesNodeQuery, parseNodeQuery, sortMatchedNodes } from './nodeSearch';

function makeNode(overrides: Partial<PassiveNode> & { id: number; name: string }): PassiveNode {
  return {
    type: 'Normal',
    group: 1,
    orbit: 1,
    orbitIndex: 0,
    x: 0,
    y: 0,
    angle: 0,
    linkedId: [],
    connections: [],
    stats: [],
    ...overrides,
  };
}

describe('nodeSearch', () => {
  const keystoneEs = makeNode({
    id: 101,
    name: 'Chaos Inoculation',
    type: 'Keystone',
    isKeystone: true,
    stats: ['Maximum Life becomes 1, Immune to Chaos Damage'],
  });
  const notableShock = makeNode({
    id: 202,
    name: 'Raw Power',
    type: 'Notable',
    isNotable: true,
    stats: ['25% increased Lightning Damage', '20% increased Critical Hit Chance'],
  });
  const notableEs = makeNode({
    id: 203,
    name: 'Illumination',
    type: 'Notable',
    isNotable: true,
    stats: ['15% increased maximum Energy Shield', '10% increased Chance to Shock'],
  });
  const socketNode = makeNode({
    id: 303,
    name: 'Jewel Socket',
    type: 'Socket',
    isJewelSocket: true,
    stats: [],
  });
  const attrNode = makeNode({
    id: 404,
    name: 'Intelligence',
    type: 'Normal',
    isAttribute: true,
    stats: ['+5 to Intelligence'],
  });
  const smallEle = makeNode({
    id: 505,
    name: 'Electrocution',
    type: 'Normal',
    stats: ['15% increased Electrocute buildup'],
  });

  const allocated = new Set<number>([202, 404]);

  it('returns everything on empty or whitespace query', () => {
    const parsed = parseNodeQuery('   ');
    expect(parsed.isEmpty).toBe(true);
    expect(matchesNodeQuery(keystoneEs, parsed, allocated)).toBe(true);
    expect(matchesNodeQuery(smallEle, parsed, allocated)).toBe(true);
  });

  it('supports multi-word AND matching across name and stats', () => {
    const parsed = parseNodeQuery('lightning crit');
    expect(matchesNodeQuery(notableShock, parsed, allocated)).toBe(true);
    expect(matchesNodeQuery(notableEs, parsed, allocated)).toBe(false);
  });

  it('supports quoted exact phrase matching', () => {
    const parsed = parseNodeQuery('"maximum energy shield"');
    expect(matchesNodeQuery(notableEs, parsed, allocated)).toBe(true);
    expect(matchesNodeQuery(keystoneEs, parsed, allocated)).toBe(false);
  });

  it('supports OR clauses with |', () => {
    const parsed = parseNodeQuery('shock | electrocute');
    expect(matchesNodeQuery(notableEs, parsed, allocated)).toBe(true);
    expect(matchesNodeQuery(smallEle, parsed, allocated)).toBe(true);
    expect(matchesNodeQuery(keystoneEs, parsed, allocated)).toBe(false);
  });

  it('supports structured type: and alloc: filter tokens and compounds', () => {
    const keystonesOrNotables = parseNodeQuery('"maximum life" type:keystone | type:notable alloc:true');
    expect(matchesNodeQuery(keystoneEs, keystonesOrNotables, allocated)).toBe(true);
    expect(matchesNodeQuery(notableShock, keystonesOrNotables, allocated)).toBe(true);
    expect(matchesNodeQuery(notableEs, keystonesOrNotables, allocated)).toBe(false);

    const sockets = parseNodeQuery('type:socket');
    expect(matchesNodeQuery(socketNode, sockets, allocated)).toBe(true);
    expect(matchesNodeQuery(attrNode, sockets, allocated)).toBe(false);

    const attrs = parseNodeQuery('type:attribute');
    expect(matchesNodeQuery(attrNode, attrs, allocated)).toBe(true);
    expect(matchesNodeQuery(smallEle, attrs, allocated)).toBe(false);

    const smallUnalloc = parseNodeQuery('type:small alloc:false');
    expect(matchesNodeQuery(smallEle, smallUnalloc, allocated)).toBe(true);
    expect(matchesNodeQuery(attrNode, smallUnalloc, allocated)).toBe(false);
  });

  it('matches exact numeric node ID and sorts deterministically by node tier then name', () => {
    const byId = parseNodeQuery('505');
    expect(matchesNodeQuery(smallEle, byId, allocated)).toBe(true);
    expect(matchesNodeQuery(keystoneEs, byId, allocated)).toBe(false);

    const sorted = sortMatchedNodes([smallEle, socketNode, notableShock, notableEs, keystoneEs]);
    expect(sorted.map((n) => n.id)).toEqual([101, 203, 202, 303, 505]);
  });
});
