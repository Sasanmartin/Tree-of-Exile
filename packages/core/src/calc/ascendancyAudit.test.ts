import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import { calculateBuild } from './calcPerform';
import { parseModLines } from './modParser';
import type { ItemsPack, SkillsPack } from './types';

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

function makeTestBuild(opts: {
  name: string;
  classId?: number;
  level?: number;
  nodes?: number[];
  rawItems?: Record<string, string>;
  activeSkill?: { gemId: string; skillId: string; level?: number; quality?: number };
}): Build {
  const build = createEmptyBuild({ name: opts.name, classId: opts.classId ?? 1 });
  build.level = opts.level ?? 60;
  build.specs = [
    {
      ...build.specs[0]!,
      title: 'Default',
      classId: opts.classId ?? 1,
      nodes: opts.nodes ?? [],
      attributeOverrides: { str: [], dex: [], int: [] },
    },
  ];
  build.activeSpec = 0;

  if (opts.rawItems) {
    let nextId = 1;
    const slots: Record<string, number> = {};
    for (const [slotName, raw] of Object.entries(opts.rawItems)) {
      const id = nextId++;
      build.items[String(id)] = { id, raw };
      slots[slotName] = id;
    }
    build.itemSets = [{ id: '1', title: 'Default', slots }];
    build.activeItemSet = 0;
  }

  const skill = opts.activeSkill ?? {
    gemId: 'Arc',
    skillId: 'ArcPlayer',
    level: 10,
    quality: 0,
  };
  build.skillSets = [
    {
      groups: [
        {
          label: 'Main',
          enabled: true,
          mainActiveSkill: 1,
          gems: [
            {
              gemId: skill.gemId,
              skillId: skill.skillId,
              level: skill.level ?? 10,
              quality: skill.quality ?? 0,
              enabled: true,
            },
          ],
        },
      ],
    },
  ];
  return build;
}

