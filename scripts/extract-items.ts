// Ported from src/Data/Bases/*.lua, src/Data/ModRunes.lua, src/Data/Misc.lua, and src/Modules/Data.lua @ bb52d6b

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ItemAffixDef,
  ItemAffixTierDef,
  ItemBaseDef,
  ItemsPack,
  RuneDef,
  RuneSlotModDef,
  UniqueItemDef,
} from '../packages/core/src/calc/types';

const POB2_COMMIT = 'bb52d6b368307457eb9c54bb13f1829993d390b1';
const PACK_VERSION = '0_5';

const BASE_FILES = [
  'amulet.lua',
  'axe.lua',
  'belt.lua',
  'body.lua',
  'boots.lua',
  'bow.lua',
  'claw.lua',
  'crossbow.lua',
  'dagger.lua',
  'fishing.lua',
  'flail.lua',
  'flask.lua',
  'focus.lua',
  'gloves.lua',
  'helmet.lua',
  'incursionlimb.lua',
  'jewel.lua',
  'mace.lua',
  'quiver.lua',
  'ring.lua',
  'sceptre.lua',
  'shield.lua',
  'spear.lua',
  'staff.lua',
  'sword.lua',
  'talisman.lua',
  'traptool.lua',
  'wand.lua',
];

const UNIQUE_FILES: ReadonlyArray<{ file: string; fallbackType: string; slotCategory: string }> = [
  { file: 'amulet.lua', fallbackType: 'Amulet', slotCategory: 'Amulet' },
  { file: 'axe.lua', fallbackType: 'One Handed Axe', slotCategory: 'Weapon' },
  { file: 'belt.lua', fallbackType: 'Belt', slotCategory: 'Belt' },
  { file: 'body.lua', fallbackType: 'Body Armour', slotCategory: 'Body Armour' },
  { file: 'boots.lua', fallbackType: 'Boots', slotCategory: 'Boots' },
  { file: 'bow.lua', fallbackType: 'Bow', slotCategory: 'Weapon' },
  { file: 'claw.lua', fallbackType: 'Claw', slotCategory: 'Weapon' },
  { file: 'crossbow.lua', fallbackType: 'Crossbow', slotCategory: 'Weapon' },
  { file: 'dagger.lua', fallbackType: 'Dagger', slotCategory: 'Weapon' },
  { file: 'fishing.lua', fallbackType: 'Fishing Rod', slotCategory: 'Weapon' },
  { file: 'flail.lua', fallbackType: 'Flail', slotCategory: 'Weapon' },
  { file: 'flask.lua', fallbackType: 'Flask', slotCategory: 'Flask' },
  { file: 'focus.lua', fallbackType: 'Focus', slotCategory: 'Offhand' },
  { file: 'gloves.lua', fallbackType: 'Gloves', slotCategory: 'Gloves' },
  { file: 'helmet.lua', fallbackType: 'Helmet', slotCategory: 'Helmet' },
  { file: 'incursionlimb.lua', fallbackType: 'Body Armour', slotCategory: 'Body Armour' },
  { file: 'jewel.lua', fallbackType: 'Jewel', slotCategory: 'Jewel' },
  { file: 'mace.lua', fallbackType: 'One Handed Mace', slotCategory: 'Weapon' },
  { file: 'quiver.lua', fallbackType: 'Quiver', slotCategory: 'Offhand' },
  { file: 'ring.lua', fallbackType: 'Ring', slotCategory: 'Ring' },
  { file: 'sceptre.lua', fallbackType: 'Sceptre', slotCategory: 'Weapon' },
  { file: 'shield.lua', fallbackType: 'Shield', slotCategory: 'Offhand' },
  { file: 'soulcore.lua', fallbackType: 'Soul Core', slotCategory: 'Soul Core' },
  { file: 'spear.lua', fallbackType: 'Spear', slotCategory: 'Weapon' },
  { file: 'staff.lua', fallbackType: 'Staff', slotCategory: 'Weapon' },
  { file: 'sword.lua', fallbackType: 'One Handed Sword', slotCategory: 'Weapon' },
  { file: 'talisman.lua', fallbackType: 'Talisman', slotCategory: 'Weapon' },
  { file: 'tincture.lua', fallbackType: 'Tincture', slotCategory: 'Flask' },
  { file: 'traptool.lua', fallbackType: 'Trap', slotCategory: 'Weapon' },
  { file: 'wand.lua', fallbackType: 'Wand', slotCategory: 'Weapon' },
];

type LuaTable = {
  _array: unknown[];
  _map: Record<string, unknown>;
};

function isLuaTable(v: unknown): v is LuaTable {
  return (
    typeof v === 'object' &&
    v !== null &&
    Array.isArray((v as LuaTable)._array) &&
    typeof (v as LuaTable)._map === 'object'
  );
}

/**
 * Lightweight, allocation-safe Lua value/table parser for PoB 2's generated Data/*.lua files.
 */
class LuaParser {
  private pos = 0;

  constructor(private readonly src: string) {}

