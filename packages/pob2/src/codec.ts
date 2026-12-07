import {
  BuildSchema,
  type Build,
  type Gem,
  type ItemSet,
  type SkillGroup,
  type SkillSet,
  type StoredItem,
  type TreeSpec,
  type UnknownXml,
} from '@poe2/core';
import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';
import { Unzlib, zlibSync } from 'fflate';

export const DEFAULT_MAX_COMPRESSED_BYTES = 512 * 1024; // 512 KB
export const DEFAULT_MAX_DECOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_UPSTREAM_COMMIT = 'bb52d6b368307457eb9c54bb13f1829993d390b1';
export const DEFAULT_TREE_VERSION = '0_5';
export const DEFAULT_BUILD_NAME = 'Unnamed Build';

export type Pob2CodecErrorCode =
  | 'EMPTY_INPUT'
  | 'INVALID_BASE64'
  | 'COMPRESSED_TOO_LARGE'
  | 'DECOMPRESSED_TOO_LARGE'
  | 'DECOMPRESS_FAILED'
  | 'INVALID_XML'
  | 'MISSING_ROOT'
  | 'SCHEMA_VALIDATION_FAILED';

export class Pob2CodecError extends Error {
  readonly code: Pob2CodecErrorCode;
  override readonly cause?: unknown;

  constructor(code: Pob2CodecErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'Pob2CodecError';
    this.code = code;
    this.cause = cause;
  }
}

export interface DecodePob2Options {
  maxCompressedBytes?: number;
  maxDecompressedBytes?: number;
}

export interface UnknownXmlElement {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: UnknownXmlElement[];
  scope?: 'root' | 'Build' | 'Tree' | 'Items' | 'Skills' | 'Config' | 'Notes';
}

type OrderedXmlNode = {
  ':@'?: Record<string, string>;
  '#text'?: string;
  [tagName: string]: OrderedXmlNode[] | Record<string, string> | string | undefined;
};

const BASE64URL_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/;
const STREAM_CHUNK_BYTES = 256;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function unescapeXmlEntities(value: string): string {
  if (!value.includes('&')) {
    return value;
  }
  return value
    .replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(apos|quot|gt|lt|amp));/g, (match, dec, hex, named) => {
      if (dec !== undefined) {
        const codePoint = Number.parseInt(dec as string, 10);
        return codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
      }
      if (hex !== undefined) {
        const codePoint = Number.parseInt(hex as string, 16);
        return codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
      }
      switch (named) {
        case 'apos':
          return "'";
        case 'quot':
          return '"';
        case 'gt':
          return '>';
        case 'lt':
          return '<';
        case 'amp':
          return '&';
        default:
          return match;
      }
    });
}

function computeAdler32(chunks: Uint8Array[]): number {
  let a = 1;
  let b = 0;
  for (const chunk of chunks) {
    const len = chunk.byteLength;
    let i = 0;
    while (i < len) {
      const end = Math.min(i + 5552, len);
      for (; i < end; i++) {
        a += chunk[i]!;
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
  }
  return ((b << 16) | a) >>> 0;
}

/**
 * Decodes a PoB 2 share code (URL-safe Base64 + zlib) into a raw XML string.
 * Enforces both `maxCompressedBytes` (default 512 KB) and `maxDecompressedBytes` (default 10 MB)
 * in streaming chunks so decompression bombs fail fast without exhausting memory.
 */
export function decodePob2CodeToXml(code: string, options?: DecodePob2Options): string {
  const maxCompressedBytes = options?.maxCompressedBytes ?? DEFAULT_MAX_COMPRESSED_BYTES;
  const maxDecompressedBytes = options?.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;

  const stripped = code.replace(/\s+/g, '');
  if (stripped.length === 0) {
    throw new Pob2CodecError('EMPTY_INPUT', 'PoB 2 share code is empty');
  }

  if (!BASE64URL_PATTERN.test(stripped) || stripped.length % 4 === 1) {
    throw new Pob2CodecError('INVALID_BASE64', 'Invalid Base64 characters or length in PoB 2 share code');
  }

  // Fast upper-bound check before allocating a buffer for base64 decoding
  const withoutPaddingLen = stripped.endsWith('==')
    ? stripped.length - 2
    : stripped.endsWith('=')
      ? stripped.length - 1
      : stripped.length;
  const estimatedCompressedBytes = Math.floor((withoutPaddingLen * 3) / 4);
  if (estimatedCompressedBytes > maxCompressedBytes) {
    throw new Pob2CodecError(
      'COMPRESSED_TOO_LARGE',
      `Compressed PoB 2 payload (${estimatedCompressedBytes} bytes) exceeds limit of ${maxCompressedBytes} bytes`,
    );
  }

  let standardBase64 = stripped.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (standardBase64.length % 4)) % 4;
  if (padLength > 0) {
    standardBase64 += '='.repeat(padLength);
  }

  let binaryString: string;
  try {
    binaryString = atob(standardBase64);
  } catch (err) {
    throw new Pob2CodecError('INVALID_BASE64', 'Failed to decode Base64 PoB 2 share code', err);
  }

  const compressed = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    compressed[i] = binaryString.charCodeAt(i);
  }

  if (compressed.byteLength > maxCompressedBytes) {
    throw new Pob2CodecError(
      'COMPRESSED_TOO_LARGE',
      `Compressed PoB 2 payload (${compressed.byteLength} bytes) exceeds limit of ${maxCompressedBytes} bytes`,
    );
  }

  if (compressed.byteLength < 6) {
    throw new Pob2CodecError('DECOMPRESS_FAILED', 'Compressed PoB 2 payload is too short to be valid zlib data');
  }

  const chunks: Uint8Array[] = [];
  let totalDecompressedBytes = 0;

  const unzlib = new Unzlib((chunk) => {
    if (chunk.byteLength === 0) {
      return;
    }
    totalDecompressedBytes += chunk.byteLength;
    if (totalDecompressedBytes > maxDecompressedBytes) {
      throw new Pob2CodecError(
        'DECOMPRESSED_TOO_LARGE',
        `Decompressed PoB 2 XML exceeds limit of ${maxDecompressedBytes} bytes`,
      );
    }
    chunks.push(chunk);
  });

  try {
    // Keep the 4-byte Adler-32 trailer until the final push so streaming Unzlib
    // never attempts to inflate the checksum trailer as DEFLATE blocks.
    const bodyEnd = compressed.byteLength - 4;
    let offset = 0;
    while (offset < bodyEnd) {
      const nextEnd = Math.min(offset + STREAM_CHUNK_BYTES, bodyEnd);
      // Ensure the initial push has at least 6 bytes if available so Unzlib can parse the header
      const effectiveEnd = offset === 0 && nextEnd < 6 ? Math.min(6, bodyEnd) : nextEnd;
      unzlib.push(compressed.subarray(offset, effectiveEnd), false);
      offset = effectiveEnd;
    }
    unzlib.push(compressed.subarray(bodyEnd), true);
  } catch (err) {
    if (err instanceof Pob2CodecError) {
      throw err;
    }
    throw new Pob2CodecError('DECOMPRESS_FAILED', 'Failed to decompress zlib PoB 2 payload', err);
  }

  // Verify the 4-byte big-endian Adler-32 checksum in the zlib trailer
  const t0 = compressed[compressed.byteLength - 4]!;
  const t1 = compressed[compressed.byteLength - 3]!;
  const t2 = compressed[compressed.byteLength - 2]!;
  const t3 = compressed[compressed.byteLength - 1]!;
  const expectedAdler = ((t0 << 24) | (t1 << 16) | (t2 << 8) | t3) >>> 0;
  const actualAdler = computeAdler32(chunks);
  if (expectedAdler !== actualAdler) {
    throw new Pob2CodecError('DECOMPRESS_FAILED', 'Zlib Adler-32 checksum mismatch in PoB 2 payload');
  }

  const decompressed = new Uint8Array(totalDecompressedBytes);
  let writeOffset = 0;
  for (const chunk of chunks) {
    decompressed.set(chunk, writeOffset);
    writeOffset += chunk.byteLength;
  }

  try {
    return utf8Decoder.decode(decompressed);
  } catch (err) {
    throw new Pob2CodecError('DECOMPRESS_FAILED', 'Decompressed PoB 2 payload is not valid UTF-8', err);
  }
}

/**
 * Compresses a PoB 2 XML string with zlib and encodes it as URL-safe Base64 (`+` -> `-`, `/` -> `_`).
 */
export function encodeXmlToPob2Code(xml: string): string {
  const utf8Bytes = utf8Encoder.encode(xml);
  const compressed = zlibSync(utf8Bytes, { level: 9 });

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < compressed.byteLength; i += chunkSize) {
    const slice = compressed.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }

  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_');
}

function getNodeTag(node: OrderedXmlNode): string | undefined {
  for (const key of Object.keys(node)) {
    if (key !== ':@' && key !== '#text') {
      return key;
    }
  }
  return undefined;
}

