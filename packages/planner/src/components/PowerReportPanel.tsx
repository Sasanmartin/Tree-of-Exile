import React, { useMemo, useState } from 'react';
import {
  type NodeDeltaCandidate,
  type PassiveNode,
  type PassiveTreePack,
  type SkillsPack,
  type ItemsPack,
  calculateNodeDeltas,
  getActiveAscendancy,
  getActiveClass,
  getAllocationPath,
} from '@poe2/core';
import {
  Crosshair,
  Flame,
  Loader2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Platform } from '../platform';
import { useBuildStore } from '../store/buildStore';
import {
  type PowerNodeScore,
  type PowerReportMetric,
  useUiStore,
} from '../store/uiStore';

export interface PowerReportPanelProps {
  tree: PassiveTreePack;
  skills?: SkillsPack | null;
  itemsPack?: ItemsPack | null;
  platform: Platform;
}

type CandidateScope = 'keystones_notables' | 'nearby';

const METRIC_OPTIONS: ReadonlyArray<{ id: PowerReportMetric; label: string }> = [
  { id: 'dps', label: 'DPS' },
  { id: 'ehp', label: 'EHP' },
  { id: 'life', label: 'Life' },
  { id: 'es', label: 'ES' },
  { id: 'mana', label: 'Mana' },
];

const MAX_SCAN_CANDIDATES = 240;
const MAX_DISPLAY_ROWS = 60;

function readScoreMetric(
  score: PowerNodeScore,
  metric: PowerReportMetric,
): number {
  switch (metric) {
    case 'dps':
      return score.dpsDelta;
    case 'ehp':
      return score.ehpDelta;
    case 'life':
      return score.lifeDelta;
    case 'es':
      return score.esDelta;
    case 'mana':
      return score.manaDelta;
  }
}