  skipWsAndComments(): void {
    const len = this.src.length;
    while (this.pos < len) {
      const ch = this.src[this.pos]!;
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        this.pos++;
        continue;
      }
      if (ch === '-' && this.src[this.pos + 1] === '-') {
        if (this.src.slice(this.pos + 2, this.pos + 4) === '[[') {
          const endIdx = this.src.indexOf(']]', this.pos + 4);
          this.pos = endIdx >= 0 ? endIdx + 2 : len;
        } else {
          const nl = this.src.indexOf('\n', this.pos + 2);
          this.pos = nl >= 0 ? nl + 1 : len;
        }
        continue;
      }
      break;
    }
  }

  peek(): string | undefined {
    this.skipWsAndComments();
    return this.src[this.pos];
  }

  parseString(): string {
    const quote = this.src[this.pos]!;
    if (quote === '[' && this.src[this.pos + 1] === '[') {
      this.pos += 2;
      const endIdx = this.src.indexOf(']]', this.pos);
      if (endIdx < 0) {
        const res = this.src.slice(this.pos);
        this.pos = this.src.length;
        return res;
      }
      const res = this.src.slice(this.pos, endIdx);
      this.pos = endIdx + 2;
      return res;
    }

    this.pos++;
    let out = '';
    const len = this.src.length;
    while (this.pos < len) {
      const ch = this.src[this.pos]!;
      if (ch === quote) {
        this.pos++;
        return out;
      }
      if (ch === '\\') {
        this.pos++;
        const esc = this.src[this.pos++];
        if (esc === 'n') out += '\n';
        else if (esc === 't') out += '\t';
        else if (esc === 'r') out += '\r';
        else if (esc !== undefined) out += esc;
        continue;
      }
      out += ch;
      this.pos++;
    }
    return out;
  }

  parseNumber(): number {
    const slice = this.src.slice(this.pos);
    const hexMatch = /^(-?0[xX][0-9a-fA-F]+)/.exec(slice);
    if (hexMatch) {
      this.pos += hexMatch[1]!.length;
      return Number.parseInt(hexMatch[1]!, 16);
    }
    const numMatch = /^(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(slice);
    if (numMatch) {
      this.pos += numMatch[1]!.length;
      return Number(numMatch[1]!);
    }
    throw new Error(`Expected number at pos ${this.pos}: ${slice.slice(0, 30)}`);
  }

  parseIdent(): string {
    const start = this.pos;
    while (this.pos < this.src.length && /[a-zA-Z0-9_]/.test(this.src[this.pos]!)) {
      this.pos++;
    }
    return this.src.slice(start, this.pos);
  }

  parseValue(): unknown {
    this.skipWsAndComments();
    const ch = this.src[this.pos];
    if (ch === '"' || ch === "'") {
      return this.parseString();
    }
    if (ch === '[' && this.src[this.pos + 1] === '[') {
      return this.parseString();
    }
    if (ch === '{') {
      return this.parseTable();
    }
    if (ch === '-' || (ch !== undefined && ch >= '0' && ch <= '9')) {
      return this.parseNumber();
    }
    if (ch === '.' && this.src[this.pos + 1] !== undefined && this.src[this.pos + 1]! >= '0' && this.src[this.pos + 1]! <= '9') {
      return this.parseNumber();
    }
    const ident = this.parseIdent();
    if (ident === 'true') return true;
    if (ident === 'false') return false;
    if (ident === 'nil') return null;

    // Consume dotted/call expressions like ModFlag.Attack or SkillType.Spell if present
    while (this.src[this.pos] === '.') {
      this.pos++;
      this.parseIdent();
    }
    return ident;
  }

  parseTable(): LuaTable {
    this.skipWsAndComments();
    if (this.src[this.pos] !== '{') {
      throw new Error(`Expected '{' at pos ${this.pos}`);
    }
    this.pos++;

    const _array: unknown[] = [];
    const _map: Record<string, unknown> = {};

    while (this.pos < this.src.length) {
      this.skipWsAndComments();
      const ch = this.src[this.pos];
      if (ch === '}') {
        this.pos++;
        return { _array, _map };
      }
      if (ch === ',' || ch === ';') {
        this.pos++;
        continue;
      }

      if (ch === '[' && this.src[this.pos + 1] !== '[') {
        this.pos++;
        this.skipWsAndComments();
        let key: string;
        if (this.src[this.pos] === '"' || this.src[this.pos] === "'") {
          key = this.parseString();
        } else if (this.src[this.pos] === '-' || (this.src[this.pos]! >= '0' && this.src[this.pos]! <= '9')) {
          key = String(this.parseNumber());
        } else {
          key = String(this.parseValue());
        }
        this.skipWsAndComments();
        if (this.src[this.pos] === ']') this.pos++;
        this.skipWsAndComments();
        if (this.src[this.pos] === '=') this.pos++;
        const val = this.parseValue();
        _map[key] = val;
        continue;
      }

      // Check ident = value
      const savePos = this.pos;
      if (ch !== undefined && /[a-zA-Z_]/.test(ch)) {
        const ident = this.parseIdent();
        this.skipWsAndComments();
        if (this.src[this.pos] === '=') {
          this.pos++;
          const val = this.parseValue();
          _map[ident] = val;
          continue;
        }
        this.pos = savePos;
      }

      const val = this.parseValue();
      _array.push(val);
    }

    return { _array, _map };
  }

  parseItemBasesAssignments(): Record<string, LuaTable> {
    const result: Record<string, LuaTable> = {};
    const len = this.src.length;

    while (this.pos < len) {
      const idx = this.src.indexOf('itemBases["', this.pos);
      if (idx < 0) break;
      this.pos = idx + 'itemBases['.length;
      const name = this.parseString();
      this.skipWsAndComments();
      if (this.src[this.pos] === ']') this.pos++;
      this.skipWsAndComments();
      if (this.src[this.pos] === '=') this.pos++;
      const table = this.parseTable();
      // Keep first definition if an item base appears multiple times (e.g. Shrine Sceptre variants)
      if (!result[name]) {
        result[name] = table;
      }
    }

    return result;
  }

  parseReturnTable(): LuaTable {
    const returnIdx = this.src.indexOf('return');
    if (returnIdx >= 0) {
      this.pos = returnIdx + 'return'.length;
    }
    return this.parseTable();
  }
}

