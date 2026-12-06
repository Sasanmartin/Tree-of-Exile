import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compute,
  createEmptyBuild,
  type Build,
  type GameData,
  type Gem,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
  type SkillGroup,
} from '@poe2/core';
import { encodeXmlToPob2Code, serializePob2Xml } from '@poe2/pob2';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const MANIFEST_PATH = resolve(REPO_ROOT, 'oracle/corpus/ladder.json');
const RUNGS_DIR = resolve(REPO_ROOT, 'oracle/corpus/rungs');
const COMMUNITY_DIR = resolve(REPO_ROOT, 'oracle/corpus/community');

interface LadderRungEntry {
  id: string;
  rung: number;
  name: string;
  mechanic: string;
  status: string;
  xmlPath: string | null;
  code: string | null;
  expectedTolerance?: number;
  notes?: string;
}

interface LadderManifest {
  $schema?: string;
  pob2Commit: string;
  treeVersion: string;
  slice: string;
  tolerance: number;
  metrics: string[];
  rungs: LadderRungEntry[];
  communityBuilds: Array<Record<string, unknown>>;
}

function loadGameData(treeVersion: string): GameData {
  const packDir = resolve(REPO_ROOT, 'apps/desktop/public/packs', treeVersion);
  const tree = JSON.parse(
    readFileSync(resolve(packDir, 'tree.json'), 'utf-8'),
  ) as PassiveTreePack;
  const skills = JSON.parse(
    readFileSync(resolve(packDir, 'skills.json'), 'utf-8'),
  ) as SkillsPack;
  const items = JSON.parse(
    readFileSync(resolve(packDir, 'items.json'), 'utf-8'),
  ) as ItemsPack;

  return { version: treeVersion, tree, skills, items };
}

function connectNodesViaBfs(
  tree: PassiveTreePack,
  seedNodes: number[],
  targetIds: number[],
  ascendancyName: string | null,
): number[] {
  const allocated: number[] = [];
  const allocatedSet = new Set<number>();
  for (const id of seedNodes) {
    if (!allocatedSet.has(id)) {
      allocatedSet.add(id);
      allocated.push(id);
    }
  }

  for (const targetId of targetIds) {
    if (allocatedSet.has(targetId)) {
      continue;
    }

    const prev = new Map<number, number | null>();
    const queue: number[] = [];
    for (const id of allocated) {
      const node = tree.nodes[String(id)];
      if (!node) continue;
      if (ascendancyName !== null) {
        if (node.ascendancyName === ascendancyName) {
          prev.set(id, null);
          queue.push(id);
        }
      } else if (!node.ascendancyName) {
        prev.set(id, null);
        queue.push(id);
      }
    }

    let found = false;
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === targetId) {
        found = true;
        break;
      }
      const rawNode = tree.nodes[String(curr)];
      if (!rawNode) continue;

      const neighbors =
        (rawNode as unknown as { linkedId?: number[] }).linkedId ?? [];
      for (const nb of neighbors) {
        if (prev.has(nb)) continue;
        const nbNode = tree.nodes[String(nb)];
        if (!nbNode || nbNode.isOnlyImage || nbNode.type === 'OnlyImage') {
          continue;
        }
        if (ascendancyName !== null) {
          if (nbNode.ascendancyName !== ascendancyName) continue;
        } else if (
          nbNode.ascendancyName ||
          nbNode.type === 'ClassStart' ||
          nbNode.type === 'AscendClassStart'
        ) {
          continue;
        }
        prev.set(nb, curr);
        queue.push(nb);
      }
    }

    if (!found) {
      throw new Error(
        `No BFS path found in tree "${ascendancyName ?? 'main'}" to target node ${targetId}`,
      );
    }

    const path: number[] = [];
    let step: number | null = targetId;
    while (step !== null) {
      path.push(step);
      step = prev.get(step) ?? null;
    }
    path.reverse();
    for (const id of path) {
      if (!allocatedSet.has(id)) {
        allocatedSet.add(id);
        allocated.push(id);
      }
    }
  }

  return allocated;
}

function collectConnectedTreeNodes(
  tree: PassiveTreePack,
  startNodeId: number,
  count: number,
): number[] {
  const visited = new Set<number>([startNodeId]);
  const queue: number[] = [startNodeId];
  const collected: number[] = [];

  while (queue.length > 0 && collected.length < count) {
    const curr = queue.shift()!;
    const rawNode = tree.nodes[String(curr)];
    if (!rawNode) {
      continue;
    }

    if (curr !== startNodeId) {
      collected.push(curr);
    }

    const neighbors =
      (rawNode as unknown as { linkedId?: number[] }).linkedId ?? [];
    for (const nb of neighbors) {
      if (visited.has(nb)) {
        continue;
      }
      const nbNode = tree.nodes[String(nb)];
      if (
        !nbNode ||
        nbNode.ascendancyName ||
        nbNode.type === 'ClassStart' ||
        nbNode.type === 'AscendClassStart' ||
        nbNode.isOnlyImage ||
        nbNode.type === 'OnlyImage'
      ) {
        continue;
      }
      visited.add(nb);
      queue.push(nb);
    }
  }

  return collected;
}

function makeGem(
  skills: SkillsPack,
  nameSpec: string,
  gemKey: string,
  skillId: string,
  level: number,
  quality = 0,
): Gem {
  const gemDef = skills.gems[gemKey];
  const resolvedGemId = gemDef?.gameId ?? gemKey;
  const resolvedVariantId = gemDef?.variantId ?? gemKey;
  return {
    nameSpec,
    gemId: resolvedGemId,
    skillId: gemDef?.grantedEffectId ?? skillId,
    level,
    quality,
    enabled: true,
    unknown: {
      attrs: {
        variantId: resolvedVariantId,
        qualityId: 'Default',
        enableGlobal1: 'true',
        enableGlobal2: 'false',
        count: '1',
      },
    },
  };
}

function makeSkillGroup(
  label: string,
  gems: Gem[],
  isMain = true,
  extras?: { includeInFullDPS?: boolean; groupCount?: number },
): SkillGroup {
  const includeInFullDPS = extras?.includeInFullDPS ?? isMain;
  return {
    label,
    enabled: true,
    mainActiveSkill: 1,
    ...(includeInFullDPS ? { includeInFullDPS: true } : {}),
    ...(extras?.groupCount !== undefined ? { groupCount: extras.groupCount } : {}),
    gems,
    unknown: {
      attrs: includeInFullDPS
        ? { mainActiveSkillCalcs: '1', includeInFullDPS: 'true' }
        : { mainActiveSkillCalcs: '1' },
    },
  };
}

