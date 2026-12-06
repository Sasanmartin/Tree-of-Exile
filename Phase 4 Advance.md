# Phase 4 Advance (`v0.4` Progress Tracker)

> **Purpose:** Single source of truth for resuming `v0.4` development cleanly after breaks or quota caps. Managed by [phase4-advance](file:///home/sasanmartin/projects/PoE/.agents/skills/phase4-advance/SKILL.md).

## Current Status Banner

- **Latest Release Tag:** `v0.3.0` (triggered on commit `42e2b32`)
- **Active Branch:** `main`
- **Last Verified Engine/Parity Commit:** `42e2b32` (`release: bump version to 0.3.0`)
- **Baseline Metrics:**
  - Golden Oracle Parity (`check-golden.test.ts`): **16 / 16** builds passing (`rung-01`–`rung-12` + `community-01`–`community-04`) at `< 0.1%` tolerance
  - Full Test Suite (`npm test`): **24 / 24** files, **154 / 154** tests passing
  - `ModParser` `0_5` Tree Coverage: **71.7%** (`4,342 / 6,058` lines)
  - Benchmarks (`npm run bench`): `packLoadMs = 95.5 ms`, `singleCalcP50Ms = 1.19 ms`, `powerReportMs = 239.8 ms`

---

## Master Checklist

- [x] **M0A** — Ship `v0.3.0` (bump all 8 manifests + `package-lock.json`, CI/Web green on `main`, annotated tag `v0.3.0`)
- [x] **M0B** — Create `Phase 4 Advance.md` & `.agents/skills/phase4-advance/SKILL.md`
- [ ] **A1** — Runes & Soul Cores (local vs. global mod routing, global rune effect, Soul Core limits, searchable picker UI)
- [ ] **A2** — Passive Tree Jewels & Radius Rings (`jewelRadii × 1.2`, Special uniques, spatial radius engine, disconnected allocation, canvas rings)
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

---

## Next Concrete Step

- **Next Feature:** **A1 — Runes & Soul Cores (Complete Local/Global Engine + Searchable Picker)**
  1. Preserve `canSocketInUniqueItems` in [types.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/types.ts) & [extract-items.ts](file:///home/sasanmartin/projects/PoE/scripts/extract-items.ts) and regenerate `items.json`.
  2. Fix `localMod: false` vs `true` routing + global `SocketedRuneEffect` options + `limit`/`canSocketInUniqueItems` checks in [item.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/item.ts) & [calcSetup.ts](file:///home/sasanmartin/projects/PoE/packages/core/src/calc/calcSetup.ts).
  3. Replace the 305-option `<select>` in [ItemsPanel.tsx](file:///home/sasanmartin/projects/PoE/packages/planner/src/components/ItemsPanel.tsx) with a searchable Rune / Soul Core / Idol picker showing per-slot stats & `Local`/`Global` badges.
  4. Add unit coverage in `packages/core/src/calc/runesAndSoulCores.test.ts` and verify 16/16 golden parity.
