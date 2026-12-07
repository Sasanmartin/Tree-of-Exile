import React, { useMemo, useState } from 'react';
import {
  SkillType,
  type CalcSnapshot,
  type GemDef,
  type SkillStatSet,
  type SkillsPack,
} from '@poe2/core';
import {
  Plus,
  Trash2,
  Sparkles,
  Zap,
  CheckCircle2,
  Circle,
  Search,
  Sliders,
  Layers,
} from 'lucide-react';
import { useBuildStore } from '../store/buildStore';

export interface SkillsPanelProps {
  skills: SkillsPack;
  snapshot?: CalcSnapshot | null;
}

interface CategorizedGem {
  gem: GemDef;
  isSupport: boolean;
  colorClass: string;
}

function getGemColorClass(gem: GemDef): string {
  if (gem.reqInt >= gem.reqStr && gem.reqInt >= gem.reqDex && gem.reqInt > 0) {
    return 'text-sky-300 border-sky-500/40 bg-sky-950/40';
  }
  if (gem.reqDex >= gem.reqStr && gem.reqDex > 0) {
    return 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40';
  }
  if (gem.reqStr > 0) {
    return 'text-rose-300 border-rose-500/40 bg-rose-950/40';
  }
  return 'text-amber-200 border-amber-500/40 bg-amber-950/40';
}

