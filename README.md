# Tree of Exile — Path of Exile 2 Build Planner

An offline-first **Path of Exile 2** build planner, passive tree visualizer, and calculation engine written in TypeScript with a React + HTML5 Canvas UI and a native **Tauri 2** Windows desktop shell.

All core offence, defence, and pool math in `@poe2/core` is calibrated to **< 0.1% relative tolerance** against headless LuaJIT **Path of Building 2** (`PathOfBuildingCommunity/PathOfBuilding-PoE2` commit [`bb52d6b`](upstream/pob2.json), passive tree `0_5`).

## Links & Downloads

- **Live Web Planner (GitHub Pages):** https://sasanmartin.github.io/Tree-of-Exile/
- **Windows Desktop Installer (NSIS `.exe`):** https://github.com/sasanmartin/Tree-of-Exile/releases

## Key Features (v0.2)

- **60 FPS Interactive Passive Tree Canvas:** Smooth pan/zoom rendering across all 8 PoE 2 classes and 24 ascendancies, shortest-path allocation & refund previews, Weapon Set I / II split passive allocation, attribute switchable nodes, jewel sockets, zoomed-out search beacons with query syntax (`type:`, `alloc:`, `|`, phrases) and `Enter`/`Shift+Enter` cycling, plus pinned tree-diff overlays (`+Added` / `-Removed`).
- **Pure TypeScript Calculation Engine (`@poe2/core`):** 53-bit `ModFlag` and `KeywordFlag` `ModDB`, spell & martial weapon attacks (`Bow`, `Mace`, `Quarterstaff`, accuracy/hit chance), damage conversion & gain-as-extra pipelines, PoE 2 damaging ailments (`Ignite`, `Bleed`, `Poison`), keystones (`Chaos Inoculation`, `Mind Over Matter`, `Eldritch Battery`, `Iron Reflexes`, `Resolute Technique`, `Giant's Blood`) & `DamageTakenAs`, Armour/Evasion/Energy Shield/Spirit reservations, Max Hit Taken, and EHP — verified across a **12-rung** headless PoB 2 golden parity suite (`< 0.1%` tolerance).
- **Archetype Gear Presets & Affix Crafting:** Slot-appropriate item templates plus searchable Prefix/Suffix tier pickers and live roll sliders synced with raw modifier lines.
- **Multi-Build & Multi-Spec Comparison Diff:** Side-by-side offence, defence, pool, and passive diff inspector comparing current vs alternate specs, saved builds, or pasted PoB 2 share codes/XML.
- **Multi-Worker Calculation Pool:** Non-blocking Web Worker pool (`1–4` workers) powering instant interactive recalculation, hover node deltas, and full-tree **Power Report** heatmaps.
- **Transparent Stat Breakdowns:** Clickable formula and modifier source inspector across Offence, Defence, Resources, Resistances, and Ailments.
- **Path of Building 2 Interop (`@poe2/pob2`):** Lossless `base64url` + zlib PoB 2 share code and XML import/export, plus native `pobb.in` and `pastebin.com` link fetching in the desktop app.

## Monorepo Architecture

```mermaid
flowchart TD
  Desktop["apps/desktop (@poe2/desktop)\nVite Web + Tauri 2 Rust Shell + calcWorker Pool"] --> Planner["packages/planner (@poe2/planner)\nReact 18 + Zustand/Zundo + Canvas UI"]
  Planner --> Core["packages/core (@poe2/core)\nPure Schemas, Tree Graph, ModDB, Calc Engine"]
  Planner --> Pob2["packages/pob2 (@poe2/pob2)\nPoB 2 XML & Share-Code Codec"]
  Oracle["oracle/\nDocker LuaJIT PoB 2 Runner + Corpus + Golden JSON"] -. "< 0.1% Parity" .-> Core
```

Package isolation is strictly enforced on every CI run by [`scripts/check-boundaries.mjs`](scripts/check-boundaries.mjs):

