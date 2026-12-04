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
): SkillGroup {
  return {
    label,
    enabled: true,
    mainActiveSkill: 1,
    gems,
    unknown: {
      attrs: isMain
        ? { mainActiveSkillCalcs: '1', includeInFullDPS: 'true' }
        : { mainActiveSkillCalcs: '1' },
    },
  };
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
  const build = createEmptyBuild({
    name: options.name,
    classId: options.sorceressClassId,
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
      className: 'Sorceress',
      ascendClassName: options.ascendancyId || 'None',
      viewMode: 'TREE',
      '__configAttr:activeConfigSet': '1',
      '__activeConfigSetAttr:id': '1',
      '__activeConfigSetAttr:title': 'Default',
    },
  };

  return build;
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
  const stormweaverNodes = [40721, 25618, 65413, 8867];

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
      ArcLightningInfused: true,
      enemyIsShocked: true,
      arcaneSurge: true,
    },
  });

  // Rung 6: Level 85 Stormweaver — 80 Passives + Wand & Focus + Defences
  const rung6 = createSorceressLadderBuild({
    name: 'Rung 6: Items & Defences',
    level: 85,
    sorceressClassId,
    treeVersion: version,
    upstream: upstreamCommit,
    nodes: [startNodeId, ...connected76, ...stormweaverNodes, 39640],
    ascendancyId: 'Stormweaver',
    ascendClassId: stormweaverAscId,
    groups: [makeSkillGroup('Arc', [arcLv20Q20, consideredCasting])],
    config: {
      ArcLightningInfused: true,
      enemyIsShocked: true,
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
    nodes: [startNodeId, ...connected76, ...stormweaverNodes, 39640],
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
      enemyIsShocked: true,
      arcaneSurge: true,
      sparkHitsPerCast: 3,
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

  return {
    'rung-01-naked-arc-lv1': rung1,
    'rung-02-arc-lv20-q20': rung2,
    'rung-03-arc-supports': rung3,
    'rung-04-passives': rung4,
    'rung-05-stormweaver-config': rung5,
    'rung-06-items-defences': rung6,
    'rung-07-spark-orb-archmage': rung7,
  };
}

function main(): void {
  const manifest = JSON.parse(
    readFileSync(MANIFEST_PATH, 'utf-8'),
  ) as LadderManifest;
  const gameData = loadGameData(manifest.treeVersion);
  const buildsById = buildLadderBuilds(gameData, manifest.pob2Commit);

  mkdirSync(RUNGS_DIR, { recursive: true });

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

  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
  console.log(`Updated ${MANIFEST_PATH} with ${manifest.rungs.length} rungs.`);
}

main();