function getNodeChildren(node: OrderedXmlNode, tag: string): OrderedXmlNode[] {
  const val = node[tag];
  return Array.isArray(val) ? val : [];
}

function getNodeAttrs(node: OrderedXmlNode): Record<string, string> {
  const raw = node[':@'];
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') {
      attrs[k] = v;
    } else if (v !== undefined && v !== null) {
      attrs[k] = String(v);
    }
  }
  return attrs;
}

function getNodeText(children: OrderedXmlNode[]): string {
  const parts: string[] = [];
  for (const child of children) {
    if (typeof child['#text'] === 'string') {
      parts.push(child['#text']);
    } else if (typeof child['#text'] === 'number' || typeof child['#text'] === 'boolean') {
      parts.push(String(child['#text']));
    }
  }
  return parts.join('');
}

function parseCommaInts(raw: string | undefined): number[] {
  if (!raw) {
    return [];
  }
  const matches = raw.match(/\d+/g);
  if (!matches) {
    return [];
  }
  const result: number[] = [];
  for (const token of matches) {
    const n = Number.parseInt(token, 10);
    if (Number.isFinite(n)) {
      result.push(n);
    }
  }
  return result;
}

function parseMasteryEffects(raw: string | undefined): Record<string, number> {
  const effects: Record<string, number> = {};
  if (!raw) {
    return effects;
  }
  const regex = /\{(\d+),(\d+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const masteryId = match[1]!;
    const effectId = Number.parseInt(match[2]!, 10);
    if (Number.isFinite(effectId)) {
      effects[masteryId] = effectId;
    }
  }
  return effects;
}

function formatMasteryEffects(effects: Record<string, number>): string {
  const keys = Object.keys(effects).sort((a, b) => Number(a) - Number(b));
  return keys.map((k) => `{${k},${effects[k]}}`).join(',');
}

function orderedNodeToUnknownElement(
  node: OrderedXmlNode,
  scope?: UnknownXmlElement['scope'],
): UnknownXmlElement | undefined {
  const tag = getNodeTag(node);
  if (!tag) {
    return undefined;
  }
  const attrs = getNodeAttrs(node);
  const rawChildren = getNodeChildren(node, tag);
  const childElements: UnknownXmlElement[] = [];
  const textParts: string[] = [];

  for (const child of rawChildren) {
    if (child['#text'] !== undefined) {
      textParts.push(String(child['#text']));
    } else {
      const converted = orderedNodeToUnknownElement(child);
      if (converted) {
        childElements.push(converted);
      }
    }
  }

  const elem: UnknownXmlElement = { tag };
  if (Object.keys(attrs).length > 0) {
    elem.attrs = attrs;
  }
  const joinedText = textParts.join('');
  if (joinedText.length > 0) {
    elem.text = joinedText;
  }
  if (childElements.length > 0) {
    elem.children = childElements;
  }
  if (scope) {
    elem.scope = scope;
  }
  return elem;
}

function unknownElementToOrderedNode(item: unknown): OrderedXmlNode | undefined {
  if (!item || typeof item !== 'object') {
    return undefined;
  }
  const candidate = item as Record<string, unknown>;
  if (typeof candidate.tag === 'string') {
    const elem = candidate as unknown as UnknownXmlElement;
    const children: OrderedXmlNode[] = [];
    if (typeof elem.text === 'string' && elem.text.length > 0) {
      children.push({ '#text': elem.text });
    }
    if (Array.isArray(elem.children)) {
      for (const child of elem.children) {
        const converted = unknownElementToOrderedNode(child);
        if (converted) {
          children.push(converted);
        }
      }
    }
    const ordered: OrderedXmlNode = { [elem.tag]: children };
    if (elem.attrs && Object.keys(elem.attrs).length > 0) {
      ordered[':@'] = { ...elem.attrs };
    }
    return ordered;
  }

  // Fallback for raw fast-xml-parser ordered node objects
  const tag = getNodeTag(candidate as OrderedXmlNode);
  if (tag) {
    return candidate as OrderedXmlNode;
  }
  return undefined;
}

function buildUnknownBag(
  attrs: Record<string, string>,
  consumedAttrKeys: Iterable<string>,
  unknownChildren: unknown[],
): UnknownXml | undefined {
  const consumed = new Set(consumedAttrKeys);
  const unmappedAttrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (!consumed.has(k)) {
      unmappedAttrs[k] = v;
    }
  }

  const hasAttrs = Object.keys(unmappedAttrs).length > 0;
  const hasChildren = unknownChildren.length > 0;
  if (!hasAttrs && !hasChildren) {
    return undefined;
  }

  const bag: UnknownXml = {};
  if (hasAttrs) {
    bag.attrs = unmappedAttrs;
  }
  if (hasChildren) {
    bag.children = unknownChildren;
  }
  return bag;
}

function parseSpecElement(specNode: OrderedXmlNode): TreeSpec {
  const attrs = getNodeAttrs(specNode);
  const children = getNodeChildren(specNode, 'Spec');

  const consumedAttrs = new Set<string>([
    'title',
    'treeVersion',
    'classInternalId',
    'ascendancyInternalId',
    'ascendancyId',
    'secondaryAscendClassId',
    'secondaryAscendancyId',
    'nodes',
    'masteryEffects',
  ]);

  let classId = 0;
  if (attrs.classInternalId !== undefined) {
    const parsed = Number.parseInt(attrs.classInternalId, 10);
    if (Number.isFinite(parsed)) {
      classId = parsed;
    }
    // If legacy classId matches classInternalId, consume it so clean specs have no unknown noise
    if (attrs.classId === attrs.classInternalId) {
      consumedAttrs.add('classId');
    }
  } else if (attrs.classId !== undefined) {
    const parsed = Number.parseInt(attrs.classId, 10);
    if (Number.isFinite(parsed)) {
      classId = parsed;
    }
    consumedAttrs.add('classId');
  }

  let ascendancyId = '';
  if (attrs.ascendancyInternalId !== undefined) {
    ascendancyId = attrs.ascendancyInternalId;
  } else if (attrs.ascendancyId !== undefined) {
    ascendancyId = attrs.ascendancyId;
  }

  let secondaryAscendancyId = 0;
  const rawSecondary = attrs.secondaryAscendClassId ?? attrs.secondaryAscendancyId;
  if (rawSecondary !== undefined) {
    const parsed = Number.parseInt(rawSecondary, 10);
    if (Number.isFinite(parsed)) {
      secondaryAscendancyId = parsed;
    }
  }

  const nodes = parseCommaInts(attrs.nodes);
  const masteryEffects = parseMasteryEffects(attrs.masteryEffects);

  let weaponSet1: number[] = [];
  let weaponSet2: number[] = [];
  const attributeOverrides = { str: [] as number[], dex: [] as number[], int: [] as number[] };
  const sockets: Record<string, number> = {};
  const nodeNotes: Record<string, string> = {};
  const unknownChildren: UnknownXmlElement[] = [];

  for (const child of children) {
    const childTag = getNodeTag(child);
    if (!childTag) {
      continue;
    }
    const childAttrs = getNodeAttrs(child);
    const grandChildren = getNodeChildren(child, childTag);

    if (childTag === 'WeaponSet1' && childAttrs.nodes !== undefined && Object.keys(childAttrs).length === 1 && grandChildren.length === 0) {
      weaponSet1 = parseCommaInts(childAttrs.nodes);
    } else if (childTag === 'WeaponSet2' && childAttrs.nodes !== undefined && Object.keys(childAttrs).length === 1 && grandChildren.length === 0) {
      weaponSet2 = parseCommaInts(childAttrs.nodes);
    } else if (
      childTag === 'AttributeOverride' &&
      Object.keys(childAttrs).every((k) => k === 'strNodes' || k === 'dexNodes' || k === 'intNodes') &&
      grandChildren.length === 0
    ) {
      attributeOverrides.str = parseCommaInts(childAttrs.strNodes);
      attributeOverrides.dex = parseCommaInts(childAttrs.dexNodes);
      attributeOverrides.int = parseCommaInts(childAttrs.intNodes);
    } else if (childTag === 'Sockets' && Object.keys(childAttrs).length === 0) {
      const extraSocketChildren: UnknownXmlElement[] = [];
      for (const sockChild of grandChildren) {
        const sockTag = getNodeTag(sockChild);
        const sockAttrs = getNodeAttrs(sockChild);
        const sockGrandChildren = sockTag ? getNodeChildren(sockChild, sockTag) : [];
        if (
          sockTag === 'Socket' &&
          sockAttrs.nodeId !== undefined &&
          sockAttrs.itemId !== undefined &&
          Object.keys(sockAttrs).length === 2 &&
          sockGrandChildren.length === 0
        ) {
          const nodeIdNum = Number.parseInt(sockAttrs.nodeId, 10);
          const itemIdNum = Number.parseInt(sockAttrs.itemId, 10);
          if (Number.isFinite(nodeIdNum) && Number.isFinite(itemIdNum) && itemIdNum > 0) {
            sockets[String(nodeIdNum)] = itemIdNum;
          }
        } else {
          const unk = orderedNodeToUnknownElement(sockChild);
          if (unk) {
            extraSocketChildren.push(unk);
          }
        }
      }
      if (extraSocketChildren.length > 0) {
        unknownChildren.push({ tag: 'Sockets', children: extraSocketChildren });
      }
    } else if (childTag === 'Overrides' && Object.keys(childAttrs).length === 0) {
      const extraOverrideChildren: UnknownXmlElement[] = [];
      for (const ovrChild of grandChildren) {
        const ovrTag = getNodeTag(ovrChild);
        const ovrAttrs = getNodeAttrs(ovrChild);
        const ovrGrandChildren = ovrTag ? getNodeChildren(ovrChild, ovrTag) : [];
        const allowedKeys = new Set(['strNodes', 'dexNodes', 'intNodes']);
        const onlyAllowedAttrs = Object.keys(ovrAttrs).every((k) => allowedKeys.has(k));
        if (ovrTag === 'AttributeOverride' && onlyAllowedAttrs && ovrGrandChildren.length === 0) {
          attributeOverrides.str = parseCommaInts(ovrAttrs.strNodes);
          attributeOverrides.dex = parseCommaInts(ovrAttrs.dexNodes);
          attributeOverrides.int = parseCommaInts(ovrAttrs.intNodes);
        } else {
          const unk = orderedNodeToUnknownElement(ovrChild);
          if (unk) {
            extraOverrideChildren.push(unk);
          }
        }
      }
      if (extraOverrideChildren.length > 0) {
        unknownChildren.push({ tag: 'Overrides', children: extraOverrideChildren });
      }
    } else if (childTag === 'Notes' && Object.keys(childAttrs).length === 0) {
      const extraNoteChildren: UnknownXmlElement[] = [];
      for (const noteChild of grandChildren) {
        const noteTag = getNodeTag(noteChild);
        const noteAttrs = getNodeAttrs(noteChild);
        const noteGrandChildren = noteTag ? getNodeChildren(noteChild, noteTag) : [];
        if (noteTag === 'Note' && noteAttrs.nodeId !== undefined) {
          const nid = Number.parseInt(noteAttrs.nodeId, 10);
          const textBody = getNodeText(noteGrandChildren);
          const noteText = textBody.length > 0 ? textBody : (noteAttrs.text ?? '');
          if (Number.isFinite(nid) && noteText.length > 0) {
            nodeNotes[String(nid)] = noteText;
          }
        } else {
          const unk = orderedNodeToUnknownElement(noteChild);
          if (unk) {
            extraNoteChildren.push(unk);
          }
        }
      }
      if (extraNoteChildren.length > 0) {
        unknownChildren.push({ tag: 'Notes', children: extraNoteChildren });
      }
    } else {
      const unk = orderedNodeToUnknownElement(child);
      if (unk) {
        unknownChildren.push(unk);
      }
    }
  }

  const specChildRank = (elem: UnknownXmlElement): number => {
    const hasNoAttrs = !elem.attrs || Object.keys(elem.attrs).length === 0;
    if (hasNoAttrs && elem.tag === 'Sockets') return 0;
    if (hasNoAttrs && elem.tag === 'Overrides') return 1;
    if (hasNoAttrs && elem.tag === 'Notes') return 2;
    return 3;
  };
  const sortedSpecUnknownChildren = [...unknownChildren].sort(
    (a, b) => specChildRank(a) - specChildRank(b),
  );

  const unknown = buildUnknownBag(attrs, consumedAttrs, sortedSpecUnknownChildren);

  const spec: TreeSpec = {
    ...(attrs.title !== undefined ? { title: attrs.title } : {}),
    treeVersion: attrs.treeVersion ?? DEFAULT_TREE_VERSION,
    classId,
    ascendancyId,
    secondaryAscendancyId,
    nodes,
    weaponSet1,
    weaponSet2,
    attributeOverrides,
    masteryEffects,
    sockets,
    nodeNotes,
    ...(unknown ? { unknown } : {}),
  };

  return spec;
}

function parsePositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : undefined;
}

function parseGemElement(gemNode: OrderedXmlNode): Gem {
  const attrs = getNodeAttrs(gemNode);
  const children = getNodeChildren(gemNode, 'Gem');
  const consumedAttrs = [
    'gemId',
    'skillId',
    'nameSpec',
    'level',
    'quality',
    'enabled',
    'statSetIndex',
    'statSetIndexCalcs',
  ];

  const levelParsed = Number.parseInt(attrs.level ?? '1', 10);
  const level = Number.isFinite(levelParsed) && levelParsed >= 1 ? levelParsed : 1;

  const qualityParsed = Number.parseInt(attrs.quality ?? '0', 10);
  const quality = Number.isFinite(qualityParsed) && qualityParsed >= 0 ? qualityParsed : 0;

  const enabled = attrs.enabled !== undefined ? attrs.enabled === 'true' : true;

  let matchingChildStatSetIndex: number | undefined;
  let fallbackChildStatSetIndex: number | undefined;
  let matchingChildCalcsIndex: number | undefined;
  const unknownChildren: UnknownXmlElement[] = [];

  for (const child of children) {
    const childTag = getNodeTag(child);
    if (childTag === 'StatSetIndex' || childTag === 'StatSetCalcsIndex') {
      const childAttrs = getNodeAttrs(child);
      const childIdx = parsePositiveInt(childAttrs.index);
      const matchesPrimary =
        attrs.skillId !== undefined
          ? childAttrs.grantedEffect === attrs.skillId
          : childAttrs.grantedEffect === undefined || fallbackChildStatSetIndex === undefined;

      if (childTag === 'StatSetIndex') {
        if (matchesPrimary && matchingChildStatSetIndex === undefined) {
          matchingChildStatSetIndex = childIdx;
        } else if (
          childIdx !== undefined &&
          (fallbackChildStatSetIndex === undefined || childIdx > 1)
        ) {
          fallbackChildStatSetIndex = childIdx;
        }
      } else if (matchesPrimary && matchingChildCalcsIndex === undefined) {
        matchingChildCalcsIndex = childIdx;
      }

      if (matchesPrimary || attrs.skillId === undefined) {
        continue;
      }
    }

    const unk = orderedNodeToUnknownElement(child);
    if (unk) {
      unknownChildren.push(unk);
    }
  }

  const statSetIndex =
    (matchingChildStatSetIndex !== undefined && matchingChildStatSetIndex > 1
      ? matchingChildStatSetIndex
      : fallbackChildStatSetIndex !== undefined && fallbackChildStatSetIndex > 1
        ? fallbackChildStatSetIndex
        : matchingChildStatSetIndex ?? fallbackChildStatSetIndex) ??
    matchingChildCalcsIndex ??
    parsePositiveInt(attrs.statSetIndex) ??
    parsePositiveInt(attrs.statSetIndexCalcs);

  const unknown = buildUnknownBag(attrs, consumedAttrs, unknownChildren);

  return {
    gemId: attrs.gemId ?? '',
    ...(attrs.skillId !== undefined ? { skillId: attrs.skillId } : {}),
    ...(attrs.nameSpec !== undefined ? { nameSpec: attrs.nameSpec } : {}),
    level,
    quality,
    enabled,
    ...(statSetIndex !== undefined ? { statSetIndex } : {}),
    ...(unknown ? { unknown } : {}),
  };
}

function parseSkillGroupElement(skillNode: OrderedXmlNode): SkillGroup {
  const attrs = getNodeAttrs(skillNode);
  const children = getNodeChildren(skillNode, 'Skill');
  const consumedAttrs = [
    'label',
    'enabled',
    'slot',
    'mainActiveSkill',
    'includeInFullDPS',
    'groupCount',
    'set1',
    'set2',
  ];

  let enabled = true;
  if (attrs.enabled !== undefined) {
    enabled = attrs.enabled === 'true';
  } else if (attrs.active !== undefined) {
    enabled = attrs.active === 'true';
  }

  let mainActiveSkill: number | undefined;
  if (attrs.mainActiveSkill !== undefined) {
    const parsed = Number.parseInt(attrs.mainActiveSkill, 10);
    if (Number.isFinite(parsed)) {
      mainActiveSkill = parsed;
    }
  }

  let includeInFullDPS: boolean | undefined;
  if (attrs.includeInFullDPS !== undefined) {
    includeInFullDPS = attrs.includeInFullDPS === 'true';
  }

  let groupCount: number | undefined;
  if (attrs.groupCount !== undefined) {
    const parsedCount = Number.parseInt(attrs.groupCount, 10);
    if (Number.isFinite(parsedCount) && parsedCount >= 1) {
      groupCount = parsedCount;
    }
  }

  let weaponSet: 'auto' | 1 | 2 | undefined;
  if (attrs.set1 !== undefined || attrs.set2 !== undefined) {
    const s1 = attrs.set1 !== 'false';
    const s2 = attrs.set2 !== 'false';
    weaponSet = s1 && !s2 ? 1 : !s1 && s2 ? 2 : 'auto';
  }

  const gems: Gem[] = [];
  const unknownChildren: UnknownXmlElement[] = [];

  for (const child of children) {
    const childTag = getNodeTag(child);
    if (childTag === 'Gem') {
      gems.push(parseGemElement(child));
    } else if (childTag) {
      const unk = orderedNodeToUnknownElement(child);
      if (unk) {
        unknownChildren.push(unk);
      }
    }
  }

  const unknown = buildUnknownBag(attrs, consumedAttrs, unknownChildren);

  return {
    ...(attrs.label !== undefined ? { label: attrs.label } : {}),
    enabled,
    ...(attrs.slot !== undefined ? { slot: attrs.slot } : {}),
    ...(mainActiveSkill !== undefined ? { mainActiveSkill } : {}),
    ...(includeInFullDPS !== undefined ? { includeInFullDPS } : {}),
    ...(groupCount !== undefined ? { groupCount } : {}),
    ...(weaponSet !== undefined ? { weaponSet } : {}),
    gems,
    ...(unknown ? { unknown } : {}),
  };
}

