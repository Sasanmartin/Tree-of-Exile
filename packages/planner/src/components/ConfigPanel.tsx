import React, { useMemo } from 'react';
import type { CalcSnapshot, UnsupportedModLine } from '@poe2/core';
import { AlertTriangle, CheckCircle2, ShieldAlert, Sliders, Swords } from 'lucide-react';
import { useBuildStore } from '../store/buildStore';

export interface ConfigPanelProps {
  snapshot?: CalcSnapshot | null;
}

interface ConfigToggleDef {
  key: string;
  label: string;
  description: string;
}

const COMBAT_BUFF_TOGGLES: ReadonlyArray<ConfigToggleDef> = [
  {
    key: 'enemyIsShocked',
    label: 'Enemy is Shocked',
    description: 'Applies base + increased Shock Magnitude taken multiplier to hits.',
  },
  {
    key: 'arcaneSurge',
    label: 'Arcane Surge Active',
    description: '15% increased Cast Speed and 20% more Mana Regeneration.',
  },
  {
    key: 'ArcLightningInfused',
    label: 'Lightning Infusion Consumed (Arc)',
    description: 'Enables Arc infusion consumption damage and chain scaling.',
  },
  {
    key: 'usePowerCharges',
    label: 'Use Power Charges',
    description: 'Assumes maximum Power Charges during hit & crit calculations.',
  },
  {
    key: 'useFrenzyCharges',
    label: 'Use Frenzy Charges',
    description: 'Assumes maximum Frenzy Charges for speed and charge scaling.',
  },
  {
    key: 'useEnduranceCharges',
    label: 'Use Endurance Charges',
    description: 'Assumes maximum Endurance Charges for defensive calculations.',
  },
];

const BOSS_PRESETS: ReadonlyArray<{
  label: string;
  enemyLevel: number;
  enemyLightningResist: number;
}> = [
  { label: 'Standard Map (Lv80)', enemyLevel: 80, enemyLightningResist: 0 },
  { label: 'Pinnacle Boss (Lv82 · 50% Res)', enemyLevel: 82, enemyLightningResist: 50 },
  { label: 'Uber Pinnacle (Lv85 · 75% Res)', enemyLevel: 85, enemyLightningResist: 75 },
];