function toStringBoolRecord(t: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!isLuaTable(t)) return out;
  for (const [k, v] of Object.entries(t._map)) {
    if (v === true) out[k] = true;
  }
  return out;
}

function toNumericProps<T extends object>(t: unknown): T | undefined {
  if (!isLuaTable(t)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t._map)) {
    if (typeof v === 'number') {
      out[k] = v;
    } else if (isLuaTable(v) && k === 'buff') {
      out[k] = v._array.filter((x): x is string => typeof x === 'string');
    }
  }
  return Object.keys(out).length > 0 ? (out as T) : undefined;
}

function convertItemBase(name: string, table: LuaTable): ItemBaseDef | null {
  const m = table._map;
  const type = typeof m['type'] === 'string' ? m['type'] : '';
  if (!type) return null;

  const def: ItemBaseDef = {
    name,
    type,
    ...(typeof m['subType'] === 'string' ? { subType: m['subType'] } : {}),
    ...(typeof m['quality'] === 'number' ? { quality: m['quality'] } : {}),
    ...(typeof m['socketLimit'] === 'number' ? { socketLimit: m['socketLimit'] } : {}),
    ...(typeof m['spirit'] === 'number' ? { spirit: m['spirit'] } : {}),
    ...(typeof m['charmLimit'] === 'number' ? { charmLimit: m['charmLimit'] } : {}),
    tags: toStringBoolRecord(m['tags']),
    ...(typeof m['implicit'] === 'string' ? { implicit: m['implicit'] } : {}),
  };

  const weapon = toNumericProps<NonNullable<ItemBaseDef['weapon']>>(m['weapon']);
  if (weapon) def.weapon = weapon;

  const armour = toNumericProps<NonNullable<ItemBaseDef['armour']>>(m['armour']);
  if (armour) def.armour = armour;

  const flask = toNumericProps<NonNullable<ItemBaseDef['flask']>>(m['flask']);
  if (flask) def.flask = flask;

  const charm = toNumericProps<NonNullable<ItemBaseDef['charm']>>(m['charm']);
  if (charm) def.charm = charm;

  const req = toNumericProps<NonNullable<ItemBaseDef['req']>>(m['req']);
  if (req) def.req = req;

  return def;
}

function extractNumberArrayFromMisc(miscSrc: string, varName: string): number[] {
  const re = new RegExp(`data\\.${varName}\\s*=\\s*\\{([^}]*)\\}`);
  const m = re.exec(miscSrc);
  if (!m) {
    throw new Error(`Could not find data.${varName} in Misc.lua`);
  }
  return m[1]!
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => Number(s));
}

function extractCharacterConstant(miscSrc: string, key: string, fallback: number): number {
  const re = new RegExp(`\\["${key}"\\]\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`);
  const m = re.exec(miscSrc);
  return m ? Number(m[1]) : fallback;
}

function extractMonsterConstant(miscSrc: string, key: string, fallback: number): number {
  const start = miscSrc.indexOf('data.monsterConstants');
  const slice = start >= 0 ? miscSrc.slice(start) : miscSrc;
  const re = new RegExp(`\\["${key}"\\]\\s*=\\s*(-?\\d+(?:\\.\\d+)?)`);
  const m = re.exec(slice);
  return m ? Number(m[1]) : fallback;
}

function extractBossMeans(bossesSrc: string): {
  pinnacleArmourMean: number;
  pinnacleEvasionMean: number;
} {
  let count = 0;
  let armourTotal = 0;
  let evasionTotal = 0;
  const blockRe =
    /bosses\["[^"]+"\]\s*=\s*\{[^}]*?armourMult\s*=\s*(-?\d+(?:\.\d+)?)[^}]*?evasionMult\s*=\s*(-?\d+(?:\.\d+)?)[^}]*?\}/g;
  for (const m of bossesSrc.matchAll(blockRe)) {
    count++;
    armourTotal += Number(m[1]);
    evasionTotal += Number(m[2]);
  }
  if (count === 0) {
    return { pinnacleArmourMean: 150, pinnacleEvasionMean: 124.9090909090909 };
  }
  return {
    pinnacleArmourMean: 100 + armourTotal / count,
    pinnacleEvasionMean: 100 + evasionTotal / count,
  };
}