function createClassLadderBuild(options: {
  name: string;
  level: number;
  className: string;
  classId: number;
  treeVersion: string;
  upstream: string;
  nodes: number[];
  ascendancyId?: string;
  ascendClassId?: number;
  groups: SkillGroup[];
  mainSocketGroup?: number;
  config?: Record<string, number | boolean | string>;
}): Build {
  const build = createEmptyBuild({
    name: options.name,
    classId: options.classId,
    ascendancyId: options.ascendancyId ?? '',
    treeVersion: options.treeVersion,
    upstream: options.upstream,
  });

  build.level = options.level;
  build.mainSocketGroup = options.mainSocketGroup ?? 1;
  build.itemSets[0]!.id = '1';
  build.itemSets[0]!.useSecondWeaponSet = false;
  build.specs[0]!.nodes = options.nodes;
  build.specs[0]!.unknown = {
    attrs: {
      ascendClassId: String(options.ascendClassId ?? 0),
    },
  };
  build.skillSets[0]!.groups = options.groups;
  if (options.config) {
    build.config = { ...options.config };
  }
  build.unknown = {
    attrs: {
      targetVersion: '0_1',
      className: options.className,
      ascendClassName: options.ascendancyId || 'None',
      viewMode: 'TREE',
      '__configAttr:activeConfigSet': '1',
      '__activeConfigSetAttr:id': '1',
      '__activeConfigSetAttr:title': 'Default',
    },
  };

  return build;
}

function createSorceressLadderBuild(options: {
  name: string;
  level: number;
  sorceressClassId: number;
  treeVersion: string;
  upstream: string;
  nodes: number[];
  ascendancyId?: string;
  ascendClassId?: number;
  groups: SkillGroup[];
  mainSocketGroup?: number;
  config?: Record<string, number | boolean | string>;
}): Build {
  return createClassLadderBuild({
    ...options,
    className: 'Sorceress',
    classId: options.sorceressClassId,
  });
}

