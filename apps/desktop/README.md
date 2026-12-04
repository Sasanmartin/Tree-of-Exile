# PoE 2 Build Planner — Desktop Shell (`@poe2/desktop`)

Native **Tauri 2** desktop wrapper and Vite browser preview sharing the `@poe2/planner`, `@poe2/core`, and `@poe2/pob2` packages.

## Day-to-Day Browser Dev (WSL2 / Linux / Windows)

From the repository root:

```bash
npm run dev:web
```

Uses `browserDevPlatform` (`localStorage` + `fetch`) at `http://localhost:5173`.

## Native Windows Desktop (Tauri 2 NSIS Installer)

Run inside a **Windows clone** (do not run Windows Rust/Tauri tooling against `\\wsl$` paths):

```powershell
# Prerequisites: Rust (rustup), Visual Studio C++ Build Tools, WebView2 Runtime
npm ci
cd apps/desktop

# Run live Tauri 2 desktop window
npm run tauri:dev

# Build NSIS installer (.exe under src-tauri/target/release/bundle/nsis/)
npm run tauri:build
```

At runtime inside Tauri (`window.__TAURI_INTERNALS__.invoke`), `main.tsx` automatically switches to `tauriPlatform`, which stores builds atomically with `.bak` rolling backups under `%APPDATA%\com.poe2.buildplanner\builds\` and fetches `pobb.in` / `pastebin.com` share links natively without browser CORS limits.

## Optional MSIX Packaging via `winapp` (Windows App CLI)

After building `apps/desktop/src-tauri/target/release/poe2-build-planner.exe`:

```powershell
cd apps/desktop
mkdir msix-stage -Force
copy .\src-tauri\target\release\poe2-build-planner.exe .\msix-stage\
copy -Recurse .\windows\Assets .\msix-stage\Assets -Force

# Package unsigned or dev-signed MSIX for sideload testing:
winapp package .\msix-stage --manifest .\windows\Package.appxmanifest --skip-pri --generate-cert --output .\PoE2BuildPlanner.msix
```

GitHub Actions (`.github/workflows/release-desktop.yml`) builds the NSIS installer automatically on `v*` tags or manual `workflow_dispatch` (with an optional `package_msix` toggle for MSIX output).
