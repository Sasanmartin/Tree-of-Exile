import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface ArtPackPin {
  version: string;
  releaseTag: string;
  assetName: string;
  downloadUrl: string;
  sha256: string;
  bytes: number;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const optional = args.has('--optional');
  const force = args.has('--force');

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(__dirname, '..');
  const pinPath = path.join(__dirname, 'art-pack-pin.json');
  if (!fs.existsSync(pinPath)) {
    throw new Error(`Missing art pack pin file at ${pinPath}`);
  }

  const pin = JSON.parse(fs.readFileSync(pinPath, 'utf8')) as ArtPackPin;
  const artDir = path.join(rootDir, 'apps', 'desktop', 'public', 'packs', pin.version, 'art');
  const markerPath = path.join(artDir, '.art-pin.sha256');
  const manifestPath = path.join(artDir, 'art-manifest.json');

  if (!force && fs.existsSync(markerPath) && fs.existsSync(manifestPath)) {
    const currentHash = fs.readFileSync(markerPath, 'utf8').trim();
    if (currentHash === pin.sha256) {
      console.log(`Art pack '${pin.version}' already up to date (${pin.sha256.slice(0, 12)}).`);
      return;
    }
  }

  const url = process.env.TREE_ART_URL || pin.downloadUrl;
  console.log(`Fetching art pack '${pin.version}' from ${url}...`);

  let tarBuffer: Buffer;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    tarBuffer = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    if (optional) {
      console.warn(
        `[fetch:art] Optional fetch failed (${err instanceof Error ? err.message : String(err)}); continuing without tree art.`,
      );
      return;
    }
    throw err;
  }

  const actualSha = crypto.createHash('sha256').update(tarBuffer).digest('hex');
  if (actualSha !== pin.sha256) {
    throw new Error(
      `Art pack SHA-256 mismatch for ${url}: expected ${pin.sha256}, got ${actualSha}`,
    );
  }

  const tmpTar = path.join(os.tmpdir(), `${pin.assetName}.${Date.now()}.tar.gz`);
  fs.writeFileSync(tmpTar, tarBuffer);
  try {
    fs.rmSync(artDir, { recursive: true, force: true });
    fs.mkdirSync(artDir, { recursive: true });
    execFileSync('tar', ['-xzf', tmpTar, '-C', artDir]);
    fs.writeFileSync(markerPath, `${pin.sha256}\n`);
    console.log(
      `Installed art pack '${pin.version}' (${(tarBuffer.length / (1024 * 1024)).toFixed(2)} MB) -> ${artDir}`,
    );
  } finally {
    fs.rmSync(tmpTar, { force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
