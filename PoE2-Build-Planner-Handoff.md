# Project handoff — PoE 2 build planner (desktop first, web later)

**Last updated:** 2026-10-19  
**Status:** design finalized — all architectural and MVP decisions confirmed (only future web hosting is deferred). Repository is empty; ready for Phase 1a.

> **TL;DR:** A Windows desktop build planner for Path of Exile 2, built with Tauri 2 and a React + Vite frontend (`packages/planner` with Zustand, Radix UI, Tailwind CSS v4, Lucide icons). The calculation engine **and** the passive-tree rules are a **structure-faithful, idiomatic TypeScript port of PathOfBuilding-PoE2** (MIT), pinned to one upstream commit, running in Web Workers. The `Build` format is native JSON that mirrors PoB's data model almost 1:1 (item pool of raw PoB item text, ID-referenced item sets and jewel sockets, multiple specs/sets), so PoB 2 import/export is a near-direct mapping. Phase 1 renders the tree as vectors from PoB's `tree.json`; game art conversion comes later. A Dockerized headless PoB 2 generates the golden parity corpus. Day-to-day development in WSL2 runs via Vite in the Windows browser; GitHub Actions builds the Windows `.exe`. Public repo, MIT license, self-paced.

---

## 1. Context

- Personal learning project **inspired by** a university web-technologies course (IIC3585). **No course deadlines or grading** — self-paced.
- React + Vite + Next.js confirmed (Vue not required).
- Goal: learn, and build a genuinely useful PoE 2 build planner — not a commercial product.
- **PoE 2 only.** Primary deliverable: a **downloadable Windows desktop app** (Tauri 2 NSIS installer).
- Development environment: **WSL2 on Windows** (see §8).
- Later: a **website that is the same planner**, built with **Next.js**.
- **Public GitHub repository under the MIT license**, with a `NOTICE` crediting PathOfBuilding Community (David Gowor et al.). GGG-owned game text and art are used under GGG's fan-site policy for a free, non-commercial tool.
- No backend, accounts or share pages during the desktop phase.

### Prior art