function buildLadderBuilds(
  gameData: GameData,
  upstreamCommit: string,
): Record<string, Build> {
  const { tree, skills, version } = gameData;
  if (!skills) {
    throw new Error(`Skills pack missing for "${version}"`);
  }
  const sorcEntry = Object.entries(tree.classes).find(
    ([, cls]) => cls.name === 'Sorceress',
  );
  if (!sorcEntry) {
    throw new Error(`Sorceress class missing in tree pack "${version}"`);
  }

  const sorceressClassId = Number(sorcEntry[0]);
  const startNodeId = sorcEntry[1].startNodeId;
  const stormweaverAsc = sorcEntry[1].ascendancies.find(
    (asc) => asc.name === 'Stormweaver' || asc.id === 'Stormweaver',
  );
  const stormweaverAscId = stormweaverAsc?.ascendClassId ?? 1;

  const connected30 = collectConnectedTreeNodes(tree, startNodeId, 30);
  const connected76 = collectConnectedTreeNodes(tree, startNodeId, 76);
  const stormweaverNodes = [40721, 65413, 12882, 25618, 64789, 8867];

  const arcLv1 = makeGem(skills, 'Arc', 'Arc', 'ArcPlayer', 1, 0);
  const arcLv20Q20 = makeGem(skills, 'Arc', 'Arc', 'ArcPlayer', 20, 20);
  const arcLv20Q0 = makeGem(skills, 'Arc', 'Arc', 'ArcPlayer', 20, 0);
  const controlledDestruction = makeGem(
    skills,
    'Controlled Destruction',
    'ControlledDestructionSupport',
    'SupportControlledDestructionPlayer',
    1,
    0,
  );
  const consideredCasting = makeGem(
    skills,
    'Considered Casting',
    'ConsideredCastingSupport',
    'SupportConsideredCastingPlayer',
    1,
    0,
  );
  const lightningMastery = makeGem(
    skills,
    'Lightning Mastery',
    'LightningMasterySupport',
    'SupportLightningMasteryPlayer',
    1,
    0,
  );

  const wandRaw = [
    'Rarity: RARE',
    'Tempest Spire',
    'Attuned Wand',
    'Implicits: 0',
    '35% increased Spell Damage',
    '+3 to Level of all Lightning Spell Skills',
    '60% increased Lightning Damage',
    '25% increased Cast Speed',
    '+35 to Intelligence',
    '+120 to maximum Mana',
  ].join('\n');

  const focusRaw = [
    'Rarity: RARE',
    'Mind Ward',
    'Crystal Focus',
    'Energy Shield: 150',
    'Implicits: 0',
    '40% increased Spell Damage',
    '30% increased Critical Hit Chance for Spells',
    '25% increased Critical Damage Bonus',
    '+25 to Intelligence',
    '+50 to maximum Life',
  ].join('\n');

  const bodyArmourRaw = [
    'Rarity: RARE',
    'Storm Sanctuary',
    'Silk Robe',
    'Energy Shield: 320',
    'Implicits: 0',
    '+80 to maximum Life',
    '+40% to Fire Resistance',
    '+40% to Cold Resistance',
    '+35% to Lightning Resistance',
  ].join('\n');

  const ringRaw = [
    'Rarity: RARE',
    'Thunder Band',
    'Topaz Ring',
    'Implicits: 1',
    '+25% to Lightning Resistance',
    '+60 to maximum Life',
    '+80 to maximum Mana',
    '+30% to Fire Resistance',
    '+30% to Cold Resistance',
    '+20% to Chaos Resistance',
  ].join('\n');

  const spiritAmuletRaw = [
    'Rarity: RARE',
    'Archmage Conduit',
    'Solar Amulet',
    'Implicits: 1',
    '+15 to Spirit',
    '+45 to Spirit',
    '+200 to maximum Mana',
    '+35 to Intelligence',
    '40% increased Mana Regeneration Rate',
  ].join('\n');

  const rung7BodyArmourRaw = [
    'Rarity: RARE',
    'Storm Sanctuary',
    'Silk Robe',
    'Energy Shield: 320',
    'Implicits: 0',
    '+50 to Spirit',
    '+80 to maximum Life',
    '+40% to Fire Resistance',
    '+40% to Cold Resistance',
    '+35% to Lightning Resistance',
  ].join('\n');

  // Rung 1: Level 1 Sorceress — Naked Arc Level 1
  const rung1 = createSorceressLadderBuild({
    name: 'Rung 1: Naked Arc Lv1',
    level: 1,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId],
    groups: [makeSkillGroup('Arc', [arcLv1])],
  });

  // Rung 2: Level 90 Sorceress — Arc Level 20 + 20% Quality
  const rung2 = createSorceressLadderBuild({
    name: 'Rung 2: Arc Lv20 Q20',
    level: 90,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId],
    groups: [makeSkillGroup('Arc', [arcLv20Q20])],
  });

  // Rung 3: Level 90 Sorceress — Arc + Controlled Destruction + Considered Casting + Lightning Mastery
  const rung3 = createSorceressLadderBuild({
    name: 'Rung 3: Arc + Supports',
    level: 90,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId],
    groups: [
      makeSkillGroup('Arc', [
        arcLv20Q20,
        controlledDestruction,
        consideredCasting,
        lightningMastery,
      ]),
    ],
  });

  // Rung 4: Level 50 Sorceress — 30 Connected Passive Nodes
  const rung4 = createSorceressLadderBuild({
    name: 'Rung 4: 30 Passives',
    level: 50,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId, ...connected30],
    groups: [makeSkillGroup('Arc', [arcLv20Q0])],
  });

  // Rung 5: Level 75 Stormweaver — Ascendancy + Config Toggles
  const rung5 = createSorceressLadderBuild({
    name: 'Rung 5: Stormweaver + Config',
    level: 75,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId, ...stormweaverNodes],
    ascendancyId: 'Stormweaver',
    ascendClassId: stormweaverAscId,
    groups: [makeSkillGroup('Arc', [arcLv20Q20])],
    config: {
      conditionEnemyShocked: true,
    },
  });

  // Rung 6: Level 85 Stormweaver — 80 Passives + Wand & Focus + Defences
  const rung6 = createSorceressLadderBuild({
    name: 'Rung 6: Items & Defences',
    level: 85,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId, ...connected76, ...stormweaverNodes],
    ascendancyId: 'Stormweaver',
    ascendClassId: stormweaverAscId,
    groups: [makeSkillGroup('Arc', [arcLv20Q20, consideredCasting])],
    config: {
      conditionEnemyShocked: true,
      usePowerCharges: true,
    },
  });
  rung6.items = {
    '1': { id: 1, raw: wandRaw },
    '2': { id: 2, raw: focusRaw },
    '3': { id: 3, raw: bodyArmourRaw },
    '4': { id: 4, raw: ringRaw },
  };
  rung6.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Weapon 2': 2,
    'Body Armour': 3,
    'Ring 1': 4,
  };

  // Rung 7: Level 90 Stormweaver — Spark / Orb of Storms / Archmage
  const rung7 = createSorceressLadderBuild({
    name: 'Rung 7: Spark / Orb / Archmage',
    level: 90,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId, ...connected76, ...stormweaverNodes],
    ascendancyId: 'Stormweaver',
    ascendClassId: stormweaverAscId,
    groups: [
      makeSkillGroup('Spark', [
        makeGem(skills, 'Spark', 'Spark', 'SparkPlayer', 20, 20),
        consideredCasting,
        lightningMastery,
      ]),
      makeSkillGroup(
        'Orb of Storms',
        [
          makeGem(
            skills,
            'Orb of Storms',
            'OrbOfStorms',
            'OrbOfStormsPlayer',
            20,
            20,
          ),
        ],
        false,
      ),
      makeSkillGroup(
        'Archmage',
        [makeGem(skills, 'Archmage', 'Archmage', 'ArchmagePlayer', 20, 0)],
        false,
      ),
    ],
    mainSocketGroup: 1,
    config: {
      conditionEnemyShocked: true,
    },
  });
  rung7.items = {
    '1': { id: 1, raw: wandRaw },
    '2': { id: 2, raw: focusRaw },
    '3': { id: 3, raw: rung7BodyArmourRaw },
    '4': { id: 4, raw: ringRaw },
    '5': { id: 5, raw: spiritAmuletRaw },
  };
  rung7.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Weapon 2': 2,
    'Body Armour': 3,
    'Ring 1': 4,
    Amulet: 5,
  };

  const getClassMeta = (className: string, ascName: string) => {
    const entry = Object.entries(tree.classes).find(([, cls]) => cls.name === className);
    if (!entry) throw new Error(`Missing class "${className}" in tree`);
    const cls = entry[1];
    const asc = cls.ascendancies.find((a) => a.name === ascName || a.id === ascName);
    return {
      classId: Number(entry[0]),
      startNodeId: cls.startNodeId,
      ascStartNodeId: asc?.startNodeId,
      ascId: asc?.ascendClassId ?? 1,
      connected30: collectConnectedTreeNodes(tree, cls.startNodeId, 30),
    };
  };

  // Rung 8: Level 85 Ranger (Deadeye) — Dualstring Bow + Lightning Arrow + Evasion
  const ranger = getClassMeta('Ranger', 'Deadeye');
  const deadeyeNodes = ranger.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [ranger.ascStartNodeId], [12033], 'Deadeye')
    : [12033];
  const rung8 = createClassLadderBuild({
    name: 'Rung 8: Ranger Deadeye Bow',
    level: 85,
    className: 'Ranger',
    classId: ranger.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [ranger.startNodeId, ...ranger.connected30, ...deadeyeNodes],
    ascendancyId: 'Deadeye',
    ascendClassId: ranger.ascId,
    groups: [
      makeSkillGroup('Lightning Arrow', [
        makeGem(skills, 'Lightning Arrow', 'LightningArrow', 'LightningArrowPlayer', 20, 20),
        makeGem(skills, 'Rapid Attacks I', 'RapidAttacksSupport', 'SupportRapidAttacksPlayer', 1, 0),
      ]),
    ],
  });
  rung8.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Stormstring Bow',
        'Dualstring Bow',
        'Quality: 20',
        'Implicits: 0',
        '100% increased Physical Damage',
        'Adds 15 to 30 Physical Damage',
        '20% increased Attack Speed',
        '+200 to Accuracy Rating',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Volt Quiver',
        'Broadhead Quiver',
        'Implicits: 0',
        'Adds 10 to 40 Lightning Damage to Attacks',
        '30% increased Projectile Damage',
      ].join('\n'),
    },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Wind Hide',
        'Smuggler Coat',
        'Quality: 20',
        'Implicits: 0',
        '+90 to maximum Life',
        '+35% to Fire Resistance',
        '+35% to Cold Resistance',
        '+35% to Lightning Resistance',
      ].join('\n'),
    },
  };
  rung8.itemSets[0]!.slots = { 'Weapon 1': 1, 'Weapon 2': 2, 'Body Armour': 3 };

  // Rung 9: Level 85 Warrior (Titan) — Greatmace Sunder + Bleed + Armour
  const warrior = getClassMeta('Warrior', 'Titan');
  const titanNodes = warrior.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [warrior.ascStartNodeId], [12000, 24807], 'Titan')
    : [12000, 24807];
  const rung9 = createClassLadderBuild({
    name: 'Rung 9: Warrior Titan Sunder',
    level: 85,
    className: 'Warrior',
    classId: warrior.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [warrior.startNodeId, ...warrior.connected30, ...titanNodes],
    ascendancyId: 'Titan',
    ascendClassId: warrior.ascId,
    groups: [
      makeSkillGroup('Sunder', [
        makeGem(skills, 'Sunder', 'Sunder', 'SunderPlayer', 20, 20),
        makeGem(skills, 'Heavy Swing', 'MeleePhysicalDamageSupport', 'SupportMeleePhysicalDamagePlayer', 1, 0),
        makeGem(skills, 'Bleed I', 'BleedSupport', 'SupportBleedPlayer', 1, 0),
      ]),
    ],
  });
  rung9.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Earthsplitter',
        'Greatmace',
        'Quality: 20',
        'Implicits: 0',
        '120% increased Physical Damage',
        'Adds 25 to 50 Physical Damage',
        '+400 to Accuracy Rating',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Titan Carapace',
        'Full Plate',
        'Quality: 20',
        'Implicits: 0',
        '+100 to maximum Life',
        '30% increased Magnitude of Bleeding you inflict',
        '+40% to Fire Resistance',
        '+40% to Cold Resistance',
      ].join('\n'),
    },
  };
  rung9.itemSets[0]!.slots = { 'Weapon 1': 1, 'Body Armour': 2 };

  // Rung 10: Level 85 Monk (Invoker) — Quarterstaff Ice Strike Crit Hybrid
  const monk = getClassMeta('Monk', 'Invoker');
  const invokerNodes = monk.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [monk.ascStartNodeId], [7621, 23587], 'Invoker')
    : [7621, 23587];
  const rung10 = createClassLadderBuild({
    name: 'Rung 10: Monk Invoker Ice Strike',
    level: 85,
    className: 'Monk',
    classId: monk.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [monk.startNodeId, ...monk.connected30, ...invokerNodes],
    ascendancyId: 'Invoker',
    ascendClassId: monk.ascId,
    groups: [
      makeSkillGroup('Ice Strike', [
        makeGem(skills, 'Ice Strike', 'IceStrike', 'IceStrikePlayer', 20, 20),
        makeGem(skills, 'Rapid Attacks I', 'RapidAttacksSupport', 'SupportRapidAttacksPlayer', 1, 0),
      ]),
    ],
  });
  rung10.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Glacial Reach',
        'Warding Quarterstaff',
        'Quality: 20',
        'Implicits: 0',
        '100% increased Physical Damage',
        '+3% to Critical Hit Chance',
        '+500 to Accuracy Rating',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Invoker Garb',
        'Hermit Garb',
        'Quality: 20',
        'Implicits: 0',
        '+80 to maximum Life',
        '+35% to Lightning Resistance',
        '+35% to Cold Resistance',
      ].join('\n'),
    },
  };
  rung10.itemSets[0]!.slots = { 'Weapon 1': 1, 'Body Armour': 2 };

  // Rung 11: Level 85 Sorceress (Stormweaver) — CI + Mind Over Matter + Eldritch Battery
  const rung11MainNodes = connectNodesViaBfs(
    tree,
    [startNodeId],
    [56349, 45918, 57513],
    null,
  );
  const rung11 = createSorceressLadderBuild({
    name: 'Rung 11: CI + MoM + EB Keystones',
    level: 85,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [...rung11MainNodes, ...stormweaverNodes],
    ascendancyId: 'Stormweaver',
    ascendClassId: stormweaverAscId,
    groups: [makeSkillGroup('Arc', [arcLv20Q20, consideredCasting])],
  });
  rung11.items = {
    '1': { id: 1, raw: wandRaw },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Astral Regalia',
        'Silk Robe',
        'Quality: 20',
        'Implicits: 0',
        '150% increased Energy Shield',
        '+150 to maximum Energy Shield',
        '+40% to Fire Resistance',
        '+40% to Cold Resistance',
        '+40% to Lightning Resistance',
      ].join('\n'),
    },
    '3': { id: 3, raw: spiritAmuletRaw },
  };
  rung11.itemSets[0]!.slots = { 'Weapon 1': 1, 'Body Armour': 2, Amulet: 3 };

  // Rung 12: Level 85 Witch (Infernalist) — Fireball Ignite + Skeletal Arsonist Spirit
  const witch = getClassMeta('Witch', 'Infernalist');
  const infernalistNodes = witch.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [witch.ascStartNodeId], [18348], 'Infernalist')
    : [18348];
  const rung12 = createClassLadderBuild({
    name: 'Rung 12: Witch Infernalist Ignite + Spirit',
    level: 85,
    className: 'Witch',
    classId: witch.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [witch.startNodeId, ...witch.connected30, ...infernalistNodes],
    ascendancyId: 'Infernalist',
    ascendClassId: witch.ascId,
    groups: [
      makeSkillGroup('Fireball', [
        makeGem(skills, 'Fireball', 'Fireball', 'FireballPlayer', 20, 20),
        consideredCasting,
      ]),
      makeSkillGroup(
        'Arsonists',
        [makeGem(skills, 'Skeletal Arsonist', 'SkeletalArsonist', 'SummonSkeletalArsonistsPlayer', 20, 0)],
        false,
      ),
    ],
    mainSocketGroup: 1,
  });
  rung12.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Infernal Baton',
        'Attuned Wand',
        'Implicits: 0',
        '60% increased Fire Damage',
        '25% chance to Ignite',
        '40% increased Ignite Magnitude',
        '+100 to maximum Mana',
      ].join('\n'),
    },
    '2': { id: 2, raw: spiritAmuletRaw },
    '3': { id: 3, raw: bodyArmourRaw },
  };
  rung12.itemSets[0]!.slots = { 'Weapon 1': 1, Amulet: 2, 'Body Armour': 3 };

  return {
    'rung-01-naked-arc-lv1': rung1,
    'rung-02-arc-lv20-q20': rung2,
    'rung-03-arc-supports': rung3,
    'rung-04-passives': rung4,
    'rung-05-stormweaver-config': rung5,
    'rung-06-items-defences': rung6,
    'rung-07-spark-orb-archmage': rung7,
    'rung-08-ranger-deadeye-bow': rung8,
    'rung-09-warrior-titan-mace-bleed': rung9,
    'rung-10-monk-invoker-staff-crit': rung10,
    'rung-11-ci-mom-eb-defences': rung11,
    'rung-12-witch-infernalist-ignite-spirit': rung12,
  };
}