function extractRunes(runesSrc: string): Record<string, RuneDef> {
  const parser = new LuaParser(runesSrc);
  const root = parser.parseReturnTable();
  const runes: Record<string, RuneDef> = {};

  for (const [runeName, rawRune] of Object.entries(root._map)) {
    if (!isLuaTable(rawRune)) continue;
    const slots: Record<string, RuneSlotModDef> = {};

    for (const [slotKey, rawSlot] of Object.entries(rawRune._map)) {
      if (!isLuaTable(rawSlot)) continue;
      const lines = rawSlot._array.filter((x): x is string => typeof x === 'string');
      const bondedTable = rawSlot._map['bonded'];
      const bondedLines = isLuaTable(bondedTable)
        ? bondedTable._array.filter((x): x is string => typeof x === 'string')
        : undefined;

      const rawType = rawSlot._map['type'];
      const type: RuneSlotModDef['type'] =
        rawType === 'SoulCore' ? 'SoulCore' : rawType === 'Idol' ? 'Idol' : 'Rune';

      const slotDef: RuneSlotModDef = {
        type,
        levelReq: typeof rawSlot._map['levelReq'] === 'number' ? rawSlot._map['levelReq'] : 1,
        ...(typeof rawSlot._map['limit'] === 'number' ? { limit: rawSlot._map['limit'] } : {}),
        ...(typeof rawSlot._map['localMod'] === 'boolean' ? { localMod: rawSlot._map['localMod'] } : {}),
        ...(typeof rawSlot._map['canSocketInUniqueItems'] === 'boolean'
          ? { canSocketInUniqueItems: rawSlot._map['canSocketInUniqueItems'] }
          : {}),
        ...(typeof rawSlot._map['canSocketInJewellery'] === 'boolean'
          ? { canSocketInJewellery: rawSlot._map['canSocketInJewellery'] }
          : {}),
        lines,
        ...(bondedLines && bondedLines.length > 0 ? { bondedLines } : {}),
      };
      slots[slotKey] = slotDef;
    }

    if (Object.keys(slots).length > 0) {
      runes[runeName] = { name: runeName, slots };
    }
  }

  return runes;
}

const ALLOWED_AFFIX_TAGS = new Set([
  'weapon',
  'one_hand_weapon',
  'two_hand_weapon',
  'bow',
  'mace',
  'one_hand_mace',
  'two_hand_mace',
  'staff',
  'warstaff',
  'quarterstaff',
  'wand',
  'sceptre',
  'crossbow',
  'spear',
  'flail',
  'sword',
  'axe',
  'dagger',
  'claw',
  'focus',
  'shield',
  'quiver',
  'body_armour',
  'helmet',
  'gloves',
  'boots',
  'amulet',
  'ring',
  'belt',
  'jewel',
  'strjewel',
  'dexjewel',
  'intjewel',
  'radius_jewel',
  'str_radius_jewel',
  'dex_radius_jewel',
  'int_radius_jewel',
]);

interface RawModItemEntry {
  type?: string;
  affix?: string;
  group?: string;
  level?: number;
  nodeType?: number;
  weightKey?: string[];
  weightVal?: number[];
  [key: string]: unknown;
}