function parseSkillSetElement(skillSetNode: OrderedXmlNode): SkillSet {
  const attrs = getNodeAttrs(skillSetNode);
  const children = getNodeChildren(skillSetNode, 'SkillSet');
  const consumedAttrs = ['id', 'title'];

  let id: number | undefined;
  if (attrs.id !== undefined) {
    const parsed = Number.parseInt(attrs.id, 10);
    if (Number.isFinite(parsed)) {
      id = parsed;
    }
  }

  const groups: SkillGroup[] = [];
  const unknownChildren: UnknownXmlElement[] = [];

  for (const child of children) {
    const childTag = getNodeTag(child);
    if (childTag === 'Skill') {
      groups.push(parseSkillGroupElement(child));
    } else if (childTag) {
      const unk = orderedNodeToUnknownElement(child);
      if (unk) {
        unknownChildren.push(unk);
      }
    }
  }

  const unknown = buildUnknownBag(attrs, consumedAttrs, unknownChildren);

  return {
    ...(id !== undefined ? { id } : {}),
    ...(attrs.title !== undefined ? { title: attrs.title } : {}),
    groups,
    ...(unknown ? { unknown } : {}),
  };
}

function parseItemElement(itemNode: OrderedXmlNode): StoredItem | undefined {
  const attrs = getNodeAttrs(itemNode);
  const children = getNodeChildren(itemNode, 'Item');
  const idParsed = Number.parseInt(attrs.id ?? '', 10);
  if (!Number.isFinite(idParsed)) {
    return undefined;
  }

  const textParts: string[] = [];
  const unknownChildren: UnknownXmlElement[] = [];

  for (const child of children) {
    if (child['#text'] !== undefined) {
      textParts.push(String(child['#text']));
    } else {
      const unk = orderedNodeToUnknownElement(child);
      if (unk) {
        unknownChildren.push(unk);
      }
    }
  }

  const raw = textParts.join('').replace(/\r\n?/g, '\n').trim();
  const unknown = buildUnknownBag(attrs, ['id'], unknownChildren);

  return {
    id: idParsed,
    raw,
    ...(unknown ? { unknown } : {}),
  };
}

function parseItemSetElement(itemSetNode: OrderedXmlNode): ItemSet {
  const attrs = getNodeAttrs(itemSetNode);
  const children = getNodeChildren(itemSetNode, 'ItemSet');
  const consumedAttrs = ['id', 'title', 'useSecondWeaponSet'];

  const slots: Record<string, number> = {};
  const unknownChildren: UnknownXmlElement[] = [];

  for (const child of children) {
    const childTag = getNodeTag(child);
    if (!childTag) {
      continue;
    }
    const childAttrs = getNodeAttrs(child);
    const grandChildren = getNodeChildren(child, childTag);

    if (childTag === 'Slot' && childAttrs.name !== undefined && childAttrs.itemId !== undefined) {
      const itemIdNum = Number.parseInt(childAttrs.itemId, 10);
      if (Number.isFinite(itemIdNum) && itemIdNum > 0) {
        slots[childAttrs.name] = itemIdNum;
        // Preserve any extra attributes on equipped <Slot> (e.g. active="true", note="...", itemPbURL="...")
        const extraSlotAttrs: Record<string, string> = {};
        for (const [k, v] of Object.entries(childAttrs)) {
          if (k !== 'name' && k !== 'itemId') {
            extraSlotAttrs[k] = v;
          }
        }
        if (Object.keys(extraSlotAttrs).length > 0 || grandChildren.length > 0) {
          const unkSlot = orderedNodeToUnknownElement(child);
          if (unkSlot) {
            unknownChildren.push(unkSlot);
          }
        }
      } else {
        // Unmapped / empty slot with itemId="0" preserved in unknown.children
        const unkSlot = orderedNodeToUnknownElement(child);
        if (unkSlot) {
          unknownChildren.push(unkSlot);
        }
      }
    } else {
      const unk = orderedNodeToUnknownElement(child);
      if (unk) {
        unknownChildren.push(unk);
      }
    }
  }

  const itemSetChildRank = (elem: UnknownXmlElement): number => {
    if (elem.tag === 'Slot' && elem.attrs?.name && elem.attrs.name in slots) {
      return 0;
    }
    return 1;
  };
  const sortedItemSetUnknownChildren = [...unknownChildren].sort(
    (a, b) => itemSetChildRank(a) - itemSetChildRank(b),
  );

  const unknown = buildUnknownBag(attrs, consumedAttrs, sortedItemSetUnknownChildren);

  return {
    ...(attrs.id !== undefined ? { id: attrs.id } : {}),
    ...(attrs.title !== undefined ? { title: attrs.title } : {}),
    ...(attrs.useSecondWeaponSet !== undefined
      ? { useSecondWeaponSet: attrs.useSecondWeaponSet === 'true' }
      : {}),
    slots,
    ...(unknown ? { unknown } : {}),
  };
}

function parseConfigInputs(
  inputNodes: OrderedXmlNode[],
  config: Record<string, number | boolean | string>,
  unknownChildren: UnknownXmlElement[],
  scope: UnknownXmlElement['scope'] = 'Config',
): void {
  for (const child of inputNodes) {
    const childTag = getNodeTag(child);
    if (!childTag) {
      continue;
    }
    const childAttrs = getNodeAttrs(child);
    const grandChildren = getNodeChildren(child, childTag);

    if (childTag === 'Input' && childAttrs.name !== undefined && grandChildren.length === 0) {
      const name = childAttrs.name;
      const extraKeys = Object.keys(childAttrs).filter(
        (k) => k !== 'name' && k !== 'number' && k !== 'boolean' && k !== 'string',
      );
      let mapped = false;
      if (childAttrs.number !== undefined) {
        const num = Number(childAttrs.number);
        if (Number.isFinite(num)) {
          config[name] = num;
          mapped = true;
        }
      } else if (childAttrs.boolean !== undefined) {
        config[name] = childAttrs.boolean === 'true';
        mapped = true;
      } else if (childAttrs.string !== undefined) {
        config[name] = childAttrs.string;
        mapped = true;
      }
      if (!mapped || extraKeys.length > 0) {
        const unk = orderedNodeToUnknownElement(child, scope);
        if (unk) {
          unknownChildren.push(unk);
        }
      }
    } else {
      const unk = orderedNodeToUnknownElement(child, scope);
      if (unk) {
        unknownChildren.push(unk);
      }
    }
  }
}

/**
 * Parses a PoB 2 XML document string into a validated native `Build` object.
 * Uses `fast-xml-parser` with `processEntities: false` and preserves unmapped
 * attributes and child elements in each object's `unknown` bag.
 */
