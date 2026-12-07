# Phase 5 Advance (`v0.5` Progress Tracker)

> **Purpose:** Single source of truth for resuming `v0.5` development cleanly after breaks or quota caps. Managed by [phase5-advance](file:///home/sasanmartin/projects/PoE/.agents/skills/phase5-advance/SKILL.md). Prior `v0.4.0` work is archived in [Phase 4 Advance.md](file:///home/sasanmartin/projects/PoE/Phase%204%20Advance.md).

## Current Status Banner

- **Latest Release Tag:** `v0.4.0` (updating on tag push)
- **Active Branch:** `main`
- **Last Verified Engine/Parity Commit:** `v0.4.0` (`M0` — release bump & docs)
- **Baseline Metrics:**
  - Golden Oracle Parity (`check-golden.test.ts`): **20 / 20** builds passing (`rung-01`–`rung-12` + `community-01`–`community-08`) at `< 0.1%` tolerance (+ **4 / 4** live PoB 2 multi-statSet checks via `oracle.yml` run `47761533491` matching within `< 0.0002%`)
  - Full Test Suite (`npm test`): **33 / 33** files, **190 / 190** tests passing
  - `ModParser` `0_5` Tree Coverage: **89.24%** single-line (`5,406 / 6,058` lines; **89.44%** via `parseModLines` wrap-join; **73.52%** across all 22 ascendancies)
  - Benchmarks (`npm run bench`): `packLoadMs = 101.9 ms`, `singleCalcP50Ms = 1.86 ms`, `singleCalcP95Ms = 3.42 ms`, `powerReportMs = 375.3 ms`

---

## Master Checklist

- [x] **M0** — Ship `v0.4.0` (browser QA on `f3a3c6a` WebP tree art, [README.md](file:///home/sasanmartin/projects/PoE/README.md) refresh, `0.3.0` → `0.4.0` across 8 manifests + lockfile, `CI` + `Deploy Web` green on `main`, tag `v0.4.0`)
- [x] **A1** — Skill StatSet / Part Selector (`statSetIndex` in [build.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/schema/build.ts), PoB 2 XML `<StatSetIndex>` + attr round-trip in [codec.ts](file:///home/sasanmartin/projects/PoE/packages/pob2/src/codec.ts), `statSets[statSetIndex - 1]` + `PoisonStacksMax`/`poison_duration_is_skill_duration` parity fixes in `@poe2/core`, part selector UI in [SkillsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SkillsPanel.tsx))
- [ ] **A2** — Amulet Anoints (`recipe` Distilled Emotions extracted into `0_5/tree.json`, `Allocates <Notable>` parsing & non-double-counting application in `@poe2/core`, searchable Anoint picker in `ItemsPanel.tsx`, canvas anointed halo + tooltip badge)
- [ ] **A3** — Attribute Travel Node Quick-Picker (`S`/`D`/`I` hover hotkeys + radial `S / D / I / Refund` popover in `AttributeNodePopover.tsx` with live `STR`/`DEX`/`INT` totals; keep Left-Click = allocate/refund)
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

---

## Next Concrete Step

- **Next Feature:** **A2 — Amulet Anoints (`Allocates <Notable>`)**
  1. Extract Distilled Emotion `recipe` data into `0_5/tree.json` (`scripts/extract-tree.ts` & `packages/core/src/schema/tree.ts`).
  2. Parse & apply `Allocates <Notable>` item enchant lines cleanly in `@poe2/core` (`calcSetup.ts` / `item.ts`, without double-counting already allocated tree notables) with unit tests.
  3. Add a searchable Anoint picker in `ItemsPanel.tsx` and highlight anointed notables on the passive tree canvas (`TreeCanvas.tsx`).