function buildCommunityBuilds(
  gameData: GameData,
  upstreamCommit: string,
): Record<string, Build> {
  const { tree, skills, items } = gameData;
  const version = tree.treeVersion;
  if (!skills || !items) {
    throw new Error('skills.json and items.json are required');
  }

  const getClassMeta = (className: string, ascName: string) => {
    const entry = Object.entries(tree.classes).find(([, cls]) => cls.name === className);
    if (!entry) throw new Error(`Missing class "${className}" in tree`);
    const cls = entry[1];
    const asc = cls.ascendancies.find((a) => a.name === ascName || a.id === ascName);
    return {
      classId: Number(entry[0]),
      startNodeId: cls.startNodeId,
      ascStartNodeId: asc?.startNodeId,
      ascId: asc?.ascendClassId ?? 1,
      connected30: collectConnectedTreeNodes(tree, cls.startNodeId, 30),
    };
  };

  // Community 01: Mercenary Witchhunter Crossbow Reload + Deflection + Move Speed
  const merc = getClassMeta('Mercenary', 'Witchhunter');
  const community1 = createClassLadderBuild({
    name: 'Community 01: Mercenary Crossbow Reload & Deflection',
    level: 85,
    className: 'Mercenary',
    classId: merc.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [merc.startNodeId, ...merc.connected30],
    ascendancyId: 'Witchhunter',
    ascendClassId: merc.ascId,
    groups: [
      makeSkillGroup('Explosive Shot', [
        makeGem(skills, 'Explosive Shot', 'ExplosiveShot', 'ExplosiveShotAmmoPlayer', 20, 20),
        makeGem(skills, 'Rapid Attacks I', 'RapidAttacksSupport', 'SupportRapidAttacksPlayer', 1, 0),
      ]),
    ],
  });
  community1.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Tempest Arbalest',
        'Sturdy Crossbow',
        'Quality: 20',
        'Implicits: 0',
        '110% increased Physical Damage',
        'Adds 20 to 40 Physical Damage',
        '18% increased Attack Speed',
        '20% increased Reload Speed',
        '+250 to Accuracy Rating',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Bastion Brigandine',
        'Full Plate',
        'Quality: 20',
        'Implicits: 0',
        '+100 to maximum Life',
        '+400 to Evasion Rating',
        'Gain Deflection Rating equal to 15% of Evasion Rating',
        '+35% to Fire Resistance',
        '+35% to Cold Resistance',
      ].join('\n'),
    },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Windrunner Greaves',
        'Rough Greaves',
        'Implicits: 0',
        '25% increased Movement Speed',
        '+60 to maximum Life',
      ].join('\n'),
    },
  };
  community1.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Body Armour': 2,
    Boots: 3,
  };

  // Community 02: Warrior Titan Dual Wield 1H Maces + Rage + Leech + Regen
  const warrior = getClassMeta('Warrior', 'Titan');
  const community2Nodes = connectNodesViaBfs(tree, [warrior.startNodeId, ...warrior.connected30], [589], null);
  const community2 = createClassLadderBuild({
    name: 'Community 02: Warrior Dual Wield Maces & Rage',
    level: 85,
    className: 'Warrior',
    classId: warrior.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: community2Nodes,
    ascendancyId: 'Titan',
    ascendClassId: warrior.ascId,
    groups: [
      makeSkillGroup('Leap Slam', [
        makeGem(skills, 'Leap Slam', 'LeapSlam', 'LeapSlamPlayer', 20, 20),
        makeGem(skills, 'Heavy Swing', 'MeleePhysicalDamageSupport', 'SupportMeleePhysicalDamagePlayer', 1, 0),
        makeGem(skills, 'Rapid Attacks I', 'RapidAttacksSupport', 'SupportRapidAttacksPlayer', 1, 0),
      ]),
    ],
    config: {
      multiplierRage: 30,
    },
  });
  const mace1Raw = [
    'Rarity: RARE',
    'Crusher One',
    'Slim Mace',
    'Quality: 20',
    'Implicits: 0',
    '100% increased Physical Damage',
    'Adds 18 to 36 Physical Damage',
    '15% increased Attack Speed',
    '+300 to Accuracy Rating',
  ].join('\n');
  const mace2Raw = [
    'Rarity: RARE',
    'Crusher Two',
    'Slim Mace',
    'Quality: 20',
    'Implicits: 0',
    '90% increased Physical Damage',
    'Adds 15 to 30 Physical Damage',
    '12% increased Attack Speed',
    '+250 to Accuracy Rating',
  ].join('\n');
  community2.items = {
    '1': { id: 1, raw: mace1Raw },
    '2': { id: 2, raw: mace2Raw },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Juggernaut Plate',
        'Full Plate',
        'Quality: 20',
        'Implicits: 0',
        '+120 to maximum Life',
        'Regenerate 45 Life per second',
        'Leeches 5% of Physical Damage as Life',
        '+40% to Lightning Resistance',
      ].join('\n'),
    },
  };
  community2.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Weapon 2': 2,
    'Body Armour': 3,
  };

  // Community 03: Stormweaver Curse + Herald + Multi-Skill Full DPS + Unique Amulet
  const sorc = getClassMeta('Sorceress', 'Stormweaver');
  const everlastingGaze = items.uniques?.find((u) => u.name === 'The Everlasting Gaze');
  const community3 = createClassLadderBuild({
    name: 'Community 03: Stormweaver Curse + Herald + Full DPS + Unique',
    level: 85,
    className: 'Sorceress',
    classId: sorc.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [sorc.startNodeId, ...sorc.connected30],
    ascendancyId: 'Stormweaver',
    ascendClassId: sorc.ascId,
    groups: [
      makeSkillGroup(
        'Arc',
        [
          makeGem(skills, 'Arc', 'Arc', 'ArcPlayer', 20, 20),
          makeGem(skills, 'Considered Casting', 'ConsideredCastingSupport', 'SupportConsideredCastingPlayer', 1, 0),
        ],
        true,
        { includeInFullDPS: true, groupCount: 1 },
      ),
      makeSkillGroup(
        'Spark',
        [
          makeGem(skills, 'Spark', 'Spark', 'SparkPlayer', 20, 20),
          makeGem(skills, 'Lightning Mastery', 'LightningMasterySupport', 'SupportLightningMasteryPlayer', 1, 0),
        ],
        true,
        { includeInFullDPS: true, groupCount: 2 },
      ),
      makeSkillGroup(
        'Elemental Weakness',
        [makeGem(skills, 'Elemental Weakness', 'ElementalWeakness', 'ElementalWeaknessPlayer', 20, 0)],
        false,
      ),
      makeSkillGroup(
        'Herald of Thunder',
        [makeGem(skills, 'Herald of Thunder', 'HeraldOfThunder', 'HeraldOfThunderPlayer', 20, 0)],
        false,
      ),
    ],
    mainSocketGroup: 1,
    config: {
      buffArcaneSurge: true,
      conditionEnemyShocked: true,
    },
  });
  community3.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Tempest Wand',
        'Attuned Wand',
        'Implicits: 0',
        '70% increased Spell Damage',
        '40% increased Lightning Damage',
        '+2 to Level of all Lightning Spell Skills',
        '+100 to maximum Mana',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: everlastingGaze
        ? `${everlastingGaze.raw}\nSelected Variant: ${everlastingGaze.variants?.length ?? 2}`
        : [
            'Rarity: RARE',
            'Spirit Charm',
            'Azure Amulet',
            'Implicits: 0',
            '+45 to Spirit',
            '+60 to maximum Mana',
            '40% increased Mana Regeneration Rate',
          ].join('\n'),
    },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Astral Mantle',
        'Silk Robe',
        'Quality: 20',
        'Implicits: 0',
        '+120 to maximum Energy Shield',
        '+50 to Spirit',
        '+35% to Fire Resistance',
        '+35% to Cold Resistance',
      ].join('\n'),
    },
  };
  community3.itemSets[0]!.slots = {
    'Weapon 1': 1,
    Amulet: 2,
    'Body Armour': 3,
  };

  // Community 04: Witch Infernalist Full Minion Army (Skeletal Arsonist)
  const witch = getClassMeta('Witch', 'Infernalist');
  const community4 = createClassLadderBuild({
    name: 'Community 04: Infernalist Skeletal Arsonist Minion Army',
    level: 85,
    className: 'Witch',
    classId: witch.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [witch.startNodeId, ...witch.connected30],
    ascendancyId: 'Infernalist',
    ascendClassId: witch.ascId,
    groups: [
      makeSkillGroup(
        'Skeletal Arsonists',
        [
          makeGem(skills, 'Skeletal Arsonist', 'SkeletalArsonist', 'SummonSkeletalArsonistsPlayer', 20, 20),
          makeGem(skills, 'Rapid Attacks I', 'RapidAttacksSupport', 'SupportRapidAttacksPlayer', 1, 0),
        ],
        true,
        { includeInFullDPS: true, groupCount: 4 },
      ),
    ],
    mainSocketGroup: 1,
  });
  community4.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Commander Sceptre',
        'Rattling Sceptre',
        'Implicits: 0',
        '+80 to Spirit',
        'Minions deal 60% increased Damage',
        'Minions have 30% increased maximum Life',
        'Minions have 15% increased Attack Speed',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Necromancer Garb',
        'Silk Robe',
        'Quality: 20',
        'Implicits: 0',
        '+100 to maximum Energy Shield',
        '+80 to maximum Life',
        '+50 to Spirit',
        '+35% to Lightning Resistance',
      ].join('\n'),
    },
  };
  community4.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Body Armour': 2,
  };

  // Community 05: Witch Blood Mage Crit Spell (Crimson Power + Sunder the Flesh + Runes)
  const bloodMage = getClassMeta('Witch', 'Blood Mage');
  const bloodMageNodes = bloodMage.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [bloodMage.ascStartNodeId], [8415, 26383, 56162, 31223], 'Blood Mage')
    : [8415, 26383, 56162, 31223];
  const community5 = createClassLadderBuild({
    name: 'Community 05: Witch Blood Mage Crit Spell & Crimson Power',
    level: 85,
    className: 'Witch',
    classId: bloodMage.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [bloodMage.startNodeId, ...bloodMage.connected30, ...bloodMageNodes],
    ascendancyId: 'Blood Mage',
    ascendClassId: bloodMage.ascId,
    groups: [
      makeSkillGroup('Comet', [
        makeGem(skills, 'Comet', 'Comet', 'CometPlayer', 20, 20),
        makeGem(skills, 'Considered Casting', 'SupportConsideredCastingPlayer', 'SupportConsideredCastingPlayer', 1, 0),
        makeGem(skills, 'Cold Mastery', 'ColdMasterySupport', 'SupportColdMasteryPlayer', 1, 0),
      ]),
    ],
    mainSocketGroup: 1,
  });
  community5.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Rime Rod',
        'Attuned Wand',
        'Sockets: S S',
        'Rune: Glacial Rune',
        'Rune: Glacial Rune',
        'Implicits: 0',
        '60% increased Spell Damage',
        '40% increased Cold Damage',
        '+2 to Level of all Cold Spell Skills',
        '20% increased Cast Speed',
        '+30 to Intelligence',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Blood Prism',
        'Crystal Focus',
        'Energy Shield: 150',
        'Implicits: 0',
        '40% increased Spell Damage',
        '35% increased Critical Hit Chance for Spells',
        '25% increased Critical Damage Bonus',
        '+50 to maximum Life',
      ].join('\n'),
    },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Crimson Shroud',
        'Silk Robe',
        'Quality: 20',
        'Sockets: S S',
        'Rune: Greater Iron Rune',
        'Rune: Greater Iron Rune',
        'Implicits: 0',
        '120% increased Energy Shield',
        '+100 to maximum Energy Shield',
        '+40% to Fire Resistance',
        '+40% to Cold Resistance',
      ].join('\n'),
    },
    '4': {
      id: 4,
      raw: [
        'Rarity: RARE',
        'Frostheart Loop',
        'Sapphire Ring',
        'Implicits: 1',
        '+25% to Cold Resistance',
        '+70 to maximum Life',
        '+35% to Lightning Resistance',
        '+30% to Fire Resistance',
      ].join('\n'),
    },
  };
  community5.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Weapon 2': 2,
    'Body Armour': 3,
    'Ring 1': 4,
  };

  // Community 06: Warrior Warbringer Shield Block + Weapon Runes + Active Charm
  const warbringer = getClassMeta('Warrior', 'Warbringer');
  const warbringerNodes = warbringer.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [warbringer.ascStartNodeId], [23005, 52068], 'Warbringer')
    : [23005, 52068];
  const community6 = createClassLadderBuild({
    name: 'Community 06: Warrior Warbringer Shield Block & Armour',
    level: 85,
    className: 'Warrior',
    classId: warbringer.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [warbringer.startNodeId, ...warbringer.connected30, ...warbringerNodes],
    ascendancyId: 'Warbringer',
    ascendClassId: warbringer.ascId,
    groups: [
      makeSkillGroup('Rolling Slam', [
        makeGem(skills, 'Rolling Slam', 'RollingSlam', 'RollingSlamPlayer', 20, 20),
        makeGem(skills, 'Heavy Swing', 'MeleePhysicalDamageSupport', 'SupportMeleePhysicalDamagePlayer', 1, 0),
        makeGem(skills, 'Brutality I', 'BrutalitySupport', 'SupportBrutalityPlayer', 1, 0),
      ]),
    ],
    mainSocketGroup: 1,
    config: {
      charm1Active: true,
    },
  });
  community6.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Bastion Breaker',
        'Slim Mace',
        'Quality: 20',
        'Sockets: S S',
        'Rune: Greater Iron Rune',
        'Rune: Greater Iron Rune',
        'Implicits: 0',
        '110% increased Physical Damage',
        'Adds 20 to 40 Physical Damage',
        '15% increased Attack Speed',
        '+350 to Accuracy Rating',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Bulwark Spire',
        'Barricade Tower Shield',
        'Quality: 20',
        'Implicits: 0',
        '35% increased Block chance',
        '80% increased Armour',
        '+80 to maximum Life',
        '+35% to Fire Resistance',
        '+35% to Cold Resistance',
      ].join('\n'),
    },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Warlord Plate',
        'Full Plate',
        'Quality: 20',
        'Implicits: 0',
        '90% increased Armour',
        '+110 to maximum Life',
        '+35% to Lightning Resistance',
      ].join('\n'),
    },
    '4': {
      id: 4,
      raw: [
        'Rarity: RARE',
        'Ironbound Strap',
        'Rawhide Belt',
        'Implicits: 2',
        '25% increased Life Recovery from Flasks',
        'Has 2 Charm Slots',
        '+70 to maximum Life',
        '+30% to Fire Resistance',
      ].join('\n'),
    },
    '5': {
      id: 5,
      raw: [
        'Rarity: NORMAL',
        'Thawing Charm',
        'Implicits: 1',
        'Used when you become Frozen',
      ].join('\n'),
    },
  };
  community6.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Weapon 2': 2,
    'Body Armour': 3,
    Belt: 4,
    'Charm 1': 5,
  };
  community6.itemSets[0]!.unknown = {
    children: [{ tag: 'Slot', attrs: { name: 'Charm 1', itemId: '5', active: 'true' } }],
  };

  // Community 07: Huntress Amazon Lightning Spear Crit + Stalking Panther + Tree Jewel
  const amazon = getClassMeta('Huntress', 'Amazon');
  const amazonMainNodes = connectNodesViaBfs(
    tree,
    [amazon.startNodeId, ...amazon.connected30],
    [60735],
    null,
  );
  const amazonNodes = amazon.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [amazon.ascStartNodeId], [9294, 63254], 'Amazon')
    : [9294, 63254];
  const community7 = createClassLadderBuild({
    name: 'Community 07: Huntress Amazon Spear Crit & Stalking Panther',
    level: 85,
    className: 'Huntress',
    classId: amazon.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [...amazonMainNodes, ...amazonNodes],
    ascendancyId: 'Amazon',
    ascendClassId: amazon.ascId,
    groups: [
      makeSkillGroup('Lightning Spear', [
        makeGem(skills, 'Lightning Spear', 'LightningSpear', 'LightningSpearPlayer', 20, 20),
        makeGem(skills, 'Rapid Attacks I', 'RapidAttacksSupport', 'SupportRapidAttacksPlayer', 1, 0),
        makeGem(skills, 'Elemental Focus', 'ElementalFocusSupport', 'SupportElementalFocusPlayer', 1, 0),
      ]),
    ],
    mainSocketGroup: 1,
  });
  community7.specs[0]!.sockets = { '60735': 6 };
  community7.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Stormlance',
        'War Spear',
        'Quality: 20',
        'Implicits: 0',
        '110% increased Physical Damage',
        'Adds 15 to 45 Lightning Damage',
        '18% increased Attack Speed',
        '+450 to Accuracy Rating',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Panther Crest',
        'Swathed Cap',
        'Quality: 20',
        'Implicits: 0',
        '80% increased Evasion Rating',
        '+70 to maximum Life',
        '+35% to Fire Resistance',
      ].join('\n'),
    },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Panther Grips',
        'Sectioned Bracers',
        'Quality: 20',
        'Implicits: 0',
        '60% increased Evasion Rating',
        '12% increased Attack Speed',
        '+250 to Accuracy Rating',
      ].join('\n'),
    },
    '4': {
      id: 4,
      raw: [
        'Rarity: RARE',
        'Panther Treads',
        'Steeltoe Boots',
        'Quality: 20',
        'Implicits: 0',
        '70% increased Evasion Rating',
        '25% increased Movement Speed',
        '+65 to maximum Life',
      ].join('\n'),
    },
    '5': {
      id: 5,
      raw: [
        'Rarity: RARE',
        'Stalker Mantle',
        'Smuggler Coat',
        'Quality: 20',
        'Implicits: 0',
        '80% increased Evasion Rating',
        '+90 to maximum Life',
        '+35% to Cold Resistance',
        '+35% to Lightning Resistance',
      ].join('\n'),
    },
    '6': {
      id: 6,
      raw: [
        'Rarity: RARE',
        'Eagle Eye',
        'Emerald',
        'Radius: Medium',
        'Implicits: 0',
        '15% increased Attack Damage',
        '12% increased Critical Hit Chance',
        '10% increased Evasion Rating',
      ].join('\n'),
    },
  };
  community7.itemSets[0]!.slots = {
    'Weapon 1': 1,
    Helmet: 2,
    Gloves: 3,
    Boots: 4,
    'Body Armour': 5,
  };

  // Community 08: Ranger Pathfinder Poison Bow + Sustainable Practices + Active Flask
  const pathfinder = getClassMeta('Ranger', 'Pathfinder');
  const pathfinderNodes = pathfinder.ascStartNodeId !== undefined
    ? connectNodesViaBfs(tree, [pathfinder.ascStartNodeId], [40, 29074], 'Pathfinder')
    : [40, 29074];
  const community8 = createClassLadderBuild({
    name: 'Community 08: Ranger Pathfinder Poison Bow & Sustainable Practices',
    level: 85,
    className: 'Ranger',
    classId: pathfinder.classId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [pathfinder.startNodeId, ...pathfinder.connected30, ...pathfinderNodes],
    ascendancyId: 'Pathfinder',
    ascendClassId: pathfinder.ascId,
    groups: [
      makeSkillGroup('Poisonburst Arrow', [
        makeGem(skills, 'Poisonburst Arrow', 'PoisonBurstArrow', 'PoisonBurstArrowPlayer', 20, 20),
        makeGem(skills, 'Deadly Poison I', 'DeadlyPoisonSupport', 'SupportDeadlyPoisonPlayer', 1, 0),
        makeGem(skills, 'Rapid Attacks I', 'RapidAttacksSupport', 'SupportRapidAttacksPlayer', 1, 0),
      ]),
    ],
    mainSocketGroup: 1,
    config: {
      flask1Active: true,
    },
  });
  community8.items = {
    '1': {
      id: 1,
      raw: [
        'Rarity: RARE',
        'Venomspine Bow',
        'Composite Bow',
        'Quality: 20',
        'Implicits: 0',
        '110% increased Physical Damage',
        'Adds 20 to 40 Physical Damage',
        'Adds 15 to 35 Chaos Damage',
        '16% increased Attack Speed',
        '+300 to Accuracy Rating',
      ].join('\n'),
    },
    '2': {
      id: 2,
      raw: [
        'Rarity: RARE',
        'Blight Fletching',
        'Broadhead Quiver',
        'Implicits: 0',
        'Adds 12 to 24 Physical Damage to Attacks',
        '25% increased Projectile Damage',
        '10% increased Attack Speed',
        '+25% to Chaos Resistance',
      ].join('\n'),
    },
    '3': {
      id: 3,
      raw: [
        'Rarity: RARE',
        'Toxic Hide',
        'Smuggler Coat',
        'Quality: 20',
        'Implicits: 0',
        '100% increased Evasion Rating',
        '+95 to maximum Life',
        '+35% to Fire Resistance',
        '+35% to Cold Resistance',
        '+35% to Lightning Resistance',
      ].join('\n'),
    },
    '4': {
      id: 4,
      raw: [
        'Rarity: RARE',
        'Elixir Strap',
        'Rawhide Belt',
        'Implicits: 2',
        '25% increased Life Recovery from Flasks',
        'Has 2 Charm Slots',
        '+70 to maximum Life',
        '+30% to Lightning Resistance',
      ].join('\n'),
    },
    '5': {
      id: 5,
      raw: [
        'Rarity: NORMAL',
        'Giant Life Flask',
        'Quality: 20',
        'Implicits: 0',
      ].join('\n'),
    },
  };
  community8.itemSets[0]!.slots = {
    'Weapon 1': 1,
    'Weapon 2': 2,
    'Body Armour': 3,
    Belt: 4,
    'Flask 1': 5,
  };
  community8.itemSets[0]!.unknown = {
    children: [{ tag: 'Slot', attrs: { name: 'Flask 1', itemId: '5', active: 'true' } }],
  };

  return {
    'community-01-mercenary-crossbow-reload': community1,
    'community-02-warrior-dual-wield-rage': community2,
    'community-03-stormweaver-curse-herald-fulldps': community3,
    'community-04-infernalist-minion-army': community4,
    'community-05-witch-blood-mage-crit-spell': community5,
    'community-06-warrior-warbringer-shield-block': community6,
    'community-07-huntress-amazon-spear-crit': community7,
    'community-08-ranger-pathfinder-poison-bow': community8,
  };
}

