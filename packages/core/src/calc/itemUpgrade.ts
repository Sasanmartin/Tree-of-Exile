import type { Build } from '../schema/build';
import type { PassiveTreePack } from '../schema/tree';
import { calculateBuild } from './calcPerform';
import { EQUIPMENT_SLOTS, isItemValidForSlot, parseItem } from './item';
import {
  round,
  type CalcSnapshot,
  type ItemsPack,
  type ParsedItem,
  type SkillsPack,
} from './types';

export interface ItemUpgradeDiff {
  slot: string;
  candidateName: string;
  replacedItemName?: string;
  baseline: CalcSnapshot;
  candidate: CalcSnapshot;
  dpsDelta: number;
  dpsPercent: number;
  fullDpsDelta: number;
  fullDpsPercent: number;
  ehpDelta: number;
  ehpPercent: number;
  lifeDelta: number;
  manaDelta: number;
  esDelta: number;
  spiritDelta: number;
  armourDelta: number;
  evasionDelta: number;
  blockDelta: number;
  deflectDelta: number;
  fireResDelta: number;
  coldResDelta: number;
  lightningResDelta: number;
  chaosResDelta: number;
  moveSpeedDelta: number;
}

function calcPercentDelta(delta: number, base: number): number {
  if (Math.abs(delta) < 1e-6) return 0;
  if (Math.abs(base) < 1e-6) return delta > 0 ? 100 : -100;
  return round((delta / Math.abs(base)) * 100, 1);
}

/**
 * Returns all equipment slots eligible for `parsed` given the currently active Weapon Set.
 * Tree jewels return `[]` because they are socketed in passive tree jewel sockets.
 */
export function getCandidateSlotsForItem(
  parsed: ParsedItem,
  activeWeaponSet: 1 | 2 = 1,
): string[] {
  if (parsed.type === 'Jewel') {
    return [];
  }
  const slots: string[] = [];
  for (const slot of EQUIPMENT_SLOTS) {
    if (activeWeaponSet === 1 && (slot === 'Weapon 1 Swap' || slot === 'Weapon 2 Swap')) {
      continue;
    }
    if (activeWeaponSet === 2 && (slot === 'Weapon 1' || slot === 'Weapon 2')) {
      continue;
    }
    if (isItemValidForSlot(parsed, slot)) {
      slots.push(slot);
    }
  }
  return slots;
}

/**
 * Returns a non-mutating copy of `build` with `candidateRaw` placed into `slot` of the active ItemSet.
 */
export function buildCandidateWithItemInSlot(
  build: Build,
  candidateRaw: string,
  slot: string,
): { nextBuild: Build; replacedItemId?: number } {
  const existingItemSets = build.itemSets && build.itemSets.length > 0
    ? build.itemSets
    : [{ slots: {} }];
  const itemSetIndex = Math.min(
    Math.max(0, build.activeItemSet ?? 0),
    existingItemSets.length - 1,
  );
  const currentSet = existingItemSets[itemSetIndex] ?? { slots: {} };
  const replacedItemId = currentSet.slots?.[slot];

  let maxId = 0;
  for (const key of Object.keys(build.items ?? {})) {
    const id = Number(key);
    if (Number.isFinite(id) && id > maxId) {
      maxId = id;
    }
  }
  const candidateId = maxId + 1;

  const nextItems = {
    ...(build.items ?? {}),
    [String(candidateId)]: { id: candidateId, raw: candidateRaw },
  };
  const nextItemSets = existingItemSets.map((set, idx) =>
    idx === itemSetIndex
      ? {
          ...set,
          slots: {
            ...(set.slots ?? {}),
            [slot]: candidateId,
          },
        }
      : set,
  );

  return {
    nextBuild: {
      ...build,
      items: nextItems,
      itemSets: nextItemSets,
      activeItemSet: itemSetIndex,
    },
    ...(replacedItemId !== undefined ? { replacedItemId } : {}),
  };
}

/**
 * Evaluates exact before/after DPS, EHP, pool, defence, and resistance deltas
 * if `candidateRaw` were equipped into `slot` (or the best auto-detected slot).
 */
export function evaluateItemUpgrade(params: {
  build: Build;
  candidateRaw: string;
  slot?: string;
  tree: PassiveTreePack;
  skills: SkillsPack;
  itemsPack?: ItemsPack;
  baselineSnapshot?: CalcSnapshot;
}): ItemUpgradeDiff | null {
  const trimmed = params.candidateRaw.trim();
  if (!trimmed) return null;

  const { build, tree, skills, itemsPack } = params;
  const activeWeaponSet: 1 | 2 =
    params.baselineSnapshot?.activeWeaponSet ?? (build.activeWeaponSet === 2 ? 2 : 1);

  const initialParsed = parseItem(trimmed, itemsPack, params.slot);
  const validSlots = getCandidateSlotsForItem(initialParsed, activeWeaponSet);
  const resolvedSlot =
    params.slot && isItemValidForSlot(initialParsed, params.slot)
      ? params.slot
      : validSlots[0];

  if (!resolvedSlot) {
    return null;
  }

  const parsedCandidate =
    resolvedSlot === params.slot ? initialParsed : parseItem(trimmed, itemsPack, resolvedSlot);
  const baseline = params.baselineSnapshot ?? calculateBuild(build, tree, skills, itemsPack);

  const { nextBuild, replacedItemId } = buildCandidateWithItemInSlot(
    build,
    trimmed,
    resolvedSlot,
  );
  let replacedItemName: string | undefined;
  if (replacedItemId !== undefined) {
    const existingStored = build.items?.[String(replacedItemId)];
    if (existingStored?.raw) {
      replacedItemName = parseItem(existingStored.raw, itemsPack, resolvedSlot).name;
    }
  }

  const candidate = calculateBuild(nextBuild, tree, skills, itemsPack);

  const dpsDelta = round(candidate.totalDps - baseline.totalDps, 2);
  const fullDpsDelta = round(candidate.fullDps - baseline.fullDps, 2);
  const ehpDelta = round(candidate.effectiveHealthPool - baseline.effectiveHealthPool, 2);

  return {
    slot: resolvedSlot,
    candidateName: parsedCandidate.name,
    ...(replacedItemName ? { replacedItemName } : {}),
    baseline,
    candidate,
    dpsDelta,
    dpsPercent: calcPercentDelta(dpsDelta, baseline.totalDps),
    fullDpsDelta,
    fullDpsPercent: calcPercentDelta(fullDpsDelta, baseline.fullDps),
    ehpDelta,
    ehpPercent: calcPercentDelta(ehpDelta, baseline.effectiveHealthPool),
    lifeDelta: round(candidate.life - baseline.life, 1),
    manaDelta: round(candidate.mana - baseline.mana, 1),
    esDelta: round(candidate.energyShield - baseline.energyShield, 1),
    spiritDelta: round(candidate.spiritUnreserved - baseline.spiritUnreserved, 1),
    armourDelta: round(candidate.armour - baseline.armour, 1),
    evasionDelta: round(candidate.evasion - baseline.evasion, 1),
    blockDelta: round(candidate.blockChance - baseline.blockChance, 1),
    deflectDelta: round(candidate.deflectChance - baseline.deflectChance, 1),
    fireResDelta: round(candidate.fireResist - baseline.fireResist, 1),
    coldResDelta: round(candidate.coldResist - baseline.coldResist, 1),
    lightningResDelta: round(candidate.lightningResist - baseline.lightningResist, 1),
    chaosResDelta: round(candidate.chaosResist - baseline.chaosResist, 1),
    moveSpeedDelta: round(candidate.movementSpeed - baseline.movementSpeed, 1),
  };
}