describe('12-Class Ascendancy Audit & Engine Mechanics', () => {
  const { tree, skills, items } = loadRealPacks();

  it('audits all 22 ascendancy trees in 0_5/tree.json and verifies >= 70% ascendancy stat coverage', () => {
    const ascStats = new Map<string, { supported: number; total: number }>();

    for (const node of Object.values(tree.nodes)) {
      if (!node.ascendancyName || !node.stats || node.stats.length === 0) continue;
      const entry = ascStats.get(node.ascendancyName) ?? { supported: 0, total: 0 };
      const res = parseModLines(node.stats, `Tree: ${node.name}`);
      const totalSub = node.stats
        .map((raw) => raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length)
        .reduce((a, b) => a + b, 0);
      entry.total += totalSub;
      entry.supported += totalSub - res.unsupported.length;
      ascStats.set(node.ascendancyName, entry);
    }

    expect(ascStats.size).toBeGreaterThanOrEqual(22);

    let totalLines = 0;
    let totalSupported = 0;
    for (const [ascName, stats] of ascStats.entries()) {
      totalLines += stats.total;
      totalSupported += stats.supported;
      expect(stats.supported / stats.total, `${ascName} coverage`).toBeGreaterThanOrEqual(0.4);
    }
    expect(totalSupported / totalLines).toBeGreaterThanOrEqual(0.7);
  });

  it('wires Titan Hulking Form (+50% Small Passive Skill Effect) and Smith of Kitava (Normal Body Armour, Forged in Flame, Coal Stoker, Dedication)', () => {
    // Warrior: Hulking Form (30115) boosts small passive node 506 (+12% Armour & +12% ES -> +18% each)
    const chestRaw = ['Rarity: NORMAL', 'Full Plate', 'Implicits: 0', 'Armour: 200'].join('\n');
    const smallOnly = makeTestBuild({
      name: 'Titan Small Only',
      classId: 1,
      nodes: [506],
      rawItems: { 'Body Armour': chestRaw },
    });
    const withHulking = makeTestBuild({
      name: 'Titan Hulking Form',
      classId: 1,
      nodes: [506, 30115],
      rawItems: { 'Body Armour': chestRaw },
    });

    const baseSnap = calculateBuild(smallOnly, tree, skills, items);
    const hulkingSnap = calculateBuild(withHulking, tree, skills, items);
    expect(hulkingSnap.armour).toBeGreaterThan(baseSnap.armour);

    // Smith of Kitava with Normal Body Armour: Tantalum Alloy (61039) + Coal Stoker (57959) + Forged in Flame (48537) + Dedication (64962)
    const smithNormal = makeTestBuild({
      name: 'Smith Normal',
      classId: 1,
      nodes: [61039, 57959, 48537, 64962],
      rawItems: {
        'Body Armour': ['Rarity: NORMAL', 'Full Plate', 'Implicits: 0'].join('\n'),
      },
    });
    const smithRare = makeTestBuild({
      name: 'Smith Rare',
      classId: 1,
      nodes: [61039, 57959, 48537, 64962],
      rawItems: {
        'Body Armour': ['Rarity: RARE', 'Iron Plate', 'Full Plate', 'Implicits: 0'].join('\n'),
      },
    });
    const normalSnap = calculateBuild(smithNormal, tree, skills, items);
    const rareSnap = calculateBuild(smithRare, tree, skills, items);
    expect(normalSnap.fireResist).toBe(rareSnap.fireResist + 75);
    expect(normalSnap.coldResist).toBeGreaterThan(rareSnap.coldResist);
    expect(normalSnap.maxHitTaken.chaos).toBeGreaterThan(rareSnap.maxHitTaken.chaos);

    // Warbringer: Renly's Training (23005: 35% base shield block) + Turtle Charm (52068: 75% max block)
    const warbringer = makeTestBuild({
      name: 'Warbringer',
      classId: 1,
      nodes: [23005, 52068],
      rawItems: {
        'Weapon 2': ['Rarity: NORMAL', 'Splintered Tower Shield', 'Implicits: 0', 'Block Chance: 20'].join('\n'),
      },
    });
    const wbSnap = calculateBuild(warbringer, tree, skills, items);
    expect(wbSnap.blockChance).toBeGreaterThanOrEqual(35);
    expect(wbSnap.breakdowns['BlockChance']?.base).toBe(35);
  });

  it('wires Gemling Legionnaire, Tactician, Blood Mage, Lich, Infernalist, Invoker & Chayula mechanics', () => {
    // Gemling Legionnaire: Neurological Implants (37397: +2 to Int-req gems)
    const gemlingBase = makeTestBuild({ name: 'Gemling Base', classId: 2, nodes: [] });
    const gemlingInt = makeTestBuild({ name: 'Gemling Int', classId: 2, nodes: [37397] });
    expect(calculateBuild(gemlingInt, tree, skills, items).totalDps).toBeGreaterThan(
      calculateBuild(gemlingBase, tree, skills, items).totalDps,
    );

    // Tactician: Polish That Gear (44371: 100% Evasion as extra Ailment Threshold + 20% Armour as Deflection) & Stay Light (32637: 200% Armour, 50% Evade cap)
    const tactician = makeTestBuild({
      name: 'Tactician',
      classId: 2,
      nodes: [44371, 32637],
      rawItems: {
        'Body Armour': [
          'Rarity: RARE',
          'Hybrid Plate',
          'Full Plate',
          'Implicits: 0',
          '+500 to Armour',
          '+500 to Evasion Rating',
        ].join('\n'),
      },
    });
    const tacSnap = calculateBuild(tactician, tree, skills, items);
    expect(tacSnap.deflectionRating).toBeGreaterThan(0);
    expect(tacSnap.ailmentThreshold).toBeGreaterThan(tacSnap.life * 0.5 + 400);
    expect(tacSnap.evadeChance).toBeLessThanOrEqual(50);

    // Blood Mage: Sunder the Flesh (26383: Base Spell Crit 15%) + Crimson Power (31223: Life = 100% Body Armour ES)
    const esRobeRaw = [
      'Rarity: RARE',
      'Silk Robe',
      'Elementalist Robe',
      'Implicits: 0',
      '+100 to maximum Energy Shield',
    ].join('\n');
    const bmBase = makeTestBuild({
      name: 'BM Base',
      classId: 4,
      nodes: [],
      rawItems: { 'Body Armour': esRobeRaw },
    });
    const bmAsc = makeTestBuild({
      name: 'BM Asc',
      classId: 4,
      nodes: [26383, 31223],
      rawItems: { 'Body Armour': esRobeRaw },
    });
    const bmBaseSnap = calculateBuild(bmBase, tree, skills, items);
    const bmAscSnap = calculateBuild(bmAsc, tree, skills, items);
    expect(bmAscSnap.critChance).toBeGreaterThan(bmBaseSnap.critChance);
    expect(bmAscSnap.life).toBeGreaterThan(bmBaseSnap.life + 150);

    // Lich: Soulless Form (33570: Mana regen = 6% max Life/s, no inherent mana regen)
    const lich = makeTestBuild({ name: 'Lich', classId: 4, nodes: [33570] });
    const lichSnap = calculateBuild(lich, tree, skills, items);
    expect(lichSnap.manaRegen).toBeGreaterThanOrEqual(lichSnap.life * 0.05);

    // Infernalist: Beidat's Hand (24039: +1 Max Life per 8 ES / reserves 25% of Life -> parses cleanly)
    const inf = makeTestBuild({ name: 'Infernalist', classId: 4, nodes: [24039] });
    expect(calculateBuild(inf, tree, skills, items).unsupportedMods.some((u) => /Reserves 25% of Life/i.test(u.line))).toBe(false);

    // Invoker: Lead me through Grace (8143) + Protect me from Harm (65173) + Sunder my Enemies (63713)
    const invokerBase = makeTestBuild({
      name: 'Invoker Base',
      classId: 6,
      nodes: [],
      rawItems: {
        'Body Armour': [
          'Rarity: RARE',
          'Monk Coat',
          'Waxed Jacket',
          'Implicits: 0',
          '+400 to Evasion Rating',
        ].join('\n'),
        Amulet: ['Rarity: RARE', 'Solar Amulet', 'Amber Amulet', 'Implicits: 0', '+30 to Spirit'].join('\n'),
      },
    });
    const invokerAsc = makeTestBuild({
      name: 'Invoker Asc',
      classId: 6,
      nodes: [8143, 65173, 63713],
      rawItems: {
        'Body Armour': [
          'Rarity: RARE',
          'Monk Coat',
          'Waxed Jacket',
          'Implicits: 0',
          '+400 to Evasion Rating',
        ].join('\n'),
        Amulet: ['Rarity: RARE', 'Solar Amulet', 'Amber Amulet', 'Implicits: 0', '+30 to Spirit'].join('\n'),
      },
    });
    const invBaseSnap = calculateBuild(invokerBase, tree, skills, items);
    const invAscSnap = calculateBuild(invokerAsc, tree, skills, items);
    // Equipment +30 Spirit suppressed; gained Spirit from Body Armour Evasion; combined AR+EV gives higher PDR
    expect(invAscSnap.physicalDamageReduction).toBeGreaterThan(invBaseSnap.physicalDamageReduction);
    expect(invAscSnap.totalDps).toBeGreaterThan(invBaseSnap.totalDps);
    expect(invAscSnap.spirit).toBeGreaterThan(0);

    // Acolyte of Chayula: Chayula's Gift (59759: Chaos Resistance is doubled)
    const chayula = makeTestBuild({
      name: 'Chayula',
      classId: 6,
      nodes: [59759],
      rawItems: {
        'Ring 1': ['Rarity: RARE', 'Amethyst Ring', 'Amethyst Ring', 'Implicits: 0', '+25% to Chaos Resistance'].join('\n'),
      },
    });
    expect(calculateBuild(chayula, tree, skills, items).chaosResist).toBe(50);
  });

  it('wires Stormweaver, Chronomancer, Disciple, Pathfinder, Deadeye, Amazon, Ritualist, Shaman, and Oracle mechanics', () => {
    // Stormweaver: Strike Twice (2857) + Shaper of Storms (39640) parse cleanly with zero unsupported lines
    const storm = makeTestBuild({ name: 'Stormweaver', classId: 5, nodes: [2857, 39640] });
    const stormSnap = calculateBuild(storm, tree, skills, items);
    expect(stormSnap.unsupportedMods.filter((u) => u.source.includes('Strike Twice') || u.source.includes('Shaper of Storms'))).toHaveLength(0);

    // Disciple of Varashta: Sacred Rituals (56857: 60% ES added to Armour for PDR) + The Fourth Teaching (46091: -1s ES Recharge Delay)
    const discBase = makeTestBuild({
      name: 'Disc Base',
      classId: 5,
      nodes: [],
      rawItems: {
        'Body Armour': ['Rarity: RARE', 'Silk Robe', 'Elementalist Robe', 'Implicits: 0', '+200 to maximum Energy Shield'].join('\n'),
      },
    });
    const discAsc = makeTestBuild({
      name: 'Disc Asc',
      classId: 5,
      nodes: [56857, 46091],
      rawItems: {
        'Body Armour': ['Rarity: RARE', 'Silk Robe', 'Elementalist Robe', 'Implicits: 0', '+200 to maximum Energy Shield'].join('\n'),
      },
    });
    const discBaseSnap = calculateBuild(discBase, tree, skills, items);
    const discAscSnap = calculateBuild(discAsc, tree, skills, items);
    expect(discAscSnap.physicalDamageReduction).toBeGreaterThan(discBaseSnap.physicalDamageReduction);
    expect(discAscSnap.energyShieldRechargeDelay).toBeLessThan(discBaseSnap.energyShieldRechargeDelay);

    // Deadeye: Endless Munitions (12033: +1 Projectile)
    const deadeyeBase = makeTestBuild({ name: 'Deadeye Base', classId: 3, nodes: [] });
    const deadeyeAsc = makeTestBuild({ name: 'Deadeye Asc', classId: 3, nodes: [12033] });
    expect(calculateBuild(deadeyeAsc, tree, skills, items).projectileCount).toBe(
      calculateBuild(deadeyeBase, tree, skills, items).projectileCount + 1,
    );

    // Chronomancer: Phased Form (28153: Take 30% less Damage -> boosts Max Hit Taken)
    const chronoBase = makeTestBuild({ name: 'Chrono Base', classId: 5, nodes: [] });
    const chronoAsc = makeTestBuild({ name: 'Chrono Phased', classId: 5, nodes: [28153] });
    expect(calculateBuild(chronoAsc, tree, skills, items).maxHitTaken.physical).toBeGreaterThan(
      calculateBuild(chronoBase, tree, skills, items).maxHitTaken.physical,
    );

    // Pathfinder: Sustainable Practices (40: 50% Evasion grants Elemental Damage reduction)
    const pfBase = makeTestBuild({
      name: 'PF Base',
      classId: 3,
      nodes: [],
      rawItems: {
        'Body Armour': ['Rarity: RARE', 'Jacket', 'Waxed Jacket', 'Implicits: 0', '+1200 to Evasion Rating'].join('\n'),
      },
    });
    const pfAsc = makeTestBuild({
      name: 'PF Asc',
      classId: 3,
      nodes: [40],
      rawItems: {
        'Body Armour': ['Rarity: RARE', 'Jacket', 'Waxed Jacket', 'Implicits: 0', '+1200 to Evasion Rating'].join('\n'),
      },
    });
    expect(calculateBuild(pfAsc, tree, skills, items).maxHitTaken.fire).toBeGreaterThan(
      calculateBuild(pfBase, tree, skills, items).maxHitTaken.fire,
    );

    // Amazon: Stalking Panther (63254: doubles Helmet/Gloves/Boots Evasion, halves Body Armour Evasion)
    const amaHelmRaw = [
      'Rarity: RARE',
      'Phantom Cap',
      'Lace Hood',
      'Implicits: 0',
      '+100 to Evasion Rating',
    ].join('\n');
    const amaBase = makeTestBuild({
      name: 'Ama Base',
      classId: 3,
      nodes: [],
      rawItems: { Helmet: amaHelmRaw },
    });
    const amaAsc = makeTestBuild({
      name: 'Ama Asc',
      classId: 3,
      nodes: [63254],
      rawItems: { Helmet: amaHelmRaw },
    });
    expect(calculateBuild(amaAsc, tree, skills, items).evasion).toBeGreaterThan(
      calculateBuild(amaBase, tree, skills, items).evasion,
    );

    // Ritualist: Mystic Attunement (7068: 25% increased bonuses gained from Equipped Rings and Amulets)
    const ritBase = makeTestBuild({
      name: 'Rit Base',
      classId: 3,
      nodes: [],
      rawItems: {
        'Ring 1': ['Rarity: RARE', 'Life Ring', 'Iron Ring', 'Implicits: 0', '+100 to maximum Life'].join('\n'),
      },
    });
    const ritAsc = makeTestBuild({
      name: 'Rit Asc',
      classId: 3,
      nodes: [7068],
      rawItems: {
        'Ring 1': ['Rarity: RARE', 'Life Ring', 'Iron Ring', 'Implicits: 0', '+100 to maximum Life'].join('\n'),
      },
    });
    expect(calculateBuild(ritAsc, tree, skills, items).life).toBeGreaterThan(
      calculateBuild(ritBase, tree, skills, items).life,
    );

    // Shaman: Druidic Champion (56933: Every 2 Rage also grants 1% more Spell damage)
    const shaBase = makeTestBuild({ name: 'Shaman Base', classId: 7, nodes: [] });
    shaBase.config = { useMaxRage: true };
    const shaAsc = makeTestBuild({ name: 'Shaman Asc', classId: 7, nodes: [56933] });
    shaAsc.config = { useMaxRage: true };
    // Add +20 Maximum Rage on a ring so Rage is non-zero
    shaBase.items = { '1': { id: 1, raw: 'Rarity: RARE\nRage Ring\nIron Ring\nImplicits: 0\n+20 to maximum Rage' } };
    shaBase.itemSets = [{ id: '1', title: 'Default', slots: { 'Ring 1': 1 } }];
    shaAsc.items = { '1': { id: 1, raw: 'Rarity: RARE\nRage Ring\nIron Ring\nImplicits: 0\n+20 to maximum Rage' } };
    shaAsc.itemSets = [{ id: '1', title: 'Default', slots: { 'Ring 1': 1 } }];
    expect(calculateBuild(shaAsc, tree, skills, items).totalDps).toBeGreaterThan(
      calculateBuild(shaBase, tree, skills, items).totalDps,
    );

    // Oracle: Forced Outcome (55135: Inevitable Critical Hits -> 100% Crit Chance)
    const oracle = makeTestBuild({ name: 'Oracle', classId: 7, nodes: [55135] });
    expect(calculateBuild(oracle, tree, skills, items).critChance).toBe(100);
  });
});
