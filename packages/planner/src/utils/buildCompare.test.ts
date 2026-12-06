import { describe, expect, it } from 'vitest';
import {
  type CalcSnapshot,
  type PassiveTreePack,
  createEmptyBuild,
} from '@poe2/core';
import {
  computeDefenceDeltas,
  computeOffenceDeltas,
  computePassiveTreeDiff,
} from './buildCompare';

function makeSnapshot(overrides: Partial<CalcSnapshot> = {}): CalcSnapshot {
  return {
    totalDps: 1000,
    averageHit: 500,
    averageDamage: 500,
    castRate: 2.0,
    castTime: 0.5,
    critChance: 10,
    critEffect: 1.1,
    critMultiplier: 200,
    hitChance: 100,
    manaCost: 20,
    numberOfChains: 0,
    lightningMin: 0,
    lightningMax: 0,
    fireMin: 0,
    fireMax: 0,
    coldMin: 0,
    coldMax: 0,
    physicalMin: 0,
    physicalMax: 0,
    chaosMin: 0,
    chaosMax: 0,
    projectileCount: 1,
    hitsPerCast: 1,
    combinedDps: 1200,
    igniteDps: 0,
    bleedDps: 0,
    poisonDps: 0,
    shockMagnitude: 0,
    electrocuteBuildup: 0,
    str: 20,
    dex: 20,
    int: 60,
    life: 1000,
    mana: 400,
    energyShield: 200,
    spirit: 100,
    activeWeaponSet: 1,
    spiritReserved: 30,
    spiritUnreserved: 70,
    armour: 500,
    evasion: 400,
    ward: 0,
    physicalDamageReduction: 12,
    evadeChance: 25,
    blockChance: 0,
    spellBlockChance: 0,
    fireResist: 75,
    fireResistMax: 75,
    fireResistOverCap: 0,
    coldResist: 75,
    coldResistMax: 75,
    coldResistOverCap: 0,
    lightningResist: 75,
    lightningResistMax: 75,
    lightningResistOverCap: 0,
    chaosResist: 0,
    chaosResistMax: 75,
    chaosResistOverCap: 0,
    energyShieldRechargeRate: 25,
    energyShieldRechargeDelay: 4,
    accuracy: 300,
    effectiveHealthPool: 4000,
    maxHitTaken: {
      physical: 1500,
      fire: 3500,
      cold: 3200,
      lightning: 3500,
      chaos: 1000,
    },
    deflectionRating: 0,
    deflectChance: 0,
    deflectEffect: 40,
    lifeRegen: 0,
    manaRegen: 0,
    energyShieldRegen: 0,
    lifeLeechRate: 0,
    manaLeechRate: 0,
    energyShieldLeechRate: 0,
    maxLifeLeechRate: 200,
    maxManaLeechRate: 80,
    maxEnergyShieldLeechRate: 20,
    lifeRecoup: 0,
    manaRecoup: 0,
    energyShieldRecoup: 0,
    movementSpeed: 0,
    stunThreshold: 1000,
    ailmentThreshold: 500,
    rage: 0,
    maxRage: 30,
    activeBuffs: [],
    activeCurses: [],
    dualWielding: false,
    fullDps: 1200,
    activeSkillName: 'Arc',
    activeSkillId: 'ArcPlayer',
    supportedGems: [],
    breakdowns: {},
    unsupportedMods: [],
    unsupportedLineCount: 0,
    ...overrides,
  };
}