| Package | Purpose | Boundary Rule |
| :--- | :--- | :--- |
| [`packages/core`](packages/core) (`@poe2/core`) | Pure schemas, `PassiveSpec`, `ModParser`, `ModStore`/`ModDB`, `CalcSetup` / `CalcActiveSkill` / `CalcDefence` / `CalcOffence` / `CalcPerform` | Zero React, UI, `@tauri-apps/*`, `next/*`, or runtime `@poe2/pob2` imports |
| [`packages/pob2`](packages/pob2) (`@poe2/pob2`) | Lossless PoB 2 share-code (`base64url` + zlib) and XML parser/serializer | Zero React, `@poe2/planner`, `@tauri-apps/*`, or `next/*` imports |
| [`packages/planner`](packages/planner) (`@poe2/planner`) | Shared React 18 + Zustand (`zundo` undo/redo) + Canvas planner UI consuming an injected `Platform` interface | Zero `@tauri-apps/*`, `next/*`, runtime `node:*`, or direct `new Worker(` calls |
| [`apps/desktop`](apps/desktop) (`@poe2/desktop`) | Vite browser preview (`browserDevPlatform`), Tauri 2 Rust shell (`tauriPlatform` with atomic `.bak` build storage), and Web Worker pool (`calcWorker.ts`) | Implements `Platform` cleanly for both Web and Windows Desktop |
| [`oracle`](oracle) | Headless LuaJIT PoB 2 runner ([`oracle/run.lua`](oracle/run.lua)), ladder corpus ([`oracle/corpus/ladder.json`](oracle/corpus/ladder.json)), and golden JSON ([`oracle/golden`](oracle/golden)) | Validates `@poe2/core` parity via [`scripts/check-golden.test.ts`](scripts/check-golden.test.ts) |

## Getting Started

### Prerequisites

- **Node.js 22+** and **npm**
- **Windows Native Desktop Only:** Rust (`rustup`), Visual Studio C++ Build Tools, and WebView2 Runtime (see [`apps/desktop/README.md`](apps/desktop/README.md))

### Development & Verification Commands

```bash
npm ci
npm run dev:web
```

| Command | Description |
| :--- | :--- |
| `npm run dev:web` | Start Vite browser dev server at `http://localhost:5173` |
| `npm test` | Run all Vitest unit, integration, and PoB 2 golden parity tests |
| `npm run lint` | Run architectural package-boundary linter ([`scripts/check-boundaries.mjs`](scripts/check-boundaries.mjs)) |
| `npm run typecheck` | Run strict TypeScript typechecking across the monorepo |
| `npm run bench` | Run calculation engine latency benchmarks |
| `npm --workspace=@poe2/desktop run build` | Build production static bundle (`apps/desktop/dist`) |
| `npm --workspace=@poe2/desktop run tauri:dev` | Launch native Tauri 2 desktop app window (Windows) |
| `npm --workspace=@poe2/desktop run tauri:build` | Build signed/unsigned Windows NSIS `.exe` installer |

### Data Extraction & PoB 2 Oracle Parity

Data packs under [`apps/desktop/public/packs/0_5`](apps/desktop/public/packs/0_5) and the oracle difficulty ladder can be regenerated with:

```bash
npm run extract:tree
npm run extract:data
npm run extract:items
npm run generate:corpus
```

To run the headless LuaJIT PoB 2 oracle locally with Docker or via GitHub Actions (`.github/workflows/oracle.yml`), see [`oracle/README.md`](oracle/README.md).

## CI/CD Workflows

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — Runs boundary lint, TypeScript typecheck, and the full Vitest + golden parity suite on pushes and PRs to `main`.
- [`.github/workflows/deploy-web.yml`](.github/workflows/deploy-web.yml) — Builds the static Vite web bundle (`--base=./`) and deploys to GitHub Pages.
- [`.github/workflows/release-desktop.yml`](.github/workflows/release-desktop.yml) — Builds the Windows Tauri 2 NSIS installer (with optional `winapp` MSIX packaging) and publishes GitHub Releases on `v*` tags.
- [`.github/workflows/oracle.yml`](.github/workflows/oracle.yml) — Manual workflow to regenerate authoritative LuaJIT PoB 2 golden snapshots and raw data dumps in CI.

## License & Attribution

Licensed under the [MIT License](LICENSE). See [NOTICE](NOTICE) for attribution to Path of Building Community (`PathOfBuilding-PoE2`) and Grinding Gear Games game data notices.