function formatGain(val: number, metric: PowerReportMetric): string {
  const digits = metric === 'dps' && Math.abs(val) < 100 ? 1 : 0;
  const rounded = digits > 0 ? Number(val.toFixed(digits)) : Math.round(val);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toLocaleString('en-US')}`;
}

export const PowerReportPanel: React.FC<PowerReportPanelProps> = ({
  tree,
  skills,
  itemsPack,
  platform,
}) => {
  const build = useBuildStore((s) => s.build);
  const allocateNode = useBuildStore((s) => s.allocateNode);

  const allocMode = useUiStore((s) => s.allocMode);
  const defaultAttribute = useUiStore((s) => s.defaultAttribute);
  const powerReportMetric = useUiStore((s) => s.powerReportMetric);
  const powerHeatmapEnabled = useUiStore((s) => s.powerHeatmapEnabled);
  const powerNodeScores = useUiStore((s) => s.powerNodeScores);
  const setPowerReportMetric = useUiStore((s) => s.setPowerReportMetric);
  const setPowerHeatmapEnabled = useUiStore((s) => s.setPowerHeatmapEnabled);
  const setPowerNodeScores = useUiStore((s) => s.setPowerNodeScores);
  const clearPowerNodeScores = useUiStore((s) => s.clearPowerNodeScores);
  const setHoveredNode = useUiStore((s) => s.setHoveredNode);
  const focusCameraOn = useUiStore((s) => s.focusCameraOn);

  const [scope, setScope] = useState<CandidateScope>('keystones_notables');
  const [sortPerPoint, setSortPerPoint] = useState(true);
  const [running, setRunning] = useState(false);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [lastEvaluatedCount, setLastEvaluatedCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeSpec = build.specs[build.activeSpec] ?? build.specs[0]!;
  const activeClass = useMemo(
    () => getActiveClass(tree, activeSpec),
    [tree, activeSpec],
  );
  const activeAsc = useMemo(
    () => getActiveAscendancy(tree, activeSpec, activeClass),
    [tree, activeSpec, activeClass],
  );

  const handleRunReport = async () => {
    if (!skills || !activeSpec) return;
    setRunning(true);
    setErrorMsg(null);
    const startMs = performance.now();

    try {
      const allocated = new Set(activeSpec.nodes);
      const secondaryAscName =
        activeSpec.secondaryAscendancyId > 0
          ? tree.secondaryAscendancies[activeSpec.secondaryAscendancyId - 1]
          : undefined;

      const reachable: Array<{ node: PassiveNode; path: number[] }> = [];

      for (const node of Object.values(tree.nodes)) {
        if (
          node.type === 'OnlyImage' ||
          node.isOnlyImage ||
          node.type === 'ClassStart' ||
          node.type === 'AscendClassStart' ||
          node.isAscendancyStart ||
          allocated.has(node.id)
        ) {
          continue;
        }

        if (node.ascendancyName) {
          const matchesPrimary =
            (activeAsc &&
              (node.ascendancyName === activeAsc.name ||
                node.ascendancyName === activeAsc.id ||
                node.ascendancyName === activeAsc.internalId)) ||
            (activeSpec.ascendancyId &&
              node.ascendancyName === activeSpec.ascendancyId) ||
            (secondaryAscName && node.ascendancyName === secondaryAscName);
          if (!matchesPrimary) continue;
        }

        const isNotableOrKeystone =
          node.isNotable ||
          node.type === 'Notable' ||
          node.isKeystone ||
          node.type === 'Keystone';

        if (scope === 'keystones_notables' && !isNotableOrKeystone) {
          continue;
        }

        const path = getAllocationPath(tree, activeSpec, node.id, allocMode);
        if (path.length === 0) continue;
        if (scope === 'nearby' && path.length > 4) continue;

        reachable.push({ node, path });
      }

      reachable.sort((a, b) => a.path.length - b.path.length);
      const trimmed = reachable.slice(0, MAX_SCAN_CANDIDATES);

      const candidates: NodeDeltaCandidate[] = trimmed.map(({ node, path }) => ({
        nodeId: node.id,
        action: 'add',
        pathNodeIds: path,
      }));

      const pathLenById = new Map<number, number>(
        trimmed.map(({ node, path }) => [node.id, path.length]),
      );

      const report = platform.calc?.calculateNodeDeltas
        ? await platform.calc.calculateNodeDeltas(
            build,
            candidates,
            tree,
            skills,
            itemsPack ?? undefined,
          )
        : calculateNodeDeltas(
            build,
            candidates,
            tree,
            skills,
            itemsPack ?? undefined,
          );

      const nextScores: Record<number, PowerNodeScore> = {};
      for (const res of report.results) {
        nextScores[res.nodeId] = {
          nodeId: res.nodeId,
          pathLength: pathLenById.get(res.nodeId) ?? 1,
          dpsDelta: res.dpsDelta,
          ehpDelta: res.ehpDelta,
          lifeDelta: res.lifeDelta,
          esDelta: res.esDelta,
          manaDelta: res.manaDelta,
        };
      }

      setPowerNodeScores(nextScores);
      setPowerHeatmapEnabled(true);
      setLastEvaluatedCount(report.results.length);
      setLastDurationMs(Math.round(performance.now() - startMs));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to evaluate Power Report.',
      );
    } finally {
      setRunning(false);
    }
  };

  const rankedEntries = useMemo(() => {
    const rows = Object.values(powerNodeScores)
      .map((score) => {
        const node = tree.nodes[String(score.nodeId)];
        if (!node) return null;
        const totalGain = readScoreMetric(score, powerReportMetric);
        const perPoint = totalGain / Math.max(1, score.pathLength);
        return { score, node, totalGain, perPoint };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null && r.totalGain > 0);

    rows.sort((a, b) =>
      sortPerPoint ? b.perPoint - a.perPoint : b.totalGain - a.totalGain,
    );
    return rows.slice(0, MAX_DISPLAY_ROWS);
  }, [powerNodeScores, tree.nodes, powerReportMetric, sortPerPoint]);

  const hasScores = Object.keys(powerNodeScores).length > 0;

  return (
    <div className="flex flex-col gap-3 p-3 text-xs text-zinc-200">
      <section className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2.5">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
          <div className="flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              Power Report & Heatmap
            </h2>
          </div>
          {hasScores && (
            <button
              type="button"
              onClick={() => {
                clearPowerNodeScores();
                setPowerHeatmapEnabled(false);
              }}
              aria-label="Clear power report"
              className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-red-500/40 hover:text-red-300"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Metric selector */}
        <div className="space-y-1">
          <span className="block text-[10px] font-medium text-zinc-400">
            Rank Metric
          </span>
          <div className="grid grid-cols-5 gap-1">
            {METRIC_OPTIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPowerReportMetric(m.id)}
                className={`rounded border py-1 text-[10px] font-semibold transition ${
                  powerReportMetric === m.id
                    ? 'border-orange-500/60 bg-orange-500/20 text-orange-200'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scope selector */}
        <div className="space-y-1">
          <span className="block text-[10px] font-medium text-zinc-400">
            Candidate Scope
          </span>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setScope('keystones_notables')}
              className={`rounded border px-2 py-1 text-[10px] font-medium transition ${
                scope === 'keystones_notables'
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Notables & Keystones
            </button>
            <button
              type="button"
              onClick={() => setScope('nearby')}
              className={`rounded border px-2 py-1 text-[10px] font-medium transition ${
                scope === 'nearby'
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Nearby (≤ 4 pts)
            </button>
          </div>
        </div>

        {/* Toggles */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-zinc-300">
            <input
              type="checkbox"
              checked={sortPerPoint}
              onChange={(e) => setSortPerPoint(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900"
            />
            <span>Sort per point</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-zinc-300">
            <input
              type="checkbox"
              checked={powerHeatmapEnabled}
              onChange={(e) => setPowerHeatmapEnabled(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900"
            />
            <span>Tree heatmap</span>
          </label>
        </div>

        <button
          type="button"
          disabled={running || !skills}
          onClick={() => void handleRunReport()}
          className="inline-flex min-h-8 w-full items-center justify-center gap-1.5 rounded border border-orange-500/60 bg-orange-500/20 px-3 py-1.5 text-xs font-semibold text-orange-100 transition hover:bg-orange-500/30 disabled:opacity-50"
        >
          {running ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Evaluating Nodes in Worker Pool...</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Run Power Report</span>
            </>
          )}
        </button>

        {lastDurationMs !== null && (
          <p className="text-[10px] text-zinc-400">
            Evaluated <span className="font-mono text-zinc-200">{lastEvaluatedCount}</span>{' '}
            nodes in <span className="font-mono text-emerald-300">{lastDurationMs} ms</span>.
          </p>
        )}

        {errorMsg && (
          <p role="alert" className="text-[11px] text-red-400">
            {errorMsg}
          </p>
        )}
      </section>

      {/* Ranked Results */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          <span>Top Nodes ({rankedEntries.length})</span>
          <span>{sortPerPoint ? 'Gain / Pt' : 'Total Gain'}</span>
        </div>

        {!hasScores ? (
          <div className="rounded border border-dashed border-zinc-800 p-4 text-center text-[11px] text-zinc-500">
            Click &quot;Run Power Report&quot; to rank passive upgrades across your worker
            pool and illuminate high-value nodes on the tree.
          </div>
        ) : rankedEntries.length === 0 ? (
          <div className="rounded border border-zinc-800 bg-zinc-900/40 p-3 text-center text-[11px] text-zinc-400">
            No reachable nodes increased {powerReportMetric.toUpperCase()}. Try another
            metric or scope.
          </div>
        ) : (
          <ul className="space-y-1">
            {rankedEntries.map(({ score, node, totalGain, perPoint }) => (
              <li
                key={node.id}
                onMouseEnter={() => setHoveredNode(node.id, null)}
                onMouseLeave={() => setHoveredNode(null, null)}
                className="rounded border border-zinc-800/80 bg-zinc-900/60 p-2 hover:border-zinc-700"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-amber-100">
                      {node.name || `Node #${node.id}`}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                      {score.pathLength} pt{score.pathLength === 1 ? '' : 's'} · Total{' '}
                      <span className="text-emerald-300">
                        {formatGain(totalGain, powerReportMetric)}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] font-semibold text-emerald-400">
                    {formatGain(sortPerPoint ? perPoint : totalGain, powerReportMetric)}
                    {sortPerPoint && <span className="text-[9px] text-zinc-400">/pt</span>}
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      focusCameraOn(node.x, node.y, 0.28);
                      setHoveredNode(node.id, null);
                    }}
                    className="inline-flex min-h-6 items-center gap-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    <Crosshair className="h-3 w-3" aria-hidden="true" />
                    <span>Focus</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      allocateNode(tree, node.id, allocMode, defaultAttribute)
                    }
                    className="inline-flex min-h-6 items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Allocate</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