export function parsePob2Xml(xml: string): Build {
  if (xml.trim().length === 0) {
    throw new Pob2CodecError('EMPTY_INPUT', 'PoB 2 XML string is empty');
  }

  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new Pob2CodecError('INVALID_XML', 'DOCTYPE and ENTITY declarations are not permitted in PoB 2 XML');
  }

  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    throw new Pob2CodecError(
      'INVALID_XML',
      `Malformed PoB 2 XML: ${validation.err.msg} (line ${validation.err.line}, col ${validation.err.col})`,
    );
  }

  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    processEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    attributeValueProcessor: (_attrName, val) => unescapeXmlEntities(val),
    tagValueProcessor: (tagName, val, _jPath, _hasAttributes, isLeafNode) => {
      if (!isLeafNode && val.trim().length === 0) {
        return '';
      }
      if (
        isLeafNode &&
        val.trim().length === 0 &&
        tagName !== 'Notes' &&
        tagName !== 'Note' &&
        tagName !== 'Item'
      ) {
        return '';
      }
      return unescapeXmlEntities(val);
    },
  });

  let parsedDoc: OrderedXmlNode[];
  try {
    parsedDoc = parser.parse(xml) as OrderedXmlNode[];
  } catch (err) {
    throw new Pob2CodecError('INVALID_XML', 'Failed to parse PoB 2 XML document', err);
  }

  if (!Array.isArray(parsedDoc) || parsedDoc.length === 0) {
    throw new Pob2CodecError('MISSING_ROOT', 'PoB 2 XML document contains no root element');
  }

  const rootNode = parsedDoc.find((node) => {
    const tag = getNodeTag(node);
    return tag === 'PathOfBuilding2' || tag === 'PathOfBuilding';
  });

  if (!rootNode) {
    throw new Pob2CodecError(
      'MISSING_ROOT',
      'Missing <PathOfBuilding2> or <PathOfBuilding> root element in PoB 2 XML',
    );
  }

  const rootTag = getNodeTag(rootNode)!;
  const rootAttrs = getNodeAttrs(rootNode);
  const rootChildren = getNodeChildren(rootNode, rootTag);

  let name = DEFAULT_BUILD_NAME;
  let upstream = DEFAULT_UPSTREAM_COMMIT;
  let level = 1;
  let mainSocketGroup = 1;
  let activeWeaponSet: 1 | 2 = 1;
  let hasExplicitWeaponSetAttr = false;

  const buildUnmappedAttrs: Record<string, string> = {};
  const buildUnknownChildren: UnknownXmlElement[] = [];

  if (rootTag === 'PathOfBuilding') {
    buildUnmappedAttrs['__rootTag'] = 'PathOfBuilding';
  }
  for (const [k, v] of Object.entries(rootAttrs)) {
    buildUnmappedAttrs[`__rootAttr:${k}`] = v;
  }

  const items: Record<string, StoredItem> = {};
  const specs: TreeSpec[] = [];
  let activeSpec = 0;
  const itemSets: ItemSet[] = [];
  let activeItemSet = 0;
  const skillSets: SkillSet[] = [];
  let activeSkillSet = 0;
  const config: Record<string, number | boolean | string> = {};
  let notes: string | undefined;

  for (const section of rootChildren) {
    const sectionTag = getNodeTag(section);
    if (!sectionTag) {
      continue;
    }
    const sectionAttrs = getNodeAttrs(section);
    const sectionChildren = getNodeChildren(section, sectionTag);

    if (sectionTag === 'Build') {
      if (sectionAttrs.name !== undefined) {
        name = sectionAttrs.name;
      } else if (sectionAttrs.buildName !== undefined) {
        name = sectionAttrs.buildName;
        buildUnmappedAttrs['buildName'] = sectionAttrs.buildName;
      }

      if (sectionAttrs.upstream !== undefined) {
        upstream = sectionAttrs.upstream;
      }

      if (sectionAttrs.level !== undefined) {
        const parsedLevel = Number.parseInt(sectionAttrs.level, 10);
        if (Number.isFinite(parsedLevel)) {
          level = Math.max(1, Math.min(100, parsedLevel));
        }
      }

      const rawMainGroup = sectionAttrs.mainSocketGroup ?? sectionAttrs.mainSkillIndex;
      if (rawMainGroup !== undefined) {
        const parsedGroup = Number.parseInt(rawMainGroup, 10);
        if (Number.isFinite(parsedGroup) && parsedGroup >= 1) {
          mainSocketGroup = parsedGroup;
        }
      }

      if (sectionAttrs.activeWeaponSet === '2') {
        activeWeaponSet = 2;
        hasExplicitWeaponSetAttr = true;
      } else if (sectionAttrs.activeWeaponSet === '1') {
        activeWeaponSet = 1;
        hasExplicitWeaponSetAttr = true;
      }

      const consumedBuildAttrs = new Set(['level', 'mainSocketGroup', 'name', 'upstream', 'activeWeaponSet']);
      for (const [k, v] of Object.entries(sectionAttrs)) {
        if (!consumedBuildAttrs.has(k)) {
          buildUnmappedAttrs[k] = v;
        }
      }

      for (const child of sectionChildren) {
        const unk = orderedNodeToUnknownElement(child);
        if (unk) {
          buildUnknownChildren.push(unk);
        }
      }
    } else if (sectionTag === 'Tree') {
      for (const child of sectionChildren) {
        const childTag = getNodeTag(child);
        if (childTag === 'Spec') {
          specs.push(parseSpecElement(child));
        } else if (childTag) {
          const unk = orderedNodeToUnknownElement(child, 'Tree');
          if (unk) {
            buildUnknownChildren.push(unk);
          }
        }
      }

      if (sectionAttrs.activeSpec !== undefined && specs.length > 0) {
        const parsedActive = Number.parseInt(sectionAttrs.activeSpec, 10);
        if (Number.isFinite(parsedActive)) {
          activeSpec = Math.max(0, Math.min(specs.length - 1, parsedActive - 1));
        }
      }

      for (const [k, v] of Object.entries(sectionAttrs)) {
        if (k !== 'activeSpec') {
          buildUnmappedAttrs[`__treeAttr:${k}`] = v;
        }
      }
    } else if (sectionTag === 'Spec') {
      // Legacy top-level <Spec> directly under root
      specs.push(parseSpecElement(section));
    } else if (sectionTag === 'Items') {
      const legacyDirectSlots: Record<string, number> = {};

      for (const child of sectionChildren) {
        const childTag = getNodeTag(child);
        if (childTag === 'Item') {
          const parsedItem = parseItemElement(child);
          if (parsedItem) {
            items[String(parsedItem.id)] = parsedItem;
          }
        } else if (childTag === 'ItemSet') {
          itemSets.push(parseItemSetElement(child));
        } else if (childTag === 'Slot') {
          const slotAttrs = getNodeAttrs(child);
          if (slotAttrs.name !== undefined && slotAttrs.itemId !== undefined) {
            const itemIdNum = Number.parseInt(slotAttrs.itemId, 10);
            if (Number.isFinite(itemIdNum) && itemIdNum > 0) {
              legacyDirectSlots[slotAttrs.name] = itemIdNum;
            }
          }
        } else if (childTag) {
          const unk = orderedNodeToUnknownElement(child, 'Items');
          if (unk) {
            buildUnknownChildren.push(unk);
          }
        }
      }

      if (itemSets.length === 0 && Object.keys(legacyDirectSlots).length > 0) {
        itemSets.push({ slots: legacyDirectSlots });
      }

      if (sectionAttrs.activeItemSet !== undefined && itemSets.length > 0) {
        const byIdIndex = itemSets.findIndex((s) => s.id === sectionAttrs.activeItemSet);
        if (byIdIndex >= 0) {
          activeItemSet = byIdIndex;
        } else {
          const parsedIdx = Number.parseInt(sectionAttrs.activeItemSet, 10);
          if (Number.isFinite(parsedIdx)) {
            activeItemSet = Math.max(0, Math.min(itemSets.length - 1, parsedIdx - 1));
          }
        }
      }

      if (!hasExplicitWeaponSetAttr && sectionAttrs.useSecondWeaponSet !== undefined) {
        activeWeaponSet = sectionAttrs.useSecondWeaponSet === 'true' ? 2 : 1;
        hasExplicitWeaponSetAttr = true;
      }

      for (const [k, v] of Object.entries(sectionAttrs)) {
        if (k !== 'activeItemSet' && k !== 'useSecondWeaponSet') {
          buildUnmappedAttrs[`__itemsAttr:${k}`] = v;
        }
      }
    } else if (sectionTag === 'Skills') {
      const legacyDirectGroups: SkillGroup[] = [];

      for (const child of sectionChildren) {
        const childTag = getNodeTag(child);
        if (childTag === 'SkillSet') {
          skillSets.push(parseSkillSetElement(child));
        } else if (childTag === 'Skill') {
          legacyDirectGroups.push(parseSkillGroupElement(child));
        } else if (childTag) {
          const unk = orderedNodeToUnknownElement(child, 'Skills');
          if (unk) {
            buildUnknownChildren.push(unk);
          }
        }
      }

      if (skillSets.length === 0 && legacyDirectGroups.length > 0) {
        skillSets.push({ id: 1, groups: legacyDirectGroups });
      }

      if (sectionAttrs.activeSkillSet !== undefined && skillSets.length > 0) {
        const byIdIndex = skillSets.findIndex(
          (s) => s.id !== undefined && String(s.id) === sectionAttrs.activeSkillSet,
        );
        if (byIdIndex >= 0) {
          activeSkillSet = byIdIndex;
        } else {
          const parsedIdx = Number.parseInt(sectionAttrs.activeSkillSet, 10);
          if (Number.isFinite(parsedIdx)) {
            activeSkillSet = Math.max(0, Math.min(skillSets.length - 1, parsedIdx - 1));
          }
        }
      }

      for (const [k, v] of Object.entries(sectionAttrs)) {
        if (k !== 'activeSkillSet') {
          buildUnmappedAttrs[`__skillsAttr:${k}`] = v;
        }
      }
    } else if (sectionTag === 'Config') {
      const configSetNodes = sectionChildren.filter((c) => getNodeTag(c) === 'ConfigSet');
      if (configSetNodes.length > 0) {
        const activeConfigSetId = sectionAttrs.activeConfigSet ?? '1';
        let activeConfigSetNode = configSetNodes.find(
          (c) => getNodeAttrs(c).id === activeConfigSetId,
        );
        if (!activeConfigSetNode) {
          activeConfigSetNode = configSetNodes[0]!;
        }

        const activeSetAttrs = getNodeAttrs(activeConfigSetNode);
        for (const [k, v] of Object.entries(activeSetAttrs)) {
          buildUnmappedAttrs[`__activeConfigSetAttr:${k}`] = v;
        }

        const activeSetChildren = getNodeChildren(activeConfigSetNode, 'ConfigSet');
        parseConfigInputs(activeSetChildren, config, buildUnknownChildren, 'Config');

        for (const cNode of configSetNodes) {
          if (cNode !== activeConfigSetNode) {
            const unk = orderedNodeToUnknownElement(cNode, 'Config');
            if (unk) {
              buildUnknownChildren.push(unk);
            }
          }
        }

        for (const child of sectionChildren) {
          if (getNodeTag(child) !== 'ConfigSet') {
            const unk = orderedNodeToUnknownElement(child, 'Config');
            if (unk) {
              buildUnknownChildren.push(unk);
            }
          }
        }
      } else {
        parseConfigInputs(sectionChildren, config, buildUnknownChildren, 'Config');
      }

      for (const [k, v] of Object.entries(sectionAttrs)) {
        buildUnmappedAttrs[`__configAttr:${k}`] = v;
      }
    } else if (sectionTag === 'Notes') {
      const rawNotes = getNodeText(sectionChildren).replace(/\r\n?/g, '\n');
      if (rawNotes.length > 0) {
        notes = rawNotes;
      }
      for (const [k, v] of Object.entries(sectionAttrs)) {
        buildUnmappedAttrs[`__notesAttr:${k}`] = v;
      }
      for (const child of sectionChildren) {
        if (child['#text'] === undefined) {
          const unk = orderedNodeToUnknownElement(child, 'Notes');
          if (unk) {
            buildUnknownChildren.push(unk);
          }
        }
      }
    } else {
      const unk = orderedNodeToUnknownElement(section, 'root');
      if (unk) {
        buildUnknownChildren.push(unk);
      }
    }
  }

  if (specs.length === 0) {
    specs.push({
      title: 'Default',
      treeVersion: DEFAULT_TREE_VERSION,
      classId: 0,
      ascendancyId: '',
      secondaryAscendancyId: 0,
      nodes: [],
      weaponSet1: [],
      weaponSet2: [],
      attributeOverrides: { str: [], dex: [], int: [] },
      masteryEffects: {},
      sockets: {},
      nodeNotes: {},
    });
  }

  if (itemSets.length === 0) {
    itemSets.push({ slots: {} });
  }

  if (skillSets.length === 0) {
    skillSets.push({ groups: [] });
  }

  if (!hasExplicitWeaponSetAttr && itemSets[activeItemSet]?.useSecondWeaponSet === true) {
    activeWeaponSet = 2;
  }

  const scopeRank: Record<NonNullable<UnknownXmlElement['scope']>, number> = {
    Build: 0,
    Tree: 1,
    Items: 2,
    Skills: 3,
    Config: 4,
    Notes: 5,
    root: 6,
  };
  const sortedBuildUnknownChildren = [...buildUnknownChildren].sort((a, b) => {
    const rankA = scopeRank[a.scope ?? 'Build'];
    const rankB = scopeRank[b.scope ?? 'Build'];
    return rankA - rankB;
  });

  const buildUnknown = buildUnknownBag(buildUnmappedAttrs, [], sortedBuildUnknownChildren);

  const candidate: Build = {
    schema: 1,
    game: 'poe2',
    upstream,
    name,
    level,
    activeWeaponSet,
    items,
    specs,
    activeSpec,
    itemSets,
    activeItemSet,
    skillSets,
    activeSkillSet,
    mainSocketGroup,
    config,
    ...(notes !== undefined ? { notes } : {}),
    ...(buildUnknown ? { unknown: buildUnknown } : {}),
  };

  const validated = BuildSchema.safeParse(candidate);
  if (!validated.success) {
    throw new Pob2CodecError(
      'SCHEMA_VALIDATION_FAILED',
      `Decoded PoB 2 Build failed schema validation: ${validated.error.message}`,
      validated.error,
    );
  }

  return validated.data;
}

