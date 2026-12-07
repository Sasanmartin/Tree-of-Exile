import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compute } from './calcPerform';
import { resolveAnointedNodes, resolveNotableByName } from './calcSetup';
import { parseItem } from './item';
import type { GameData, ItemsPack, SkillsPack } from './types';
import { createEmptyBuild, type Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';

const REPO_ROOT = resolve(__dirname, '../../../../');
const PACKS_DIR = resolve(REPO_ROOT, 'apps/desktop/public/packs/0_5');

function loadRealGameData(): GameData {
  const tree = JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf-8')) as PassiveTreePack;
  const skills = JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf-8')) as SkillsPack;
  const items = JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf-8')) as ItemsPack;
  return { version: '0_5', tree, skills, items };
}

function makeAnointBuild(
  data: GameData,
  opts: { rawAmulet?: string; extraTreeNodes?: number[] },
): Build {
  const witch =
    Object.values(data.tree.classes).find((c) => c.name === 'Witch') ??
    Object.values(data.tree.classes)[0]!;
  const build = createEmptyBuild({ name: 'Amulet Anoint Test', classId: witch.classId });
  build.level = 85;
  build.specs[0]!.nodes = [witch.startNodeId, ...(opts.extraTreeNodes ?? [])];
  if (opts.rawAmulet) {
    build.items = { '1': { id: 1, raw: opts.rawAmulet } };
    build.itemSets[0]!.slots = { Amulet: 1 };
  }
  return build;
}

describe('Amulet Anoints & Allocates <Notable> (A2)', () => {
  const data = loadRealGameData();

  it('extracts Distilled Emotion anoint recipes onto 800+ notables in 0_5/tree.json', () => {
    const withRecipes = Object.values(data.tree.nodes).filter(
      (n) => n.type === 'Notable' && Array.isArray(n.recipe) && n.recipe.length > 0,
    );
    expect(withRecipes.length).toBeGreaterThan(800);

    const fastActing = resolveNotableByName(data.tree, 'Fast Acting Toxins');
    expect(fastActing?.recipe).toEqual(['Paranoia', 'Greed', 'Isolation']);

    const insightfulness = resolveNotableByName(data.tree, 'insightfulness');
    expect(insightfulness?.id).toBe(116);
    expect(insightfulness?.recipe).toEqual(['Guilt', 'Disgust', 'Fear']);
  });

  it('parses {enchant}Allocates, (enchant), and plain Allocates lines without unsupportedLines noise', () => {
    for (const rawLine of [
      '{enchant}Allocates Insightfulness',
      'Allocates Insightfulness (enchant)',
      'Allocates Insightfulness',
    ]) {
      const raw = [
        'Rarity: RARE',
        'Tempest Charm',
        'Lapis Amulet',
        'Implicits: 1',
        rawLine,
        '+50 to maximum Life',
      ].join('\n');
      const parsed = parseItem(raw, data.items ?? undefined, 'Amulet');
      expect(parsed.allocatedPassives).toEqual(['Insightfulness']);
      expect(parsed.unsupportedLines).toEqual([]);
    }
  });

  it('applies anointed notable stats without double-counting when also allocated on the tree', () => {
    const amuletWithoutAnoint = [
      'Rarity: RARE',
      'Tempest Charm',
      'Lapis Amulet',
      'Implicits: 1',
      '+25 to Intelligence',
      '+55 to maximum Life',
    ].join('\n');

    const amuletWithAnoint = [
      'Rarity: RARE',
      'Tempest Charm',
      'Lapis Amulet',
      'Implicits: 2',
      '{enchant}Allocates Insightfulness',
      '+25 to Intelligence',
      '+55 to maximum Life',
    ].join('\n');

    const baseSnap = compute(makeAnointBuild(data, { rawAmulet: amuletWithoutAnoint }), data);
    const anointSnap = compute(makeAnointBuild(data, { rawAmulet: amuletWithAnoint }), data);

    // Insightfulness grants +6% Intelligence, +18% ES, +12% Mana Regen Rate
    expect(anointSnap.int).toBeGreaterThan(baseSnap.int);
    expect(anointSnap.manaRegen).toBeGreaterThan(baseSnap.manaRegen);

    // Same notable ALSO allocated in spec.nodes -> zero double counting
    const insightfulnessNode = resolveNotableByName(data.tree, 'Insightfulness')!;
    const bothSnap = compute(
      makeAnointBuild(data, {
        rawAmulet: amuletWithAnoint,
        extraTreeNodes: [insightfulnessNode.id],
      }),
      data,
    );
    expect(bothSnap.int).toBe(anointSnap.int);
    expect(bothSnap.mana).toBe(anointSnap.mana);
    expect(bothSnap.manaRegen).toBe(anointSnap.manaRegen);
    expect(bothSnap.energyShield).toBe(anointSnap.energyShield);

    // Clearing the anoint removes the granted stats cleanly
    const clearedSnap = compute(makeAnointBuild(data, { rawAmulet: amuletWithoutAnoint }), data);
    expect(clearedSnap.int).toBe(baseSnap.int);
    expect(clearedSnap.manaRegen).toBe(baseSnap.manaRegen);

    // resolveAnointedNodes resolves metadata for tree halo + tooltip
    const anointedMap = resolveAnointedNodes(
      makeAnointBuild(data, { rawAmulet: amuletWithAnoint }),
      data.tree,
      data.items ?? undefined,
    );
    expect(anointedMap.get(insightfulnessNode.id)).toEqual({
      sourceSlot: 'Amulet',
      itemName: 'Tempest Charm, Lapis Amulet',
      notableName: 'Insightfulness',
    });
  });
});
