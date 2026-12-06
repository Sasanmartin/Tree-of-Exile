import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { calculateBuild } from './calcPerform';
import { parseItem } from './item';
import { evaluateItemUpgrade, getCandidateSlotsForItem } from './itemUpgrade';
import type { ItemsPack, SkillsPack } from './types';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';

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

function makeStarterArcBuild(): Build {
  const build = createEmptyBuild({ name: 'Upgrade Evaluator Test', classId: 1 });
  build.level = 65;
  build.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Old Twig',
        'Attuned Wand',
        'Implicits: 0',
        '+1 to Level of all Spell Skills',
        '40% increased Spell Damage',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Basic Vest',
        'Feathered Raiment',
        'Implicits: 0',
        '+30 to maximum Energy Shield',
      ].join('\n'),
    },
  };
  build.itemSets = [
    {
      slots: {
        'Weapon 1': 1,
        'Body Armour': 2,
      },
    },
  ];
  build.skillSets = [
    {
      groups: [
        {
          label: 'Arc',
          enabled: true,
          mainActiveSkill: 1,
          gems: [{ gemId: 'Arc', skillId: 'ArcPlayer', level: 10, quality: 0, enabled: true }],
        },
      ],
    },
  ];
  return build;
}

describe('Live Item Upgrade Evaluator (itemUpgrade)', () => {
  const { tree, skills, items } = loadRealPacks();

  it('resolves eligible candidate slots per item type and active weapon set', () => {
    const wand = parseItem('Rarity: RARE\nStorm Wand\nAttuned Wand\nImplicits: 0', items);
    expect(getCandidateSlotsForItem(wand, 1)).toEqual(['Weapon 1', 'Weapon 2']);
    expect(getCandidateSlotsForItem(wand, 2)).toEqual(['Weapon 1 Swap', 'Weapon 2 Swap']);

    const bow = parseItem('Rarity: RARE\nLong Bow\nGemini Bow\nImplicits: 0', items);
    expect(getCandidateSlotsForItem(bow, 1)).toEqual(['Weapon 1']);
    expect(getCandidateSlotsForItem(bow, 2)).toEqual(['Weapon 1 Swap']);

    const ring = parseItem('Rarity: RARE\nTop Ring\nRuby Ring\nImplicits: 0', items);
    expect(getCandidateSlotsForItem(ring, 1)).toEqual(['Ring 1', 'Ring 2']);

    const jewel = parseItem('Rarity: RARE\nGem\nSapphire\nImplicits: 0', items);
    expect(getCandidateSlotsForItem(jewel, 1)).toEqual([]);
    expect(
      evaluateItemUpgrade({
        build: makeStarterArcBuild(),
        candidateRaw: jewel.raw,
        tree,
        skills,
        itemsPack: items,
      }),
    ).toBeNull();
  });

  it('computes exact +DPS weapon upgrade diffs and preserves replaced item name without mutating build', () => {
    const build = makeStarterArcBuild();
    const baseline = calculateBuild(build, tree, skills, items);
    const upgradeWandRaw = [
      'Rarity: RARE',
      'Storm Conduit',
      'Attuned Wand',
      'Implicits: 0',
      '+4 to Level of all Lightning Spell Skills',
      '120% increased Lightning Damage',
      '25% increased Cast Speed',
    ].join('\n');

    const diff = evaluateItemUpgrade({
      build,
      candidateRaw: upgradeWandRaw,
      tree,
      skills,
      itemsPack: items,
      baselineSnapshot: baseline,
    });
    expect(diff).not.toBeNull();
    expect(diff?.slot).toBe('Weapon 1');
    expect(diff?.replacedItemName).toBe('Old Twig, Attuned Wand');
    expect(diff?.candidateName).toBe('Storm Conduit, Attuned Wand');
    expect(diff!.dpsDelta).toBeGreaterThan(0);
    expect(diff!.dpsPercent).toBeGreaterThan(0);
    // Original build stays untouched
    expect(Object.keys(build.items)).toHaveLength(2);
    expect(build.itemSets[0]!.slots['Weapon 1']).toBe(1);
  });

  it('computes exact Life, ES, Resistance, and EHP deltas on Body Armour upgrades', () => {
    const build = makeStarterArcBuild();
    const chestRaw = [
      'Rarity: RARE',
      'Aegis Raiment',
      'Feathered Raiment',
      'Implicits: 0',
      '+120 to maximum Life',
      '+150 to maximum Energy Shield',
      '+35% to Fire Resistance',
      '+50 to Spirit',
    ].join('\n');

    const freshDiff = evaluateItemUpgrade({
      build,
      candidateRaw: chestRaw,
      slot: 'Body Armour',
      tree,
      skills,
      itemsPack: items,
    });
    const baseline = calculateBuild(build, tree, skills, items);
    const cachedDiff = evaluateItemUpgrade({
      build,
      candidateRaw: chestRaw,
      slot: 'Body Armour',
      tree,
      skills,
      itemsPack: items,
      baselineSnapshot: baseline,
    });

    expect(freshDiff).not.toBeNull();
    expect(freshDiff?.slot).toBe('Body Armour');
    expect(freshDiff?.replacedItemName).toBe('Basic Vest, Feathered Raiment');
    expect(freshDiff?.lifeDelta).toBe(126);
    expect(freshDiff!.esDelta).toBeGreaterThan(100);
    expect(freshDiff?.fireResDelta).toBe(35);
    expect(freshDiff?.spiritDelta).toBe(50);
    expect(freshDiff!.ehpDelta).toBeGreaterThan(0);
    expect(cachedDiff?.ehpDelta).toBe(freshDiff?.ehpDelta);
    expect(cachedDiff?.dpsDelta).toBe(freshDiff?.dpsDelta);
  });
});
