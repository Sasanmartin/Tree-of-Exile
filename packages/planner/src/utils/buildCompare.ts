import {
  resolveSwitchableNode,
  type CalcSnapshot,
  type PassiveNode,
  type PassiveTreePack,
  type TreeSpec,
} from '@poe2/core';

export interface StatDeltaRow {
  key: string;
  label: string;
  current: number;
  baseline: number;
  absDelta: number;
  pctDelta: number | null;
  decimals: number;
  unit: '' | '%' | '/s' | 's';
  invertGood?: boolean;
}

export interface NotableDiffEntry {
  id: number;
  name: string;
  type: 'Keystone' | 'Notable';
}

export interface PassiveTreeDiff {
  addedNodeIds: number[];
  removedNodeIds: number[];
  sharedNodeIds: number[];
  netPointDelta: number;
  addedKeystonesAndNotables: NotableDiffEntry[];
  removedKeystonesAndNotables: NotableDiffEntry[];
}

function buildDeltaRow(
  key: string,
  label: string,
  current: number,
  baseline: number,
  decimals: number,
  unit: '' | '%' | '/s' | 's' = '',
  invertGood = false,
): StatDeltaRow {
  const safeCurrent = Number.isFinite(current) ? current : 0;
  const safeBaseline = Number.isFinite(baseline) ? baseline : 0;
  const absDelta = safeCurrent - safeBaseline;
  const pctDelta =
    safeBaseline !== 0 ? (absDelta / Math.abs(safeBaseline)) * 100 : null;

  return {
    key,
    label,
    current: safeCurrent,
    baseline: safeBaseline,
    absDelta,
    pctDelta,
    decimals,
    unit,
    invertGood,
  };
}

export function computeOffenceDeltas(
  current: CalcSnapshot,
  baseline: CalcSnapshot,
): StatDeltaRow[] {
  return [
    buildDeltaRow('fullDps', 'Full DPS', current.fullDps, baseline.fullDps, 1),
    buildDeltaRow('combinedDps', 'Combined DPS', current.combinedDps, baseline.combinedDps, 1),
    buildDeltaRow('totalDps', 'Skill Hit / DoT DPS', current.totalDps, baseline.totalDps, 1),
    buildDeltaRow('averageHit', 'Average Hit', current.averageHit, baseline.averageHit, 1),
    buildDeltaRow('castRate', 'Attack / Cast Rate', current.castRate, baseline.castRate, 2, '/s'),
    buildDeltaRow('critChance', 'Crit Chance', current.critChance, baseline.critChance, 2, '%'),
    buildDeltaRow(
      'critMultiplier',
      'Crit Multiplier',
      current.critMultiplier,
      baseline.critMultiplier,
      0,
      '%',
    ),
    buildDeltaRow('hitChance', 'Hit Chance', current.hitChance, baseline.hitChance, 1, '%'),
    buildDeltaRow('igniteDps', 'Ignite DPS', current.igniteDps, baseline.igniteDps, 1),
    buildDeltaRow('bleedDps', 'Bleed DPS', current.bleedDps, baseline.bleedDps, 1),
    buildDeltaRow('poisonDps', 'Poison DPS', current.poisonDps, baseline.poisonDps, 1),
    buildDeltaRow('manaCost', 'Mana Cost', current.manaCost, baseline.manaCost, 1, '', true),
  ];
}

