import React, { useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  getEligibleRuneOptionsForItem,
  type EligibleRuneOption,
  type ItemsPack,
  type ParsedItem,
} from '@poe2/core';
import { ChevronDown, Search, Sparkles, X } from 'lucide-react';

export interface RuneSocketPickerProps {
  slotName: string;
  socketIndex: number;
  item: ParsedItem;
  itemsPack?: ItemsPack | null;
  onSelectRune: (runeName: string) => void;
}

type CategoryFilter = 'All' | 'Rune' | 'SoulCore' | 'Idol';

const TYPE_BADGE_STYLES: Record<EligibleRuneOption['type'], string> = {
  Rune: 'border-cyan-500/40 bg-cyan-950/50 text-cyan-200',
  SoulCore: 'border-purple-500/40 bg-purple-950/50 text-purple-200',
  Idol: 'border-amber-500/40 bg-amber-950/50 text-amber-200',
};

export const RuneSocketPicker: React.FC<RuneSocketPickerProps> = ({
  slotName,
  socketIndex,
  item,
  itemsPack,
  onSelectRune,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('All');

  const currentRune = item.runes[socketIndex] || 'None';
  const hasRune = currentRune.toLowerCase() !== 'none';

  const options = useMemo(
    () => getEligibleRuneOptionsForItem(item, itemsPack ?? undefined, socketIndex),
    [item, itemsPack, socketIndex],
  );

  const currentOption = useMemo(
    () => (hasRune ? options.find((o) => o.name === currentRune) : undefined),
    [hasRune, options, currentRune],
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((opt) => {
      if (category !== 'All' && opt.type !== category) return false;
      if (!q) return true;
      if (opt.name.toLowerCase().includes(q)) return true;
      return opt.lines.some((l) => l.toLowerCase().includes(q));
    });
  }, [options, query, category]);

  const handleChoose = (runeName: string) => {
    onSelectRune(runeName);
    setOpen(false);
    setQuery('');
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery('');
      }}
    >
      <div className="flex items-center gap-1.5">
        <Sparkles className="h-3 w-3 shrink-0 text-cyan-400" aria-hidden="true" />
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={`${slotName} Socket ${socketIndex + 1} Rune`}
            className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-left text-[10px] text-zinc-200 hover:border-cyan-500/50"
          >
            <span className="min-w-0 truncate">
              {hasRune ? currentRune : 'Empty Rune Socket'}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {currentOption && currentOption.localMod !== undefined && (
                <span
                  className={`rounded border px-1 py-0 text-[9px] ${
                    currentOption.localMod
                      ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                      : 'border-sky-500/40 bg-sky-950/40 text-sky-300'
                  }`}
                >
                  {currentOption.localMod ? 'Local' : 'Global'}
                </span>
              )}
              <ChevronDown className="h-3 w-3 text-zinc-400" aria-hidden="true" />
            </span>
          </button>
        </Popover.Trigger>
        {hasRune && (
          <button
            type="button"
            onClick={() => handleChoose('None')}
            aria-label={`Clear ${slotName} Socket ${socketIndex + 1}`}
            title="Clear socket"
            className="rounded border border-zinc-800 bg-zinc-950 p-0.5 text-zinc-400 hover:border-red-500/40 hover:text-red-300"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>

      <Popover.Portal>
        <Popover.Content
          side="right"
          align="start"
          sideOffset={6}
          className="z-50 w-80 rounded-md border border-zinc-700 bg-zinc-900 p-2 text-xs text-zinc-200 shadow-xl"
        >
          <div className="mb-1.5 flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-950 px-2 py-1">
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search runes, soul cores, or stats..."
              aria-label={`Search ${slotName} socket ${socketIndex + 1} runes`}
              className="w-full bg-transparent text-[11px] text-zinc-100 outline-none placeholder:text-zinc-500"
            />
          </div>

          <div className="mb-1.5 flex items-center justify-between gap-1">
            <div className="flex flex-wrap gap-1">
              {(['All', 'Rune', 'SoulCore', 'Idol'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                    category === cat
                      ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {cat === 'SoulCore' ? 'Soul Cores' : cat === 'All' ? 'All' : `${cat}s`}
                </button>
              ))}
            </div>
            <span className="text-[10px] text-zinc-500">{filteredOptions.length}</span>
          </div>

          <div className="max-h-60 space-y-1 overflow-y-auto pr-0.5">
            {hasRune && (
              <button
                type="button"
                onClick={() => handleChoose('None')}
                className="flex w-full items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-left text-[11px] text-zinc-400 hover:border-red-500/40 hover:text-red-300"
              >
                <span>Empty Rune Socket</span>
                <span className="text-[10px]">Clear</span>
              </button>
            )}
            {filteredOptions.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-zinc-500">
                No matching runes or soul cores for this item slot.
              </p>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.name === currentRune;
                const isDisabled = Boolean(opt.disabledReason) && !isSelected;
                return (
                  <button
                    key={opt.name}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleChoose(opt.name)}
                    className={`w-full rounded border px-2 py-1.5 text-left transition ${
                      isDisabled
                        ? 'cursor-not-allowed border-zinc-800/60 bg-zinc-950/40 opacity-50'
                        : isSelected
                          ? 'border-cyan-500/70 bg-cyan-950/40'
                          : 'border-zinc-800 bg-zinc-950/80 hover:border-cyan-500/50 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-[11px] font-semibold text-zinc-100">
                        {opt.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          className={`rounded border px-1 py-0 text-[9px] ${TYPE_BADGE_STYLES[opt.type]}`}
                        >
                          {opt.type === 'SoulCore' ? 'Soul Core' : opt.type}
                        </span>
                        {opt.localMod !== undefined && (
                          <span
                            className={`rounded border px-1 py-0 text-[9px] ${
                              opt.localMod
                                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                                : 'border-sky-500/40 bg-sky-950/40 text-sky-300'
                            }`}
                          >
                            {opt.localMod ? 'Local' : 'Global'}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-0.5 text-[10px] text-zinc-300">
                      {opt.lines.join(' • ')}
                    </div>
                    {(opt.levelReq > 1 || opt.limit !== undefined || opt.disabledReason) && (
                      <div className="mt-0.5 flex flex-wrap gap-2 text-[9px] text-zinc-400">
                        {opt.levelReq > 1 && <span>Req Lv {opt.levelReq}</span>}
                        {opt.limit !== undefined && <span>Limit {opt.limit}</span>}
                        {opt.disabledReason && (
                          <span className="text-amber-300">{opt.disabledReason}</span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