function serializeSpecElement(spec: TreeSpec): OrderedXmlNode {
  const unknownAttrs = spec.unknown?.attrs ?? {};
  const attrs: Record<string, string> = {};

  if (spec.title !== undefined) {
    attrs.title = spec.title;
  }
  attrs.treeVersion = spec.treeVersion;
  attrs.classId = unknownAttrs.classId ?? String(spec.classId);
  if (unknownAttrs.ascendClassId !== undefined) {
    attrs.ascendClassId = unknownAttrs.ascendClassId;
  }
  attrs.classInternalId = String(spec.classId);
  attrs.ascendancyInternalId = spec.ascendancyId;
  attrs.secondaryAscendClassId = String(spec.secondaryAscendancyId);
  attrs.nodes = spec.nodes.join(',');
  attrs.masteryEffects = formatMasteryEffects(spec.masteryEffects);

  for (const [k, v] of Object.entries(unknownAttrs)) {
    if (!(k in attrs)) {
      attrs[k] = v;
    }
  }

  const children: OrderedXmlNode[] = [];

  if (spec.weaponSet1.length > 0) {
    children.push({
      WeaponSet1: [],
      ':@': { nodes: spec.weaponSet1.join(',') },
    });
  }

  if (spec.weaponSet2.length > 0) {
    children.push({
      WeaponSet2: [],
      ':@': { nodes: spec.weaponSet2.join(',') },
    });
  }

  const extraSocketsSubChildren: OrderedXmlNode[] = [];
  const extraOverridesSubChildren: OrderedXmlNode[] = [];
  const extraNotesSubChildren: OrderedXmlNode[] = [];
  const remainingSpecUnknownChildren: OrderedXmlNode[] = [];

  if (spec.unknown?.children) {
    for (const unkChild of spec.unknown.children) {
      if (unkChild && typeof unkChild === 'object' && 'tag' in unkChild) {
        const elem = unkChild as UnknownXmlElement;
        const hasNoAttrs = !elem.attrs || Object.keys(elem.attrs).length === 0;
        if (hasNoAttrs && elem.tag === 'Sockets' && Array.isArray(elem.children)) {
          for (const sub of elem.children) {
            const conv = unknownElementToOrderedNode(sub);
            if (conv) {
              extraSocketsSubChildren.push(conv);
            }
          }
          continue;
        }
        if (hasNoAttrs && elem.tag === 'Overrides' && Array.isArray(elem.children)) {
          for (const sub of elem.children) {
            const conv = unknownElementToOrderedNode(sub);
            if (conv) {
              extraOverridesSubChildren.push(conv);
            }
          }
          continue;
        }
        if (hasNoAttrs && elem.tag === 'Notes' && Array.isArray(elem.children)) {
          for (const sub of elem.children) {
            const conv = unknownElementToOrderedNode(sub);
            if (conv) {
              extraNotesSubChildren.push(conv);
            }
          }
          continue;
        }
      }
      const converted = unknownElementToOrderedNode(unkChild);
      if (converted) {
        remainingSpecUnknownChildren.push(converted);
      }
    }
  }

  const socketKeys = Object.keys(spec.sockets).sort((a, b) => Number(a) - Number(b));
  const socketChildren: OrderedXmlNode[] = [];
  for (const nodeId of socketKeys) {
    const itemId = spec.sockets[nodeId]!;
    if (itemId > 0) {
      socketChildren.push({
        Socket: [],
        ':@': { nodeId, itemId: String(itemId) },
      });
    }
  }
  socketChildren.push(...extraSocketsSubChildren);
  children.push({
    Sockets: socketChildren,
  });

  children.push({
    Overrides: [
      {
        AttributeOverride: [],
        ':@': {
          strNodes: spec.attributeOverrides.str.join(','),
          dexNodes: spec.attributeOverrides.dex.join(','),
          intNodes: spec.attributeOverrides.int.join(','),
        },
      },
      ...extraOverridesSubChildren,
    ],
  });

  const noteKeys = Object.keys(spec.nodeNotes).sort((a, b) => Number(a) - Number(b));
  const noteChildren: OrderedXmlNode[] = [];
  for (const nodeId of noteKeys) {
    const text = spec.nodeNotes[nodeId];
    if (text !== undefined && text.length > 0) {
      noteChildren.push({
        Note: [{ '#text': text }],
        ':@': { nodeId },
      });
    }
  }
  noteChildren.push(...extraNotesSubChildren);
  if (noteChildren.length > 0) {
    children.push({
      Notes: noteChildren,
    });
  }

  children.push(...remainingSpecUnknownChildren);

  return {
    Spec: children,
    ':@': attrs,
  };
}

