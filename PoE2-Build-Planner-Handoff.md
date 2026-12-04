# Project handoff — PoE 2 build planner (desktop first, web later)

**Last updated:** 2026-11-24  
**Status:** Phases 1a–3 complete (npm workspaces monorepo, committed `0_5` tree/skills/items packs, `PassiveSpec` port, Canvas 2D planner UI, PoB 2 codec, `ModDB`/`ModParser`/`Item`/`CalcDefence`/`CalcOffence` engine, pack-caching worker pool, `scripts/check-boundaries.mjs` CI linter, and Dockerized LuaJIT oracle scaffold); **Phase 4 is next** (full PoB 2 export + round-trip corpus, `ConfigPanel` + unsupported-mod warning UI, hovered-node deltas, Power Report, share links). Native Windows `src-tauri/` packaging is deferred while the Vite `browserDevPlatform` loop is active.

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
| Platform | Windows desktop app (Tauri 2 NSIS installer or `winapp` MSIX; `src-tauri/` currently deferred) | Confirmed |
| Repo & license | Public GitHub repo, MIT, `NOTICE` for PoB | Confirmed |
| Pace | Self-paced, no course deadlines | Confirmed |
| Dev workflow (WSL2) | Vite + `browserDevPlatform` in Windows browser; Linux CI (`ci.yml`) for lint/typecheck/tests; manual `oracle.yml` for LuaJIT oracle & dumps; Windows CI for installers (Phase 4) | Confirmed |
| Desktop shell | Tauri 2 (NSIS) or `winapp` MSIX packaging (`src-tauri/` deferred until Phase 4); Electron fallback | Confirmed |
| Desktop UI | React + Vite + TypeScript | Confirmed |
| UI state & primitives | Zustand (+ Undo/Redo) + Radix UI + Tailwind CSS v4 + Lucide | Confirmed |
| Future website | Static Vite SPA hosting (zero SSR runtime) vs. Next.js (`apps/web` + SSR share pages) | Deferred (Phase 5) |
| Monorepo | npm workspaces (`packages/core`, `packages/pob2`, `packages/planner` + `apps/desktop`), Internal TS Package pattern, enforced by `scripts/check-boundaries.mjs` | Confirmed |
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
| Compute | ≤ 4 workers (`min(4, max(1, hardwareConcurrency - 1))`); per-worker pack caching via `INIT`; lightweight `CALC` payloads; latest-wins superseding + `calculateBatch`; lazy hovered-node deltas; base `ModDB` snapshot for Power Report | Confirmed |
| Share links | Raw codes in MVP; `pobb.in`/poe.ninja via Tauri HTTP plugin later | Confirmed |
| PWA / SSR for planner / backend | Not used in the desktop phase | Confirmed |
| Web hosting | Static Vite SPA (Cloudflare Pages / Vercel / GitHub Pages) vs. Next.js SSR | Deferred (Phase 5) |

## 5. Target architecture

### Monorepo layout

```
apps/desktop        Vite + React shell (`browserDevPlatform`); `src-tauri/` deferred until Phase 4
apps/web            Future web shell (Phase 5 — static Vite SPA vs. Next.js + SSR share pages)
packages/core       pure TS: schemas, GameData types, ported PassiveSpec rules, ModDB/ModStore,
                    ported ModParser + Calc modules (CalcSetup/CalcActiveSkill/CalcPerform/CalcOffence/CalcDefence), ported Item parser
packages/pob2       PoB 2 code codec (base64url + zlib + XML) ↔ native Build, unknown-bag preservation
packages/planner    <PlannerApp />, Zustand stores, Radix primitives, Tailwind v4 tokens, Canvas tree
scripts/            tsx normalizers (`extract-tree.ts`, `extract-data.ts`, `extract-items.ts`),
                    Zod validation, and `check-boundaries.mjs` (`npm run lint`)
scripts/lua/        LuaJIT dump script (`dump-data.lua`) for PoB's Data/ and ModParser lookup tables
oracle/             Dockerfile + headless PoB 2 runner (`run.lua`) + corpus manifest (`corpus/ladder.json`) + golden JSON (`golden/`)
upstream/pob2.json  pinned PoB 2 commit / date / tree version
NOTICE              MIT attribution for PathOfBuilding Community
```

Internal TS Package pattern: each package's `"exports"` points at `./src/index.ts`; Vite and Vitest compile TS directly under npm workspaces (`"workspaces": ["packages/*", "apps/*"]`).

### One planner, multiple shells

