# Phase 5 Advance (`v0.5` Progress Tracker)

> **Purpose:** Single source of truth for resuming `v0.5` development cleanly after breaks or quota caps. Managed by [phase5-advance](file:///home/sasanmartin/projects/PoE/.agents/skills/phase5-advance/SKILL.md). Prior `v0.4.0` work is archived in [Phase 4 Advance.md](file:///home/sasanmartin/projects/PoE/Phase%204%20Advance.md).

## Current Status Banner

- **Latest Release Tag:** `v0.4.0` (updating on tag push)
- **Active Branch:** `main`
- **Last Verified Engine/Parity Commit:** `v0.4.0` (`M0` — release bump & docs)
- **Baseline Metrics:**
  - Golden Oracle Parity (`check-golden.test.ts`): **20 / 20** builds passing (`rung-01`–`rung-12` + `community-01`–`community-08`) at `< 0.1%` tolerance (+ live `oracle.yml` checks for multi-statSet & Amulet Anoints matching `< 0.0002%`)
  - Full Test Suite (`npm test`): **34 / 34** files, **195 / 195** tests passing
  - `ModParser` `0_5` Tree Coverage: **89.24%** single-line (`5,406 / 6,058` lines; **89.44%** via `parseModLines` wrap-join; **73.52%** across all 22 ascendancies)
  - Benchmarks (`npm run bench`): `packLoadMs = 111.5 ms`, `singleCalcP50Ms = 1.91 ms`, `singleCalcP95Ms = 3.12 ms`, `powerReportMs = 377.6 ms`

---

## Master Checklist

- [x] **M0** — Ship `v0.4.0` (browser QA on `f3a3c6a` WebP tree art, [README.md](file:///home/sasanmartin/projects/PoE/README.md) refresh, `0.3.0` → `0.4.0` across 8 manifests + lockfile, `CI` + `Deploy Web` green on `main`, tag `v0.4.0`)
- [x] **A1** — Skill StatSet / Part Selector (`statSetIndex` in [build.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/schema/build.ts), PoB 2 XML `<StatSetIndex>` + attr round-trip in [codec.ts](file:///home/sasanmartin/projects/PoE/packages/pob2/src/codec.ts), `statSets[statSetIndex - 1]` + `PoisonStacksMax`/`poison_duration_is_skill_duration` parity fixes in `@poe2/core`, part selector UI in [SkillsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SkillsPanel.tsx))
- [x] **A2** — Amulet Anoints (`recipe` Distilled Emotions extracted into [tree.json](file:///home/sasanmartin/projects/PoE/apps/desktop/public/packs/0_5/tree.json), `Allocates <Notable>` parsing & non-double-counting application in `@poe2/core`, searchable Anoint picker in [ItemsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/ItemsPanel.tsx), canvas anointed halo in [PassiveTreeCanvas.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/PassiveTreeCanvas.tsx) + tooltip badge/recipe in [NodeTooltip.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/NodeTooltip.tsx))
- [x] **A3** — Attribute Travel Node Quick-Picker (`quickSetAttributeNode` atomic action in [buildStore.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/store/buildStore.ts), `S`/`D`/`I` hover hotkeys in [PassiveTreeCanvas.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/PassiveTreeCanvas.tsx), radial `S / D / I / Refund` popover in [AttributeNodePopover.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/AttributeNodePopover.tsx) with live `STR`/`DEX`/`INT` totals; keep Left-Click = allocate/refund)
- [ ] **B1** — Config Depth (4-element Enemy Resists, Shock & Exposure magnitudes/stacks, PoE 2 Infusions / Combo / Banner Valor in `ConfigPanel.tsx` & `@poe2/core`)
- [ ] **C1** — Upstream PoB 2 Sync (`bb52d6b3` → `97b8e1d3`, porting `#2609` passive spell block, `#1804` Baryanic Leylines, `#2607` `"they have Pierced"`, and regenerating live `20 / 20` golden snapshots via `oracle.yml`)
- [ ] *(Deferred Indefinitely)* **Power Report** — Excluded until the user explicitly requests it or another feature strictly requires it (stop and notify user if required).

---

## Completed Features Log

### M0 — Ship `v0.4.0` & Initialize Phase 5 (2026-12-06)
- **Summary:**
  - Verified `f3a3c6a` WebP tree art, curved beveled rails, outer ascendancies, Weapon Set I/II dimmed branches, and `Against the Darkness` jewel radius ring in Chromium QA against `vite preview` (`0` console errors, `0` failed requests across `48` requests).
  - Updated [README.md](file:///home/sasanmartin/projects/PoE/README.md) for `v0.4`, bumped all 8 manifests (`0.3.0` → `0.4.0` / `0.4.0.0`) + [package-lock.json](file:///home/sasanmartin/projects/PoE/package-lock.json), archived `v0.4` in [Phase 4 Advance.md](file:///home/sasanmartin/projects/PoE/Phase%204%20Advance.md), and initialized this tracker.

### A1 — Skill StatSet / Part Selector (2026-12-07)
- **Summary:**
  - Added optional 1-based `statSetIndex` (`z.number().int().min(1).optional()`) to `GemSchema` in [build.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/schema/build.ts).
  - Updated `parseGemElement` and `serializeGemElement` in [codec.ts](file:///home/sasanmartin/projects/PoE/packages/pob2/src/codec.ts) to parse/emit PoB 2's native `<StatSetIndex grantedEffect="..." index="..."/>` / `<StatSetCalcsIndex .../>` child elements alongside `statSetIndex` / `statSetIndexCalcs` attributes, preserving unrelated child elements cleanly ([codec.test.ts](file:///home/sasanmartin/projects/PoE/packages/pob2/src/codec.test.ts)).
  - Updated [calcActiveSkill.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcActiveSkill.ts) to select `statSets[Math.max(1, activeGemInstance?.statSetIndex ?? 1) - 1] ?? statSets[0]` and fixed `PoisonStacksMax` (Override/BASE/MORE) + `poison_duration_is_skill_duration` in [calcOffence.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcOffence.ts) after live oracle testing.
  - Added a `Part` `<select>` dropdown in [SkillsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SkillsPanel.tsx) for multi-statSet active gems (with Crossbow Ammo `additionalGrantedEffectIds` resolution), and added unit tests in [skillStatSet.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/skillStatSet.test.ts).
- **Live Oracle & Verification (`oracle.yml` run `47761533491`):**
  - `Comet` (`Fire-Infused`, `statSetIndex=2`): `averageHit` `8424.5464` (`-0.0000%`), `combinedDps` `4344.867` (`-0.0000%`), `igniteDps` `29.8565` (`-0.0001%`).
  - `Rolling Slam` (`First Slam` `2` / `Second Slam` `3`): `averageHit` `591.6791` / `1488.3877` (`0.0000%`), `totalDps` `364.285` / `916.3705` (`-0.0000%`).
  - `Poisonburst Arrow` (`Poison Burst`, `statSetIndex=2`): `poisonDps` `623.9703` (`-0.0000%`), `combinedDps` `1238.4375` (`-0.0000%`), `fullDps` `1238.4375` (`-0.0000%`).
  - Checks: `npm run typecheck` (`0` errors), `npm run lint` (`42` runtime + `27` test files, `0` violations), `npm test` (`33 / 33` files, `190 / 190` tests), `npm run bench` (`singleCalcP50Ms = 1.86 ms`), `npm --workspace=@poe2/desktop run build` (`1719` modules, `index` `164.37 kB`).

### A2 — Amulet Anoints (`Allocates <Notable>`) (2026-12-07)
- **Summary:**
  - Added optional `recipe: z.array(z.string()).optional()` to `PassiveNodeSchema` in [tree.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/schema/tree.ts) and updated [extract-tree.ts](file:///home/sasanmartin/projects/PoE/scripts/extract-tree.ts) to extract `875` Distilled Emotion recipes into [0_5/tree.json](file:///home/sasanmartin/projects/PoE/apps/desktop/public/packs/0_5/tree.json).
  - Added `allocatedPassives: string[]` parsing on `Allocates <Notable>` item lines in [item.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/item.ts) / [types.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/types.ts), plus `resolveNotableByName`, `resolveAnointedNodes`, and deduplicated `grantedPassiveNodeIds` application in [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts).
  - Added `getItemAnointName` and `setAmuletAnoint` in [itemCrafting.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/utils/itemCrafting.ts), a searchable Amulet Anoint picker in [ItemsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/ItemsPanel.tsx), teal-gold double halos on [PassiveTreeCanvas.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/PassiveTreeCanvas.tsx), and an `Anointed` badge + Distilled Emotion recipe row in [NodeTooltip.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/NodeTooltip.tsx).
  - Added unit tests in [amuletAnoint.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/amuletAnoint.test.ts) and [itemCrafting.test.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/utils/itemCrafting.test.ts).
- **Live Oracle & Verification (`oracle.yml` run `47763723573`):**
  - `a2-anoint-insightfulness` & `a2-anoint-dedup`: **0.0000%** parity across `int` (`95`), `life` (`1941`), `mana` (`588`), `manaRegen` (`33.4`), `energyShield` (`984`), `ehp` (`3236.1812`), `averageHit` (`4469.1522`), `totalDps` (`2289.0774`).
  - Checks: `npm run typecheck` (`0` errors), `npm run lint` (`42` runtime + `28` test files, `0` violations), `npm test` (`34 / 34` files, `194 / 194` tests), `npm run bench` (`singleCalcP50Ms = 2.09 ms`), `npm --workspace=@poe2/desktop run build` (`1719` modules, `index` `168.79 kB`).

### A3 — Attribute Travel Node Quick-Picker (2026-12-07)
- **Summary:**
  - Added atomic `quickSetAttributeNode` action to [buildStore.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/store/buildStore.ts) so allocating + setting `attributeOverrides` commits as one undoable Zundo history step and round-trips through `<AttributeOverride>` XML (`store.test.ts`).
  - Added `S` / `D` / `I` hover hotkeys on `isAttribute` travel nodes (and `S` / `D` / `I` / `R` inside the popover) in [PassiveTreeCanvas.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/PassiveTreeCanvas.tsx) while keeping Left-Click = allocate/refund.
  - Upgraded [AttributeNodePopover.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/AttributeNodePopover.tsx) to a compact radial `S / D / I / Refund` ring with live `STR` / `DEX` / `INT` totals and hover `+5 / -5` delta preview, and cleaned up duplicate `{anointedSource && ...}` markup + updated attribute hotkey hints in [NodeTooltip.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/NodeTooltip.tsx).
- **Verified Outputs:**
  - Checks: `npm run typecheck` (`0` errors), `npm run lint` (`42` runtime + `28` test files, `0` violations), `npm test` (`34 / 34` files, `195 / 195` tests including `store.test.ts` `10 / 10` & `check-golden.test.ts` `20 / 20`), `npm run bench` (`singleCalcP50Ms = 1.91 ms`, `singleCalcP95Ms = 3.12 ms`), `npm --workspace=@poe2/desktop run build` (`1719` modules, `index` `169.67 kB`).

---

## Next Concrete Step

- **Next Feature:** **B1 — Config Depth (Resists, Shock/Exposure, Infusions/Combo/Valor)**
  1. Inspect PoB 2 Lua `Data/ConfigOptions.lua` / `CalcOffence.lua` for 4-element Enemy Resists (`enemyFireResist`, `enemyColdResist`, `enemyLightningResist`, `enemyChaosResist`), Shock / Exposure magnitude & stacks, and PoE 2 Infusion / Combo / Banner Valor config keys.
  2. Expose clean grouped controls in `ConfigPanel.tsx` and wire any missing config/condition modifiers cleanly into `@poe2/core` (`calcSetup.ts` / `calcOffence.ts`), verified with unit tests and live PoB 2 oracle parity.