function main(): void {
  const manifest = JSON.parse(
    readFileSync(MANIFEST_PATH, 'utf-8'),
  ) as LadderManifest;
  const gameData = loadGameData(manifest.treeVersion);
  const buildsById = buildLadderBuilds(gameData, manifest.pob2Commit);
  const communityById = buildCommunityBuilds(gameData, manifest.pob2Commit);

  mkdirSync(RUNGS_DIR, { recursive: true });
  mkdirSync(COMMUNITY_DIR, { recursive: true });

  for (const entry of manifest.rungs) {
    const build = buildsById[entry.id];
    if (!build) {
      throw new Error(`No generator defined for ladder rung "${entry.id}"`);
    }

    const snap = compute(build, gameData);
    if (!Number.isFinite(snap.totalDps) || snap.totalDps <= 0) {
      throw new Error(
        `Rung "${entry.id}" produced non-positive totalDps: ${snap.totalDps}`,
      );
    }

    const xmlBody = serializePob2Xml(build);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${xmlBody}`;
    const code = encodeXmlToPob2Code(xml);
    const relativeXmlPath = `rungs/${entry.id}.xml`;
    writeFileSync(resolve(RUNGS_DIR, `${entry.id}.xml`), `${xml}\n`, 'utf-8');

    entry.status = 'ready-for-oracle';
    entry.xmlPath = relativeXmlPath;
    entry.code = code;

    console.log(
      `Generated ${entry.id}: DPS=${snap.totalDps.toFixed(2)}, Life=${snap.life}, Mana=${snap.mana}, ES=${snap.energyShield}, Spirit=${snap.spirit}`,
    );
  }

  const communityIds = Object.keys(communityById);
  manifest.communityBuilds = communityIds.map((id) => {
    const build = communityById[id]!;
    const snap = compute(build, gameData);
    const effDps = Math.max(
      snap.totalDps,
      snap.fullDps,
      snap.minionSummary?.totalDps ?? 0,
    );
    if (!Number.isFinite(effDps) || effDps <= 0) {
      throw new Error(`Community build "${id}" produced non-positive DPS: ${effDps}`);
    }

    const xmlBody = serializePob2Xml(build);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${xmlBody}`;
    const code = encodeXmlToPob2Code(xml);
    const relativeXmlPath = `community/${id}.xml`;
    writeFileSync(resolve(COMMUNITY_DIR, `${id}.xml`), `${xml}\n`, 'utf-8');

    console.log(
      `Generated ${id}: DPS=${snap.totalDps.toFixed(2)}, FullDPS=${snap.fullDps.toFixed(2)}, MinionDPS=${(snap.minionSummary?.totalDps ?? 0).toFixed(2)}, Life=${snap.life}`,
    );

    return {
      id,
      kind: 'community',
      name: build.name,
      status: 'ready-for-oracle',
      allowedToFailEarly: false,
      xmlPath: relativeXmlPath,
      code,
      expectedTolerance: 0.001,
      notes: id.startsWith('community-01') || id.startsWith('community-02') || id.startsWith('community-03') || id.startsWith('community-04')
        ? 'Generated via scripts/generate-oracle-corpus.ts for v0.3 Phase 3 archetype coverage.'
        : 'Generated via scripts/generate-oracle-corpus.ts for v0.4 Phase 4 archetype & parity coverage.',
    };
  });

  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
  console.log(
    `Updated ${MANIFEST_PATH} with ${manifest.rungs.length} rungs + ${manifest.communityBuilds.length} community builds.`,
  );
}

main();