- **WSL2 dev:** `<PlannerApp platform={browserDevPlatform} />` in the Windows browser (HMR, DevTools; packs via `fetch`, builds in `localStorage`/`IndexedDB`).
- **Desktop (Phase 4):** `<PlannerApp platform={tauriPlatform} />` in WebView2 (Tauri 2 NSIS or `winapp` MSIX); packs bundled; builds written atomically under `%APPDATA%`.
- **Web (Phase 5):** Either a static Vite SPA build of `apps/desktop` or `<PlannerApp platform={webPlatform} />` inside Next.js (`next/dynamic` with `ssr: false` + `/build/[id]` SSR share pages).

```ts
interface Platform {
  repo: GameRepository
  builds: BuildStoreAdapter
  clipboard: ClipboardAdapter
  calc?: CalcEngineAdapter
  getAssetUrl(relativePath: string): string
  openExternal(url: string): void
  fetchShareLink?(url: string): Promise<string> // Phase 4+; desktop via Tauri HTTP plugin
}
```

Architectural boundaries are enforced in CI by `scripts/check-boundaries.mjs` (`npm run lint`):
- `packages/planner/src/**` forbids `@tauri-apps/*`, `next/*`, `node:*` (outside Vitest tests), and `new Worker(`.
- `packages/core/src/**` forbids `react`, `react-dom`, `@poe2/planner`, `@poe2/pob2` (outside integration tests), `@tauri-apps/*`, and `next/*`.
- `packages/pob2/src/**` forbids `react`, `react-dom`, `@poe2/planner`, `@tauri-apps/*`, and `next/*`.

### State management & UI

- **`useBuildStore`** (Zustand + `zundo` + Immer): the persisted `Build`, with undo/redo.
- **`useUiStore`**: ephemeral high-frequency state — active tab, search, allocation mode (`global`/`set1`/`set2`), default travel attribute, hovered node, path/refund preview IDs, latest `CalcResult`.
- **Radix UI + Tailwind CSS v4 + Lucide** for dialogs, popovers, selects and keyboard navigation.

### Core and I/O separation

```ts
// packages/core — pure, synchronous, no I/O
export function compute(build: Build, data: GameData): CalcSnapshot

// implemented per platform
export interface GameRepository {
  loadPack(version: string): Promise<GameData>
  loadTreePack(treeVersion: string): Promise<PassiveTreePack>
  loadSkillsPack?(version: string): Promise<SkillsPack>
  loadItemsPack?(version: string): Promise<ItemsPack>
}
```

`GameRepository.loadPack(version)` unifies loading the `0_5` `tree.json`, `skills.json`, and `items.json` packs into a single `GameData` object (while keeping the granular loaders for backwards compatibility). JSON packs (not SQLite) are used because `compute()` needs synchronous in-memory lookups inside workers, the combined pack size (~3.5 MB) is compact, and one pack format + one loader serves every shell.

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

- Always run a full `compute()` per edit. No partial per-domain caching.
- **Pack-caching Web Worker pool:** Pool size `min(4, max(1, (navigator?.hardwareConcurrency || 2) - 1))`. Each worker caches `tree`, `skills`, and `items` once via an `INIT` message keyed by `packKey` / `packVersion` (with concurrent-`INIT` coalescing), so the ~3.5 MB JSON packs are never re-serialized on every `postMessage`.
- **Lightweight `CALC` messages & latest-wins superseding:** `CALC` messages send only `{ id, type: 'CALC', build }` (a few KB). Interactive edits use latest-wins superseding (stale in-flight UI jobs are cleanly rejected/discarded), while `calculateBatch` distributes bulk jobs across the pool. Worker `onerror` cleans up pending promises without leaking hung calls.
- Hovered-node deltas are computed lazily (as PoB does) in Phase 4. Only the "Power Report" scans all nodes, reusing a `CalcSetup`/`CalcEnv` base snapshot across the worker pool.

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

- Repo on the WSL ext4 filesystem using npm workspaces. `npm run dev:web` (`npm --workspace=@poe2/desktop run dev`) → `http://localhost:5173` in the Windows browser.
- **CI:**
  - `ci.yml` (`ubuntu-latest`, every push/PR to `main`): `npm ci`, `npm run lint` (`scripts/check-boundaries.mjs`), `npm run typecheck`, and `npm test` (Vitest incl. parity tests).
  - `oracle.yml` (`ubuntu-latest`, `workflow_dispatch`): builds `oracle/Dockerfile` (pinned at `bb52d6b`), runs `oracle/run.lua` against `oracle/corpus/ladder.json` and `scripts/lua/dump-data.lua`, and uploads `oracle/golden/` + raw dumps as workflow artifacts.
  - `release-desktop.yml` (`windows-latest`, `workflow_dispatch` + tags, Phase 4): Windows installer build.
  - Public repo ⇒ free Actions minutes, including Windows runners.