describe('buildCompare', () => {
  it('computes offence and defence deltas with zero-baseline safety and invertGood for manaCost', () => {
    const baseline = makeSnapshot();
    const current = makeSnapshot({
      combinedDps: 1800,
      igniteDps: 250,
      manaCost: 15,
      effectiveHealthPool: 5000,
      maxHitTaken: {
        physical: 1800,
        fire: 4000,
        cold: 4200,
        lightning: 3900,
        chaos: 1000,
      },
    });

    const offence = computeOffenceDeltas(current, baseline);
    const fullDpsRow = offence.find((r) => r.key === 'fullDps')!;
    expect(fullDpsRow.current).toBe(1200);

    const dpsRow = offence.find((r) => r.key === 'combinedDps')!;
    expect(dpsRow.absDelta).toBe(600);
    expect(dpsRow.pctDelta).toBeCloseTo(50, 5);

    const igniteRow = offence.find((r) => r.key === 'igniteDps')!;
    expect(igniteRow.absDelta).toBe(250);
    expect(igniteRow.pctDelta).toBeNull();

    const manaRow = offence.find((r) => r.key === 'manaCost')!;
    expect(manaRow.absDelta).toBe(-5);
    expect(manaRow.invertGood).toBe(true);

    const defence = computeDefenceDeltas(current, baseline);
    const ehpRow = defence.find((r) => r.key === 'effectiveHealthPool')!;
    expect(ehpRow.absDelta).toBe(1000);
    expect(ehpRow.pctDelta).toBeCloseTo(25, 5);

    const elemHitRow = defence.find((r) => r.key === 'maxHitElemental')!;
    expect(elemHitRow.current).toBe(3900);
    expect(elemHitRow.baseline).toBe(3200);
    expect(elemHitRow.absDelta).toBe(700);
  });

  it('computes passive tree symmetric differences excluding class start nodes and lists keystones/notables', () => {
    const mkNode = (
      overrides: Partial<PassiveTreePack['nodes'][string]> & {
        id: number;
        name: string;
        type: PassiveTreePack['nodes'][string]['type'];
      },
    ): PassiveTreePack['nodes'][string] => ({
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
    });

    const tree: PassiveTreePack = {
      treeVersion: '0_5',
      upstreamCommit: 'test',
      bounds: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
      constants: {
        orbitRadii: [0, 82],
        skillsPerOrbit: [1, 6],
        orbitAnglesByOrbit: [[0], [0]],
      },
      classes: {},
      secondaryAscendancies: [],
      jewelSlots: [],
      groups: {},
      pointBudgets: {
        maxLevelPoints: 99,
        maxWeaponSetPoints: 24,
        maxAscendancyPoints: 8,
        maxSecondaryAscendancyPoints: 8,
      },
      nodes: {
        '1': mkNode({ id: 1, name: 'Sorceress Start', type: 'ClassStart', orbit: 0, x: 0, linkedId: [10] }),
        '10': mkNode({ id: 10, name: 'Small Travel', type: 'Normal', x: 10, linkedId: [1, 20, 30], stats: ['+5 to Intelligence'] }),
        '20': mkNode({ id: 20, name: 'Chaos Inoculation', type: 'Keystone', isKeystone: true, orbitIndex: 1, x: 20, linkedId: [10] }),
        '30': mkNode({ id: 30, name: 'Stormbreaker', type: 'Notable', isNotable: true, orbitIndex: 2, x: 30, linkedId: [10] }),
        '40': mkNode({ id: 40, name: 'Mind Over Matter', type: 'Keystone', isKeystone: true, orbitIndex: 3, x: 40, linkedId: [10] }),
      },
    };

    const baseBuild = createEmptyBuild({ name: 'B', classId: 7, ascendancyId: '' });
    const curBuild = createEmptyBuild({ name: 'A', classId: 7, ascendancyId: '' });
    baseBuild.specs[0]!.nodes = [1, 10, 30];
    curBuild.specs[0]!.nodes = [1, 10, 20, 40];

    const diff = computePassiveTreeDiff(tree, curBuild.specs[0]!, baseBuild.specs[0]!);
    expect(diff.sharedNodeIds).toEqual([10]);
    expect(diff.addedNodeIds).toEqual([20, 40]);
    expect(diff.removedNodeIds).toEqual([30]);
    expect(diff.netPointDelta).toBe(1);
    expect(diff.addedKeystonesAndNotables.map((e) => e.name)).toEqual([
      'Chaos Inoculation',
      'Mind Over Matter',
    ]);
    expect(diff.removedKeystonesAndNotables.map((e) => e.name)).toEqual(['Stormbreaker']);
  });
});