function extractAffixes(modPaths: string[]): ItemAffixDef[] {
  const grouped = new Map<
    string,
    {
      group: string;
      affixName: string;
      type: 'Prefix' | 'Suffix';
      tags: Set<string>;
      tiers: Array<{ id: string; level: number; statLines: string[] }>;
    }
  >();

  for (const modItemPath of modPaths) {
    if (!fs.existsSync(modItemPath)) continue;
    const raw = JSON.parse(fs.readFileSync(modItemPath, 'utf8')) as Record<string, RawModItemEntry>;

    for (const [id, entry] of Object.entries(raw)) {
      if (!entry || (entry.type !== 'Prefix' && entry.type !== 'Suffix')) continue;
      if (
        id.includes('Influence') ||
        id.includes('Veiled') ||
        id.includes('Delve') ||
        id.includes('Essence')
      ) {
        continue;
      }

      const statLines: string[] = [];
      const radiusPrefix =
        entry.nodeType === 1
          ? 'Small Passive Skills in Radius also grant '
          : entry.nodeType === 2
            ? 'Notable Passive Skills in Radius also grant '
            : '';
      for (let i = 1; i <= 10; i++) {
        const line = entry[String(i)];
        if (typeof line === 'string' && line.trim().length > 0) {
          statLines.push(`${radiusPrefix}${line.trim()}`);
        }
      }
      if (statLines.length === 0) continue;

      const wk = Array.isArray(entry.weightKey) ? entry.weightKey : [];
      const wv = Array.isArray(entry.weightVal) ? entry.weightVal : [];
      const matchedTags: string[] = [];
      for (let i = 0; i < wk.length; i++) {
        const tag = wk[i];
        if (tag && (wv[i] ?? 0) > 0 && ALLOWED_AFFIX_TAGS.has(tag)) {
          matchedTags.push(tag);
        }
      }
      if (matchedTags.length === 0) continue;

      const groupName = entry.group || id;
      const key = `${entry.type}:${groupName}`;
      let bucket = grouped.get(key);
      if (!bucket) {
        bucket = {
          group: groupName,
          affixName: entry.affix || groupName,
          type: entry.type,
          tags: new Set<string>(),
          tiers: [],
        };
        grouped.set(key, bucket);
      }
      for (const tag of matchedTags) {
        bucket.tags.add(tag);
      }
      bucket.tiers.push({
        id,
        level: typeof entry.level === 'number' ? entry.level : 1,
        statLines,
      });
    }
  }

  const result: ItemAffixDef[] = [];
  for (const bucket of grouped.values()) {
    bucket.tiers.sort((a, b) => b.level - a.level || a.id.localeCompare(b.id));
    const tiers: ItemAffixTierDef[] = bucket.tiers.map((t, idx) => ({
      id: t.id,
      tier: idx + 1,
      level: t.level,
      statLines: t.statLines,
    }));
    result.push({
      group: bucket.group,
      affixName: bucket.affixName,
      type: bucket.type,
      tags: [...bucket.tags].sort(),
      tiers,
    });
  }

  result.sort((a, b) => a.type.localeCompare(b.type) || a.group.localeCompare(b.group));
  return result;
}

function extractLuaFlaskCharmAffixes(
  filePath: string,
  mode: 'flask' | 'charm',
): ItemAffixDef[] {
  if (!fs.existsSync(filePath)) return [];
  const src = fs.readFileSync(filePath, 'utf8');
  const table = new LuaParser(src).parseReturnTable();

  const grouped = new Map<
    string,
    {
      group: string;
      affixName: string;
      type: 'Prefix' | 'Suffix';
      tags: Set<string>;
      tiers: Array<{ id: string; level: number; statLines: string[] }>;
    }
  >();

  for (const [id, rawEntry] of Object.entries(table._map)) {
    if (!isLuaTable(rawEntry)) continue;
    const m = rawEntry._map;
    if (m['type'] !== 'Prefix' && m['type'] !== 'Suffix') continue;

    const statLines = rawEntry._array
      .filter((v): v is string => typeof v === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (statLines.length === 0) continue;

    const wk = isLuaTable(m['weightKey']) ? m['weightKey']._array : [];
    const wv = isLuaTable(m['weightVal']) ? m['weightVal']._array : [];
    const matchedTags: string[] = [];
    for (let i = 0; i < wk.length; i++) {
      const rawKey = wk[i];
      const rawWeight = wv[i];
      const key = typeof rawKey === 'string' ? rawKey : '';
      const weight = typeof rawWeight === 'number' ? rawWeight : 0;
      if (!key || weight <= 0) continue;
      if (mode === 'charm') {
        if (key === 'utility_flask' || key === 'default') {
          if (!matchedTags.includes('utility_flask')) matchedTags.push('utility_flask');
        }
      } else {
        if (key === 'life_flask' || key === 'mana_flask') {
          if (!matchedTags.includes(key)) matchedTags.push(key);
        } else if (key === 'default') {
          if (!matchedTags.includes('life_flask')) matchedTags.push('life_flask');
          if (!matchedTags.includes('mana_flask')) matchedTags.push('mana_flask');
        }
      }
    }
    if (matchedTags.length === 0) continue;

    const rawGroup = typeof m['group'] === 'string' && m['group'].length > 0 ? m['group'] : id;
    const groupName =
      mode === 'charm' && rawGroup.startsWith('Flask')
        ? `Charm${rawGroup.slice('Flask'.length)}`
        : rawGroup;
    const key = `${m['type']}:${groupName}`;
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = {
        group: groupName,
        affixName: typeof m['affix'] === 'string' && m['affix'].length > 0 ? m['affix'] : groupName,
        type: m['type'],
        tags: new Set<string>(),
        tiers: [],
      };
      grouped.set(key, bucket);
    }
    for (const tag of matchedTags) {
      bucket.tags.add(tag);
    }
    bucket.tiers.push({
      id,
      level: typeof m['level'] === 'number' ? m['level'] : 1,
      statLines,
    });
  }

  const result: ItemAffixDef[] = [];
  for (const bucket of grouped.values()) {
    bucket.tiers.sort((a, b) => b.level - a.level || a.id.localeCompare(b.id));
    result.push({
      group: bucket.group,
      affixName: bucket.affixName,
      type: bucket.type,
      tags: [...bucket.tags].sort(),
      tiers: bucket.tiers.map((t, idx) => ({
        id: t.id,
        tier: idx + 1,
        level: t.level,
        statLines: t.statLines,
      })),
    });
  }
  result.sort((a, b) => a.type.localeCompare(b.type) || a.group.localeCompare(b.group));
  return result;
}