- **Windows packaging options (deferred from Phase 1b to Phase 4):**
  - **Tauri 2 NSIS installer (`apps/desktop/src-tauri/`):** currently deferred; ~50 lines of Rust wiring `fs`, `dialog`, `clipboard-manager`, `window-state`, `single-instance` (`http` later) for a compact WebView2 `.exe` installer.
  - **`winapp` MSIX packaging:** alternative/complementary native Windows MSIX packaging & signing workflow via the Windows App CLI (`.agents/skills/winapp-*` skills are already staged in the repo).
- **Optional native loop:** a separate clone on the Windows filesystem for occasional `tauri dev` or `winapp` testing. Never run Windows tooling against `\\wsl$` paths.
- **`%APPDATA%\<app>`:** `builds/<uuid>.json` (atomic write + rolling backup) and `builds/index.json`. Packs are bundled app resources.

## 9. Future web specifics & Vite ↔ Next.js sharing rules

1. Load `PlannerApp` via `next/dynamic(() => import('@poe2/planner'), { ssr: false })` inside a thin client component (if using Next.js), or mount `<PlannerApp platform={webPlatform} />` directly in a static Vite SPA.
2. Never `import` assets in `packages/planner`; use `platform.getAssetUrl(path)`.
3. Never call `new Worker()` in `packages/planner`; use `platform.calc` (enforced by `npm run lint`).
4. Tailwind v4: `@source "../../packages/planner/src";` in the shared CSS entry.
5. `transpilePackages: ['@poe2/planner', '@poe2/core', '@poe2/pob2']` in `next.config.ts` (if using Next.js).
6. No `next/*`, `@tauri-apps/*`, or `node:*` in shared runtime packages; inject via `Platform` (enforced by `scripts/check-boundaries.mjs`).
7. **Phase 5 hosting trade-off:** Static Vite SPA hosting (Cloudflare Pages / Vercel / GitHub Pages) requires zero SSR server runtime and deploys the exact same `apps/desktop` bundle if build sharing uses URL fragments/pastes; Next.js SSR (`apps/web`) is only needed if server-rendered `/build/[id]` OpenGraph/share pages are wanted.

## 10. Roadmap (self-paced, part-time estimates)

1. **Phase 1a — Monorepo, tree pack, PassiveSpec port (Complete).**
   - npm workspaces monorepo, Vitest, `ci.yml`, `NOTICE`, MIT `LICENSE`, `upstream/pob2.json`.
   - `scripts/extract-tree.ts` → committed `apps/desktop/public/packs/0_5/tree.json`.
   - `Build` schema (§6) + migration scaffold.
   - Ported `PassiveSpec` rules + point accounting, test-driven (`passiveSpec.test.ts`, `realTreeIntegration.test.ts`).
2. **Phase 1b — Vector tree UI, PoB tree import, browser persistence (Complete; native `src-tauri/` deferred).**
   - Canvas 2D vector renderer, pan/zoom, hit-testing, layer colors, path and refund previews, attribute popover, search, undo/redo.
   - `packages/pob2` decoder for build basics, specs and raw item pool; tree-version warning/convert.
   - `browserDevPlatform` (`localStorage` + `fetch`). (`tauriPlatform` / `src-tauri/` / `release-desktop.yml` and optional DDS → WebP art pipeline deferred.)
3. **Phase 2 — ModDB/ModParser/CalcOffence port, Arc vertical slice (Complete).**
   - Ported `ModDB`/`ModStore`, `ModParser`, `CalcOffence` pipeline, and 6-rung Arc difficulty ladder tests; `scripts/extract-data.ts` → committed `0_5/skills.json`.
   - Skills UI (`SkillsPanel`) and `StatsBreakdownBar` (13+ breakdown modal tabs + unparsed mod badge).
