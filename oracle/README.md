# PoB 2 Parity Oracle & Lua Data Dumper

Dockerized headless **Path of Building 2** (`PathOfBuildingCommunity/PathOfBuilding-PoE2`) runner pinned to the commit in [`upstream/pob2.json`](../upstream/pob2.json) (`bb52d6b368307457eb9c54bb13f1829993d390b1`).

Normal CI (`ci.yml`) runs Vitest without Lua by comparing our TypeScript engine against committed packs and golden JSON. This directory provides the reproducible LuaJIT oracle used to:

1. Generate golden calculation snapshots (`oracle/golden/*.json`) from `HeadlessWrapper.lua`.
2. Dump PoB 2's raw `src/Data/*` tables and `Modules/ModParser.lua` lookup tables to JSON via `scripts/lua/dump-data.lua`.

---

## Contents

- `Dockerfile` — Ubuntu 24.04 image with `luajit`, `lua-zlib`, `lua-cjson`, `lua-sec`, `lua-socket`, `lua-rex-pcre2`, and PoB 2 checked out at the pinned commit.
- `run.lua` — Headless oracle runner supporting single build inputs (`.xml` or `.txt` PoB 2 share code) and batch corpus mode (`--corpus oracle/corpus/ladder.json`).
- `corpus/ladder.json` — Manifest for the 7-rung Arc/Stormweaver difficulty ladder plus 4 community end-to-end build slots.
- `golden/` — Committed golden JSON snapshots produced by `run.lua` (created/updated when corpus builds are exported and run).

---

## Running Locally with Docker

Build the oracle image from the **repository root**:

```bash
docker build -f oracle/Dockerfile -t poe2-oracle .
```

### 1. Run the corpus manifest (`oracle/corpus/ladder.json`)

```bash
docker run --rm -v "$PWD:/workspace" poe2-oracle \
  --corpus /workspace/oracle/corpus/ladder.json \
  --out-dir /workspace/oracle/golden
```

Entries with `xml`, `xmlPath`, or `code` populated are evaluated via `HeadlessWrapper.lua` and written to `oracle/golden/<id>.json`. Placeholder entries awaiting PoB 2 exports are cleanly skipped with a log message.

### 2. Evaluate a single `.xml` or PoB share code `.txt`

```bash
docker run --rm -v "$PWD:/workspace" poe2-oracle \
  /workspace/path/to/build.xml > build-golden.json
```

### 3. Dump raw PoB 2 data & `ModParser` lookup tables

```bash
docker run --rm -v "$PWD:/workspace" --entrypoint luajit poe2-oracle \
  dump-data.lua --out /workspace/oracle/dumps
```

This emits `misc.json`, `skill_stat_map.json`, `gems.json`, `skills.json`, `bases.json`, `runes.json`, `mod_item.json`, `mod_jewel.json`, `mod_parser_tables.json`, and `manifest.json` under `oracle/dumps/`.

---

## Running via GitHub Actions (`oracle.yml`)

1. Open **Actions → PoB 2 Oracle & Data Dumps** in GitHub.
2. Click **Run workflow** (optionally overriding `pob2_commit`; defaults to `bb52d6b368307457eb9c54bb13f1829993d390b1`).
3. Download the `oracle-golden` and `pob2-raw-dumps` workflow artifacts once the job completes.

---

## Updating Dumps & Golden Files on Upstream Pin Bumps

When bumping PoB 2 to a newer upstream commit:

1. Update `commit`, `date`, and `treeVersion` (if changed) in [`upstream/pob2.json`](../upstream/pob2.json), and update the default `POB2_COMMIT` in `oracle/Dockerfile`, `oracle/run.lua`, `scripts/lua/dump-data.lua`, and `.github/workflows/oracle.yml`.
2. Diff upstream Lua between the old and new commits (`git diff <old>..<new> -- src/Modules src/Classes`) and port only changed TypeScript logic in `packages/core/src/`.
3. Rebuild the oracle image and regenerate raw dumps + golden JSON (either locally via Docker or via `oracle.yml`).
4. Re-run the TypeScript pack normalizers:
   ```bash
   npm run extract:tree
   npm run extract:data
   npm run extract:items
   ```
5. Verify everything passes before committing:
   ```bash
   npm run lint && npm run typecheck && npm test
   ```
