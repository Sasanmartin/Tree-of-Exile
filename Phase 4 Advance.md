# Phase 4 Advance (`v0.4` Progress Tracker)

> **Purpose:** Single source of truth for resuming `v0.4` development cleanly after breaks or quota caps. Managed by [phase4-advance](file:///home/sasanmartin/projects/PoE/.agents/skills/phase4-advance/SKILL.md).

## Current Status Banner

- **Latest Release Tag:** `v0.3.0` (commit `42e2b32`; `release-desktop.yml` [run 47664255079](https://github.com/Sasanmartin/Tree-of-Exile/actions/runs/47664255079) `success`)
- **Active Branch:** `main`
- **Last Verified Engine/Parity Commit:** Feature `A2` (updating on commit)
- **Baseline Metrics:**
  - Golden Oracle Parity (`check-golden.test.ts`): **16 / 16** builds passing (`rung-01`–`rung-12` + `community-01`–`community-04`) at `< 0.1%` tolerance
  - Full Test Suite (`npm test`): **26 / 26** files, **162 / 162** tests passing
  - `ModParser` `0_5` Tree Coverage: **71.7%** (`4,342 / 6,058` lines)
  - Benchmarks (`npm run bench`): `packLoadMs = 99.3 ms`, `singleCalcP50Ms = 1.27 ms`, `powerReportMs = 281.6 ms`

---

## Master Checklist

- [x] **M0A** — Ship `v0.3.0` (bump all 8 manifests + `package-lock.json`, CI/Web green on `main`, annotated tag `v0.3.0`)
- [x] **M0B** — Create `Phase 4 Advance.md` & `.agents/skills/phase4-advance/SKILL.md`
- [x] **A1** — Runes & Soul Cores (local vs. global mod routing, global rune effect, Soul Core limits, searchable picker UI)
- [x] **A2** — Passive Tree Jewels & Radius Rings (`jewelRadii × 1.2`, Special uniques, spatial radius engine, disconnected allocation, canvas rings)
- [ ] **A3** — Flasks & Charms (`ModFlask`/`ModCharm` affixes, `FlaskEffect`/`CharmEffect` scaling, Belt charm slot budget, breakdown strip)
- [ ] **B1** — Per-Skill Weapon Set Binding & Dual-Branch Canvas Polish (`Auto | Set I | Set II`, inactive dimming, `0/1/2/X` hotkeys)
- [ ] **B2** — Live Item Upgrade Evaluator (paste/clipboard `Δ DPS` / `Δ EHP` diff preview & 1-click equip)
- [ ] **B3** — Vite Bundle Code-Splitting (`< 500 kB` chunks) & Interactive Browser Visual QA
- [ ] **C1** — Expanded `ModParser` (`71.7%` → `>= 85%`) & 12-Class Ascendancy Audit
- [ ] **C2** — 4 New Endgame Community Builds (`community-05`–`community-08`) & **20 / 20** Live Oracle Parity
- [ ] *(Deferred Indefinitely)* **Power Report** — Excluded until the user explicitly requests it or another feature strictly requires it (stop and notify user if required).

---

## Completed Features Log

### M0A — Ship `v0.3.0` (2026-12-06)
- **Commit / Tag:** `42e2b32` on `main`, annotated tag `v0.3.0`
- **Summary:**
  - Bumped versions `0.2.0` → `0.3.0` (`0.2.0.0` → `0.3.0.0` in Windows MSIX manifest) across [package.json](file:///home/sasanmartin/projects/PoE/package.json), [package-lock.json](file:///home/sasanmartin/projects/PoE/package-lock.json), [packages/core/package.json](file:///home/sasanmartin/projects/PoE/packages/core/package.json), [packages/planner/package.json](file:///home/sasanmartin/projects/PoE/packages/planner/package.json), [packages/pob2/package.json](file:///home/sasanmartin/projects/PoE/packages/pob2/package.json), [apps/desktop/package.json](file:///home/sasanmartin/projects/PoE/apps/desktop/package.json), [tauri.conf.json](file:///home/sasanmartin/projects/PoE/apps/desktop/src-tauri/tauri.conf.json), [Cargo.toml](file:///home/sasanmartin/projects/PoE/apps/desktop/src-tauri/Cargo.toml), and [Package.appxmanifest](file:///home/sasanmartin/projects/PoE/apps/desktop/windows/Package.appxmanifest).
  - Verified GitHub Actions `CI` (`4766410...`) and `Deploy Web` (`4766410...`) passed on `42e2b32`, then pushed `v0.3.0` to trigger `release-desktop.yml`.
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations), `npm test` (24/24 files, 154/154 tests).

### M0B — Create `Phase 4 Advance` Tracker & Workspace Skill (2026-12-06)
- **Summary:** Created persistent root tracker [Phase 4 Advance.md](file:///home/sasanmartin/projects/PoE/Phase%204%20Advance.md) and auto-discovered workspace skill [SKILL.md](file:///home/sasanmartin/projects/PoE/.agents/skills/phase4-advance/SKILL.md).

### A1 — Runes & Soul Cores (2026-12-06)
- **Summary:**
  - Preserved `canSocketInUniqueItems` and `canSocketInJewellery` alongside `limit` and `localMod` in `extractRunes` and regenerated `items.json` (`1078.8 KB`).
  - Fixed `parseItem` (`localMod: false` rune/soul-core mods now bypass `calcLocal` weapon/armour consumption and stay global on `modList`, while `localMod: true` mods scale local weapon DPS / armour defences).
  - Wired global `SocketedRuneEffect`, `SocketedSoulCoreEffect`, and `SocketedAugmentItemEffect` scaling from `modDB` into `calcSetup.ts` -> `parseItem`, expanded `modParser.ts` for `"effect of socketed augment items/items/idols"`, and enforced `canSocketInUniqueItems`, jewellery restrictions, and `limit` per item via `getEligibleRuneOptionsForItem`.
  - Built searchable `RuneSocketPicker.tsx` popover in `ItemsPanel.tsx` with `Rune`/`Soul Core`/`Idol` category filters, `Local`/`Global` badges, level requirements, and stat previews.
- **Key Files:** [types.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/types.ts), [extract-items.ts](file:///home/sasanmartin/projects/PoE/scripts/extract-items.ts), [items.json](file:///home/sasanmartin/projects/PoE/apps/desktop/public/packs/0_5/items.json), [modParser.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/modParser.ts), [item.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/item.ts), [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts), [runesAndSoulCores.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/runesAndSoulCores.test.ts), [RuneSocketPicker.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/RuneSocketPicker.tsx), [ItemsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/ItemsPanel.tsx).
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 38 runtime + 19 test files), `npm test` (25/25 files, 158/158 tests, 16/16 golden parity), `npm run bench` (`packLoadMs: 112.1ms`, `singleCalcP50Ms: 1.37ms`), `npm --workspace=@poe2/desktop run build` (`1714` modules).

### A2 — Passive Tree Jewels & Radius Rings (2026-12-06)
- **Summary:**
  - Exported all 12 upstream PoB 2 `jewelRadii` (`Small` `0..1200` through `Massive Ring` `2160..2520`) into `tree.json` and added `ModJewel.lua` crafting affixes plus special unique jewel templates (`Against the Darkness`, `From Nothing`, `Prism of Belief`, `Megalomaniac`) to `items.json` (`439` uniques total).
  - Built spatial jewel radius resolution (`jewelRadius.ts`), `Radius:` / `Ring` / `From Nothing` / `Time-Lost` metadata parsing in `item.ts`, disconnected passive node allocation + cascade refund in `passiveSpec.ts` & `buildStore.ts`, and radius modifier evaluation (`also grant`, `% increased effect`, unallocated small passives, `Grand Spectrum`) in `calcSetup.ts`.
  - Rendered translucent dashed solid circles and `evenodd` annulus rings on `PassiveTreeCanvas.tsx` with affected-node hover/popover halos, and added radius/affected-node counts and Unique/Time-Lost templates to `JewelSocketPopover.tsx`.
- **Key Files:** [tree.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/schema/tree.ts), [extract-tree.ts](file:///home/sasanmartin/projects/PoE/scripts/extract-tree.ts), [extract-items.ts](file:///home/sasanmartin/projects/PoE/scripts/extract-items.ts), [jewelRadius.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/tree/jewelRadius.ts), [jewelRadius.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/tree/jewelRadius.test.ts), [passiveSpec.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/tree/passiveSpec.ts), [item.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/item.ts), [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts), [buildStore.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/store/buildStore.ts), [PassiveTreeCanvas.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/PassiveTreeCanvas.tsx), [JewelSocketPopover.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/JewelSocketPopover.tsx).
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 39 runtime + 20 test files), `npm test` (26/26 files, 162/162 tests, 16/16 golden parity), `npm run bench` (`packLoadMs: 99.3ms`, `singleCalcP50Ms: 1.27ms`), `npm --workspace=@poe2/desktop run build` (`1715` modules).

---

## Next Concrete Step

- **Next Feature:** **A3 — Flasks & Charms**
  1. Extract PoE 2 Flask & Charm base stats (recovery, duration, charges, `ModFlask.lua` / `ModCharm.lua` crafting affixes, and unique flasks/charms) in [extract-items.ts](file:///home/sasanmartin/projects/PoE/scripts/extract-items.ts) -> `items.json`.
  2. Parse Flask/Charm local stats (`Quality`, recovery, duration, charges) and support `FlaskEffect` / `CharmEffect` scaling + Belt charm slot budget (`+N Charm Slots`) in [item.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/item.ts), [modParser.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/modParser.ts), and [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts).
  3. Add active toggle controls (`flask1Active`/`flask2Active`, `charm1Active`–`charm3Active`) and Flask/Charm slot management + effect breakdown in [ItemsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/ItemsPanel.tsx) (and [buildStore.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/store/buildStore.ts) config helpers if needed).
