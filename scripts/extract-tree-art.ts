import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { decodeImage, findLayer, parseDDSHeader, type ImageInfo } from 'dds-ktx-parser';
import sharp from 'sharp';

interface UpstreamPin {
  repository: string;
  commit: string;
  date: string;
  treeVersion: string;
}

type DdsCoordEntry = number | [number, number, number, number, number];

interface RawTreeWithDds {
  ddsCoords?: Record<string, Record<string, DdsCoordEntry>>;
}

export interface TreeArtSpriteRect {
  sheet: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TreeArtManifest {
  version: string;
  pob2Commit: string;
  generatedAt: string;
  sheets: Record<
    string,
    {
      file: string;
      width: number;
      height: number;
      tier: 'core' | 'icons' | 'masteries';
    }
  >;
  splashes: Record<
    string,
    {
      file: string;
      width: number;
      height: number;
    }
  >;
  sprites: Record<string, TreeArtSpriteRect>;
}

interface DecodedDdsArchive {
  bytes: Uint8Array;
  info: ImageInfo;
}

interface AtlasItem {
  dedupKey: string;
  names: string[];
  pngBuffer: Buffer;
  width: number;
  height: number;
}

function resolvePob2RepoPath(rootDir: string, treeVersion: string): string {
  const candidates = [
    process.env.POB2_PATH,
    path.resolve(rootDir, '../PathOfBuilding-PoE2'),
    '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/PathOfBuilding-PoE2',
    '/home/sasanmartin/.gemini/antigravity/scratch/PathOfBuilding-PoE2',
  ].filter((c): c is string => Boolean(c));

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'src', 'TreeData', treeVersion, 'tree.json'))) {
      return candidate;
    }
  }
  throw new Error(`Could not locate PoB 2 repository for TreeData/${treeVersion}`);
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function hashShort(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
}

function loadDdsArchive(
  cache: Map<string, DecodedDdsArchive>,
  treeDataDir: string,
  fileName: string,
): DecodedDdsArchive {
  const cached = cache.get(fileName);
  if (cached) return cached;

  const fullPath = path.join(treeDataDir, fileName);
  const rawBuf = fs.readFileSync(fullPath);
  const ddsBuf = fileName.endsWith('.zst') ? zlib.zstdDecompressSync(rawBuf) : rawBuf;
  const bytes = new Uint8Array(ddsBuf.buffer, ddsBuf.byteOffset, ddsBuf.byteLength);
  const info = parseDDSHeader(bytes);
  if (!info) {
    throw new Error(`Failed to parse DDS header for ${fileName}`);
  }
  const archive = { bytes, info };
  cache.set(fileName, archive);
  return archive;
}

function normalizeCoord(entry: DdsCoordEntry): {
  sliceIndex: number;
  crop?: { left: number; top: number; width: number; height: number };
} {
  if (typeof entry === 'number') {
    return { sliceIndex: entry };
  }
  const [x0, y0, x1, y1, sliceIndex] = entry;
  return {
    sliceIndex,
    crop: {
      left: Math.max(0, x0),
      top: Math.max(0, y0),
      width: Math.max(1, x1 - x0 + 1),
      height: Math.max(1, y1 - y0 + 1),
    },
  };
}

async function decodeSliceToBuffer(
  archive: DecodedDdsArchive,
  coord: ReturnType<typeof normalizeCoord>,
  targetSize?: { width: number; height: number },
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const layerIndex = Math.max(0, coord.sliceIndex - 1);
  const layer = findLayer(archive.info, 0, 0, layerIndex);
  if (!layer) {
    throw new Error(`Missing DDS layer index ${layerIndex}`);
  }
  const rgba = decodeImage(archive.bytes, archive.info.format, layer);
  let pipeline = sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    raw: {
      width: layer.shape.width,
      height: layer.shape.height,
      channels: 4,
    },
  });

  let outW = layer.shape.width;
  let outH = layer.shape.height;
  if (coord.crop) {
    const left = Math.min(coord.crop.left, layer.shape.width - 1);
    const top = Math.min(coord.crop.top, layer.shape.height - 1);
    const width = Math.min(coord.crop.width, layer.shape.width - left);
    const height = Math.min(coord.crop.height, layer.shape.height - top);
    pipeline = pipeline.extract({ left, top, width, height });
    outW = width;
    outH = height;
  }

  if (targetSize) {
    pipeline = pipeline.resize(targetSize.width, targetSize.height, {
      fit: 'fill',
      kernel: sharp.kernel.lanczos3,
    });
    outW = targetSize.width;
    outH = targetSize.height;
  }

  const buffer = await pipeline.png().toBuffer();
  return { buffer, width: outW, height: outH };
}

