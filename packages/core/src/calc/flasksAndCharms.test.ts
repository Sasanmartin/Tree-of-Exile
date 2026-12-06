import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { calculateBuild } from './calcPerform';
import { parseItem } from './item';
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

function makeArcBuild(name: string): Build {
  const build = createEmptyBuild({ name, classId: 1 });
  build.level = 50;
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

describe('PoE 2 Flasks & Charms engine, affixes, effect scaling, and charm slot budget', () => {
  const { tree, skills, items } = loadRealPacks();

  it('extracts 18 Flasks, 13 Charms, 6 Unique Flasks, 12 Unique Charms, and separated ModFlask/ModCharm affixes', () => {
    const bases = Object.values(items.itemBases);
    expect(bases.filter((b) => b.type === 'Flask')).toHaveLength(18);
    expect(bases.filter((b) => b.type === 'Charm')).toHaveLength(13);

    const uniques = items.uniques ?? [];
    const uniqueFlasks = uniques.filter((u) => u.slotCategory === 'Flask' && u.type === 'Flask');
    const uniqueCharms = uniques.filter((u) => u.slotCategory === 'Charm' && u.type === 'Charm');
    expect(uniqueFlasks).toHaveLength(6);
    expect(uniqueCharms).toHaveLength(12);

    const affixes = items.affixes ?? [];
    const lifeFlaskAffixes = affixes.filter((a) => a.tags.includes('life_flask'));
    const manaFlaskAffixes = affixes.filter((a) => a.tags.includes('mana_flask'));
    const charmAffixes = affixes.filter((a) => a.tags.includes('utility_flask'));
    expect(lifeFlaskAffixes.length).toBeGreaterThanOrEqual(10);
    expect(manaFlaskAffixes.length).toBeGreaterThanOrEqual(10);
    expect(charmAffixes.length).toBeGreaterThanOrEqual(9);
  });

  it('computes local FlaskData & CharmData recovery, duration, quality, and charges', () => {
    const lifeFlask = parseItem(
      [
        'Rarity: MAGIC',
        'Potent Ultimate Life Flask of the Brewer',
        'Ultimate Life Flask',
        'Quality: 20',
        'Implicits: 0',
        '70% increased Amount Recovered',
        '50% increased Recovery rate',
        '25% reduced Charges per use',
        '20% of Recovery applied Instantly',
      ].join('\n'),
      items,
      'Flask 1',
    );
    // Base Ultimate Life Flask: 920 life, 3s, 10/75 charges.
    // lifeBase = 920 * 1.2 * 1.7 = 1876.8 -> round = 1877; duration = 3 / 1.5 = 2s; chargesUsed = floor(10 * 0.75) = 7
    expect(lifeFlask.type).toBe('Flask');
    expect(lifeFlask.flaskData?.lifeBase).toBe(1877);
    expect(lifeFlask.flaskData?.instantPerc).toBe(20);
    expect(lifeFlask.flaskData?.duration).toBe(2);
    expect(lifeFlask.flaskData?.chargesUsed).toBe(7);
    expect(lifeFlask.unsupportedLines).toHaveLength(0);

    const rubyCharm = parseItem(
      [
        'Rarity: MAGIC',
        'Ruby Charm',
        'Quality: 20',
        'Implicits: 1',
        'Used when you take Fire damage from a Hit',
        '30% increased Duration',
        '25% reduced Charges per use',
      ].join('\n'),
      items,
      'Charm 1',
    );
    // Base Ruby Charm: 4s, 20/40 charges. Quality 20% + 30% duration = 4 * 1.3 * 1.2 = 6.24 -> 6.2s
    expect(rubyCharm.type).toBe('Charm');
    expect(rubyCharm.charmData?.duration).toBe(6.2);
    expect(rubyCharm.charmData?.chargesUsed).toBe(15);
    expect(rubyCharm.unsupportedLines).toHaveLength(0);
  });

  it('scales active Charms & Flasks by CharmEffect / FlaskEffect and applies LifeFlaskEffectNotRemoved', () => {
    const build = makeArcBuild('Flask Charm Scaling Test');
    build.items = {
      '1': {
        id: 1,
        raw: ['Rarity: NORMAL', 'Ruby Charm', 'Implicits: 0'].join('\n'),
      },
      '2': {
        id: 2,
        raw: [
          'Rarity: RARE',
          'Charm Ring',
          'Ruby Ring',
          'Implicits: 0',
          'Charms applied to you have 20% increased Effect',
          'Flasks applied to you have 50% increased Effect',
          'Life Flask effects are not removed when Unreserved Life is Filled',
          '20% increased Damage while you have an active Charm',
          '15% increased Attack and Cast Speed during Effect of any Mana Flask',
        ].join('\n'),
      },
      '3': {
        id: 3,
        raw: ['Rarity: NORMAL', 'Ultimate Life Flask', 'Implicits: 0'].join('\n'),
      },
      '4': {
        id: 4,
        raw: ['Rarity: NORMAL', 'Ultimate Mana Flask', 'Implicits: 0'].join('\n'),
      },
      '5': {
        id: 5,
        raw: ['Rarity: NORMAL', 'Rawhide Belt', 'Implicits: 1', 'Has 2 Charm Slots'].join('\n'),
      },
    };
    build.itemSets = [
      {
        slots: {
          Belt: 5,
          'Ring 1': 2,
          'Charm 1': 1,
          'Flask 1': 3,
          'Flask 2': 4,
        },
      },
    ];
    build.config = { charm1Active: true, flask1Active: true, flask2Active: true };

    const snap = calculateBuild(build, tree, skills, items);
    // Ruby Charm +25% Fire Res scaled by 1.20 (+20% Charm Effect) = +30% Fire Res (from -50 base -> -20)
    expect(snap.fireResist).toBe(-20);
    // Life Flask: 920 / 3s * 1.5 Flask Effect = 460 life/s added to net LifeRegen via LifeFlaskEffectNotRemoved
    expect(snap.flaskCharmSummary?.flaskEffectInc).toBe(50);
    expect(snap.flaskCharmSummary?.charmEffectInc).toBe(20);
    expect(snap.flaskCharmSummary?.activeFlasks[0]?.lifePerSec).toBe(460);
    expect(snap.lifeRegen).toBeGreaterThanOrEqual(460);

    // Conditional mods ("while you have an active Charm", "during Effect of any Mana Flask") raise Arc DPS
    const inactiveBuild: Build = { ...build, config: {} };
    const inactiveSnap = calculateBuild(inactiveBuild, tree, skills, items);
    expect(snap.totalDps).toBeGreaterThan(inactiveSnap.totalDps);
  });

  it('enforces Belt Charm Slot budget, locks excess Charms, and computes EmptyCharms scaling', () => {
    const baseBuild = makeArcBuild('Charm Budget Test');
    baseBuild.items = {
      '1': { id: 1, raw: 'Rarity: NORMAL\nRuby Charm\nImplicits: 0' },
      '2': { id: 2, raw: 'Rarity: NORMAL\nSapphire Charm\nImplicits: 0' },
      '3': { id: 3, raw: 'Rarity: NORMAL\nRawhide Belt\nImplicits: 1\nHas 1 Charm Slot' },
      '4': { id: 4, raw: 'Rarity: NORMAL\nRawhide Belt\nImplicits: 1\nHas 3 Charm Slots' },
      '5': {
        id: 5,
        raw: [
          'Rarity: RARE',
          'Empty Charm Amulet',
          'Solar Amulet',
          'Implicits: 0',
          '+40 to Spirit for each of your empty Charm slots',
        ].join('\n'),
      },
    };
    baseBuild.itemSets = [
      {
        slots: {
          Belt: 3,
          Amulet: 5,
          'Charm 1': 1,
          'Charm 2': 2,
        },
      },
    ];
    baseBuild.config = { charm1Active: true, charm2Active: true };

    const oneSlotSnap = calculateBuild(baseBuild, tree, skills, items);
    // Belt allows 1 Charm: Charm 1 (Ruby) applies +25 Fire Res; Charm 2 (Sapphire) is locked!
    expect(oneSlotSnap.flaskCharmSummary?.charmLimit).toBe(1);
    expect(oneSlotSnap.fireResist).toBe(-25);
    expect(oneSlotSnap.coldResist).toBe(-50);
    expect(oneSlotSnap.flaskCharmSummary?.activeCharms.find((c) => c.slot === 'Charm 2')?.lockedByBudget).toBe(true);
    expect(oneSlotSnap.flaskCharmSummary?.emptyCharmSlots).toBe(0);

    // Swap Belt to 3 Charm Slots: both Charms apply AND 1 Empty Charm Slot grants +40 Spirit
    const threeSlotBuild: Build = {
      ...baseBuild,
      itemSets: [
        {
          slots: {
            Belt: 4,
            Amulet: 5,
            'Charm 1': 1,
            'Charm 2': 2,
          },
        },
      ],
    };
    const threeSlotSnap = calculateBuild(threeSlotBuild, tree, skills, items);
    expect(threeSlotSnap.flaskCharmSummary?.charmLimit).toBe(3);
    expect(threeSlotSnap.flaskCharmSummary?.emptyCharmSlots).toBe(1);
    expect(threeSlotSnap.fireResist).toBe(-25);
    expect(threeSlotSnap.coldResist).toBe(-25);
    expect(threeSlotSnap.spirit).toBe(oneSlotSnap.spirit + 40);
  });
});