- **[pob.cool](https://pob.cool)** (`atty303/pob-web`) runs the *real* PoB Lua engine (PoE 1 and PoE 2) in the browser via WebAssembly. This project's value is the learning, a purpose-built UI and a TypeScript engine; pob-web's approach is the documented **fallback** for the engine (§5).

### Upstream reference (pinned)

| Item | Value |
|---|---|
| Repository | `PathOfBuildingCommunity/PathOfBuilding-PoE2` (MIT) |
| Pinned commit | `bb52d6b368307457eb9c54bb13f1829993d390b1` (2026-10-01) |
| Current tree version | `0_5` |

The pin lives in `upstream/pob2.json` (`{ commit, date, treeVersion }`). Data packs, golden outputs and ported code all reference it. Moving to a newer PoB 2 release = diff upstream Lua between the old and new commits, port only the changed functions, re-extract data, regenerate golden files, bump the pin — in one commit.

### Facts verified in the upstream source (at the pinned commit)

- `src/TreeData/0_5/tree.json` (≈2 MB) already exists — **the tree needs no Lua extraction**. It contains `nodes`, `groups`, `classes`, `constants` (incl. `orbitAnglesByOrbit`), `ddsCoords`, `assets`, `nodeOverlay`, `jewelSlots`, bounds.
- **4,914 nodes**: 431 ascendancy, 1,193 notables, 33 keystones, 18 jewel sockets, 293 attribute nodes (with `options` for Str/Dex/Int), 368 image-only (decorative), 78 switchable, multiple-choice nodes, 200 with `unlockConstraint`, 3 free-allocate.
- Tree art ships as **BC7/BC1 `.dds.zst`** textures (not browser-displayable) plus a few PNGs.
- Port size (lines): `ModParser.lua` 7,454 · `CalcOffence` 6,471 · `CalcDefence` 4,391 · `CalcPerform` 3,724 · `CalcSetup` 2,604 · `CalcActiveSkill` 1,205 · `ModStore` 1,084 · `ModDB` 568 · `PassiveSpec` 2,762 · `Item` 2,908.
- Weapon-set pathing rule (`PassiveSpec:CanPathThroughAllocMode`): a node in mode `m` may path through nodes of mode 0 (global) or, if `m > 0`, mode `m`. Global therefore paths through global only.
- Keystones, jewel sockets, nodes containing a jewel socket, and ascendancy nodes are **forced to global** (`allocMode = 0`) even when allocated in a weapon-set mode (`PassiveSpec.lua` ≈L1002–1007).
- Point accounting (`Build.lua` `EstimatePlayerProgress`): weapon-set max = final act's `questPoints` (+ `PassivePointsToWeaponSetPoints` mods); `min(ws1Used, ws2Used)` is subtracted from normal passives; ascendancy max 8; a **secondary ascendancy** exists with its own max 8.
- `<Spec>` XML: attributes `title, treeVersion, classId, ascendClassId, classInternalId, ascendancyInternalId, secondaryAscendClassId, nodes, masteryEffects`; children `<URL>` (legacy), `<WeaponSet1 nodes>`, `<WeaponSet2 nodes>`, `<Overrides><AttributeOverride strNodes dexNodes intNodes/></Overrides>`, `<Sockets><Socket nodeId itemId/></Sockets>`, `<Notes><Note nodeId>text</Note></Notes>`.

## 2. What the product is

Path of Building is an offline build planner/calculator for Path of Exile. Its value is not the UI; it is a deterministic rules engine (`ModDB` + skill/defence formulas) plus a large, patch-specific game database, with full breakdowns and shareable build codes.

The hard problem is **semantic parity with PoB 2** and **surviving league patches**. Porting PoB's own logic, pinned and diffable against upstream, is how this project addresses both.

## 3. Requirements

Functional:

- PoB 2 code import from Phase 1b (raw codes; share links later), export in Phase 4.
- Passive tree: global / weapon-set / ascendancy / secondary-ascendancy allocation with PoB's point accounting; attribute node choices; switchable and multiple-choice nodes; PoB-style auto-cascade refund with red hover preview; search; shortest-path preview.
- Multiple tree specs, item sets and skill sets per build.
- Skills and supports, items (with runes/soul cores), flasks/charms, configuration flags.
- DPS/EHP with explainable breakdowns and visible indicators for unsupported modifiers.
- Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- Save/load builds locally with a fast metadata index.
- Windows installer.

Non-functional:

- Deterministic: same build + same data + same upstream pin ⇒ same result.
- Interactive: single edits feel instant; batch comparisons never freeze the UI (budgets set after the Phase 2 benchmark).
- Patchable: a new PoB 2 release = a new pin, a re-extracted pack and ported diffs — not a rewrite.
- Untrusted input: build codes and item text are user content.
- Accessible: keyboard path for the tree; Radix primitives; no canvas-only UI.
- Offline by default (share-link import is an explicit, user-initiated network action).

## 4. Decision log

Statuses: **Confirmed** (locked in), **Superseded** (no longer valid), **Deferred**.

| Topic | Decision | Status |
|---|---|---|
| Platform | Windows desktop app, NSIS installer | Confirmed |
| Repo & license | Public GitHub repo, MIT, `NOTICE` for PoB | Confirmed |
| Pace | Self-paced, no course deadlines | Confirmed |
| Dev workflow (WSL2) | Vite + `browserDevPlatform` in Windows browser; Linux CI for tests; Windows CI (manual/tag) for installers; optional native Windows clone | Confirmed |
| Desktop shell | Tauri 2 (standard plugins only), Electron fallback | Confirmed |
| Desktop UI | React + Vite + TypeScript | Confirmed |
| UI state & primitives | Zustand (+ Undo/Redo) + Radix UI + Tailwind CSS v4 + Lucide | Confirmed |
| Future website | Next.js (client-only planner route + SSR share pages) | Confirmed |
| Monorepo | `core`, `pob2`, `planner` + `apps/desktop` (Internal TS Package pattern) | Confirmed |
| **Engine strategy** | **Faithful module-by-module TS port of PoB 2** (ModDB/ModStore, ModParser, CalcSetup/Perform/ActiveSkill/Offence/Defence) | Confirmed |
| Upstream tracking | Single pinned PoB 2 commit in `upstream/pob2.json`; port diffs between pins | Confirmed |
| Porting style | Structure-faithful but idiomatic TS: same module/function names, order of operations and rounding; typed objects, 0-based arrays, `Map`s; each function links to Lua file + line at the pin | Confirmed |
| ModParser approach | Hybrid: LuaJIT-dump plain lookup tables → JSON + tested Lua-pattern→JS-regex converter; hand-port function-based special cases on demand (corpus-driven) | Confirmed |
| **Tree logic** | **Port `PassiveSpec` rules** (pathing, alloc modes, dependencies, counting, attribute switching) as a pure TS module; typed wrapper API on top | Confirmed |
| Earlier own-design layered graph | Custom BFS/cascade module | Superseded by the PassiveSpec port |
| Tree rendering (Phase 1) | Vector rendering on Canvas 2D (circles by node type, layer colors, lines/arcs) | Confirmed |
| Tree art | Separate later "art pipeline" (zstd → BC7/BC1 DDS decode → WebP atlas + coords) | Confirmed (Phase 1b+/2) |
| Build schema | Native JSON mirroring PoB's model: item pool (raw PoB item text), ID-referenced item sets & jewel sockets, multiple specs/item sets/skill sets, secondary ascendancy, mastery effects, node notes, attribute override lists | Confirmed |
| Item storage | PoB-format raw text is the source of truth; parsed by a port of `Item.lua` | Confirmed |
| Earlier structured-JSON items | Items as structured objects embedded in gear sets | Superseded |
| Unknown PoB data | Per-element `unknown` bag (unmapped XML attributes/children) in native JSON | Confirmed |
| Earlier `.pob2.xml` sidecar | Keep and patch the whole original XML | Superseded (redundant with the 1:1 mapping) |
| Tree versions | Bundle `0_5` only; older specs → warning + "convert to current tree" (keep surviving node IDs, report dropped ones) | Confirmed |
| Data extraction | Tree: `tree.json` → tsx normalizer (no Lua). `Data/`: LuaJIT dump scripts (Docker) → JSON → tsx normalizer. Zod at extraction time only | Confirmed |
| Data delivery | Versioned JSON packs bundled with the app | Confirmed |
| Earlier SQLite / `%APPDATA%` pack cache | — | Superseded |
| Lua tooling | Dockerfile (LuaJIT + PoB runtime Lua deps, PoB at the pin) for the oracle and data dumps; usable locally and in a manual GitHub Actions job | Confirmed |
| Parity oracle | Headless PoB 2 (`HeadlessWrapper.lua`) emits golden JSON; committed so normal CI needs no Lua | Confirmed |
| Golden corpus | "Difficulty ladder" of small builds authored in PoB 2 on Windows, one mechanic per rung; plus 3–5 real Arc/Stormweaver codes as end-to-end checks allowed to fail early | Confirmed |
| First vertical slice | Sorceress (Stormweaver): **Arc first**, then Spark, Orb of Storms, Archmage | Confirmed |
| Fallback checkpoint | At the end of the Arc ladder: if not fully passing within 0.1% after ~2× estimated effort, or each rung needs large unplanned ports → re-evaluate WASM-Lua engine, keeping UI, tree port and codec | Confirmed |
| Compute | ≤ 4 workers, each loads its own pack; latest-wins discarding; lazy hovered-node deltas; base `ModDB` snapshot for Power Report | Confirmed |
| Share links | Raw codes in MVP; `pobb.in`/poe.ninja via Tauri HTTP plugin later | Confirmed |
| PWA / SSR for planner / backend | Not used in the desktop phase | Confirmed |
| Web hosting | Vercel vs. Cloudflare | Deferred (Phase 5) |

## 5. Target architecture

### Monorepo layout

```
apps/desktop        Tauri 2 + Vite + React shell (browserDevPlatform & tauriPlatform)
apps/web            Next.js shell + SSR share pages (Phase 5)
packages/core       pure TS: schemas, GameData types, ported PassiveSpec rules, ModDB/ModStore,
                    ported ModParser + Calc modules, ported Item parser
packages/pob2       PoB 2 code codec (base64url + zlib + XML) ↔ native Build, unknown-bag preservation
packages/planner    <PlannerApp />, Zustand stores, Radix primitives, Tailwind v4 tokens, Canvas tree
scripts/            tsx normalizers (tree.json → pack; raw Lua dumps → pack), Zod validation
scripts/lua/        LuaJIT dump scripts for PoB's Data/ tables and ModParser lookup tables
oracle/             Dockerfile + headless PoB 2 runner + corpus build codes + committed golden JSON
upstream/pob2.json  pinned PoB 2 commit / date / tree version
NOTICE              MIT attribution for PathOfBuilding Community
```

Internal TS Package pattern: each package's `"exports"` points at `./src/index.ts`; Vite and Vitest compile TS directly.

### One planner, multiple shells

- **WSL2 dev:** `<PlannerApp platform={browserDevPlatform} />` in the Windows browser (HMR, DevTools; packs via `fetch`, builds in `localStorage`/`IndexedDB`).
- **Desktop:** `<PlannerApp platform={tauriPlatform} />` in WebView2; packs bundled; builds written atomically under `%APPDATA%`.
- **Web (Phase 5):** `<PlannerApp platform={webPlatform} />` under `/app` via `next/dynamic` with `ssr: false`; `/build/[id]` share pages as Server Components.

```ts
interface Platform {
  repo: GameRepository
  builds: BuildStore
  clipboard: Clipboard
  files: FileDialogs
  calcPool: CalcWorkerPool
  getAssetUrl(relativePath: string): string
  openExternal(url: string): void
  fetchShareLink?(url: string): Promise<string> // later; desktop via Tauri HTTP plugin
}
```

`packages/planner` never imports `@tauri-apps/*` or `next/*`, and never calls `new Worker(...)`.

### State management & UI

- **`useBuildStore`** (Zustand + `zundo` + Immer): the persisted `Build`, with undo/redo.
- **`useUiStore`**: ephemeral high-frequency state — active tab, search, allocation mode (`global`/`set1`/`set2`), default travel attribute, hovered node, path/refund preview IDs, latest `CalcResult`.
- **Radix UI + Tailwind CSS v4 + Lucide** for dialogs, popovers, selects and keyboard navigation.

### Core and I/O separation

```ts
// packages/core — pure, synchronous, no I/O
export function compute(build: Build, data: GameData): CalcResult

// implemented per platform
export interface GameRepository {
  loadPack(treeVersion: string): Promise<GameData>
}
```

JSON packs (not SQLite) because `compute()` needs synchronous in-memory lookups inside workers, the data is small enough (measure after first extraction), and one pack format + one loader serves every shell.

### Engine: faithful port of PoB 2

**Scope.** Port, in PoB's own structure: `ModDB`/`ModStore`, `ModParser`, `CalcSetup` → `CalcPerform` → `CalcActiveSkill` → `CalcOffence` / `CalcDefence`, `Item`, and the rules half of `PassiveSpec`. About 30k Lua lines in total, ported **incrementally and only as the golden corpus demands**.

**Style rules.**
- Same module names, function names and order of operations; same rounding helper call sites (`m_floor`, `round`, …). JS and Lua both use IEEE-754 doubles, so *placement* of rounding is what matters.
- Idiomatic TypeScript: typed objects instead of loose tables, 0-based arrays, `Map`/`Set`, no Lua-isms.
- Every ported function carries a header comment: `// Ported from src/Modules/CalcOffence.lua#L1234 @ bb52d6b`.
- MIT attribution in `NOTICE` and in ported file headers.

**ModParser (hybrid).**
- The plain lookup tables (stat-name maps, flag lists, simple forms) are dumped to JSON by LuaJIT scripts at the pin.
- A small, heavily tested **Lua-pattern → JS-regex converter** translates their patterns (`%d`, `%a`, `%-`, `%+`, anchors, captures). Patterns it can't convert fail the build loudly.
- Function-based special cases (`specialModList` etc.) are hand-ported only when a corpus build needs them.

**Explainability.**
- Every `Mod` carries a `source` (passive / item / gem / config) so `CalcResult` is a breakdown tree.
- Unparsed lines go to `CalcResult.unsupportedMods` and are shown in a warning color — never silently ignored.

**Fallback checkpoint.** At the end of the Arc ladder (Phase 2): if the ladder isn't fully passing within 0.1% after about twice the estimated effort, or every new rung needs large unplanned ports, re-evaluate and consider running PoB's real Lua in WASM (pob-web approach) for the engine only. The UI, the PassiveSpec port and the codec are kept either way.

### Workers

- Always run a full `compute()` per edit (debounced). No partial per-domain caching.
- Workers don't share memory: each worker fetches and parses the pack itself; pool size `min(4, hardwareConcurrency - 1)`.
- A synchronous `compute()` can't be interrupted: stale results are discarded by job ID; workers are not terminated.
- Hovered-node deltas are computed lazily (as PoB does). Only the "Power Report" scans all nodes, using a base `ModDB` snapshot split across the pool.

## 6. PoE 2 domain model & passive tree

### Tree rules (ported from `PassiveSpec.lua`)

The `packages/core/src/tree/` module ports the rules half of `PassiveSpec` (no UI, no undo, no item-granted passives in Phase 1): `GetAllocationPath`, `BuildPathFromNode`, `FindStartFromNode`, `BuildAllDependsAndPaths`, `AllocNode`, `DeallocNode`, `CountAllocNodes`, `SwitchAttributeNode`, and handling for switchable, multiple-choice, `unlockConstraint` and free-allocate nodes. A thin typed wrapper (`allocate`, `refund`, `previewPath`, `previewRefund`, `pointUsage`) is what the UI calls.

Key behaviours (all verified at the pin):

- **Alloc modes:** 0 = global, 1 = weapon set 1, 2 = weapon set 2. A node of mode `m` may path through mode 0, or through mode `m` if `m > 0`. Global therefore paths through global only; sets 1 and 2 never path through each other.
- **Forced global:** keystones, jewel sockets, nodes containing a jewel socket and ascendancy nodes are allocated as global even in a weapon-set mode.
- **Point accounting** (port of `EstimatePlayerProgress`): normal passives = used − `min(ws1, ws2)`; weapon-set max = final act's quest points + `PassivePointsToWeaponSetPoints`; ascendancy max 8; secondary ascendancy max 8. Data (acts, quest points) comes from the pack.
- **Auto-cascade refund:** hovering an allocated node previews (in red) every node that would lose its path to the start in its own mode; clicking refunds them in one undoable action.
- **Attribute nodes:** 293 nodes with Str/Dex/Int `options`; a toolbar default attribute applies while pathing; a Radix popover switches a single node. Stored as PoB's `AttributeOverride` lists.
- **Image-only nodes** (368) are rendering-only and excluded from the graph.

### Tree rendering

- **Phase 1:** vector rendering on Canvas 2D — circles sized by node kind (normal / notable / keystone / socket / attribute / ascendancy), colored by layer (gold global, red set 1, green set 2, matching PoB/in-game), lines and orbit arcs for connections, computed from `groups` + `orbit` + `orbitIndex` + `constants.orbitAnglesByOrbit`. Spatial index for hit-testing; DOM tooltips; DOM search/list for accessibility.
- **Later art pipeline (Phase 1b+/2):** `scripts/art/` decompresses `.dds.zst`, decodes BC7/BC1 to RGBA, and emits WebP atlases + a coordinate JSON from `ddsCoords`. The renderer swaps vector glyphs for sprites without changing the tree logic.

### Other PoE 2 mechanics

- Supports socket into skills; no equipment link groups.
- Runes and Soul Cores in martial weapons and armour.
- Spirit is a flat budget (key for Archmage and persistent buffs).
- 1 Life Flask, 1 Mana Flask, belt-slot Charms.
- Ascendancy from trials; a secondary ascendancy exists in the current tree data.

### Build document (`packages/core/src/schema/build.ts`)

Native JSON mirroring PoB's model. Field names follow PoB where practical; skill-group fields are finalized against real PoB 2 XML in Phase 2.

```ts
type Unknown = { attrs?: Record<string, string>; children?: unknown[] } // unmapped PoB XML, preserved

type TreeSpec = {
  title?: string
  treeVersion: string                       // '0_5'; older ⇒ warning + "convert to current tree"
  classId: number                           // PoB classInternalId
  ascendancyId?: string                     // PoB ascendancyInternalId
  secondaryAscendancyId?: number
  nodes: number[]                           // all allocated nodes (PoB `nodes`)
  weaponSet1: number[]                      // subset of nodes allocated in mode 1
  weaponSet2: number[]                      // subset of nodes allocated in mode 2
  attributeOverrides: { str: number[]; dex: number[]; int: number[] }
  masteryEffects: Record<number, number>
  sockets: Record<number, number>           // jewel socket node id → item id
  nodeNotes: Record<number, string>
  unknown?: Unknown
}

type StoredItem = { raw: string; unknown?: Unknown } // PoB-format item text = source of truth

type ItemSet = {
  title?: string
  useSecondWeaponSet?: boolean
  slots: Record<string, number>             // PoB slot name → item id
  unknown?: Unknown
}

type Gem = { gemId: string; level: number; quality: number; enabled: boolean; unknown?: Unknown }
type SkillGroup = { label?: string; enabled: boolean; slot?: string; mainActiveSkill?: number; gems: Gem[]; unknown?: Unknown }
type SkillSet = { title?: string; groups: SkillGroup[]; unknown?: Unknown }

type Build = {
  schema: 1                                 // bump + migration on every breaking change
  game: 'poe2'
  upstream: string                          // PoB 2 commit the build was last computed against
  name: string
  level: number
  activeWeaponSet: 1 | 2
  items: Record<number, StoredItem>
  specs: TreeSpec[];   activeSpec: number
  itemSets: ItemSet[]; activeItemSet: number
  skillSets: SkillSet[]; activeSkillSet: number; mainSocketGroup: number
  config: Record<string, number | boolean | string>
  notes?: string
  unknown?: Unknown
}
```

## 7. Data and PoB 2 interoperability

### Extraction pipeline

- **Tree (Phase 1a, no Lua):** `scripts/extract-tree.ts` reads `src/TreeData/0_5/tree.json` at the pin, drops image-only nodes from the graph (keeping them for rendering), precomputes absolute `(x, y)` from group/orbit/orbitIndex, keeps the fields the PassiveSpec port needs (`options`, `isSwitchable`, `isMultipleChoice(Option)`, `unlockConstraint`, `isFreeAllocate`, `containJewelSocket`, `ascendancyName`, `classesStart`, …), validates with Zod, and writes `apps/desktop/public/packs/0_5/tree.json`.
- **Game data (Phase 2+):** `scripts/lua/dump-*.lua` run inside the oracle Docker image to dump `src/Data/*` (gems, skills, bases, uniques, mods, quest rewards/acts) and ModParser lookup tables to raw JSON; `scripts/extract-data.ts` normalizes, filters to the vertical slice, Zod-validates, and writes the pack.
- Generated packs are **committed** and bundled with the app. Zod validation runs only here; at runtime only untrusted input (build files, imports) is validated.
- Only tree `0_5` is bundled. An older-version spec shows a warning and offers "convert to current tree": keep node IDs that still exist, drop and list the rest.

### Lua tooling & parity oracle

- `oracle/Dockerfile`: LuaJIT + PoB 2's runtime Lua dependencies, PoB 2 checked out at the pinned commit.
- Runs locally in WSL2 (`docker run …`) and in a manually triggered GitHub Actions job.
- `oracle/run.lua` loads each corpus build through `HeadlessWrapper.lua` and writes golden JSON (average hit, cast rate, crit, DPS, life, mana, ES, resistances, spirit, …).
- Golden JSON is committed; normal CI (Vitest) compares `compute()` against it without needing Lua.

### Golden corpus — "difficulty ladder"

Authored by hand in PoB 2 on Windows. Each rung adds one mechanic, so a failure points at one ported function:

1. Level-1 Sorceress, no gear, Arc level 1.
2. Arc gem level and quality changes.
3. One support gem at a time.
4. A handful of passives (increased lightning damage, cast speed, crit).
5. Stormweaver ascendancy nodes.
6. A single item (e.g., a wand with flat lightning).
7. Then Spark (hits-per-cast config), Orb of Storms (hit rate), Archmage (Spirit + mana scaling).

Plus 3–5 real community Arc/Stormweaver codes as end-to-end checks, allowed to fail until coverage catches up.

### PoB 2 codec (`packages/pob2`)

- Format: base64url + zlib (`fflate`) + XML (`fast-xml-parser`, `processEntities: false`), with strict compressed and decompressed size caps; fuzzed.
- **Near 1:1 mapping** between PoB XML and the native `Build` (§6). Anything the codec doesn't map — attributes on known elements or unknown children — goes into that element's `unknown` bag and is written back on export. No separate XML sidecar.
- Items are carried as raw PoB item text; parsing is `packages/core`'s ported `Item.lua`, shared with the paste-item feature.
- **Progressive:**
  - **1b:** `<Build>` basics + all `<Spec>`s (nodes, weapon sets, attribute overrides, mastery effects, sockets, notes, secondary ascendancy) + item pool as raw text.
  - **2:** `<Skills>` / skill sets.
  - **3:** `<Items>` item sets and `<Config>`.
  - **4:** full export + round-trip corpus tests (decode → export → re-decode → deep-equal).
- **Share links:** raw codes only in MVP; `platform.fetchShareLink()` later.

## 8. Desktop & WSL2 workflow

- Repo on the WSL ext4 filesystem. `pnpm --filter desktop dev:web` → `http://localhost:5173` in the Windows browser.
- **CI:**
  - `ci.yml` (`ubuntu-latest`, every push): typecheck, lint, Vitest incl. golden corpus.
  - `release-desktop.yml` (`windows-latest`, `workflow_dispatch` + tags): Tauri NSIS installer.
  - `oracle.yml` (manual): rebuild the Docker image, regenerate golden JSON and Lua dumps at the pin.
  - Public repo ⇒ free Actions minutes, including Windows runners.
- **Optional native loop:** a separate clone on the Windows filesystem for occasional `tauri dev`. Never run Windows tooling against `\\wsl$` paths.
- **Rust:** ~50 lines wiring `fs`, `dialog`, `clipboard-manager`, `window-state`, `single-instance` (`http` later).
- **`%APPDATA%\<app>`:** `builds/<uuid>.json` (atomic write + rolling backup) and `builds/index.json`. Packs are bundled app resources.

## 9. Future web specifics & Vite ↔ Next.js sharing rules

1. Load `PlannerApp` via `next/dynamic(() => import('@poe2/planner'), { ssr: false })` inside a thin client component.
2. Never `import` assets in `packages/planner`; use `platform.getAssetUrl(path)`.
3. Never call `new Worker()` in `packages/planner`; use `platform.calcPool`.
4. Tailwind v4: `@source "../../packages/planner/src";` in the shared CSS entry.
5. `transpilePackages: ['@poe2/planner', '@poe2/core', '@poe2/pob2']` in `next.config.ts`.
6. No `next/*` or `process.env` in shared packages; inject via `Platform`.

## 10. Roadmap (self-paced, part-time estimates)

1. **Phase 1a — Monorepo, tree pack, PassiveSpec port (≈2–3 weeks).**
   - pnpm monorepo, Vitest, `ci.yml`, `NOTICE`, MIT `LICENSE`, `upstream/pob2.json`.
   - `extract-tree.ts` → committed `packs/0_5/tree.json`.
   - `Build` schema (§6) + migration scaffold.
   - Port PassiveSpec rules + point accounting, test-driven.
2. **Phase 1b — Vector tree UI, PoB tree import, persistence (≈2–3 weeks).**
   - Canvas 2D vector renderer, pan/zoom, hit-testing, layer colors, path and refund previews, attribute popover, search, undo/redo.
   - `packages/pob2` decoder for build basics, specs and raw item pool; tree-version warning/convert.
   - `browserDevPlatform`, `tauriPlatform`, `release-desktop.yml`, first installer.
   - Optional: art pipeline (DDS → WebP) whenever convenient.
3. **Phase 2 — Oracle, ModDB/ModParser/Calc port, Arc (≈5–8 weeks).**
   - Oracle Docker image + ladder corpus + golden JSON; `Data/` and ModParser-table dumps; Lua-pattern converter.
   - Port ModDB/ModStore, needed ModParser parts, CalcSetup → CalcPerform → CalcActiveSkill → CalcOffence for Arc.
   - Skills UI, breakdown tooltips, `<Skills>` import, worker pool; benchmark and set performance budgets.
   - **Fallback checkpoint** at the end of the Arc ladder.
   - Then Spark, Orb of Storms, Archmage.
4. **Phase 3 — Items, defences, weapon sets (≈5–7 weeks).**
   - Port `Item.lua`; item editor; runes/soul cores; `<Items>`/`<Config>` import.
   - Port weapon local damage, accuracy, and core CalcDefence; Spirit.
   - Weapon-set swapping in calculation.
5. **Phase 4 — Export & Power Reports (≈2–3 weeks).**
   - Full export + round-trip corpus; lazy hovered-node deltas; Power Report; share-link import.
6. **Phase 5 — Expansion & web.**
   - Broaden data and ported coverage; `apps/web` + SSR share pages; choose hosting.

## 11. Phase 1a kickoff steps

1. **Repo bootstrap:** `git init`; MIT `LICENSE`; `NOTICE` (PoB copyright + license text); `upstream/pob2.json` with commit `bb52d6b…`, date `2026-10-01`, tree `0_5`.
2. **Reference clone:** clone PoB 2 at the pinned commit into a sibling directory (`/home/sasanmartin/projects/PathOfBuilding-PoE2`), never vendored.
3. **Workspace skeleton:** `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/core`, `packages/pob2`, `packages/planner`, `apps/desktop`, `ci.yml`.
4. **Tree pack:** `scripts/extract-tree.ts` → `apps/desktop/public/packs/0_5/tree.json` (graph nodes, coordinates, rule flags), Zod-validated, committed.
5. **Schema:** `packages/core/src/schema/build.ts` and `tree.ts` per §6.
6. **PassiveSpec port (TDD):** `packages/core/src/tree/passiveSpec.ts` + typed wrapper. Must-have tests:
   - Global nodes cannot path through weapon-set nodes; sets 1 and 2 cannot path through each other.
   - Keystones, jewel sockets and ascendancy nodes become global when allocated in a set mode.
   - Refunding a global node cascades dependent set-1/set-2 branches.
   - Point accounting matches PoB (normal = used − min(ws1, ws2); set max; ascendancy and secondary ascendancy max).
   - Attribute overrides round-trip through `SwitchAttributeNode`.
   - Multiple-choice and switchable nodes behave as in PoB.
   - Where practical, expected results come from the same scenarios run in PoB 2.
7. **Then Phase 1b** per §10.

## 12. Targets and risks

Targets (provisional until the Phase 2 benchmark — PoB's own full calc in LuaJIT takes tens of ms on complex builds):

- Cold start < 1.5 s to usable tree.
- Single edit: no perceptible lag (exact p95 after benchmark).
- Power Report: never blocks the UI (budget after benchmark).
- INP < 200 ms; memory < 500 MB including pack × worker copies.
- Installer < 25 MB.
- 100% of the Arc ladder within 0.1% before moving past Arc; ≥ 95% of the supported corpus within 0.1% overall; warning badges on all unsupported mods.

Risks:

| Risk | Mitigation |
|---|---|
| Port effort (~30k Lua lines in scope) | Corpus-driven incremental porting; Arc first; explicit fallback checkpoint; WASM-Lua fallback for the engine only |
| ModParser pattern translation | Tested Lua-pattern → regex converter that fails loudly; hand-port special cases on demand |
| Upstream churn (PoE 2 early access) | Single pin; port diffs between pins; ported files keep Lua file/line references |
| Tree rule complexity (switchable, multiple-choice, unlock constraints, secondary ascendancy) | Port PassiveSpec instead of re-deriving rules; tests from PoB scenarios |
| Art in GPU texture formats | Vector rendering first; separate art pipeline later |
| Tree-version mismatch on import | Warning + "convert to current tree" with a report of dropped nodes |
| Lossy round-trips | 1:1 schema + per-element `unknown` bags + round-trip corpus |
| Lua tooling drift | Dockerized LuaJIT + PoB at the pin; golden JSON committed |
| Worker memory / cancellation | ≤ 4 workers, per-worker pack load, discard-by-job-ID |
| Vite ↔ Next.js drift | Strict `Platform` boundary; 3 shared packages |
| WSL2 vs Windows | Linux CI for tests, Windows CI for installers, optional native clone |
| Canvas accessibility | DOM search/list, keyboard traversal, Radix popovers, ARIA live stat deltas |
| Self-paced scope creep | Phase gates: Arc ladder must pass before new skills; no new mechanics outside the current phase |

## 13. Decisions checklist

- [x] Course relationship: personal project, self-paced, no deadlines.
- [x] Repo: public GitHub, MIT, `NOTICE` for PoB.
- [x] Engine: faithful TS port of PoB 2, structure-faithful idiomatic style, Lua file/line references.
- [x] Upstream: single pinned commit (`bb52d6b`, 2026-10-01, tree `0_5`) in `upstream/pob2.json`.
- [x] ModParser: hybrid (dumped lookup tables + pattern converter + on-demand special cases).
- [x] Tree logic: PassiveSpec port (verified rules: alloc modes, forced-global nodes, point accounting, secondary ascendancy).
- [x] Tree rendering: vectors in Phase 1; DDS → WebP art pipeline later.
- [x] Build schema: native JSON mirroring PoB (item pool of raw text, ID references, multi-spec/sets, `unknown` bags); no XML sidecar.
- [x] Items: raw PoB text + ported `Item.lua`.
- [x] Tree versions: bundle `0_5` only; warn + convert older specs.
- [x] Lua tooling: Dockerized LuaJIT + PoB at the pin for oracle and data dumps.
- [x] Golden corpus: hand-authored difficulty ladder + 3–5 real codes.
- [x] First slice: Stormweaver, Arc first.
- [x] Fallback checkpoint at the end of the Arc ladder.
- [x] WSL2 workflow, CI layout, Tauri, React/Zustand/Radix/Tailwind, packs bundled, share links later, signing deferred.
- [ ] Future web hosting (Phase 5): Vercel vs. Cloudflare.

---

## Appendix — Review history

**Reviews 1–2 (architecture & first interview):** Vite (desktop) + Next.js (web) with a shared planner; 3 packages; JSON packs instead of SQLite; no per-domain partial caching; PoB 2 confirmed MIT; React/Zustand/Radix/Tailwind; WSL2 workflow; Stormweaver slice; progressive import; tree UX.

**Review 3 (correctness & strategy):** Corrected the weapon-set rule; recognized PoB's parser/calcs must be ported, not extracted; multi-spec schema; headless-PoB oracle; Zod at extraction only; worker memory/cancellation model; removed unfounded performance claims; Phase 1 split; Arc first; Linux + Windows CI split.

**Review 4 (second interview + upstream source verification at `bb52d6b`):**
1. Confirmed the faithful-port engine strategy, single upstream pin, structure-faithful idiomatic porting style, and hybrid ModParser approach.
2. Verified in source: `tree.json` already exists (no Lua for the tree); 4,914 nodes; weapon-set pathing via `CanPathThroughAllocMode`; forced-global keystones/sockets/ascendancy nodes; PoB's point accounting; secondary ascendancy; exact `<Spec>` XML shape; BC7/BC1 `.dds.zst` art; port sizes.
3. Replaced the own-design tree graph with a port of `PassiveSpec` rules.
4. Vector tree rendering in Phase 1; separate art pipeline later.
5. `Build` now mirrors PoB's model (item pool of raw item text, ID-referenced sets/sockets, secondary ascendancy, mastery effects, node notes, attribute overrides) with per-element `unknown` bags; dropped the XML sidecar.
6. Bundle only tree `0_5` with warn + convert for older specs.
7. Dockerized Lua tooling; hand-authored difficulty-ladder corpus; explicit fallback checkpoint.
8. Public MIT repo; self-paced (no course deadlines).