function serializeGemElement(gem: Gem): OrderedXmlNode {
  const attrs: Record<string, string> = {
    gemId: gem.gemId,
    ...(gem.skillId !== undefined ? { skillId: gem.skillId } : {}),
    ...(gem.nameSpec !== undefined ? { nameSpec: gem.nameSpec } : {}),
    level: String(gem.level),
    quality: String(gem.quality),
    enabled: String(gem.enabled),
    ...(gem.statSetIndex !== undefined
      ? {
          statSetIndex: String(gem.statSetIndex),
          statSetIndexCalcs: String(gem.statSetIndex),
        }
      : {}),
  };

  if (gem.unknown?.attrs) {
    for (const [k, v] of Object.entries(gem.unknown.attrs)) {
      if (!(k in attrs)) {
        attrs[k] = v;
      }
    }
  }

  const children: OrderedXmlNode[] = [];
  let hasPrimaryStatSetChild = false;
  let hasPrimaryStatSetCalcsChild = false;

  if (gem.unknown?.children) {
    for (const unkChild of gem.unknown.children) {
      const converted = unknownElementToOrderedNode(unkChild);
      if (converted) {
        const tag = getNodeTag(converted);
        const childAttrs = getNodeAttrs(converted);
        if (gem.skillId && childAttrs.grantedEffect === gem.skillId) {
          if (tag === 'StatSetIndex') hasPrimaryStatSetChild = true;
          if (tag === 'StatSetCalcsIndex') hasPrimaryStatSetCalcsChild = true;
        }
        children.push(converted);
      }
    }
  }

  if (gem.statSetIndex !== undefined && gem.skillId) {
    if (!hasPrimaryStatSetChild) {
      children.push({
        StatSetIndex: [],
        ':@': {
          grantedEffect: gem.skillId,
          index: String(gem.statSetIndex),
        },
      });
    }
    if (!hasPrimaryStatSetCalcsChild) {
      children.push({
        StatSetCalcsIndex: [],
        ':@': {
          grantedEffect: gem.skillId,
          index: String(gem.statSetIndex),
        },
      });
    }
  }

  return {
    Gem: children,
    ':@': attrs,
  };
}

function serializeSkillGroupElement(group: SkillGroup): OrderedXmlNode {
  const attrs: Record<string, string> = {
    enabled: String(group.enabled),
    ...(group.label !== undefined ? { label: group.label } : {}),
    ...(group.slot !== undefined ? { slot: group.slot } : {}),
    ...(group.mainActiveSkill !== undefined ? { mainActiveSkill: String(group.mainActiveSkill) } : {}),
    ...(group.includeInFullDPS !== undefined ? { includeInFullDPS: String(group.includeInFullDPS) } : {}),
    ...(group.groupCount !== undefined ? { groupCount: String(group.groupCount) } : {}),
    ...(group.weaponSet === 1
      ? { set1: 'true', set2: 'false' }
      : group.weaponSet === 2
        ? { set1: 'false', set2: 'true' }
        : group.weaponSet === 'auto'
          ? { set1: 'true', set2: 'true' }
          : {}),
  };

  if (group.unknown?.attrs) {
    for (const [k, v] of Object.entries(group.unknown.attrs)) {
      if (!(k in attrs)) {
        attrs[k] = v;
      }
    }
  }

  const children: OrderedXmlNode[] = group.gems.map(serializeGemElement);
  if (group.unknown?.children) {
    for (const unkChild of group.unknown.children) {
      const converted = unknownElementToOrderedNode(unkChild);
      if (converted) {
        children.push(converted);
      }
    }
  }

  return {
    Skill: children,
    ':@': attrs,
  };
}

function serializeSkillSetElement(skillSet: SkillSet): OrderedXmlNode {
  const attrs: Record<string, string> = {
    ...(skillSet.id !== undefined ? { id: String(skillSet.id) } : {}),
    ...(skillSet.title !== undefined ? { title: skillSet.title } : {}),
  };

  if (skillSet.unknown?.attrs) {
    for (const [k, v] of Object.entries(skillSet.unknown.attrs)) {
      if (!(k in attrs)) {
        attrs[k] = v;
      }
    }
  }

  const children: OrderedXmlNode[] = skillSet.groups.map(serializeSkillGroupElement);
  if (skillSet.unknown?.children) {
    for (const unkChild of skillSet.unknown.children) {
      const converted = unknownElementToOrderedNode(unkChild);
      if (converted) {
        children.push(converted);
      }
    }
  }

  return {
    SkillSet: children,
    ...(Object.keys(attrs).length > 0 ? { ':@': attrs } : {}),
  };
}

function serializeItemElement(item: StoredItem): OrderedXmlNode {
  const attrs: Record<string, string> = {
    id: String(item.id),
  };

  if (item.unknown?.attrs) {
    for (const [k, v] of Object.entries(item.unknown.attrs)) {
      if (!(k in attrs)) {
        attrs[k] = v;
      }
    }
  }

  const children: OrderedXmlNode[] = [];
  if (item.raw.length > 0) {
    children.push({ '#text': item.raw });
  }

  if (item.unknown?.children) {
    for (const unkChild of item.unknown.children) {
      const converted = unknownElementToOrderedNode(unkChild);
      if (converted) {
        children.push(converted);
      }
    }
  }

  return {
    Item: children,
    ':@': attrs,
  };
}

function serializeItemSetElement(itemSet: ItemSet): OrderedXmlNode {
  const attrs: Record<string, string> = {
    ...(itemSet.id !== undefined ? { id: itemSet.id } : {}),
    ...(itemSet.title !== undefined ? { title: itemSet.title } : {}),
    ...(itemSet.useSecondWeaponSet !== undefined
      ? { useSecondWeaponSet: String(itemSet.useSecondWeaponSet) }
      : {}),
  };

  if (itemSet.unknown?.attrs) {
    for (const [k, v] of Object.entries(itemSet.unknown.attrs)) {
      if (!(k in attrs)) {
        attrs[k] = v;
      }
    }
  }

  // Index any preserved extra attributes/children for equipped <Slot> elements
  const extraSlotNodesByName = new Map<string, UnknownXmlElement>();
  const remainingUnknownChildren: unknown[] = [];

  if (itemSet.unknown?.children) {
    for (const rawChild of itemSet.unknown.children) {
      if (rawChild && typeof rawChild === 'object' && (rawChild as UnknownXmlElement).tag === 'Slot') {
        const elem = rawChild as UnknownXmlElement;
        const slotName = elem.attrs?.name;
        if (slotName && slotName in itemSet.slots) {
          extraSlotNodesByName.set(slotName, elem);
          continue;
        }
      }
      remainingUnknownChildren.push(rawChild);
    }
  }

  const children: OrderedXmlNode[] = [];
  for (const [slotName, itemId] of Object.entries(itemSet.slots)) {
    const extraElem = extraSlotNodesByName.get(slotName);
    const slotAttrs: Record<string, string> = {
      name: slotName,
      itemId: String(itemId),
    };
    if (extraElem?.attrs) {
      for (const [k, v] of Object.entries(extraElem.attrs)) {
        if (k !== 'name' && k !== 'itemId') {
          slotAttrs[k] = v;
        }
      }
    }
    const slotGrandChildren: OrderedXmlNode[] = [];
    if (extraElem?.children) {
      for (const c of extraElem.children) {
        const conv = unknownElementToOrderedNode(c);
        if (conv) {
          slotGrandChildren.push(conv);
        }
      }
    }
    children.push({
      Slot: slotGrandChildren,
      ':@': slotAttrs,
    });
  }

  for (const unkChild of remainingUnknownChildren) {
    const converted = unknownElementToOrderedNode(unkChild);
    if (converted) {
      children.push(converted);
    }
  }

  return {
    ItemSet: children,
    ...(Object.keys(attrs).length > 0 ? { ':@': attrs } : {}),
  };
}

function serializeConfigInputNodes(config: Record<string, number | boolean | string>): OrderedXmlNode[] {
  const nodes: OrderedXmlNode[] = [];
  for (const [name, value] of Object.entries(config)) {
    const attrs: Record<string, string> = { name };
    if (typeof value === 'number') {
      attrs.number = String(value);
    } else if (typeof value === 'boolean') {
      attrs.boolean = String(value);
    } else {
      attrs.string = String(value);
    }
    nodes.push({
      Input: [],
      ':@': attrs,
    });
  }
  return nodes;
}

/**
 * Serializes a native `Build` object into a PoB 2 XML string, restoring all
 * unmapped attributes and unknown child elements from `unknown` bags.
 */
