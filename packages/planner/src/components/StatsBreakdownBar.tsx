// Ported from src/Modules/Build.lua and src/Classes/CalcsTab.lua @ bb52d6b

import React, { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  calculateBuild,
  type CalcSnapshot,
  type ItemsPack,
  type PassiveTreePack,
  type SkillsPack,
  type StatBreakdown,
  type StatBreakdownRow,
  KeywordFlag,
  ModFlag,
} from '@poe2/core';
import {
  Activity,
  AlertTriangle,
  Calculator,
  Flame,
  FlaskConical,
  Heart,
  Info,
  Layers,
  Loader2,
  Shield,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { Platform } from '../platform';
import { useBuildStore } from '../store/buildStore';
import { useUiStore } from '../store/uiStore';

export interface StatsBreakdownBarProps {
  snapshot?: CalcSnapshot | null;
  isCalculating?: boolean;
  tree?: PassiveTreePack | null;
  skills?: SkillsPack | null;
  itemsPack?: ItemsPack | null;
  platform?: Platform;
}

const BREAKDOWN_TABS: ReadonlyArray<{
  key: string;
  shortLabel: string;
  category: 'offence' | 'defence' | 'attributes';
}> = [
  { key: 'TotalDPS', shortLabel: 'Total DPS', category: 'offence' },
  { key: 'LightningDamage', shortLabel: 'Lightning Dmg', category: 'offence' },
  { key: 'CastSpeed', shortLabel: 'Cast Speed', category: 'offence' },
  { key: 'CritChance', shortLabel: 'Crit Chance', category: 'offence' },
  { key: 'CritMultiplier', shortLabel: 'Crit Multi', category: 'offence' },
  { key: 'Chains', shortLabel: 'Chains', category: 'offence' },
  { key: 'ManaCost', shortLabel: 'Mana Cost', category: 'offence' },
  { key: 'Ailments', shortLabel: 'Ailments', category: 'offence' },
  { key: 'EHP', shortLabel: 'EHP', category: 'defence' },
  { key: 'Life', shortLabel: 'Life', category: 'defence' },
  { key: 'Mana', shortLabel: 'Mana', category: 'defence' },
  { key: 'EnergyShield', shortLabel: 'Energy Shield', category: 'defence' },
  { key: 'Spirit', shortLabel: 'Spirit', category: 'defence' },
  { key: 'Armour', shortLabel: 'Armour', category: 'defence' },
  { key: 'Evasion', shortLabel: 'Evasion', category: 'defence' },
  { key: 'BlockChance', shortLabel: 'Block', category: 'defence' },
  { key: 'DeflectChance', shortLabel: 'Deflect', category: 'defence' },
  { key: 'LifeRegen', shortLabel: 'Life Regen', category: 'defence' },
  { key: 'ManaRegen', shortLabel: 'Mana Regen', category: 'defence' },
  { key: 'MovementSpeed', shortLabel: 'Move Speed', category: 'defence' },
  { key: 'FireResist', shortLabel: 'Fire Res', category: 'defence' },
  { key: 'ColdResist', shortLabel: 'Cold Res', category: 'defence' },
  { key: 'LightningResist', shortLabel: 'Light Res', category: 'defence' },
  { key: 'ChaosResist', shortLabel: 'Chaos Res', category: 'defence' },
  { key: 'Int', shortLabel: 'Intelligence', category: 'attributes' },
  { key: 'Dex', shortLabel: 'Dexterity', category: 'attributes' },
  { key: 'Str', shortLabel: 'Strength', category: 'attributes' },
];

function formatNumber(val: number, decimals = 1): string {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val) >= 1_000_000) {
    return `${(val / 1_000_000).toFixed(2)}M`;
  }
  if (Math.abs(val) >= 10_000) {
    return `${(val / 1_000).toFixed(1)}k`;
  }
  if (Number.isInteger(val)) {
    return val.toLocaleString();
  }
  return Number(val.toFixed(decimals)).toLocaleString();
}

function decodeModFlags(flags = 0, keywordFlags = 0): string[] {
  const out: string[] = [];
  if (flags & ModFlag.Spell) out.push('Spell');
  if (flags & ModFlag.Attack) out.push('Attack');
  if (flags & ModFlag.Hit) out.push('Hit');
  if (flags & ModFlag.Cast) out.push('Cast');
  if (flags & ModFlag.Projectile) out.push('Projectile');
  if (flags & ModFlag.Area) out.push('Area');
  if (flags & ModFlag.Dot) out.push('DoT');
  if (flags & ModFlag.Ailment) out.push('Ailment');

  if (keywordFlags & KeywordFlag.Lightning) out.push('Lightning');
  if (keywordFlags & KeywordFlag.Fire) out.push('Fire');
  if (keywordFlags & KeywordFlag.Cold) out.push('Cold');
  if (keywordFlags & KeywordFlag.Chaos) out.push('Chaos');
  if (keywordFlags & KeywordFlag.Physical) out.push('Physical');
  if (keywordFlags & KeywordFlag.Spell && !out.includes('Spell')) out.push('Spell');

  return out;
}