export function computeDefenceDeltas(
  current: CalcSnapshot,
  baseline: CalcSnapshot,
): StatDeltaRow[] {
  const curMinElemMaxHit = Math.min(
    current.maxHitTaken.fire,
    current.maxHitTaken.cold,
    current.maxHitTaken.lightning,
  );
  const baseMinElemMaxHit = Math.min(
    baseline.maxHitTaken.fire,
    baseline.maxHitTaken.cold,
    baseline.maxHitTaken.lightning,
  );

  return [
    buildDeltaRow(
      'effectiveHealthPool',
      'Effective Health Pool',
      current.effectiveHealthPool,
      baseline.effectiveHealthPool,
      0,
    ),
    buildDeltaRow('life', 'Maximum Life', current.life, baseline.life, 0),
    buildDeltaRow('mana', 'Maximum Mana', current.mana, baseline.mana, 0),
    buildDeltaRow('energyShield', 'Energy Shield', current.energyShield, baseline.energyShield, 0),
    buildDeltaRow(
      'spiritUnreserved',
      'Unreserved Spirit',
      current.spiritUnreserved,
      baseline.spiritUnreserved,
      0,
    ),
    buildDeltaRow('armour', 'Armour', current.armour, baseline.armour, 0),
    buildDeltaRow('evasion', 'Evasion', current.evasion, baseline.evasion, 0),
    buildDeltaRow(
      'physicalDamageReduction',
      'Phys. Damage Reduction',
      current.physicalDamageReduction,
      baseline.physicalDamageReduction,
      1,
      '%',
    ),
    buildDeltaRow('evadeChance', 'Evade Chance', current.evadeChance, baseline.evadeChance, 1, '%'),
    buildDeltaRow('blockChance', 'Block Chance', current.blockChance, baseline.blockChance, 1, '%'),
    buildDeltaRow('deflectChance', 'Deflect Chance', current.deflectChance, baseline.deflectChance, 1, '%'),
    buildDeltaRow('lifeRegen', 'Life Regen', current.lifeRegen, baseline.lifeRegen, 1, '/s'),
    buildDeltaRow('manaRegen', 'Mana Regen', current.manaRegen, baseline.manaRegen, 1, '/s'),
    buildDeltaRow('lifeLeechRate', 'Life Leech Rate', current.lifeLeechRate, baseline.lifeLeechRate, 1, '/s'),
    buildDeltaRow('movementSpeed', 'Movement Speed', current.movementSpeed, baseline.movementSpeed, 1, '%'),
    buildDeltaRow('stunThreshold', 'Stun Threshold', current.stunThreshold, baseline.stunThreshold, 0),
    buildDeltaRow('ailmentThreshold', 'Ailment Threshold', current.ailmentThreshold, baseline.ailmentThreshold, 0),
    buildDeltaRow('fireResist', 'Fire Resistance', current.fireResist, baseline.fireResist, 0, '%'),
    buildDeltaRow('coldResist', 'Cold Resistance', current.coldResist, baseline.coldResist, 0, '%'),
    buildDeltaRow(
      'lightningResist',
      'Lightning Resistance',
      current.lightningResist,
      baseline.lightningResist,
      0,
      '%',
    ),
    buildDeltaRow(
      'chaosResist',
      'Chaos Resistance',
      current.chaosResist,
      baseline.chaosResist,
      0,
      '%',
    ),
    buildDeltaRow(
      'maxHitPhysical',
      'Max Hit (Physical)',
      current.maxHitTaken.physical,
      baseline.maxHitTaken.physical,
      0,
    ),
    buildDeltaRow(
      'maxHitElemental',
      'Max Hit (Min Elemental)',
      curMinElemMaxHit,
      baseMinElemMaxHit,
      0,
    ),
    buildDeltaRow(
      'maxHitChaos',
      'Max Hit (Chaos)',
      current.maxHitTaken.chaos,
      baseline.maxHitTaken.chaos,
      0,
    ),
  ];
}

function isAllocatablePassiveNode(node: PassiveNode | undefined): node is PassiveNode {
  if (!node) return false;
  if (
    node.type === 'OnlyImage' ||
    node.isOnlyImage ||
    node.type === 'ClassStart' ||
    node.type === 'AscendClassStart' ||
    node.isAscendancyStart
  ) {
    return false;
  }
  return true;
}

function extractAllocatablePassives(tree: PassiveTreePack, spec: TreeSpec): Set<number> {
  const set = new Set<number>();
  for (const nodeId of spec.nodes) {
    if (isAllocatablePassiveNode(tree.nodes[String(nodeId)])) {
      set.add(nodeId);
    }
  }
  return set;
}

function collectKeystonesAndNotables(
  tree: PassiveTreePack,
  spec: TreeSpec,
  nodeIds: readonly number[],
): NotableDiffEntry[] {
  const entries: NotableDiffEntry[] = [];
  for (const nodeId of nodeIds) {
    const raw = tree.nodes[String(nodeId)];
    if (!raw) continue;
    const resolved = raw.isSwitchable ? (resolveSwitchableNode(tree, spec, raw) ?? raw) : raw;
    if (resolved.type === 'Keystone' || resolved.isKeystone) {
      entries.push({
        id: nodeId,
        name: resolved.name || `Keystone #${nodeId}`,
        type: 'Keystone',
      });
    } else if (resolved.type === 'Notable' || resolved.isNotable) {
      entries.push({
        id: nodeId,
        name: resolved.name || `Notable #${nodeId}`,
        type: 'Notable',
      });
    }
  }

  return entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'Keystone' ? -1 : 1;
    const nameDiff = a.name.localeCompare(b.name);
    if (nameDiff !== 0) return nameDiff;
    return a.id - b.id;
  });
}

export function computePassiveTreeDiff(
  tree: PassiveTreePack,
  currentSpec: TreeSpec,
  baselineSpec: TreeSpec,
): PassiveTreeDiff {
  const currentSet = extractAllocatablePassives(tree, currentSpec);
  const baselineSet = extractAllocatablePassives(tree, baselineSpec);

  const addedNodeIds: number[] = [];
  const removedNodeIds: number[] = [];
  const sharedNodeIds: number[] = [];

  for (const id of currentSet) {
    if (baselineSet.has(id)) {
      sharedNodeIds.push(id);
    } else {
      addedNodeIds.push(id);
    }
  }
  for (const id of baselineSet) {
    if (!currentSet.has(id)) {
      removedNodeIds.push(id);
    }
  }

  addedNodeIds.sort((a, b) => a - b);
  removedNodeIds.sort((a, b) => a - b);
  sharedNodeIds.sort((a, b) => a - b);

  return {
    addedNodeIds,
    removedNodeIds,
    sharedNodeIds,
    netPointDelta: addedNodeIds.length - removedNodeIds.length,
    addedKeystonesAndNotables: collectKeystonesAndNotables(tree, currentSpec, addedNodeIds),
    removedKeystonesAndNotables: collectKeystonesAndNotables(tree, baselineSpec, removedNodeIds),
  };
}