export function serializePob2Xml(build: Build): string {
  const validated = BuildSchema.parse(build);

  const rawUnknownAttrs = validated.unknown?.attrs ?? {};
  const rootTag = rawUnknownAttrs['__rootTag'] === 'PathOfBuilding' ? 'PathOfBuilding' : 'PathOfBuilding2';

  const rootAttrs: Record<string, string> = {};
  const buildExtraAttrs: Record<string, string> = {};
  const treeExtraAttrs: Record<string, string> = {};
  const itemsExtraAttrs: Record<string, string> = {};
  const skillsExtraAttrs: Record<string, string> = {};
  const configExtraAttrs: Record<string, string> = {};
  const activeConfigSetAttrs: Record<string, string> = {};
  const notesExtraAttrs: Record<string, string> = {};

  for (const [k, v] of Object.entries(rawUnknownAttrs)) {
    if (k === '__rootTag') {
      continue;
    } else if (k.startsWith('__rootAttr:')) {
      rootAttrs[k.slice('__rootAttr:'.length)] = v;
    } else if (k.startsWith('__treeAttr:')) {
      treeExtraAttrs[k.slice('__treeAttr:'.length)] = v;
    } else if (k.startsWith('__itemsAttr:')) {
      itemsExtraAttrs[k.slice('__itemsAttr:'.length)] = v;
    } else if (k.startsWith('__skillsAttr:')) {
      skillsExtraAttrs[k.slice('__skillsAttr:'.length)] = v;
    } else if (k.startsWith('__configAttr:')) {
      configExtraAttrs[k.slice('__configAttr:'.length)] = v;
    } else if (k.startsWith('__activeConfigSetAttr:')) {
      activeConfigSetAttrs[k.slice('__activeConfigSetAttr:'.length)] = v;
    } else if (k.startsWith('__notesAttr:')) {
      notesExtraAttrs[k.slice('__notesAttr:'.length)] = v;
    } else {
      buildExtraAttrs[k] = v;
    }
  }

  const buildScopedChildren: OrderedXmlNode[] = [];
  const treeScopedChildren: OrderedXmlNode[] = [];
  const itemsScopedChildren: OrderedXmlNode[] = [];
  const skillsScopedChildren: OrderedXmlNode[] = [];
  const configScopedChildren: OrderedXmlNode[] = [];
  const notesScopedChildren: OrderedXmlNode[] = [];
  const rootScopedChildren: OrderedXmlNode[] = [];

  if (validated.unknown?.children) {
    for (const rawChild of validated.unknown.children) {
      const scope =
        rawChild && typeof rawChild === 'object' && 'scope' in rawChild
          ? (rawChild as UnknownXmlElement).scope
          : 'Build';
      const converted = unknownElementToOrderedNode(rawChild);
      if (!converted) {
        continue;
      }
      switch (scope) {
        case 'root':
          rootScopedChildren.push(converted);
          break;
        case 'Tree':
          treeScopedChildren.push(converted);
          break;
        case 'Items':
          itemsScopedChildren.push(converted);
          break;
        case 'Skills':
          skillsScopedChildren.push(converted);
          break;
        case 'Config':
          configScopedChildren.push(converted);
          break;
        case 'Notes':
          notesScopedChildren.push(converted);
          break;
        case 'Build':
        default:
          buildScopedChildren.push(converted);
          break;
      }
    }
  }

  const activeItemSetObj = validated.itemSets[validated.activeItemSet];

  // 1. <Build>
  const buildAttrs: Record<string, string> = {
    level: String(validated.level),
    mainSocketGroup: String(validated.mainSocketGroup),
  };
  if (validated.activeWeaponSet === 2 || activeItemSetObj?.useSecondWeaponSet === true) {
    buildAttrs.activeWeaponSet = String(validated.activeWeaponSet);
  }
  if (validated.name !== DEFAULT_BUILD_NAME && !('buildName' in buildExtraAttrs)) {
    buildAttrs.name = validated.name;
  }
  if (validated.upstream !== DEFAULT_UPSTREAM_COMMIT) {
    buildAttrs.upstream = validated.upstream;
  }
  for (const [k, v] of Object.entries(buildExtraAttrs)) {
    if (!(k in buildAttrs)) {
      buildAttrs[k] = v;
    }
  }

  const buildNode: OrderedXmlNode = {
    Build: buildScopedChildren,
    ':@': buildAttrs,
  };

  // 2. <Tree>
  const treeAttrs: Record<string, string> = {
    activeSpec: String(validated.activeSpec + 1),
    ...treeExtraAttrs,
  };
  const treeChildren: OrderedXmlNode[] = [
    ...validated.specs.map(serializeSpecElement),
    ...treeScopedChildren,
  ];
  const treeNode: OrderedXmlNode = {
    Tree: treeChildren,
    ':@': treeAttrs,
  };

  // 3. <Items>
  const activeItemSetAttrVal = activeItemSetObj?.id ?? String(validated.activeItemSet + 1);
  const itemsAttrs: Record<string, string> = {
    activeItemSet: activeItemSetAttrVal,
    ...(validated.activeWeaponSet === 2 ? { useSecondWeaponSet: 'true' } : {}),
    ...itemsExtraAttrs,
  };
  const sortedItemIds = Object.keys(validated.items).sort((a, b) => Number(a) - Number(b));
  const itemsChildren: OrderedXmlNode[] = [
    ...sortedItemIds.map((id) => serializeItemElement(validated.items[id]!)),
    ...validated.itemSets.map(serializeItemSetElement),
    ...itemsScopedChildren,
  ];
  const itemsNode: OrderedXmlNode = {
    Items: itemsChildren,
    ':@': itemsAttrs,
  };

  // 4. <Skills>
  const activeSkillSetObj = validated.skillSets[validated.activeSkillSet];
  const activeSkillSetAttrVal = String(
    activeSkillSetObj?.id ?? validated.activeSkillSet + 1,
  );
  const skillsAttrs: Record<string, string> = {
    activeSkillSet: activeSkillSetAttrVal,
    ...skillsExtraAttrs,
  };
  const skillsChildren: OrderedXmlNode[] = [
    ...validated.skillSets.map(serializeSkillSetElement),
    ...skillsScopedChildren,
  ];
  const skillsNode: OrderedXmlNode = {
    Skills: skillsChildren,
    ':@': skillsAttrs,
  };

  // 5. <Config>
  const inputNodes = serializeConfigInputNodes(validated.config);
  const hasConfigSetWrapper = Object.keys(activeConfigSetAttrs).length > 0;
  let configChildren: OrderedXmlNode[];
  if (hasConfigSetWrapper) {
    const otherConfigSets = configScopedChildren.filter((n) => getNodeTag(n) === 'ConfigSet');
    const nonConfigSetChildren = configScopedChildren.filter((n) => getNodeTag(n) !== 'ConfigSet');
    const activeSetNode: OrderedXmlNode = {
      ConfigSet: [...inputNodes, ...nonConfigSetChildren],
      ':@': activeConfigSetAttrs,
    };
    configChildren = [activeSetNode, ...otherConfigSets];
  } else {
    configChildren = [...inputNodes, ...configScopedChildren];
  }
  const configNode: OrderedXmlNode = {
    Config: configChildren,
    ...(Object.keys(configExtraAttrs).length > 0 ? { ':@': configExtraAttrs } : {}),
  };

  const rootSections: OrderedXmlNode[] = [
    buildNode,
    treeNode,
    itemsNode,
    skillsNode,
    configNode,
  ];

  // 6. <Notes>
  if (
    validated.notes !== undefined ||
    Object.keys(notesExtraAttrs).length > 0 ||
    notesScopedChildren.length > 0
  ) {
    const notesChildren: OrderedXmlNode[] = [];
    if (validated.notes !== undefined && validated.notes.length > 0) {
      notesChildren.push({ '#text': validated.notes });
    }
    notesChildren.push(...notesScopedChildren);
    rootSections.push({
      Notes: notesChildren,
      ...(Object.keys(notesExtraAttrs).length > 0 ? { ':@': notesExtraAttrs } : {}),
    });
  }

  rootSections.push(...rootScopedChildren);

  const rootOrderedNode: OrderedXmlNode = {
    [rootTag]: rootSections,
    ...(Object.keys(rootAttrs).length > 0 ? { ':@': rootAttrs } : {}),
  };

  const builder = new XMLBuilder({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '',
    format: true,
    indentBy: '\t',
    suppressEmptyNode: true,
    suppressBooleanAttributes: false,
    processEntities: true,
  });

  return builder.build([rootOrderedNode]).trim();
}

/**
 * End-to-end decoder: PoB 2 share code -> XML -> validated `Build` object.
 */
export function decodePob2Build(code: string, options?: DecodePob2Options): Build {
  const xml = decodePob2CodeToXml(code, options);
  return parsePob2Xml(xml);
}

/**
 * End-to-end encoder: `Build` object -> XML -> PoB 2 share code.
 */
export function encodePob2Build(build: Build): string {
  const xml = serializePob2Xml(build);
  return encodeXmlToPob2Code(xml);
}