function formatModTypeBadge(modType: StatBreakdownRow['modType']): {
  label: string;
  className: string;
} {
  switch (modType) {
    case 'BASE':
      return {
        label: 'BASE',
        className: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
      };
    case 'INC':
      return {
        label: 'INC',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
      };
    case 'MORE':
      return {
        label: 'MORE',
        className: 'border-purple-500/40 bg-purple-500/15 text-purple-300',
      };
    case 'FLAG':
      return {
        label: 'FLAG',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      };
    case 'OVERRIDE':
      return {
        label: 'OVERRIDE',
        className: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
      };
    default:
      return {
        label: modType,
        className: 'border-zinc-600 bg-zinc-800 text-zinc-300',
      };
  }
}

function formatRowValue(row: StatBreakdownRow): string {
  const val = row.value;
  if (typeof val === 'boolean') {
    return val ? 'True' : 'False';
  }
  if (typeof val !== 'number') {
    return String(val);
  }
  const sign = val >= 0 ? '+' : '';
  if (row.modType === 'INC' || row.modType === 'MORE') {
    return `${sign}${formatNumber(val, 2)}%`;
  }
  return `${sign}${formatNumber(val, 2)}`;
}

function formatSourceBadgeClass(source: string): string {
  if (source.startsWith('Tree:')) {
    return 'border-amber-500/30 bg-amber-950/40 text-amber-200';
  }
  if (source.startsWith('Item:')) {
    return 'border-purple-500/30 bg-purple-950/40 text-purple-200';
  }
  if (source.startsWith('Skill:')) {
    return 'border-sky-500/30 bg-sky-950/40 text-sky-200';
  }
  if (source.startsWith('Support:')) {
    return 'border-emerald-500/30 bg-emerald-950/40 text-emerald-200';
  }
  if (source.startsWith('Config:')) {
    return 'border-cyan-500/30 bg-cyan-950/40 text-cyan-200';
  }
  return 'border-zinc-700 bg-zinc-800/80 text-zinc-300';
}