4. **Phase 3 — Items, defences, weapon sets, calc split & worker pool (Complete).**
   - Ported `Item.lua` (`packages/core/src/calc/item.ts`), runes/soul cores, `CalcDefence.ts`, Spirit/Archmage, Weapon Set 1/2 swapping, `scripts/extract-items.ts` → committed `0_5/items.json`, and `ItemsPanel`.
   - Refactored calc pipeline into PoB 2's 1:1 module split (`CalcSetup` → `CalcActiveSkill` → `CalcPerform` → `CalcOffence`), unified `GameRepository.loadPack`, pack-caching Web Worker pool, `scripts/check-boundaries.mjs` (`npm run lint`), and Dockerized LuaJIT oracle + `scripts/lua/dump-data.lua` scaffold (`oracle.yml`).
5. **Phase 4 — Export, ConfigPanel, Power Reports & Desktop Shell (Complete).**
   - Full PoB 2 export + round-trip corpus tests (`decode → export → re-decode → deep-equal`).
   - `ConfigPanel` UI (boss presets, charges, shock/infusion/arcane surge toggles) + dedicated unsupported-mod warning UI surfacing unparsed lines prominently across items/skills/tree.
   - Lazy hovered-node deltas + Power Report (using `CalcSetup` `cloneCalcEnv` + worker pool `calculateNodeDeltas`) + Canvas heatmap overlay.
   - Share-link import (`platform.fetchShareLink()`).
   - Native Windows desktop shell (`apps/desktop/src-tauri/` Tauri 2 + `tauriPlatform`, `.github/workflows/release-desktop.yml` NSIS + optional `winapp` MSIX pipeline).
6. **Phase 5 — Expansion & web (Core mechanics, Jewel UI, Flasks/Charms & static web complete; external oracle corpus pending Windows/GitHub run).**
   - Implemented **Spark** (`projectileCount` & `sparkHitsPerCast`), **Orb of Storms** (`orbOfStormsTriggerRate`), **Ailments & DoT** (Shock magnitude, Ignite, Bleed, Poison, Electrocute buildup, `Combined DPS`, and `Ailments` breakdown), active-toggled **Flasks & Charms** (`flask1..2Active`, `charm1..3Active` + intrinsic buffs), and right-click **Tree Jewel Socket Popover** (`JewelSocketPopover`).
   - Added static Vite SPA **`#build=<shareCode>`** URL-hash sharing + `.github/workflows/deploy-web.yml` (GitHub Pages with `--base=./`) and `scripts/bench-calc.ts` (`npm run bench`).
   - External next step: push to GitHub, populate `oracle/corpus/ladder.json` Windows PoB 2 exports, run `.github/workflows/oracle.yml` to commit `oracle/golden/*.json`, and trigger `.github/workflows/release-desktop.yml` for signed/NSIS/MSIX builds.

## 11. Phase 1a kickoff steps (Historical reference — completed)

1. **Repo bootstrap:** `git init`; MIT `LICENSE`; `NOTICE` (PoB copyright + license text); `upstream/pob2.json` with commit `bb52d6b…`, date `2026-10-01`, tree `0_5`.
2. **Reference clone:** clone PoB 2 at the pinned commit into a sibling directory (`/home/sasanmartin/projects/PathOfBuilding-PoE2`), never vendored.
3. **Workspace skeleton:** `package.json` (`"workspaces": ["packages/*", "apps/*"]`), `tsconfig.base.json`, `packages/core`, `packages/pob2`, `packages/planner`, `apps/desktop`, `.github/workflows/ci.yml`.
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

## 12. Targets, measured benchmarks, and risks

Measured on Node 24 (`npm run bench` via `scripts/bench-calc.ts`) against full `0_5` packs (`tree.json` + `skills.json` + `items.json`):

- Cold pack JSON load: **26.1 ms** (target < 1.5 s).
- Single full `calculateBuild`: **p50 = 0.85 ms**, **p95 = 1.63 ms**.
- 240-node Power Report (`calculateNodeDeltas` using `cloneCalcEnv`): **160.5 ms** single-thread (offloaded/chunked across up to 4 Web Workers in the UI).
- Engine + pack heap memory: **26 MB** (target < 500 MB including worker pool copies).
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
- [x] WSL2 workflow (`npm` workspaces), CI layout (`npm run lint` + typecheck + test + `oracle.yml`), React/Zustand/Radix/Tailwind, packs bundled, share links & native Windows packaging (`src-tauri/` NSIS vs `winapp` MSIX) deferred to Phase 4.
- [x] Web hosting (Phase 5): static Vite SPA (`#build=<shareCode>` hash sharing + `.github/workflows/deploy-web.yml` for GitHub Pages; optional Next.js `apps/web` deferred unless SSR OpenGraph previews are needed).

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
