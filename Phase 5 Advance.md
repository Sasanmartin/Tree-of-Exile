# Phase 5 Advance (`v0.5` Progress Tracker)

> **Purpose:** Single source of truth for resuming `v0.5` development cleanly after breaks or quota caps. Managed by [phase5-advance](file:///home/sasanmartin/projects/PoE/.agents/skills/phase5-advance/SKILL.md). Prior `v0.4.0` work is archived in [Phase 4 Advance.md](file:///home/sasanmartin/projects/PoE/Phase%204%20Advance.md).

## Current Status Banner

- **Latest Release Tag:** `v0.4.0` (updating on tag push)
- **Active Branch:** `main`
- **Last Verified Engine/Parity Commit:** `v0.4.0` (`M0` — release bump & docs)
- **Baseline Metrics:**
  - Golden Oracle Parity (`check-golden.test.ts`): **20 / 20** builds passing (`rung-01`–`rung-12` + `community-01`–`community-08`) at `< 0.1%` tolerance
  - Full Test Suite (`npm test`): **32 / 32** files, **185 / 185** tests passing
  - `ModParser` `0_5` Tree Coverage: **89.24%** single-line (`5,406 / 6,058` lines; **89.44%** via `parseModLines` wrap-join; **73.52%** across all 22 ascendancies)
  - Benchmarks (`npm run bench`): `packLoadMs = 113.5 ms`, `singleCalcP50Ms = 2.09 ms`, `powerReportMs = 444 ms`

---

## Master Checklist

- [x] **M0** — Ship `v0.4.0` (browser QA on `f3a3c6a` WebP tree art, [README.md](file:///home/sasanmartin/projects/PoE/README.md) refresh, `0.3.0` → `0.4.0` across 8 manifests + lockfile, `CI` + `Deploy Web` green on `main`, tag `v0.4.0`)
- [ ] **A1** — Skill StatSet / Part Selector (`statSetIndex` in `build.ts`, PoB 2 XML round-trip in `codec.ts`, `calcActiveSkill.ts` selection + multi-part live oracle check, part selector UI in `SkillsPanel.tsx`)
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

---

## Next Concrete Step

- **Next Feature:** **A1 — Skill StatSet / Part Selector** (`139` multi-statSet skills in `0_5/skills.json`)
  1. Add optional 1-based `statSetIndex` to `GemSchema` in [build.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/schema/build.ts) and parse/serialize `statSetIndex` / `statSetIndexCalcs` on `<Gem>` in [codec.ts](file:///home/sasanmartin/projects/PoE/packages/pob2/src/codec.ts).
  2. Update [calcActiveSkill.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcActiveSkill.ts) to evaluate `statSets[(statSetIndex ?? 1) - 1]` and verify multi-part skills (`Rolling Slam` First/Second Slam, `Comet` Fire-Infused, `Poisonburst Arrow` Poison Burst) against live headless PoB 2 (`oracle.yml`).
  3. Add the part/StatSet `<select>` control for multi-statSet active gems in [SkillsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/SkillsPanel.tsx).