export function StatsBreakdownBar({
  snapshot: externalSnapshot,
  isCalculating: externalCalculating = false,
  tree,
  skills,
  itemsPack,
  platform,
}: StatsBreakdownBarProps) {
  const build = useBuildStore((s) => s.build);
  const activeBreakdownStat = useUiStore((s) => s.activeBreakdownStat);
  const setActiveBreakdownStat = useUiStore((s) => s.setActiveBreakdownStat);

  const [internalSnapshot, setInternalSnapshot] = useState<CalcSnapshot | null>(null);
  const [internalCalculating, setInternalCalculating] = useState(false);
  const [showUnsupportedOnly, setShowUnsupportedOnly] = useState(false);

  // If external snapshot is not supplied, compute one automatically when tree + skills/platform are provided
  useEffect(() => {
    if (externalSnapshot !== undefined) return;
    if (!tree) return;

    let cancelled = false;
    const runCalc = async () => {
      setInternalCalculating(true);
      try {
        let resolvedSkills = skills;
        if (!resolvedSkills && platform?.repo.loadSkillsPack) {
          resolvedSkills = await platform.repo.loadSkillsPack('0_5');
        }
        let resolvedItems = itemsPack;
        if (!resolvedItems && platform?.repo.loadItemsPack) {
          resolvedItems = await platform.repo.loadItemsPack('0_5').catch(() => null);
        }
        if (!resolvedSkills) return;

        if (platform?.calc) {
          const snap = await platform.calc.calculateBuild(
            build,
            tree,
            resolvedSkills,
            resolvedItems ?? undefined,
          );
          if (!cancelled) setInternalSnapshot(snap);
        } else {
          const snap = calculateBuild(
            build,
            tree,
            resolvedSkills,
            resolvedItems ?? undefined,
          );
          if (!cancelled) setInternalSnapshot(snap);
        }
      } catch {
        // Ignore transient calc errors while packs load
      } finally {
        if (!cancelled) setInternalCalculating(false);
      }
    };

    void runCalc();
    return () => {
      cancelled = true;
    };
  }, [externalSnapshot, build, tree, skills, itemsPack, platform]);

  const snapshot = externalSnapshot !== undefined ? externalSnapshot : internalSnapshot;
  const isCalculating = externalCalculating || internalCalculating;

  const currentStatKey =
    activeBreakdownStat && activeBreakdownStat !== '__unsupported__'
      ? activeBreakdownStat
      : 'TotalDPS';

  const currentBreakdown: StatBreakdown | undefined = useMemo(() => {
    if (!snapshot) return undefined;
    return (
      snapshot.breakdowns[currentStatKey] ??
      snapshot.breakdowns['TotalDPS'] ??
      Object.values(snapshot.breakdowns)[0]
    );
  }, [snapshot, currentStatKey]);

  const handleOpenStat = (statKey: string) => {
    setShowUnsupportedOnly(false);
    setActiveBreakdownStat(statKey);
  };

  const handleOpenUnsupported = () => {
    setShowUnsupportedOnly(true);
    setActiveBreakdownStat(activeBreakdownStat ?? 'TotalDPS');
  };

  if (!snapshot) {
    return (
      <section
        aria-label="Build Calculation Summary Bar"
        className="flex h-10 shrink-0 items-center justify-between border-t border-zinc-800 bg-zinc-950/95 px-3 text-xs text-zinc-400"
      >
        <div className="flex items-center gap-2">
          <Calculator className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          <span>
            {isCalculating
              ? 'Calculating Path of Building 2 offence & defence stats...'
              : 'Ready to calculate build stats'}
          </span>
        </div>
        {isCalculating && (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" aria-hidden="true" />
        )}
      </section>
    );
  }

  return (
    <>
      <section
        aria-label="Build Calculation Summary Bar"
        className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/95 px-3 py-1.5 text-xs text-zinc-200"
      >
        {/* Left: Active Skill & Offence Stat Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Active Skill Pill */}
          <div className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-950/40 px-2 py-1 text-[11px] font-semibold text-sky-200">
            <Zap className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>{snapshot.activeSkillName || 'Arc'}</span>
            {snapshot.supportedGems.length > 0 && (
              <span
                title={`Supported by: ${snapshot.supportedGems.join(', ')}`}
                className="rounded bg-sky-500/25 px-1 py-0.2 font-mono text-[10px] text-sky-300"
              >
                +{snapshot.supportedGems.length}L
              </span>
            )}
          </div>

          {/* Total DPS Pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('TotalDPS')}
            className="inline-flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
            title={
              snapshot.dualWielding
                ? `Dual Wield (MH ${formatNumber(snapshot.mainHandDps ?? 0, 1)} / OH ${formatNumber(snapshot.offHandDps ?? 0, 1)} DPS) — Click for breakdown`
                : 'Click to inspect Total DPS breakdown'
            }
          >
            <Flame className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span className="text-amber-300/80">
              {snapshot.dualWielding ? 'DW DPS:' : 'DPS:'}
            </span>
            <span className="font-mono text-amber-100">
              {formatNumber(snapshot.totalDps, 1)}
            </span>
          </button>

          {snapshot.fullDpsSkills && snapshot.fullDpsSkills.length > 0 && (
            <button
              type="button"
              onClick={() => handleOpenStat('TotalDPS')}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-950/60"
              title={`Multi-Skill Full DPS (${snapshot.fullDpsSkills.length} active group(s))`}
            >
              <span className="text-emerald-300/80">Full DPS:</span>
              <span className="font-mono">{formatNumber(snapshot.fullDps, 1)}</span>
            </button>
          )}

          {snapshot.crossbowReloadTime !== undefined && (
            <span
              className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200"
              title="Crossbow Reload Time and Bolt Count"
            >
              <span className="text-zinc-400">Reload:</span>
              <span className="font-mono font-semibold text-amber-200">
                {snapshot.crossbowReloadTime.toFixed(2)}s • {snapshot.crossbowBoltCount ?? 1}b
              </span>
            </span>
          )}

          {snapshot.rage > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/30 px-2 py-1 text-[11px] text-rose-200"
              title="Active Rage Stacks"
            >
              <span className="text-rose-300/80">Rage:</span>
              <span className="font-mono font-semibold">
                {snapshot.rage}/{snapshot.maxRage}
              </span>
            </span>
          )}

          {snapshot.igniteDps + snapshot.bleedDps + snapshot.poisonDps > 0 && (
            <button
              type="button"
              onClick={() => handleOpenStat('Ailments')}
              className="inline-flex items-center gap-1 rounded border border-orange-500/40 bg-orange-950/30 px-2 py-1 text-[11px] text-orange-200 transition hover:bg-orange-950/50"
              title={`Ignite ${formatNumber(snapshot.igniteDps, 1)} · Bleed ${formatNumber(snapshot.bleedDps, 1)} · Poison ${formatNumber(snapshot.poisonDps, 1)} DPS`}
            >
              <span className="text-orange-300/80">Combined:</span>
              <span className="font-mono font-semibold">
                {formatNumber(snapshot.combinedDps, 1)}
              </span>
            </button>
          )}

          {/* Average Hit / Lightning Damage Pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('LightningDamage')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title={`Lightning Hit: ${snapshot.lightningMin} to ${snapshot.lightningMax} — Click for breakdown`}
          >
            <span className="text-zinc-400">Avg Hit:</span>
            <span className="font-mono font-semibold text-sky-300">
              {formatNumber(snapshot.averageHit, 1)}
            </span>
            <span className="hidden font-mono text-[10px] text-zinc-400 sm:inline">
              ({formatNumber(snapshot.lightningMin, 0)}–{formatNumber(snapshot.lightningMax, 0)})
            </span>
          </button>

          {/* Cast Rate Pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('CastSpeed')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title="Click to inspect Cast Speed breakdown"
          >
            <span className="text-zinc-400">Cast:</span>
            <span className="font-mono font-semibold text-zinc-100">
              {snapshot.castRate.toFixed(2)}/s
            </span>
          </button>

          {/* Crit Chance Pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('CritChance')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title="Click to inspect Critical Hit Chance breakdown"
          >
            <span className="text-zinc-400">Crit:</span>
            <span className="font-mono font-semibold text-zinc-100">
              {snapshot.critChance.toFixed(1)}%
            </span>
          </button>

          {/* Crit Multiplier Pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('CritMultiplier')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title="Click to inspect Critical Damage Bonus breakdown"
          >
            <span className="text-zinc-400">Multi:</span>
            <span className="font-mono font-semibold text-zinc-100">
              x{snapshot.critMultiplier.toFixed(2)}
            </span>
          </button>

          {/* Chains Pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('Chains')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title="Click to inspect Number of Chains breakdown"
          >
            <span className="text-zinc-400">Chains:</span>
            <span className="font-mono font-semibold text-amber-300">
              {snapshot.numberOfChains}
            </span>
          </button>

          {/* Mana Cost Pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('ManaCost')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title="Click to inspect Mana Cost breakdown"
          >
            <span className="text-zinc-400">Cost:</span>
            <span className="font-mono font-semibold text-blue-300">
              {snapshot.manaCost}
            </span>
          </button>
        </div>

        {/* Right: Defence Pools, Attributes & Unsupported Mods Badge */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Life */}
          <button
            type="button"
            onClick={() => handleOpenStat('Life')}
            className="inline-flex items-center gap-1 rounded border border-rose-500/30 bg-rose-950/30 px-2 py-1 text-[11px] text-rose-200 transition hover:bg-rose-950/50"
            title="Click to inspect Maximum Life breakdown"
          >
            <Heart className="h-3 w-3 text-rose-400" aria-hidden="true" />
            <span className="text-rose-300/80">Life:</span>
            <span className="font-mono font-semibold">{formatNumber(snapshot.life, 0)}</span>
          </button>

          {/* Mana */}
          <button
            type="button"
            onClick={() => handleOpenStat('Mana')}
            className="inline-flex items-center gap-1 rounded border border-blue-500/30 bg-blue-950/30 px-2 py-1 text-[11px] text-blue-200 transition hover:bg-blue-950/50"
            title="Click to inspect Maximum Mana breakdown"
          >
            <Sparkles className="h-3 w-3 text-blue-400" aria-hidden="true" />
            <span className="text-blue-300/80">Mana:</span>
            <span className="font-mono font-semibold">{formatNumber(snapshot.mana, 0)}</span>
          </button>

          {/* Energy Shield */}
          <button
            type="button"
            onClick={() => handleOpenStat('EnergyShield')}
            className="inline-flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-950/30 px-2 py-1 text-[11px] text-cyan-200 transition hover:bg-cyan-950/50"
            title="Click to inspect Maximum Energy Shield breakdown"
          >
            <Shield className="h-3 w-3 text-cyan-400" aria-hidden="true" />
            <span className="text-cyan-300/80">ES:</span>
            <span className="font-mono font-semibold">
              {formatNumber(snapshot.energyShield, 0)}
            </span>
          </button>

          {/* Spirit & EHP */}
          <button
            type="button"
            onClick={() => handleOpenStat('Spirit')}
            className="inline-flex items-center gap-1 rounded border border-teal-500/30 bg-teal-950/30 px-2 py-1 text-[11px] text-teal-200 transition hover:bg-teal-950/50"
            title="Click to inspect Spirit budget & reservations"
          >
            <span className="text-teal-300/80">Spirit:</span>
            <span className="font-mono font-semibold">
              {snapshot.spiritUnreserved}/{snapshot.spirit}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenStat('EHP')}
            className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-950/30 px-2 py-1 text-[11px] text-emerald-200 transition hover:bg-emerald-950/50"
            title={`Click to inspect EHP & Max Hit Taken (F ${snapshot.fireResist}% / C ${snapshot.coldResist}% / L ${snapshot.lightningResist}% / Ch ${snapshot.chaosResist}%)`}
          >
            <span className="text-emerald-300/80">EHP:</span>
            <span className="font-mono font-semibold">
              {formatNumber(snapshot.effectiveHealthPool, 0)}
            </span>
          </button>

          {snapshot.deflectChance > 0 && (
            <button
              type="button"
              onClick={() => handleOpenStat('DeflectChance')}
              className="inline-flex items-center gap-1 rounded border border-teal-500/30 bg-teal-950/25 px-2 py-1 text-[11px] text-teal-200 transition hover:bg-teal-950/45"
              title={`Deflection Rating: ${formatNumber(snapshot.deflectionRating, 0)} (${snapshot.deflectEffect}% prevented)`}
            >
              <span className="text-teal-300/80">Deflect:</span>
              <span className="font-mono font-semibold">{snapshot.deflectChance.toFixed(1)}%</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleOpenStat('LifeRegen')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title={`Recovery: Life ${snapshot.lifeRegen.toFixed(1)}/s · Mana ${snapshot.manaRegen.toFixed(1)}/s · ES ${snapshot.energyShieldRegen.toFixed(1)}/s`}
          >
            <span className="text-zinc-400">Regen:</span>
            <span className="font-mono text-rose-300">{formatNumber(snapshot.lifeRegen, 1)}</span>
            <span className="text-zinc-600">/</span>
            <span className="font-mono text-blue-300">{formatNumber(snapshot.manaRegen, 1)}</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenStat('MovementSpeed')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800"
            title="Click to inspect Movement Speed breakdown"
          >
            <span className="text-zinc-400">Move:</span>
            <span className="font-mono font-semibold text-zinc-100">
              {snapshot.movementSpeed >= 0 ? '+' : ''}
              {formatNumber(snapshot.movementSpeed, 0)}%
            </span>
          </button>

          {snapshot.flaskCharmSummary &&
            (snapshot.flaskCharmSummary.activeFlasks.length > 0 ||
              snapshot.flaskCharmSummary.activeCharms.length > 0) && (
              <span
                className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-950/30 px-2 py-1 text-[11px] text-emerald-200"
                title={[
                  ...snapshot.flaskCharmSummary.activeFlasks.map(
                    (f) =>
                      `${f.slot} (${f.name}): ${
                        f.lifeTotal > 0 ? `${f.lifeTotal} Life (${f.lifePerSec}/s)` : ''
                      }${f.lifeTotal > 0 && f.manaTotal > 0 ? ' + ' : ''}${
                        f.manaTotal > 0 ? `${f.manaTotal} Mana (${f.manaPerSec}/s)` : ''
                      } · ${f.duration}s · ${f.uses} uses · x${f.effectMult.toFixed(2)}`,
                  ),
                  ...snapshot.flaskCharmSummary.activeCharms.map(
                    (c) =>
                      `${c.slot} (${c.name}): ${c.duration}s · ${c.uses} uses · x${c.effectMult.toFixed(2)}${
                        c.lockedByBudget ? ' [LOCKED BY BELT BUDGET]' : ''
                      }`,
                  ),
                ].join('\n')}
              >
                <FlaskConical className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                {snapshot.flaskCharmSummary.activeFlasks.length > 0 && (
                  <span className="font-mono">
                    F:{snapshot.flaskCharmSummary.activeFlasks.length}
                  </span>
                )}
                {snapshot.flaskCharmSummary.activeCharms.length > 0 && (
                  <span className="font-mono">
                    C:{snapshot.flaskCharmSummary.activeCharmCount}/
                    {snapshot.flaskCharmSummary.charmLimit}
                  </span>
                )}
              </span>
            )}

          {/* Resistances compact pill */}
          <button
            type="button"
            onClick={() => handleOpenStat('FireResist')}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/90 px-2 py-1 font-mono text-[10px] transition hover:border-zinc-700 hover:bg-zinc-800"
            title="Resistances (Fire / Cold / Lightning / Chaos) — Click for breakdown"
          >
            <span className="text-rose-300">{snapshot.fireResist}</span>
            <span className="text-zinc-600">/</span>
            <span className="text-sky-300">{snapshot.coldResist}</span>
            <span className="text-zinc-600">/</span>
            <span className="text-amber-300">{snapshot.lightningResist}</span>
            <span className="text-zinc-600">/</span>
            <span className="text-purple-300">{snapshot.chaosResist}%</span>
          </button>

          {/* Attributes (Int / Dex / Str) */}
          <div className="inline-flex items-center overflow-hidden rounded border border-zinc-800 bg-zinc-900/90 text-[11px]">
            <button
              type="button"
              onClick={() => handleOpenStat('Int')}
              className="px-2 py-1 text-sky-300 transition hover:bg-zinc-800"
              title="Click to inspect Intelligence breakdown"
            >
              Int <span className="font-mono font-semibold">{snapshot.int}</span>
            </button>
            <span className="h-3 w-px bg-zinc-800" aria-hidden="true" />
            <button
              type="button"
              onClick={() => handleOpenStat('Dex')}
              className="px-2 py-1 text-emerald-300 transition hover:bg-zinc-800"
              title="Click to inspect Dexterity breakdown"
            >
              Dex <span className="font-mono font-semibold">{snapshot.dex}</span>
            </button>
            <span className="h-3 w-px bg-zinc-800" aria-hidden="true" />
            <button
              type="button"
              onClick={() => handleOpenStat('Str')}
              className="px-2 py-1 text-rose-300 transition hover:bg-zinc-800"
              title="Click to inspect Strength breakdown"
            >
              Str <span className="font-mono font-semibold">{snapshot.str}</span>
            </button>
          </div>

          {/* Unsupported Mod Lines Badge */}
          {snapshot.unsupportedLineCount > 0 && (
            <button
              type="button"
              onClick={handleOpenUnsupported}
              className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-950/40 px-2 py-1 text-[11px] text-amber-200 transition hover:bg-amber-900/50"
              title={`${snapshot.unsupportedLineCount} modifier line(s) not yet modeled by CalcOffence — click to inspect`}
            >
              <AlertTriangle className="h-3 w-3 text-amber-400" aria-hidden="true" />
              <span className="font-mono font-semibold">
                {snapshot.unsupportedLineCount}
              </span>
              <span className="hidden md:inline">unparsed</span>
            </button>
          )}

          {isCalculating && (
            <Loader2
              className="h-3.5 w-3.5 animate-spin text-amber-400"
              aria-label="Recalculating"
            />
          )}
        </div>
      </section>

      {/* Stat Breakdown Inspector Modal */}
      <Dialog.Root
        open={activeBreakdownStat !== null}
        onOpenChange={(open) => {
          if (!open) {
            setActiveBreakdownStat(null);
            setShowUnsupportedOnly(false);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/75 backdrop-blur-xs" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[95vw] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-zinc-100 shadow-2xl focus:outline-none">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <Dialog.Title className="text-sm font-semibold text-zinc-100">
                  Stat Breakdown Inspector — {snapshot.activeSkillName || 'Arc'}
                </Dialog.Title>
                <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                  PoB 2 Engine
                </span>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close Breakdown Inspector"
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>

            <Dialog.Description className="sr-only">
              Detailed Base, Increased, and More modifier breakdown for Path of Exile 2 calculations.
            </Dialog.Description>

            {/* Stat Selector Tabs */}
            <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 bg-zinc-950/50 px-4 py-2">
              {BREAKDOWN_TABS.map((tab) => {
                const isSelected = !showUnsupportedOnly && currentStatKey === tab.key;
                const bd = snapshot.breakdowns[tab.key];
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => handleOpenStat(tab.key)}
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium transition ${
                      isSelected
                        ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <span>{tab.shortLabel}</span>
                    {bd && (
                      <span className="font-mono text-[10px] text-zinc-300">
                        {formatNumber(bd.finalValue, 1)}
                      </span>
                    )}
                  </button>
                );
              })}

              {snapshot.unsupportedLineCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowUnsupportedOnly(true)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
                    showUnsupportedOnly
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-amber-500/30 bg-amber-950/30 text-amber-300 hover:bg-amber-950/50'
                  }`}
                >
                  <AlertTriangle className="h-3 w-3 text-amber-400" aria-hidden="true" />
                  <span>Unparsed Mods ({snapshot.unsupportedLineCount})</span>
                </button>
              )}
            </div>

            {/* Modal Body */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              {!showUnsupportedOnly && currentBreakdown && (
                <>
                  {/* Summary Cards: Final Value, Base, Inc%, More */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-md border border-amber-500/40 bg-amber-950/25 p-3">
                      <div className="text-[10px] font-semibold tracking-wider text-amber-300/80 uppercase">
                        Final {currentBreakdown.label}
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold text-amber-200">
                        {formatNumber(currentBreakdown.finalValue, 2)}
                      </div>
                    </div>

                    <div className="rounded-md border border-sky-500/30 bg-sky-950/20 p-3">
                      <div className="text-[10px] font-semibold tracking-wider text-sky-300/80 uppercase">
                        Base Value
                      </div>
                      <div className="mt-1 font-mono text-lg font-semibold text-sky-200">
                        {formatNumber(currentBreakdown.base, 2)}
                      </div>
                    </div>

                    <div className="rounded-md border border-zinc-800 bg-zinc-950/60 p-3">
                      <div className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                        Increased / Reduced
                      </div>
                      <div className="mt-1 font-mono text-lg font-semibold text-zinc-100">
                        {currentBreakdown.inc >= 0 ? '+' : ''}
                        {formatNumber(currentBreakdown.inc, 1)}%
                        <span className="ml-1.5 text-xs text-zinc-400">
                          (x{(1 + currentBreakdown.inc / 100).toFixed(2)})
                        </span>
                      </div>
                    </div>

                    <div className="rounded-md border border-purple-500/30 bg-purple-950/20 p-3">
                      <div className="text-[10px] font-semibold tracking-wider text-purple-300/80 uppercase">
                        More / Less Multiplier
                      </div>
                      <div className="mt-1 font-mono text-lg font-semibold text-purple-200">
                        x{currentBreakdown.more.toFixed(3)}
                      </div>
                    </div>
                  </div>

                  {/* Formula Summary Lines */}
                  {currentBreakdown.formulaLines.length > 0 && (
                    <div className="rounded-md border border-zinc-800 bg-zinc-950/80 p-3">
                      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
                        <Info className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                        <span>Calculation Formula</span>
                      </div>
                      <div className="space-y-1 font-mono text-[11px] text-zinc-300">
                        {currentBreakdown.formulaLines.map((line, idx) => (
                          <div key={idx} className="leading-relaxed">
                            {line}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Phase 2 Recovery, Utility & Active Effects Grid */}
                  <div className="grid grid-cols-1 gap-2 rounded-md border border-zinc-800 bg-zinc-950/60 p-3 text-[11px] sm:grid-cols-3">
                    <div>
                      <div className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                        Recovery & Leech
                      </div>
                      <div className="mt-1 space-y-0.5 font-mono text-zinc-200">
                        <div>
                          Regen: L {snapshot.lifeRegen.toFixed(1)} · M {snapshot.manaRegen.toFixed(1)} · ES{' '}
                          {snapshot.energyShieldRegen.toFixed(1)} /s
                        </div>
                        <div>
                          Leech: L {snapshot.lifeLeechRate.toFixed(1)}/{snapshot.maxLifeLeechRate.toFixed(0)} · M{' '}
                          {snapshot.manaLeechRate.toFixed(1)}/{snapshot.maxManaLeechRate.toFixed(0)}
                        </div>
                        <div>
                          Recoup: L {snapshot.lifeRecoup}% · M {snapshot.manaRecoup}% · ES{' '}
                          {snapshot.energyShieldRecoup}%
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                        Deflection & Utility
                      </div>
                      <div className="mt-1 space-y-0.5 font-mono text-zinc-200">
                        <div>
                          Deflect: {snapshot.deflectChance.toFixed(1)}% (Rating{' '}
                          {formatNumber(snapshot.deflectionRating, 0)}, {snapshot.deflectEffect}%)
                        </div>
                        <div>
                          Stun Thr: {formatNumber(snapshot.stunThreshold, 0)} · Ailment Thr:{' '}
                          {formatNumber(snapshot.ailmentThreshold, 0)}
                        </div>
                        <div>
                          Move Speed: {snapshot.movementSpeed >= 0 ? '+' : ''}
                          {snapshot.movementSpeed.toFixed(1)}%
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                        Combat Mechanics
                      </div>
                      <div className="mt-1 space-y-0.5 font-mono text-zinc-200">
                        <div>
                          Rage: {snapshot.rage}/{snapshot.maxRage}
                          {snapshot.dualWielding
                            ? ` · DW MH ${formatNumber(snapshot.mainHandDps ?? 0, 0)} / OH ${formatNumber(snapshot.offHandDps ?? 0, 0)}`
                            : ''}
                        </div>
                        {snapshot.crossbowReloadTime !== undefined && (
                          <div>
                            Crossbow: {snapshot.crossbowReloadTime.toFixed(2)}s reload •{' '}
                            {snapshot.crossbowBoltCount ?? 1} bolts
                          </div>
                        )}
                        {snapshot.minionSummary && (
                          <div>
                            Minion ({snapshot.minionSummary.minionName}):{' '}
                            {formatNumber(snapshot.minionSummary.totalDps, 0)} DPS ·{' '}
                            {formatNumber(snapshot.minionSummary.life, 0)} Life
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Contributor Rows Table */}
                  <div className="overflow-hidden rounded-md border border-zinc-800">
                    <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/80 px-3 py-2">
                      <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                        <Layers className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                        <span>
                          Contributing Modifiers ({currentBreakdown.rows.length})
                        </span>
                      </div>
                    </div>

                    {currentBreakdown.rows.length === 0 ? (
                      <div className="p-6 text-center text-zinc-500">
                        No active modifiers found for {currentBreakdown.label}.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-[11px]">
                          <thead>
                            <tr className="border-b border-zinc-800 bg-zinc-950/50 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                              <th className="px-3 py-2">Value</th>
                              <th className="px-3 py-2">Type</th>
                              <th className="px-3 py-2">Stat / Modifier</th>
                              <th className="px-3 py-2">Source</th>
                              <th className="px-3 py-2">Flags & Conditions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/70">
                            {currentBreakdown.rows.map((row, idx) => {
                              const typeBadge = formatModTypeBadge(row.modType);
                              const flagLabels = decodeModFlags(
                                row.flags,
                                row.keywordFlags,
                              );
                              return (
                                <tr
                                  key={`${row.source}-${row.name}-${idx}`}
                                  className="hover:bg-zinc-800/40"
                                >
                                  <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap text-zinc-100">
                                    {formatRowValue(row)}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span
                                      className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${typeBadge.className}`}
                                    >
                                      {typeBadge.label}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-zinc-200">
                                    <div className="font-medium">{row.name}</div>
                                    {row.parsedLine && (
                                      <div className="text-[10px] text-zinc-400">
                                        {row.parsedLine}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 whitespace-nowrap">
                                    <span
                                      className={`inline-block rounded border px-2 py-0.5 text-[10px] font-medium ${formatSourceBadgeClass(
                                        row.source,
                                      )}`}
                                    >
                                      {row.source}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2">
                                    <div className="flex flex-wrap gap-1">
                                      {flagLabels.map((fl) => (
                                        <span
                                          key={fl}
                                          className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300"
                                        >
                                          {fl}
                                        </span>
                                      ))}
                                      {row.tagsText && (
                                        <span className="rounded border border-cyan-500/30 bg-cyan-950/30 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                                          {row.tagsText}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Unsupported Mod Lines Section */}
              {(showUnsupportedOnly || snapshot.unsupportedMods.length > 0) && (
                <div className="overflow-hidden rounded-md border border-amber-500/30 bg-amber-950/15">
                  <div className="flex items-center justify-between border-b border-amber-500/20 bg-amber-950/30 px-3 py-2">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                      <AlertTriangle
                        className="h-3.5 w-3.5 text-amber-400"
                        aria-hidden="true"
                      />
                      <span>
                        Unsupported / Unparsed Modifier Lines (
                        {snapshot.unsupportedMods.length})
                      </span>
                    </div>
                  </div>
                  {snapshot.unsupportedMods.length === 0 ? (
                    <div className="p-4 text-center text-zinc-400">
                      All active passive tree and item modifier lines were parsed!
                    </div>
                  ) : (
                    <div className="max-h-60 divide-y divide-amber-500/15 overflow-y-auto">
                      {snapshot.unsupportedMods.map((u, idx) => (
                        <div
                          key={`${u.source}-${idx}`}
                          className="flex flex-col justify-between gap-1 px-3 py-2 sm:flex-row sm:items-center"
                        >
                          <div className="font-mono text-[11px] text-amber-100">
                            {u.line}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300">
                              {u.source}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