function extractUniques(
  uniquesDir: string,
  itemBases: Record<string, ItemBaseDef>,
): UniqueItemDef[] {
  const uniques: UniqueItemDef[] = [];
  const seenIds = new Map<string, number>();

  for (const { file, fallbackType, slotCategory } of UNIQUE_FILES) {
    const fullPath = path.join(uniquesDir, file);
    if (!fs.existsSync(fullPath)) continue;
    const src = fs.readFileSync(fullPath, 'utf8');
    const parsed = new LuaParser(src).parseReturnTable();

    for (const rawEntry of parsed._array) {
      if (typeof rawEntry !== 'string') continue;
      const lines = rawEntry
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      if (lines.length < 2) continue;

      const hasRarityLine = /^rarity:/i.test(lines[0]!);
      const headerOffset = hasRarityLine ? 1 : 0;
      const name = lines[headerOffset] ?? lines[0]!;
      const baseName = lines[headerOffset + 1] ?? fallbackType;
      const baseDef = itemBases[baseName];

      let league: string | undefined;
      let source: string | undefined;
      let hasAltVariant = false;
      const variants: string[] = [];
      const versions: string[] = [];

      for (const line of lines.slice(headerOffset + 2)) {
        const lower = line.toLowerCase();
        if (lower.startsWith('league:')) {
          league = line.slice('league:'.length).trim();
        } else if (lower.startsWith('source:')) {
          source = line.slice('source:'.length).trim();
        } else if (lower.startsWith('variant:')) {
          const val = line.slice('variant:'.length).trim().replace(/^\{[^}]+\}\s*/, '');
          if (val) variants.push(val);
        } else if (lower.startsWith('version:')) {
          const val = line.slice('version:'.length).trim();
          if (val) versions.push(val);
        } else if (lower.startsWith('has alt variant:')) {
          hasAltVariant = line.slice('has alt variant:'.length).trim().toLowerCase() === 'true';
        }
      }

      const raw = hasRarityLine ? lines.join('\n') : ['Rarity: UNIQUE', ...lines].join('\n');
      const baseId = `${name}::${baseName}`;
      const dupCount = seenIds.get(baseId) ?? 0;
      seenIds.set(baseId, dupCount + 1);
      const id = dupCount === 0 ? baseId : `${baseId}::${dupCount + 1}`;

      const resolvedType = baseDef?.type ?? fallbackType;
      const resolvedSlotCategory = resolvedType === 'Charm' ? 'Charm' : slotCategory;
      uniques.push({
        id,
        name,
        baseName,
        type: resolvedType,
        ...(baseDef?.subType ? { subType: baseDef.subType } : {}),
        slotCategory: resolvedSlotCategory,
        ...(league ? { league } : {}),
        ...(source ? { source } : {}),
        ...(variants.length > 0 ? { variants } : {}),
        ...(versions.length > 0 ? { versions } : {}),
        ...(hasAltVariant ? { hasAltVariant } : {}),
        raw,
      });
    }
  }

  uniques.push(
    ...extractSpecialUniqueJewels(
      path.join(path.dirname(uniquesDir), 'ModItemExclusive.lua'),
      path.join(path.dirname(path.dirname(uniquesDir)), 'TreeData', '0_5', 'tree.json'),
    ),
  );

  uniques.sort((a, b) => a.name.localeCompare(b.name) || a.baseName.localeCompare(b.baseName));
  return uniques;
}