export const ConfigPanel: React.FC<ConfigPanelProps> = ({ snapshot }) => {
  const build = useBuildStore((s) => s.build);
  const setConfigValue = useBuildStore((s) => s.setConfigValue);

  const cfg = build.config ?? {};
  const enemyLevel =
    typeof cfg['enemyLevel'] === 'number'
      ? cfg['enemyLevel']
      : Math.min(85, build.level);
  const enemyLightningResist =
    typeof cfg['enemyLightningResist'] === 'number'
      ? cfg['enemyLightningResist']
      : 0;
  const resistancePenalty =
    typeof cfg['resistancePenalty'] === 'number' ? cfg['resistancePenalty'] : -60;

  const groupedUnsupported = useMemo(() => {
    const groups = new Map<string, UnsupportedModLine[]>();
    for (const entry of snapshot?.unsupportedMods ?? []) {
      const existing = groups.get(entry.source) ?? [];
      existing.push(entry);
      groups.set(entry.source, existing);
    }
    return Array.from(groups.entries());
  }, [snapshot?.unsupportedMods]);

  const unsupportedCount = snapshot?.unsupportedLineCount ?? 0;

  return (
    <div className="flex flex-col gap-3 p-3 text-xs text-zinc-200">
      {/* Enemy & Boss Presets */}
      <section className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2.5">
        <div className="flex items-center gap-1.5 border-b border-zinc-800 pb-1.5">
          <Swords className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
            Enemy & Resistance Presets
          </h2>
        </div>

        <div className="flex flex-col gap-1">
          {BOSS_PRESETS.map((preset) => {
            const active =
              enemyLevel === preset.enemyLevel &&
              enemyLightningResist === preset.enemyLightningResist;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setConfigValue('enemyLevel', preset.enemyLevel);
                  setConfigValue('enemyLightningResist', preset.enemyLightningResist);
                }}
                className={`rounded border px-2 py-1 text-left text-[11px] transition ${
                  active
                    ? 'border-amber-500/60 bg-amber-500/15 font-semibold text-amber-200'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <label className="space-y-1">
            <span className="block text-[10px] font-medium text-zinc-400">
              Enemy Level
            </span>
            <input
              type="number"
              min={1}
              max={100}
              value={enemyLevel}
              onChange={(e) => {
                const v = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                setConfigValue('enemyLevel', v);
              }}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-100"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-medium text-zinc-400">
              Enemy Lightning Res (%)
            </span>
            <input
              type="number"
              min={-200}
              max={90}
              value={enemyLightningResist}
              onChange={(e) => {
                const v = Math.max(-200, Math.min(90, Number(e.target.value) || 0));
                setConfigValue('enemyLightningResist', v);
              }}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-100"
            />
          </label>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium text-zinc-400">
              Player Elemental Resist Penalty
            </span>
            <span className="font-mono text-[10px] text-zinc-300">
              {resistancePenalty}%
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[0, -30, -60].map((penalty) => (
              <button
                key={penalty}
                type="button"
                onClick={() => setConfigValue('resistancePenalty', penalty)}
                className={`rounded border px-2 py-1 font-mono text-[10px] transition ${
                  resistancePenalty === penalty
                    ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {penalty}%
              </button>
            ))}
          </div>
        </div>

        {/* Elemental Exposure Toggles */}
        <div className="space-y-1 pt-1">
          <span className="block text-[10px] font-medium text-zinc-400">
            Enemy Elemental Exposure (-20% Res)
          </span>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                {
                  pobKey: 'conditionEnemyFireExposure',
                  legacyKey: 'enemyFireExposure',
                  label: 'Fire',
                  activeCls: 'border-rose-500/60 bg-rose-500/15 text-rose-200',
                },
                {
                  pobKey: 'conditionEnemyColdExposure',
                  legacyKey: 'enemyColdExposure',
                  label: 'Cold',
                  activeCls: 'border-sky-500/60 bg-sky-500/15 text-sky-200',
                },
                {
                  pobKey: 'conditionEnemyLightningExposure',
                  legacyKey: 'enemyLightningExposure',
                  label: 'Lightning',
                  activeCls: 'border-amber-500/60 bg-amber-500/15 text-amber-200',
                },
              ] as const
            ).map((exp) => {
              const active = Boolean(cfg[exp.pobKey] ?? cfg[exp.legacyKey]);
              return (
                <button
                  key={exp.pobKey}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setConfigValue(exp.pobKey, !active)}
                  className={`rounded border px-2 py-1 text-[10px] font-medium transition ${
                    active
                      ? exp.activeCls
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {exp.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Combat Buffs & Charges */}
      <section className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
        <div className="flex items-center gap-1.5 border-b border-zinc-800 pb-1.5">
          <Sliders className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
            Combat Buffs & Charges
          </h2>
        </div>

        <div className="space-y-1.5">
          {COMBAT_BUFF_TOGGLES.map((item) => {
            const checked = Boolean(cfg[item.key]);
            return (
              <label
                key={item.key}
                className={`flex cursor-pointer items-start gap-2 rounded border p-2 transition ${
                  checked
                    ? 'border-sky-500/40 bg-sky-950/25 text-zinc-100'
                    : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setConfigValue(item.key, e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900 text-amber-500 focus:ring-amber-400"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium leading-tight">{item.label}</div>
                  <div className="mt-0.5 text-[10px] leading-snug text-zinc-400">
                    {item.description}
                  </div>
                </div>
              </label>
            );
          })}

          {/* Rage Count Control (PoB native multiplierRage, default cap 30) */}
          <div className="flex items-center justify-between gap-2 rounded border border-zinc-800/80 bg-zinc-950/60 p-2">
            <div>
              <div className="text-[11px] font-medium text-zinc-200">Rage Stacks</div>
              <div className="text-[10px] text-zinc-400">
                1% more Attack Damage per Rage (max {snapshot?.maxRage ?? 30})
              </div>
            </div>
            <div className="flex items-center gap-1">
              <input
                type="number"
                aria-label="Rage Stacks"
                min={0}
                max={snapshot?.maxRage ?? 30}
                value={
                  typeof cfg['multiplierRage'] === 'number'
                    ? cfg['multiplierRage']
                    : typeof cfg['rage'] === 'number'
                      ? cfg['rage']
                      : 0
                }
                onChange={(e) => {
                  const maxR = snapshot?.maxRage ?? 30;
                  const v = Math.max(0, Math.min(maxR, Math.round(Number(e.target.value) || 0)));
                  setConfigValue('multiplierRage', v);
                }}
                className="w-12 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-center font-mono text-[11px] text-amber-200 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setConfigValue('multiplierRage', snapshot?.maxRage ?? 30)}
                className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                Max
              </button>
            </div>
          </div>
        </div>

        {/* Active Global Effects & Curses */}
        {snapshot && (snapshot.activeBuffs.length > 0 || snapshot.activeCurses.length > 0) && (
          <div className="space-y-1 border-t border-zinc-800/80 pt-2">
            <span className="block text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
              Active Global Effects
            </span>
            <div className="flex flex-wrap gap-1">
              {snapshot.activeBuffs.map((b) => (
                <span
                  key={`buff-${b}`}
                  className="rounded border border-emerald-500/40 bg-emerald-950/30 px-1.5 py-0.5 text-[10px] text-emerald-200"
                >
                  {b}
                </span>
              ))}
              {snapshot.activeCurses.map((c) => (
                <span
                  key={`curse-${c}`}
                  className="rounded border border-purple-500/40 bg-purple-950/30 px-1.5 py-0.5 text-[10px] text-purple-200"
                >
                  Curse: {c}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Skill & Ailment Assumptions (Phase 5) */}
      <section className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
        <div className="flex items-center gap-1.5 border-b border-zinc-800 pb-1.5">
          <Sliders className="h-3.5 w-3.5 text-purple-400" aria-hidden="true" />
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
            Skill & Ailment Assumptions
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-[10px] font-medium text-zinc-400">
              Spark Hits / Cast
            </span>
            <input
              type="number"
              min={1}
              max={20}
              value={typeof cfg['sparkHitsPerCast'] === 'number' ? cfg['sparkHitsPerCast'] : 1}
              onChange={(e) => {
                const v = Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1)));
                setConfigValue('sparkHitsPerCast', v);
              }}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-100"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[10px] font-medium text-zinc-400">
              Orb of Storms Hits/s
            </span>
            <input
              type="number"
              min={0}
              max={30}
              step={0.5}
              value={
                typeof cfg['orbOfStormsTriggerRate'] === 'number'
                  ? cfg['orbOfStormsTriggerRate']
                  : 0
              }
              onChange={(e) => {
                const v = Math.max(0, Math.min(30, Number(e.target.value) || 0));
                setConfigValue('orbOfStormsTriggerRate', v);
              }}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-100"
            />
          </label>
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded border border-zinc-800/80 bg-zinc-950/60 p-2 text-zinc-300 hover:border-zinc-700">
          <input
            type="checkbox"
            checked={Boolean(cfg['enemyIsMoving'])}
            onChange={(e) => setConfigValue('enemyIsMoving', e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900"
          />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium leading-tight">Enemy is Moving</div>
            <div className="mt-0.5 text-[10px] leading-snug text-zinc-400">
              Doubles Bleed DPS against moving targets.
            </div>
          </div>
        </label>
      </section>

      {/* Unsupported / Unparsed Modifier Warnings */}
      <section className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-1.5">
          <div className="flex items-center gap-1.5">
            {unsupportedCount > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            )}
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              Unparsed Modifiers
            </h2>
          </div>
          <span
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
              unsupportedCount > 0
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {unsupportedCount}
          </span>
        </div>

        {unsupportedCount === 0 ? (
          <div className="flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-950/20 p-2 text-[11px] text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            <span>All active passive, item, and skill lines were parsed.</span>
          </div>
        ) : (
          <div className="space-y-1.5">
            <p className="text-[10px] leading-relaxed text-amber-200/80">
              The lines below are tracked explicitly rather than silently ignored, and do not
              currently contribute to DPS or defence calculations:
            </p>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
              {groupedUnsupported.map(([source, entries]) => (
                <div
                  key={source}
                  className="rounded border border-amber-500/30 bg-amber-950/20 p-2"
                >
                  <div className="mb-1 text-[10px] font-semibold text-amber-300">
                    {source} ({entries.length})
                  </div>
                  <ul className="list-inside list-disc space-y-0.5 font-mono text-[10px] text-amber-100/90">
                    {entries.map((entry, idx) => (
                      <li key={`${source}-${idx}`}>{entry.line}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
