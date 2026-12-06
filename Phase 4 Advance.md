# Phase 4 Advance (`v0.4` Progress Tracker)

> **Purpose:** Single source of truth for resuming `v0.4` development cleanly after breaks or quota caps. Managed by [phase4-advance](file:///home/sasanmartin/projects/PoE/.agents/skills/phase4-advance/SKILL.md).

## Current Status Banner

- **Latest Release Tag:** `v0.3.0` (commit `42e2b32`; `release-desktop.yml` [run 47664255079](https://github.com/Sasanmartin/Tree-of-Exile/actions/runs/47664255079) `success`)
- **Active Branch:** `main`
- **Last Verified Engine/Parity Commit:** Feature `C2` (updating on commit)
- **Baseline Metrics:**
  - Golden Oracle Parity (`check-golden.test.ts`): **20 / 20** builds passing (`rung-01`–`rung-12` + `community-01`–`community-08`) at `< 0.1%` tolerance
  - Full Test Suite (`npm test`): **30 / 30** files, **178 / 178** tests passing
  - `ModParser` `0_5` Tree Coverage: **89.24%** single-line (`5,406 / 6,058` lines; **89.44%** / `5,418 / 6,058` via `parseModLines` wrap-join; **73.52%** / `411 / 559` across all 22 ascendancy trees)
  - Benchmarks (`npm run bench`): `packLoadMs = 99.4 ms`, `singleCalcP50Ms = 1.84 ms`, `powerReportMs = 397.8 ms`

---

## Master Checklist

- [x] **M0A** — Ship `v0.3.0` (bump all 8 manifests + `package-lock.json`, CI/Web green on `main`, annotated tag `v0.3.0`)
- [x] **M0B** — Create `Phase 4 Advance.md` & `.agents/skills/phase4-advance/SKILL.md`
- [x] **A1** — Runes & Soul Cores (local vs. global mod routing, global rune effect, Soul Core limits, searchable picker UI)
- [x] **A2** — Passive Tree Jewels & Radius Rings (`jewelRadii × 1.2`, Special uniques, spatial radius engine, disconnected allocation, canvas rings)
- [x] **A3** — Flasks & Charms (`ModFlask`/`ModCharm` affixes, `FlaskEffect`/`CharmEffect` scaling, Belt charm slot budget, breakdown strip)
- [x] **B1** — Per-Skill Weapon Set Binding & Dual-Branch Canvas Polish (`Auto | Set I | Set II`, inactive dimming, `0/1/2/X` hotkeys)
- [x] **B2** — Live Item Upgrade Evaluator (paste/clipboard `Δ DPS` / `Δ EHP` diff preview & 1-click equip)
- [x] **B3** — Vite Bundle Code-Splitting (`< 500 kB` chunks) & Interactive Browser Visual QA
- [x] **C1** — Expanded `ModParser` (`72.24%` → **`89.24%`**) & 12-Class Ascendancy Audit (`22` ascendancy trees, `73.52%` coverage, flagship mechanics wired)
- [x] **C2** — 4 New Endgame Community Builds (`community-05`–`community-08`) & **20 / 20** Live Oracle Parity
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

### A3 — Flasks & Charms (2026-12-06)
- **Summary:**
  - Extracted `ModFlask.lua` and `ModCharm.lua` crafting affixes (with non-colliding `life_flask`/`mana_flask` vs `utility_flask` tags) and fixed Unique Charm `slotCategory = 'Charm'` in `extract-items.ts` -> `items.json` (`1162.8 KB`, `306` affix groups, `18` Flask bases, `13` Charm bases, `6` Unique Flasks, `12` Unique Charms).
  - Expanded `modParser.ts` and `item.ts` with PoE 2 Flask/Charm local modifiers (`FlaskData`, `CharmData`, `buffModList`, Quality, Instant Recovery, Charges, `"Used when ..."` implicits) and Belt `CharmLimit` (`Has (1-3) Charm Slot`, `+1 Charm Slot`, `Cannot use Charms`, `EmptyCharms`).
  - Implemented two-pass Flask/Charm application in `calcSetup.ts` & `calcPerform.ts`: applies gear/Belt `CharmLimit` + `EmptyCharms` multiplier in Pass 1, then evaluates `FlaskEffect` / `CharmEffect` scaling, `LifeFlaskEffectNotRemoved` / `ManaFlaskEffectNotRemoved` recovery, `UsingFlask`/`UsingCharm` conditions, and `flaskCharmSummary` in Pass 2.
  - Added Flask/Charm craft presets (`itemCrafting.ts`), local recovery/duration/charge badges & Belt lock warnings (`ItemsPanel.tsx`), and an active Flasks/Charms strip pill in `StatsBreakdownBar.tsx`.
- **Key Files:** [extract-items.ts](file:///home/sasanmartin/projects/PoE/scripts/extract-items.ts), [items.json](file:///home/sasanmartin/projects/PoE/apps/desktop/public/packs/0_5/items.json), [types.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/types.ts), [modParser.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/modParser.ts), [item.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/item.ts), [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts), [calcPerform.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcPerform.ts), [flasksAndCharms.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/flasksAndCharms.test.ts), [itemCrafting.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/utils/itemCrafting.ts), [itemCrafting.test.ts](file:///home/sasanmartin/projects/PoE/packages/planner/src/utils/itemCrafting.test.ts), [ItemsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/ItemsPanel.tsx), [StatsBreakdownBar.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/StatsBreakdownBar.tsx).
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 39 runtime + 21 test files), `npm test` (27/27 files, 166/166 tests, 16/16 golden parity), `npm run bench` (`packLoadMs: 108.2ms`, `singleCalcP50Ms: 1.49ms`), `npm --workspace=@poe2/desktop run build` (`1715` modules).

### B1 — Per-Skill Weapon Set Binding & Dual-Branch Canvas Polish (2026-12-06)
- **Summary:**
  - Added `SkillWeaponSet` (`'auto' | 1 | 2`) on `SkillGroup` (`build.ts`), optional `weaponSet` on `FullDpsSkillEntry` (`types.ts`), and lossless PoB 2 XML `set1`/`set2` round-tripping in `codec.ts`.
  - Updated `calcSetup.ts` (`weaponSetOverride` + resolving `activeWeaponSet` from the main skill group's explicit `weaponSet` binding before `'auto'`/`build.activeWeaponSet`) and refactored `calcPerform.ts` (`prepareEnvForOffence`) so each `includeInFullDPS` group evaluates on its own bound Weapon Set (`1` vs `2`).
  - Added `Auto | I | II` segmented selectors in `SkillsPanel.tsx`, `0/1/2/X` shortcut hints + an `Active: Set I / II` quick-swap toggle in `TopToolbar.tsx`, inactive Weapon Set dashed dimmed branch rendering in `PassiveTreeCanvas.tsx`, and global `0/1/2/X` hotkeys in `PlannerApp.tsx`.
- **Key Files:** [build.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/schema/build.ts), [types.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/types.ts), [codec.ts](file:///home/sasanmartin/projects/PoE/packages/pob2/src/codec.ts), [codec.test.ts](file:///home/sasanmartin/projects/PoE/packages/pob2/src/codec.test.ts), [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts), [calcPerform.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcPerform.ts), [weaponSetBinding.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/weaponSetBinding.test.ts), [SkillsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SkillsPanel.tsx), [TopToolbar.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/TopToolbar.tsx), [PassiveTreeCanvas.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/PassiveTreeCanvas.tsx), [PlannerApp.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/PlannerApp.tsx).
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 39 runtime + 22 test files), `npm test` (28/28 files, 169/169 tests, 16/16 golden parity), `npm run bench` (`packLoadMs: 93.4ms`, `singleCalcP50Ms: 1.27ms`), `npm --workspace=@poe2/desktop run build` (`1715` modules).

### B2 — Live Item Upgrade Evaluator (2026-12-06)
- **Summary:**
  - Added pure item upgrade evaluation in `itemUpgrade.ts` (`getCandidateSlotsForItem`, `buildCandidateWithItemInSlot`, `evaluateItemUpgrade`) computing exact non-mutating before/after `Δ DPS`, `Δ Full DPS`, `Δ EHP`, pool deltas (`Life`/`ES`/`Mana`/`Spirit`), defences (`AR`/`EV`/`Block`/`Deflect`), resistances, and movement speed, exported from `packages/core/src/index.ts`.
  - Passed `tree`, `skills`, `snapshot`, and `platform` from `SidebarPanel.tsx` into `ItemsPanel.tsx`, and added **Evaluate Clipboard**, Item Pool **Compare**, Paste-tab **Paste from Clipboard**, slot selector (`Ring 1/2`, `Weapon 1/2`), live **Upgrade Impact** badge breakdown, and 1-click **Equip** without duplicating existing pool items.
- **Key Files:** [itemUpgrade.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/itemUpgrade.ts), [itemUpgrade.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/itemUpgrade.test.ts), [index.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/index.ts), [SidebarPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SidebarPanel.tsx), [ItemsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/ItemsPanel.tsx).
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 40 runtime + 23 test files), `npm test` (29/29 files, 172/172 tests, 16/16 golden parity), `npm run bench` (`packLoadMs: 102.5ms`, `singleCalcP50Ms: 1.48ms`), `npm --workspace=@poe2/desktop run build` (`1716` modules).

### B3 — Vite Bundle Code-Splitting & Interactive Browser Visual QA (2026-12-06)
- **Summary:**
  - Added `worker.format: 'es'` and Rollup `manualChunks` (`vendor-react`, `vendor-ui`, `vendor-codec`, `poe2-core`, `poe2-pob2`) in `apps/desktop/vite.config.ts`, reducing the main entry JS chunk from `839.03 kB` to `148.45 kB` (`38.53 kB` gzip) with zero `> 500 kB` Vite warnings (largest chunk `calcWorker` `366.52 kB`).
  - Converted `ImportExportModal`, `BuildCompareModal`, `SkillsPanel`, `ItemsPanel`, and `ConfigPanel` to on-demand `React.lazy` + `Suspense` chunks (`9.45–45.70 kB`).
  - Completed interactive browser QA against `vite preview` at `http://127.0.0.1:4173/`: verified initial canvas + stats load (`0` console/network errors), Weapon Set I/II toolbar switching, lazy `ItemsPanel` Quick Craft (`+15.4 DPS / +444.6%`), `Unique Presets` (`From Nothing`, `Blood of the Warrior`), `Stat Breakdown Inspector`, and `BuildCompareModal`. Fixed a visual clipping issue discovered in QA where `SkillsPanel`'s single-row header compressed the group name input to `9.78px` (`208.45px` after splitting into two compact rows, re-verified in browser).
- **Key Files:** [vite.config.ts](file:///home/sasanmartin/projects/PoE/apps/desktop/vite.config.ts), [PlannerApp.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/PlannerApp.tsx), [SidebarPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SidebarPanel.tsx), [SkillsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SkillsPanel.tsx).
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 40 runtime + 23 test files), `npm test` (29/29 files, 172/172 tests, 16/16 golden parity), `npm run bench` (`packLoadMs: 112.4ms`, `singleCalcP50Ms: 1.52ms`), `npm --workspace=@poe2/desktop run build` (`1717` modules, all chunks `< 500 kB`, `index` `148.45 kB`), interactive browser QA at `http://127.0.0.1:4173/`.

### C1 — Expanded `ModParser` (`72.24%` → `89.24%`) & 12-Class Ascendancy Audit (2026-12-06)
- **Summary:**
  - Expanded [modParser.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/modParser.ts) with composable `resolveWeaponOrSkillScope` + `resolveDamageScope` rules, `while` / `if you` / `against` / `per` trailing condition & multiplier tags, recovery/recoup/leech/block/threshold/charge/rage/ailment/minions/companions/totems/banners/marks/hazards grammars, Smith of Kitava `"Body Armour grants ..."` unwrap, adjacent multi-line soft-wrap join in `parseModLines`, and `GemAttrReq` gem requirement tags ([types.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/types.ts), [modStore.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/modStore.ts)). Raised real `0_5/tree.json` line support from **72.24%** (`4,376 / 6,058`) to **89.24%** (`5,406 / 6,058` single-line; **89.44%** via `parseModLines`) and **73.52%** (`411 / 559`) across all 22 ascendancy trees.
  - Wired flagship Ascendancy mechanics across the calc engine: Titan `Hulking Form` (`SmallPassiveSkillEffect`) and Quiver/Focus/Jewellery effect scaling + Smith Normal Body Armour detection in [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts); Smith `Coal Stoker`/`Forged in Flame`, Blood Mage `Crimson Power`, Acolyte/Invoker Spirit overrides & `ArmourAndEvasionForPDR`, Tactician `Stay Light, Use Cover` & `Polish That Gear`, Warbringer `Renly's Training`/`Turtle Charm`, Pathfinder `Sustainable Practices`, Chronomancer `Phased Form`, Lich `Soulless Form`, Disciple `Sacred Rituals`/`The Fourth Teaching`, and Infernalist `LifeReservedPercent` in [calcDefence.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcDefence.ts); Shaman `Druidic Champion` in [calcPerform.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcPerform.ts); Gemling `GemAttrReq` in [calcActiveSkill.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcActiveSkill.ts); and Invoker `Sunder my Enemies...` & Amazon `Critical Strike` excess accuracy crit in [calcOffence.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcOffence.ts).
  - Updated [modParser.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/modParser.test.ts) (`>= 85%` real `0_5` coverage gate + new grammar tests) and added [ascendancyAudit.test.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/ascendancyAudit.test.ts) covering all 22 ascendancy trees and end-to-end `calculateBuild` mechanics across all 12 classes.
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 40 runtime + 24 test files), `npm test` (30/30 files, 177/177 tests, 16/16 golden parity), `npm run bench` (`packLoadMs: 97.4ms`, `singleCalcP50Ms: 1.72ms`), `npm --workspace=@poe2/desktop run build` (`1717` modules, all chunks `< 500 kB`).

### C2 — 4 New Endgame Community Builds & 20 / 20 Live Oracle Parity (2026-12-06)
- **Summary:**
  - Added 4 diverse Lv 85 PoE 2 `0_5` endgame community builds to [generate-oracle-corpus.ts](file:///home/sasanmartin/projects/PoE/scripts/generate-oracle-corpus.ts), `oracle/corpus/community/`, and [ladder.json](file:///home/sasanmartin/projects/PoE/oracle/corpus/ladder.json):
    - `community-05-witch-blood-mage-crit-spell` (Witch `Blood Mage`: `Comet` + `Cold Mastery` + `Crimson Power` + `Sunder the Flesh` + `Grasping Wounds` + `Glacial Rune` / `Greater Iron Rune` sockets)
    - `community-06-warrior-warbringer-shield-block` (Warrior `Warbringer`: `Rolling Slam` + `Renly's Training` + `Turtle Charm` + `Greater Iron Rune` weapon sockets + active `Thawing Charm`)
    - `community-07-huntress-amazon-spear-crit` (Huntress `Amazon`: `Lightning Spear` + `Critical Strike` + `Stalking Panther` + passive tree socketed `Emerald` jewel)
    - `community-08-ranger-pathfinder-poison-bow` (Ranger `Pathfinder`: `Poisonburst Arrow` + `Sustainable Practices` + `Overwhelming Toxicity` + active `Giant Life Flask`)
  - Generated real live headless PoB 2 golden snapshots (`bb52d6b368307457eb9c54bb13f1829993d390b1`) via GitHub Actions `oracle.yml` ([run 47691200846](https://github.com/Sasanmartin/Tree-of-Exile/actions/runs/47691200846), `20 / 20` generated, `0` skipped) and committed `community-05`–`community-08` golden JSONs in `oracle/golden/`.
  - Fixed genuine TS-vs-Lua parity gaps exposed by live oracle comparison:
    - Added `<Slot active="true"/>` detection for native PoB 2 XML Flask/Charm activation in [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts).
    - Mapped `supported_{fire,cold,physical,chaos,active}_skill_gem_level_+` and `supported_active_skill_gem_quality_%`, honored PoB 2's default `statSets[0]` + multi-statSet `base_deal_no_damage` handling, and mirrored the 9 skills whose local `statMap` clears `ShowAverage` (e.g., `CometPlayer`) in [calcActiveSkill.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcActiveSkill.ts).
    - Parsed `LifeLossPrevented` (`Grasping Wounds`) in [modParser.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/modParser.ts) and implemented PoB 2's `LifeHitPool`, `EffectiveAverageBlockChance` + `BlockEffect` (`Turtle Charm`), and recursive `numberOfHitsToDie` EHP loop in [calcDefence.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcDefence.ts).
  - Updated [check-golden.test.ts](file:///home/sasanmartin/projects/PoE/scripts/check-golden.test.ts) to verify **20 / 20** builds at `< 0.1%` tolerance and validate all 8 community XMLs/share codes have zero disconnected passive nodes.
- **Verification:** `npm run typecheck` (0 errors), `npm run lint` (0 violations across 40 runtime + 24 test files), `npm test` (30/30 files, 178/178 tests, **20/20** live golden parity), `npm run bench` (`packLoadMs: 99.4ms`, `singleCalcP50Ms: 1.84ms`), `npm --workspace=@poe2/desktop run build` (`1717` modules, `index` `148.45 kB`, all chunks `< 500 kB`).

---

## Next Concrete Step

- **Status:** All planned `v0.4` Track A/B/C features (`M0A`, `M0B`, `A1`–`A3`, `B1`–`B3`, `C1`–`C2`) are complete and verified at **20 / 20** live PoB 2 golden parity (`< 0.1%` tolerance). **Power Report** remains deferred indefinitely per user preference. Ready to cut `v0.4.0` whenever requested.