function extractSpecialUniqueJewels(
  modExclusivePath: string,
  treeJsonPath: string,
): UniqueItemDef[] {
  const specials: UniqueItemDef[] = [];

  // 1. Against the Darkness (Time-Lost Diamond, Generated.lua#L15-L53)
  if (fs.existsSync(modExclusivePath)) {
    const src = fs.readFileSync(modExclusivePath, 'utf8');
    const entries: Array<{ name: string; nodeType: number; stat: string }> = [];
    const re =
      /\["UniqueJewelRadius([^"]+)"\]\s*=\s*\{[^\n]*?affix\s*=\s*"",\s*"([^"]+)"[^\n]*?\bnodeType\s*=\s*(\d+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const nodeType = Number(m[3] ?? 0);
      if (nodeType !== 1 && nodeType !== 2) continue;
      const prettyName = m[1]!.replace(/([a-z])([A-Z])/g, '$1 $2').replace('Strenth', 'Strength');
      entries.push({ name: prettyName, nodeType, stat: m[2]! });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    if (entries.length > 0) {
      const variants = entries.map((e) => e.name);
      const rawLines = [
        'Rarity: UNIQUE',
        'Against the Darkness',
        'Time-Lost Diamond',
        'Source: Drops from unique{Zarokh, the Temporal}',
        'Limited to: 1',
        'Has Alt Variant: true',
        ...variants.map((v) => `Variant: ${v}`),
        'Selected Variant: 2',
        'Selected Alt Variant: 13',
        'Radius: Small',
        'Implicits: 0',
        ...entries.map(
          (e, idx) =>
            `{variant:${idx + 1}}${
              e.nodeType === 1
                ? 'Small Passive Skills in Radius also grant '
                : 'Notable Passive Skills in Radius also grant '
            }${e.stat}`,
        ),
      ];
      specials.push({
        id: 'Against the Darkness::Time-Lost Diamond',
        name: 'Against the Darkness',
        baseName: 'Time-Lost Diamond',
        type: 'Jewel',
        subType: 'Radius',
        slotCategory: 'Jewel',
        source: 'Drops from unique{Zarokh, the Temporal}',
        variants,
        hasAltVariant: true,
        raw: rawLines.join('\n'),
      });
    }
  }

  // 2. From Nothing (Diamond, Generated.lua#L55-L77)
  if (fs.existsSync(treeJsonPath)) {
    const rawTree = JSON.parse(fs.readFileSync(treeJsonPath, 'utf8')) as {
      nodes: Record<string, { name?: string; isKeystone?: boolean }>;
    };
    const keystones = Array.from(
      new Set(
        Object.values(rawTree.nodes)
          .filter((n) => n.isKeystone && n.name && n.name !== 'Acrobatics' && n.name !== 'Walker of the Wilds')
          .map((n) => n.name!),
      ),
    ).sort((a, b) => a.localeCompare(b));
    if (keystones.length > 0) {
      const rawLines = [
        'Rarity: UNIQUE',
        'From Nothing',
        'Diamond',
        'Source: Drops from unique{The King in the Mists} in normal{Crux of Nothingness}',
        'Limited to: 1',
        'Radius: Small',
        ...keystones.map((k) => `Variant: ${k}`),
        'Selected Variant: 1',
        'Implicits: 0',
        ...keystones.map(
          (k, idx) =>
            `{variant:${idx + 1}}Passives in radius of ${k} can be Allocated without being connected to your tree`,
        ),
        'Corrupted',
      ];
      specials.push({
        id: 'From Nothing::Diamond',
        name: 'From Nothing',
        baseName: 'Diamond',
        type: 'Jewel',
        slotCategory: 'Jewel',
        source: 'Drops from unique{The King in the Mists} in normal{Crux of Nothingness}',
        variants: keystones,
        raw: rawLines.join('\n'),
      });
    }
  }

  // 3. Megalomaniac & Prism of Belief curated templates (Generated.lua#L79+)
  specials.push({
    id: 'Prism of Belief::Diamond',
    name: 'Prism of Belief',
    baseName: 'Diamond',
    type: 'Jewel',
    slotCategory: 'Jewel',
    source: 'Drops from unique{The Arbiter of Ash}',
    variants: ['Arc', 'Spark', 'Explosive Shot', 'Skeletal Arsonist', 'Leap Slam'],
    raw: [
      'Rarity: UNIQUE',
      'Prism of Belief',
      'Diamond',
      'Source: Drops from unique{The Arbiter of Ash}',
      'Limited to: 1',
      'Variant: Arc',
      'Variant: Spark',
      'Variant: Explosive Shot',
      'Variant: Skeletal Arsonist',
      'Variant: Leap Slam',
      'Selected Variant: 1',
      'Implicits: 0',
      '{variant:1}+(1-3) to Level of all Arc Skills',
      '{variant:2}+(1-3) to Level of all Spark Skills',
      '{variant:3}+(1-3) to Level of all Explosive Shot Skills',
      '{variant:4}+(1-3) to Level of all Skeletal Arsonist Skills',
      '{variant:5}+(1-3) to Level of all Leap Slam Skills',
      'Corrupted',
    ].join('\n'),
  });

  specials.push({
    id: 'Megalomaniac::Diamond',
    name: 'Megalomaniac',
    baseName: 'Diamond',
    type: 'Jewel',
    slotCategory: 'Jewel',
    source: 'Drops in The Simulacrum',
    raw: [
      'Rarity: UNIQUE',
      'Megalomaniac',
      'Diamond',
      'Source: Drops in The Simulacrum',
      'Limited to: 1',
      'Implicits: 0',
      'Allocates Pure Energy',
      'Allocates Remorseless',
      'Corrupted',
    ].join('\n'),
  });

  return specials;
}

function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(__dirname, '..');
  const pob2SrcDir =
    process.env.POB2_PATH
      ? path.join(process.env.POB2_PATH, 'src')
      : '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/PathOfBuilding-PoE2/src';
  const modItemDumpPath =
    '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/pob2-raw-dumps/mod_item.json';
  const modJewelDumpPath =
    '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/pob2-raw-dumps/mod_jewel.json';

  const basesDir = path.join(pob2SrcDir, 'Data', 'Bases');
  const itemBases: Record<string, ItemBaseDef> = {};

  for (const file of BASE_FILES) {
    const fullPath = path.join(basesDir, file);
    if (!fs.existsSync(fullPath)) continue;
    const src = fs.readFileSync(fullPath, 'utf8');
    const parsedTables = new LuaParser(src).parseItemBasesAssignments();
    for (const [name, table] of Object.entries(parsedTables)) {
      const converted = convertItemBase(name, table);
      if (converted && !itemBases[name]) {
        itemBases[name] = converted;
      }
    }
  }

  const runesPath = path.join(pob2SrcDir, 'Data', 'ModRunes.lua');
  const runes = extractRunes(fs.readFileSync(runesPath, 'utf8'));
  const affixes = [
    ...extractAffixes([modItemDumpPath, modJewelDumpPath]),
    ...extractLuaFlaskCharmAffixes(path.join(pob2SrcDir, 'Data', 'ModFlask.lua'), 'flask'),
    ...extractLuaFlaskCharmAffixes(path.join(pob2SrcDir, 'Data', 'ModCharm.lua'), 'charm'),
  ];
  const uniques = extractUniques(path.join(pob2SrcDir, 'Data', 'Uniques'), itemBases);

  const miscSrc = fs.readFileSync(path.join(pob2SrcDir, 'Data', 'Misc.lua'), 'utf8');
  const bossesPath = path.join(pob2SrcDir, 'Data', 'Bosses.lua');
  const bossMeans = fs.existsSync(bossesPath)
    ? extractBossMeans(fs.readFileSync(bossesPath, 'utf8'))
    : { pinnacleArmourMean: 150, pinnacleEvasionMean: 124.9090909090909 };
  const monsterAccuracyTable = extractNumberArrayFromMisc(miscSrc, 'monsterAccuracyTable');
  const monsterDamageTable = extractNumberArrayFromMisc(miscSrc, 'monsterDamageTable');
  const monsterArmourTable = extractNumberArrayFromMisc(miscSrc, 'monsterArmourTable');
  const monsterEvasionTable = extractNumberArrayFromMisc(miscSrc, 'monsterEvasionTable');
  const monsterAilmentThresholdTable = extractNumberArrayFromMisc(
    miscSrc,
    'monsterAilmentThresholdTable',
  );
  const monsterLifeTable = extractNumberArrayFromMisc(miscSrc, 'monsterLifeTable');
  const monsterAllyLifeTable = extractNumberArrayFromMisc(miscSrc, 'monsterAllyLifeTable');
  const monsterAllyDamageTable = extractNumberArrayFromMisc(miscSrc, 'monsterAllyDamageTable');
  const minionLevelTable = extractNumberArrayFromMisc(miscSrc, 'minionLevelTable');

  const esRechargePerMin = extractCharacterConstant(
    miscSrc,
    'energy_shield_recharge_rate_per_minute_%',
    1980,
  );
  const manaRegenPerMin = extractCharacterConstant(
    miscSrc,
    'character_inherent_mana_regeneration_rate_per_minute_%',
    240,
  );
  const maxPdr = extractCharacterConstant(miscSrc, 'maximum_physical_damage_reduction_%', 90);
  const enemyMaxPdr = extractMonsterConstant(
    miscSrc,
    'maximum_physical_damage_reduction_%',
    75,
  );

  const pack: ItemsPack = {
    version: PACK_VERSION,
    pob2Commit: POB2_COMMIT,
    extractedAt: new Date().toISOString(),
    itemBases,
    runes,
    ...(affixes.length > 0 ? { affixes } : {}),
    ...(uniques.length > 0 ? { uniques } : {}),
    monsterAccuracyTable,
    monsterDamageTable,
    monsterArmourTable,
    monsterEvasionTable,
    monsterAilmentThresholdTable,
    monsterLifeTable,
    monsterAllyLifeTable,
    monsterAllyDamageTable,
    minionLevelTable,
    miscConstants: {
      AccuracyPerDexBase: 6,
      ArmourRatio: 10,
      MaxResistCap: 90,
      ResistFloor: -200,
      BlockChanceCap: 90,
      EvadeChanceCap: 95,
      DeflectionChanceCap: 95,
      DeflectEffect: 40,
      EnergyShieldRechargeBase: Number((esRechargePerMin / 60 / 100).toFixed(4)),
      EnergyShieldRechargeDelay: 4,
      DamageReductionCap: maxPdr,
      EnemyPhysicalDamageReductionCap: enemyMaxPdr,
      PinnacleArmourMean: bossMeans.pinnacleArmourMean,
      PinnacleEvasionMean: bossMeans.pinnacleEvasionMean,
      ManaRegenBase: Number((manaRegenPerMin / 60 / 100).toFixed(4)),
      LeechRateBase: 0.02,
    },
  };

  const outPath = path.join(repoRoot, 'apps/desktop/public/packs', PACK_VERSION, 'items.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(pack));

  const bytes = fs.statSync(outPath).size;
  console.log(
    `Extracted ${Object.keys(itemBases).length} item bases, ${Object.keys(runes).length} runes/soul cores, ${affixes.length} affix groups, and ${uniques.length} uniques -> ${outPath} (${(bytes / 1024).toFixed(1)} KB)`,
  );
}

main();
