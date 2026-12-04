import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  calculateBuild,
  calculateNodeDeltas,
  createEmptyBuild,
  getAllocationPath,
  type ItemsPack,
  type NodeDeltaCandidate,
  type PassiveTreePack,
  type SkillsPack,
} from '@poe2/core';

const PACKS_DIR = resolve('apps/desktop/public/packs/0_5');

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx]!;
}

const t0 = performance.now();
const tree = JSON.parse(readFileSync(resolve(PACKS_DIR, 'tree.json'), 'utf8')) as PassiveTreePack;
const skills = JSON.parse(readFileSync(resolve(PACKS_DIR, 'skills.json'), 'utf8')) as SkillsPack;
const items = JSON.parse(readFileSync(resolve(PACKS_DIR, 'items.json'), 'utf8')) as ItemsPack;
const packLoadMs = performance.now() - t0;

const sorc = Object.values(tree.classes).find((c) => c.name === 'Sorceress')!;
const build = createEmptyBuild({
  name: 'Benchmark Stormweaver',
  classId: sorc.integerId,
  ascendancyId: 'Stormweaver',
  treeVersion: '0_5',
});
build.level = 85;
build.skillSets = [
  {
    groups: [
      {
        label: 'Main Arc',
        enabled: true,
        mainActiveSkill: 1,
        gems: [
          { gemId: 'Arc', skillId: 'ArcPlayer', level: 20, quality: 20, enabled: true },
          { gemId: 'ControlledDestruction', skillId: 'SupportControlledDestructionPlayer', level: 20, quality: 0, enabled: true },
        ],
      },
    ],
  },
];
build.items = {
  1: {
    id: 1,
    raw: 'Rarity: RARE\nTempest Wand\nAttuned Wand\nImplicits: 0\n60% increased Spell Damage\nAdds 10 to 40 Lightning Damage to Spells',
  },
  2: {
    id: 2,
    raw: 'Rarity: RARE\nStorm Focus\nCrystal Focus\nSockets: S\nRune: Greater Iron Rune\nImplicits: 0\n+65 to maximum Energy Shield\n+35% to Fire Resistance',
  },
};
build.itemSets = [{ slots: { 'Weapon 1': 1, 'Weapon 2': 2 } }];

// Warmup
calculateBuild(build, tree, skills, items);

const calcSamples: number[] = [];
for (let i = 0; i < 50; i++) {
  const s = performance.now();
  calculateBuild(build, tree, skills, items);
  calcSamples.push(performance.now() - s);
}
calcSamples.sort((a, b) => a - b);

const spec = build.specs[0]!;
const candidates: NodeDeltaCandidate[] = [];
for (const node of Object.values(tree.nodes)) {
  if (candidates.length >= 240) break;
  if (!(node.isNotable || node.type === 'Notable' || node.isKeystone || node.type === 'Keystone')) continue;
  if (node.ascendancyName && node.ascendancyName !== 'Stormweaver') continue;
  const path = getAllocationPath(tree, spec, node.id, 0);
  if (path.length > 0) {
    candidates.push({ nodeId: node.id, action: 'add', pathNodeIds: path });
  }
}

const p0 = performance.now();
const report = calculateNodeDeltas(build, candidates, tree, skills, items);
const powerReportMs = performance.now() - p0;
const heapMb = process.memoryUsage().heapUsed / (1024 * 1024);

console.log(
  JSON.stringify(
    {
      packLoadMs: Number(packLoadMs.toFixed(1)),
      singleCalcP50Ms: Number(percentile(calcSamples, 0.5).toFixed(2)),
      singleCalcP95Ms: Number(percentile(calcSamples, 0.95).toFixed(2)),
      powerReportNodes: report.results.length,
      powerReportMs: Number(powerReportMs.toFixed(1)),
      heapUsedMb: Number(heapMb.toFixed(1)),
    },
    null,
    2,
  ),
);