async function packShelfAtlas(params: {
  items: AtlasItem[];
  sheetPrefix: string;
  tier: 'core' | 'icons' | 'masteries';
  maxWidth: number;
  maxHeight: number;
  padding: number;
  quality: number;
  alphaQuality: number;
  artOutDir: string;
  manifest: TreeArtManifest;
}): Promise<void> {
  const {
    items,
    sheetPrefix,
    tier,
    maxWidth,
    maxHeight,
    padding,
    quality,
    alphaQuality,
    artOutDir,
    manifest,
  } = params;

  if (items.length === 0) return;

  // Sort tallest first for compact shelf packing
  const sorted = [...items].sort(
    (a, b) => b.height - a.height || b.width - a.width || a.dedupKey.localeCompare(b.dedupKey),
  );

  let pageIdx = 0;
  let cursor = 0;

  while (cursor < sorted.length) {
    let x = 0;
    let y = 0;
    let shelfHeight = 0;
    let usedWidth = 0;
    const placements: Array<{ item: AtlasItem; x: number; y: number }> = [];

    while (cursor < sorted.length) {
      const item = sorted[cursor]!;
      if (x + item.width > maxWidth) {
        x = 0;
        y += shelfHeight + padding;
        shelfHeight = 0;
      }
      if (y + item.height > maxHeight) {
        if (placements.length === 0) {
          throw new Error(`Item ${item.dedupKey} (${item.width}x${item.height}) exceeds max atlas size`);
        }
        break;
      }

      placements.push({ item, x, y });
      usedWidth = Math.max(usedWidth, x + item.width);
      x += item.width + padding;
      shelfHeight = Math.max(shelfHeight, item.height);
      cursor++;
    }

    const canvasW = Math.max(1, usedWidth);
    const canvasH = Math.max(1, y + shelfHeight);
    const webpBuf = await sharp({
      create: {
        width: canvasW,
        height: canvasH,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(
        placements.map((p) => ({
          input: p.item.pngBuffer,
          left: p.x,
          top: p.y,
        })),
      )
      .webp({ quality, alphaQuality, effort: 5 })
      .toBuffer();

    const sheetKey = pageIdx === 0 && cursor >= sorted.length ? sheetPrefix : `${sheetPrefix}-${pageIdx}`;
    const relFile = `atlases/${sheetKey}.${hashShort(webpBuf)}.webp`;
    const outPath = path.join(artOutDir, relFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, webpBuf);

    manifest.sheets[sheetKey] = {
      file: relFile,
      width: canvasW,
      height: canvasH,
      tier,
    };

    for (const p of placements) {
      for (const name of p.item.names) {
        manifest.sprites[name] = {
          sheet: sheetKey,
          x: p.x,
          y: p.y,
          w: p.item.width,
          h: p.item.height,
        };
      }
    }
    pageIdx++;
  }
}

async function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(__dirname, '..');
  const pin = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'upstream', 'pob2.json'), 'utf8'),
  ) as UpstreamPin;
  const pob2Dir = resolvePob2RepoPath(rootDir, pin.treeVersion);
  const treeDataDir = path.join(pob2Dir, 'src', 'TreeData', pin.treeVersion);
  const rawTree = JSON.parse(
    fs.readFileSync(path.join(treeDataDir, 'tree.json'), 'utf8'),
  ) as RawTreeWithDds;

  const ddsCoords = rawTree.ddsCoords ?? {};
  const artOutDir = path.join(rootDir, 'apps', 'desktop', 'public', 'packs', pin.treeVersion, 'art');
  fs.rmSync(artOutDir, { recursive: true, force: true });
  fs.mkdirSync(artOutDir, { recursive: true });

  const manifest: TreeArtManifest = {
    version: pin.treeVersion,
    pob2Commit: pin.commit,
    generatedAt: new Date().toISOString(),
    sheets: {},
    splashes: {},
    sprites: {},
  };

  const archiveCache = new Map<string, DecodedDdsArchive>();

  // Helper to collect deduplicated slices for a group of DDS files
  async function collectAtlasItems(
    files: string[],
    targetSize?: { width: number; height: number },
  ): Promise<AtlasItem[]> {
    const bySlice = new Map<string, AtlasItem>();
    for (const fileName of files) {
      const entries = ddsCoords[fileName];
      if (!entries) continue;
      const archive = loadDdsArchive(archiveCache, treeDataDir, fileName);

      for (const [assetName, rawCoord] of Object.entries(entries)) {
        const coord = normalizeCoord(rawCoord);
        const cropKey = coord.crop
          ? `${coord.crop.left},${coord.crop.top},${coord.crop.width},${coord.crop.height}`
          : 'full';
        const dedupKey = `${fileName}#${coord.sliceIndex}:${cropKey}`;
        const existing = bySlice.get(dedupKey);
        if (existing) {
          existing.names.push(assetName);
          continue;
        }
        const decoded = await decodeSliceToBuffer(archive, coord, targetSize);
        bySlice.set(dedupKey, {
          dedupKey,
          names: [assetName],
          pngBuffer: decoded.buffer,
          width: decoded.width,
          height: decoded.height,
        });
      }
    }
    return [...bySlice.values()];
  }

  // 1. Center Compass (BGTree & BGTreeActive -> core standalone 1024x1024 WebP sheets)
  const centerFile = 'ascendancy-background_4008_4008_BC7.dds.zst';
  if (ddsCoords[centerFile]) {
    const archive = loadDdsArchive(archiveCache, treeDataDir, centerFile);
    for (const [assetName, rawCoord] of Object.entries(ddsCoords[centerFile]!)) {
      const decoded = await decodeSliceToBuffer(archive, normalizeCoord(rawCoord), {
        width: 1024,
        height: 1024,
      });
      const webpBuf = await sharp(decoded.buffer).webp({ quality: 82, alphaQuality: 90 }).toBuffer();
      const slug = slugify(assetName);
      const relFile = `center/${slug}.${hashShort(webpBuf)}.webp`;
      const outPath = path.join(artOutDir, relFile);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, webpBuf);

      const sheetKey = `center:${slug}`;
      manifest.sheets[sheetKey] = {
        file: relFile,
        width: decoded.width,
        height: decoded.height,
        tier: 'core',
      };
      manifest.sprites[assetName] = {
        sheet: sheetKey,
        x: 0,
        y: 0,
        w: decoded.width,
        h: decoded.height,
      };
    }
  }

  // 2. Individual Class & Ascendancy Splashes (on-demand 512x512 WebP)
  const splashFile = 'ascendancy-background_1500_1500_BC7.dds.zst';
  if (ddsCoords[splashFile]) {
    const archive = loadDdsArchive(archiveCache, treeDataDir, splashFile);
    for (const [assetName, rawCoord] of Object.entries(ddsCoords[splashFile]!)) {
      const decoded = await decodeSliceToBuffer(archive, normalizeCoord(rawCoord), {
        width: 512,
        height: 512,
      });
      const webpBuf = await sharp(decoded.buffer).webp({ quality: 80, alphaQuality: 85 }).toBuffer();
      const slug = slugify(assetName);
      const relFile = `splashes/${slug}.${hashShort(webpBuf)}.webp`;
      const outPath = path.join(artOutDir, relFile);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, webpBuf);

      manifest.splashes[assetName] = {
        file: relFile,
        width: decoded.width,
        height: decoded.height,
      };
    }
  }

  // 3. Node Frames Atlas (core)
  const frameFiles = [
    'group-background_100_100_BC7.dds.zst',
    'group-background_112_112_BC7.dds.zst',
    'group-background_160_164_BC7.dds.zst',
    'group-background_164_164_BC7.dds.zst',
    'group-background_168_168_BC7.dds.zst',
    'group-background_168_172_BC7.dds.zst',
    'group-background_216_216_BC7.dds.zst',
    'group-background_228_232_BC7.dds.zst',
  ];
  await packShelfAtlas({
    items: await collectAtlasItems(frameFiles),
    sheetPrefix: 'frames',
    tier: 'core',
    maxWidth: 2048,
    maxHeight: 2048,
    padding: 4,
    quality: 85,
    alphaQuality: 90,
    artOutDir,
    manifest,
  });

  // 4. Socketed Jewels Atlas (core)
  await packShelfAtlas({
    items: await collectAtlasItems(['jewel-sockets_160_164_BC7.dds.zst'], {
      width: 112,
      height: 112,
    }),
    sheetPrefix: 'jewels',
    tier: 'core',
    maxWidth: 1024,
    maxHeight: 1024,
    padding: 4,
    quality: 85,
    alphaQuality: 90,
    artOutDir,
    manifest,
  });

  // 5. Group Backdrops Atlas (core)
  const groupFiles = [
    'group-background_368_368_BC7.dds.zst',
    'group-background_476_476_BC7.dds.zst',
    'group-background_536_536_BC7.dds.zst',
    'group-background_748_392_BC7.dds.zst',
  ];
  await packShelfAtlas({
    items: await collectAtlasItems(groupFiles),
    sheetPrefix: 'groups',
    tier: 'core',
    maxWidth: 2048,
    maxHeight: 2048,
    padding: 4,
    quality: 82,
    alphaQuality: 85,
    artOutDir,
    manifest,
  });

  // 6. Mastery Watermarks Atlas (masteries tier)
  await packShelfAtlas({
    items: await collectAtlasItems(['mastery-active-effect_784_776_BC7.dds.zst'], {
      width: 192,
      height: 192,
    }),
    sheetPrefix: 'masteries',
    tier: 'masteries',
    maxWidth: 2048,
    maxHeight: 2048,
    padding: 4,
    quality: 75,
    alphaQuality: 80,
    artOutDir,
    manifest,
  });

  // 7. Passive Skill Icons Atlases (icons tier; excludes skills-disabled_*)
  const iconFiles = Object.keys(ddsCoords)
    .filter(
      (f) =>
        (f.startsWith('skills_') || f === 'legion_128_128_BC1.dds.zst' || f === 'legion_64_64_BC1.dds.zst') &&
        !f.startsWith('skills-disabled_'),
    )
    .sort();
  await packShelfAtlas({
    items: await collectAtlasItems(iconFiles, { width: 64, height: 64 }),
    sheetPrefix: 'skills',
    tier: 'icons',
    maxWidth: 2048,
    maxHeight: 2048,
    padding: 0,
    quality: 80,
    alphaQuality: 85,
    artOutDir,
    manifest,
  });

  const manifestPath = path.join(artOutDir, 'art-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));

  // Compute total WebP size & create reproducible dist tarball + scripts/art-pack-pin.json
  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const assetName = `tree-art-${pin.treeVersion}.tar.gz`;
  const tarPath = path.join(distDir, assetName);
  execFileSync('tar', ['-czf', tarPath, '-C', artOutDir, '.']);

  const tarBytes = fs.statSync(tarPath).size;
  const tarSha = crypto.createHash('sha256').update(fs.readFileSync(tarPath)).digest('hex');

  const releaseTag = `art-pack-${pin.treeVersion}`;
  const pinOut = {
    version: pin.treeVersion,
    releaseTag,
    assetName,
    downloadUrl: `https://github.com/Sasanmartin/Tree-of-Exile/releases/download/${releaseTag}/${assetName}`,
    sha256: tarSha,
    bytes: tarBytes,
  };
  fs.writeFileSync(
    path.join(rootDir, 'scripts', 'art-pack-pin.json'),
    `${JSON.stringify(pinOut, null, 2)}\n`,
  );

  // Also write local pin marker so fetch:art treats freshly extracted dir as up to date
  fs.writeFileSync(path.join(artOutDir, '.art-pin.sha256'), `${tarSha}\n`);

  let totalArtBytes = 0;
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else totalArtBytes += fs.statSync(full).size;
    }
  };
  walk(artOutDir);

  console.log(
    `Extracted art pack '${pin.treeVersion}': ${Object.keys(manifest.sheets).length} sheets, ${Object.keys(manifest.splashes).length} splashes, ${Object.keys(manifest.sprites).length} sprites`,
  );
  console.log(
    `Total art dir: ${(totalArtBytes / (1024 * 1024)).toFixed(2)} MB | Tarball (${tarPath}): ${(tarBytes / (1024 * 1024)).toFixed(2)} MB | SHA-256: ${tarSha.slice(0, 12)}...`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