export const SkillsPanel: React.FC<SkillsPanelProps> = ({ skills, snapshot }) => {
  const build = useBuildStore((s) => s.build);
  const setMainSocketGroup = useBuildStore((s) => s.setMainSocketGroup);
  const setActiveWeaponSet = useBuildStore((s) => s.setActiveWeaponSet);
  const addSkillGroup = useBuildStore((s) => s.addSkillGroup);
  const removeSkillGroup = useBuildStore((s) => s.removeSkillGroup);
  const updateSkillGroup = useBuildStore((s) => s.updateSkillGroup);
  const addGemToGroup = useBuildStore((s) => s.addGemToGroup);
  const updateGemInGroup = useBuildStore((s) => s.updateGemInGroup);
  const removeGemFromGroup = useBuildStore((s) => s.removeGemFromGroup);
  const setConfigValue = useBuildStore((s) => s.setConfigValue);

  const [addingToGroupIndex, setAddingToGroupIndex] = useState<number | null>(null);
  const [gemFilterTab, setGemFilterTab] = useState<'all' | 'active' | 'support'>('all');
  const [gemSearchQuery, setGemSearchQuery] = useState('');

  const activeSkillSet = build.skillSets[build.activeSkillSet] ?? build.skillSets[0];
  const groups = activeSkillSet?.groups ?? [];

  const catalogGems = useMemo<CategorizedGem[]>(() => {
    const entries: CategorizedGem[] = [];
    for (const gem of Object.values(skills.gems)) {
      const skillDef = skills.skills[gem.grantedEffectId];
      const isSupport = Boolean(skillDef?.support || gem.tags?.support || gem.tags?.Support);
      entries.push({
        gem,
        isSupport,
        colorClass: getGemColorClass(gem),
      });
    }
    return entries.sort((a, b) => {
      if (a.isSupport !== b.isSupport) {
        return a.isSupport ? 1 : -1;
      }
      return a.gem.name.localeCompare(b.gem.name);
    });
  }, [skills]);

  const filteredCatalog = useMemo(() => {
    const q = gemSearchQuery.trim().toLowerCase();
    return catalogGems.filter((item) => {
      if (gemFilterTab === 'active' && item.isSupport) return false;
      if (gemFilterTab === 'support' && !item.isSupport) return false;
      if (!q) return true;
      return (
        item.gem.name.toLowerCase().includes(q) ||
        (item.gem.tagString ?? '').toLowerCase().includes(q) ||
        item.gem.id.toLowerCase().includes(q)
      );
    });
  }, [catalogGems, gemFilterTab, gemSearchQuery]);

  const resolveGemMeta = (gemInstance: {
    gemId?: string;
    skillId?: string;
    nameSpec?: string;
  }) => {
    const resolveStatSets = (
      grantedEffectId: string | undefined,
      gemDef?: GemDef,
    ): SkillStatSet[] => {
      if (!grantedEffectId) return [];
      const skillDef = skills.skills[grantedEffectId];
      if (!skillDef) return [];
      if (
        skillDef.skillTypes?.[SkillType.CrossbowAmmoSkill] &&
        gemDef?.additionalGrantedEffectIds?.length
      ) {
        const boltDef = skills.skills[gemDef.additionalGrantedEffectIds[0]!];
        if (boltDef?.statSets) {
          return boltDef.statSets;
        }
      }
      return skillDef.statSets ?? [];
    };

    if (gemInstance.gemId && skills.gems[gemInstance.gemId]) {
      const def = skills.gems[gemInstance.gemId]!;
      const skillDef = skills.skills[def.grantedEffectId];
      return {
        name: def.name,
        isSupport: Boolean(skillDef?.support || def.tags?.support),
        tags: def.tagString,
        colorClass: getGemColorClass(def),
        statSets: resolveStatSets(def.grantedEffectId, def),
      };
    }
    if (gemInstance.skillId && skills.skills[gemInstance.skillId]) {
      const skillDef = skills.skills[gemInstance.skillId]!;
      return {
        name: skillDef.name || gemInstance.nameSpec || gemInstance.skillId,
        isSupport: Boolean(skillDef.support),
        tags: skillDef.support ? 'Support' : 'Spell',
        colorClass: 'text-sky-300 border-sky-500/40 bg-sky-950/40',
        statSets: resolveStatSets(gemInstance.skillId),
      };
    }
    const byName = Object.values(skills.gems).find(
      (g) => g.name.toLowerCase() === (gemInstance.nameSpec ?? '').toLowerCase(),
    );
    if (byName) {
      const skillDef = skills.skills[byName.grantedEffectId];
      return {
        name: byName.name,
        isSupport: Boolean(skillDef?.support || byName.tags?.support),
        tags: byName.tagString,
        colorClass: getGemColorClass(byName),
        statSets: resolveStatSets(byName.grantedEffectId, byName),
      };
    }
    return {
      name: gemInstance.nameSpec || gemInstance.skillId || gemInstance.gemId || 'Unknown Gem',
      isSupport: false,
      tags: '',
      colorClass: 'text-slate-300 border-slate-700 bg-slate-900',
      statSets: [] as SkillStatSet[],
    };
  };

  const handleAddGem = (groupIndex: number, item: CategorizedGem) => {
    addGemToGroup(groupIndex, {
      gemId: item.gem.id,
      skillId: item.gem.grantedEffectId,
      nameSpec: item.gem.name,
      level: 1,
      quality: 0,
      enabled: true,
    });
  };

  const arcInfused = Boolean(build.config.ArcLightningInfused);
  const enemyIsShocked = Boolean(build.config.enemyIsShocked);
  const usePowerCharges = Boolean(build.config.usePowerCharges);
  const arcaneSurge = Boolean(build.config.arcaneSurge);
  const enemyLightningResist =
    typeof build.config.enemyLightningResist === 'number'
      ? build.config.enemyLightningResist
      : 0;

  return (
    <div className="flex flex-col gap-3 p-3 text-slate-200">
      {/* Combat Configuration Box */}
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300/90">
            <Sliders className="h-3.5 w-3.5" />
            Combat Configuration
          </span>
          <span className="text-[10px] text-slate-500">Live Calc Toggles</span>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          <label className="flex cursor-pointer items-center justify-between rounded border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-xs transition hover:border-sky-500/40">
            <div className="flex items-center gap-2">
              <Zap className="h-3.5 w-3.5 text-sky-400" />
              <div>
                <div className="font-medium text-slate-200">Arc Lightning Infused</div>
                <div className="text-[10px] text-slate-400">200% more damage, +6 chains</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={arcInfused}
              onChange={(e) => setConfigValue('ArcLightningInfused', e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-sky-500 focus:ring-0"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-xs transition hover:border-amber-500/40">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <div>
                <div className="font-medium text-slate-200">Enemy is Shocked</div>
                <div className="text-[10px] text-slate-400">+20% base increased damage taken</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={enemyIsShocked}
              onChange={(e) => setConfigValue('enemyIsShocked', e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
            />
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex cursor-pointer items-center justify-between rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1.5 text-xs transition hover:border-sky-500/40">
              <span className="font-medium text-slate-200">Power Charges</span>
              <input
                type="checkbox"
                checked={usePowerCharges}
                onChange={(e) => setConfigValue('usePowerCharges', e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-sky-500 focus:ring-0"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1.5 text-xs transition hover:border-indigo-500/40">
              <span className="font-medium text-slate-200">Arcane Surge</span>
              <input
                type="checkbox"
                checked={arcaneSurge}
                onChange={(e) => setConfigValue('arcaneSurge', e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-indigo-500 focus:ring-0"
              />
            </label>
          </div>

          <div className="flex items-center justify-between rounded border border-slate-800/80 bg-slate-950/60 px-2.5 py-1 text-xs">
            <span className="text-slate-400">Enemy Lightning Resist (%)</span>
            <input
              type="number"
              min={-200}
              max={100}
              value={enemyLightningResist}
              onChange={(e) =>
                setConfigValue('enemyLightningResist', Number(e.target.value) || 0)
              }
              className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-right font-mono text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Socket Groups Header */}
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <Layers className="h-3.5 w-3.5 text-amber-400" />
          Socket Groups ({groups.length})
        </span>
        <button
          type="button"
          onClick={() =>
            addSkillGroup({
              label: `Skill Group ${groups.length + 1}`,
              enabled: true,
              gems: [],
            })
          }
          className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Group
        </button>
      </div>

      {/* Socket Groups List */}
      <div className="flex flex-col gap-3">
        {groups.map((group, groupIndex) => {
          const isMainGroup = build.mainSocketGroup === groupIndex + 1;
          const isPickerOpen = addingToGroupIndex === groupIndex;

          return (
            <div
              key={groupIndex}
              className={`rounded-lg border transition ${
                isMainGroup
                  ? 'border-amber-500/60 bg-slate-900/90 shadow-sm shadow-amber-950/30'
                  : 'border-slate-800 bg-slate-900/50'
              }`}
            >
              {/* Group Top Bar */}
              <div className="flex flex-col gap-1.5 border-b border-slate-800/80 px-2.5 py-2">
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMainSocketGroup(groupIndex + 1);
                      if (group.weaponSet === 1 || group.weaponSet === 2) {
                        setActiveWeaponSet(group.weaponSet);
                      }
                    }}
                    title={isMainGroup ? 'Main Active Skill Group' : 'Set as Main Skill Group'}
                    className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition ${
                      isMainGroup
                        ? 'bg-amber-500/25 text-amber-200 border border-amber-500/50'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isMainGroup ? (
                      <CheckCircle2 className="h-3 w-3 text-amber-400" />
                    ) : (
                      <Circle className="h-3 w-3 text-slate-500" />
                    )}
                    {isMainGroup ? 'Main' : `#${groupIndex + 1}`}
                  </button>

                  <input
                    type="text"
                    value={group.label ?? ''}
                    placeholder={`Socket Group ${groupIndex + 1}`}
                    onChange={(e) => updateSkillGroup(groupIndex, { label: e.target.value })}
                    className="min-w-0 flex-1 rounded bg-transparent px-1.5 py-0.5 text-xs font-semibold text-slate-100 placeholder-slate-500 focus:bg-slate-950 focus:outline-none focus:ring-1 focus:ring-amber-500/50"
                  />

                  {groups.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSkillGroup(groupIndex)}
                      title="Delete Socket Group"
                      className="shrink-0 rounded p-1 text-slate-500 transition hover:bg-rose-950/60 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div
                    role="group"
                    aria-label={`${group.label || `Group ${groupIndex + 1}`} Weapon Set`}
                    title="Bind skill group to Weapon Set I, Set II, or follow active toolbar set (Auto)"
                    className="inline-flex items-center overflow-hidden rounded border border-slate-700 bg-slate-950"
                  >
                    {(['auto', 1, 2] as const).map((wsOption) => {
                      const currentWs = group.weaponSet ?? 'auto';
                      const isSelected = currentWs === wsOption;
                      const label = wsOption === 'auto' ? 'Auto' : wsOption === 1 ? 'I' : 'II';
                      const activeColors =
                        wsOption === 1
                          ? 'bg-red-500/25 text-red-200 font-bold'
                          : wsOption === 2
                            ? 'bg-emerald-500/25 text-emerald-200 font-bold'
                            : 'bg-amber-500/25 text-amber-200 font-semibold';
                      return (
                        <button
                          key={String(wsOption)}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            updateSkillGroup(groupIndex, { weaponSet: wsOption });
                            if (isMainGroup && (wsOption === 1 || wsOption === 2)) {
                              setActiveWeaponSet(wsOption);
                            }
                          }}
                          className={`px-1.5 py-0.5 text-[10px] transition ${
                            isSelected
                              ? activeColors
                              : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      className="flex cursor-pointer items-center gap-1 text-[10px] text-emerald-300/90"
                      title="Include this skill group in Multi-Skill Full DPS"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(group.includeInFullDPS)}
                        onChange={(e) =>
                          updateSkillGroup(groupIndex, { includeInFullDPS: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-emerald-500 focus:ring-0"
                      />
                      Full
                    </label>

                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={group.groupCount ?? 1}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(99, Number(e.target.value) || 1));
                        updateSkillGroup(groupIndex, { groupCount: val });
                      }}
                      aria-label={`${group.label || `Group ${groupIndex + 1}`} Count`}
                      title="Skill / Minion / Totem Count for Full DPS"
                      className="w-10 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-center font-mono text-[10px] text-slate-200 focus:border-amber-500 focus:outline-none"
                    />

                    <label
                      className="flex cursor-pointer items-center gap-1 text-[10px] text-slate-400"
                      title="Enable/Disable entire socket group"
                    >
                      <input
                        type="checkbox"
                        checked={group.enabled}
                        onChange={(e) =>
                          updateSkillGroup(groupIndex, { enabled: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-amber-500 focus:ring-0"
                      />
                      On
                    </label>
                  </div>
                </div>
              </div>

              {/* Gems in Group */}
              <div className="flex flex-col gap-1.5 p-2">
                {group.gems.length === 0 ? (
                  <div className="rounded border border-dashed border-slate-800 py-3 text-center text-xs text-slate-500">
                    No gems socketed in this group.
                  </div>
                ) : (
                  group.gems.map((gem, gemIndex) => {
                    const meta = resolveGemMeta(gem);
                    return (
                      <div
                        key={`${gem.gemId ?? gem.skillId ?? gemIndex}-${gemIndex}`}
                        className={`flex flex-col gap-1.5 rounded border p-2 transition ${
                          gem.enabled
                            ? 'border-slate-800 bg-slate-950/80'
                            : 'border-slate-800/40 bg-slate-950/30 opacity-60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={gem.enabled}
                              onChange={(e) =>
                                updateGemInGroup(groupIndex, gemIndex, {
                                  enabled: e.target.checked,
                                })
                              }
                              className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
                            />
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${meta.colorClass}`}
                            >
                              {meta.isSupport ? 'SUP' : 'ACT'}
                            </span>
                            <div className="truncate">
                              <div className="truncate text-xs font-semibold text-slate-100">
                                {meta.name}
                              </div>
                              {meta.tags && (
                                <div className="truncate text-[10px] text-slate-500">
                                  {meta.tags}
                                </div>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeGemFromGroup(groupIndex, gemIndex)}
                            title="Remove Gem"
                            className="shrink-0 rounded p-1 text-slate-500 transition hover:bg-rose-950/60 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Level & Quality Controls */}
                        <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400">Lv</span>
                            <input
                              type="number"
                              min={1}
                              max={40}
                              value={gem.level}
                              onChange={(e) => {
                                const val = Math.max(
                                  1,
                                  Math.min(40, Number(e.target.value) || 1),
                                );
                                updateGemInGroup(groupIndex, gemIndex, { level: val });
                              }}
                              aria-label={`${meta.name} Level`}
                              className="w-12 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-center font-mono text-xs text-amber-200 focus:border-amber-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateGemInGroup(groupIndex, gemIndex, {
                                  level: gem.level === 20 ? 1 : 20,
                                })
                              }
                              className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-slate-700 hover:text-slate-200"
                            >
                              {gem.level === 20 ? 'Lv1' : 'Lv20'}
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400">Qual</span>
                            <input
                              type="number"
                              min={0}
                              max={23}
                              value={gem.quality}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Math.min(23, Number(e.target.value) || 0),
                                );
                                updateGemInGroup(groupIndex, gemIndex, { quality: val });
                              }}
                              aria-label={`${meta.name} Quality`}
                              className="w-12 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-center font-mono text-xs text-sky-200 focus:border-sky-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateGemInGroup(groupIndex, gemIndex, {
                                  quality: gem.quality === 20 ? 0 : 20,
                                })
                              }
                              className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-slate-700 hover:text-slate-200"
                            >
                              {gem.quality === 20 ? '0%' : '20%'}
                            </button>
                          </div>
                        </div>

                        {/* StatSet / Part Selector for multi-part active skills */}
                        {!meta.isSupport && meta.statSets.length > 1 && (
                          <div className="flex items-center justify-between gap-2 border-t border-slate-800/60 pt-1 text-[11px]">
                            <span className="shrink-0 text-slate-400">Part</span>
                            <select
                              value={Math.min(
                                meta.statSets.length,
                                Math.max(1, gem.statSetIndex ?? 1),
                              )}
                              onChange={(e) =>
                                updateGemInGroup(groupIndex, gemIndex, {
                                  statSetIndex: Number(e.target.value),
                                })
                              }
                              aria-label={`${meta.name} Part`}
                              className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-xs text-amber-200 focus:border-amber-500 focus:outline-none"
                            >
                              {meta.statSets.map((ss, ssIdx) => (
                                <option key={`${ss.label || 'part'}-${ssIdx + 1}`} value={ssIdx + 1}>
                                  {ss.label || `Part ${ssIdx + 1}`}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {/* Add Gem Toggle / Drawer */}
                <button
                  type="button"
                  onClick={() =>
                    setAddingToGroupIndex(isPickerOpen ? null : groupIndex)
                  }
                  className="mt-1 flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-slate-700 bg-slate-900/60 py-1.5 text-xs font-medium text-slate-300 transition hover:border-amber-500/50 hover:text-amber-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isPickerOpen ? 'Close Gem Picker' : 'Add Skill or Support Gem'}
                </button>

                {isPickerOpen && (
                  <div className="mt-1 flex flex-col gap-2 rounded border border-slate-700/80 bg-slate-950 p-2">
                    <div className="flex items-center gap-1">
                      {(['all', 'active', 'support'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setGemFilterTab(tab)}
                          className={`flex-1 rounded py-1 text-[10px] font-semibold uppercase tracking-wider transition ${
                            gemFilterTab === tab
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        value={gemSearchQuery}
                        onChange={(e) => setGemSearchQuery(e.target.value)}
                        placeholder="Search Arc, Controlled Destruction, Chain..."
                        className="w-full rounded border border-slate-800 bg-slate-900 py-1 pl-7 pr-2 text-xs text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                      />
                    </div>

                    <div className="max-h-48 overflow-y-auto pr-1">
                      <div className="flex flex-col gap-1">
                        {filteredCatalog.length === 0 ? (
                          <div className="py-2 text-center text-xs text-slate-500">
                            No matching gems found.
                          </div>
                        ) : (
                          filteredCatalog.map((item) => (
                            <button
                              key={item.gem.id}
                              type="button"
                              onClick={() => handleAddGem(groupIndex, item)}
                              className="flex items-center justify-between gap-2 rounded border border-slate-800/80 bg-slate-900/70 px-2 py-1.5 text-left transition hover:border-amber-500/40 hover:bg-slate-900"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-slate-100">
                                  {item.gem.name}
                                </div>
                                <div className="truncate text-[10px] text-slate-500">
                                  {item.gem.tagString}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${item.colorClass}`}
                              >
                                {item.isSupport ? 'Support' : 'Active'}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Multi-Skill Full DPS Breakdown Card */}
      {snapshot?.fullDpsSkills && snapshot.fullDpsSkills.length > 0 && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-2.5">
          <div className="mb-1.5 flex items-center justify-between border-b border-emerald-500/20 pb-1">
            <span className="text-[11px] font-semibold tracking-wider text-emerald-200 uppercase">
              Full DPS Breakdown
            </span>
            <span className="font-mono text-xs font-bold text-emerald-300">
              {snapshot.fullDps.toLocaleString('en-US', { maximumFractionDigits: 1 })} DPS
            </span>
          </div>
          <div className="space-y-1">
            {snapshot.fullDpsSkills.map((entry) => (
              <div
                key={`${entry.groupIndex}-${entry.skillId}`}
                className="flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="truncate text-slate-200">
                  {entry.skillName}
                  {entry.count > 1 && (
                    <span className="ml-1 font-mono text-[10px] text-emerald-300">
                      ×{entry.count}
                    </span>
                  )}
                  {entry.isMinion && (
                    <span className="ml-1 rounded bg-purple-500/20 px-1 py-0.2 text-[9px] text-purple-200">
                      Minion
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-mono text-emerald-200">
                  {entry.totalDps.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Minion Summary Card */}
      {snapshot?.minionSummaries && snapshot.minionSummaries.length > 0 && (
        <div className="rounded-lg border border-purple-500/40 bg-purple-950/20 p-2.5">
          <div className="mb-1.5 flex items-center justify-between border-b border-purple-500/20 pb-1">
            <span className="text-[11px] font-semibold tracking-wider text-purple-200 uppercase">
              Minions ({snapshot.minionSummaries.length})
            </span>
          </div>
          <div className="space-y-1.5">
            {snapshot.minionSummaries.map((m, idx) => (
              <div
                key={`${m.skillName}-${m.minionName}-${idx}`}
                className="rounded border border-purple-500/20 bg-slate-950/50 p-1.5 text-[11px]"
              >
                <div className="flex items-center justify-between font-semibold text-purple-200">
                  <span>
                    {m.minionName} ({m.maxCount})
                  </span>
                  <span className="font-mono text-amber-200">
                    {m.totalDps.toLocaleString('en-US', { maximumFractionDigits: 1 })} DPS
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] text-slate-400">
                  <span>Life: {Math.round(m.life).toLocaleString('en-US')}</span>
                  <span>Hit: {Math.round(m.averageHit).toLocaleString('en-US')}</span>
                  <span>Rate: {m.attackCastRate.toFixed(2)}/s</span>
                  {m.spiritReservedPerMinion > 0 && (
                    <span>Spirit: {m.spiritReservedPerMinion}/minion</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
