// Ported from src/Data/Bases/*.lua, src/Data/ModRunes.lua, src/Data/Misc.lua, and src/Modules/Data.lua @ bb52d6b

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ItemBaseDef,
  ItemsPack,
  RuneDef,
  RuneSlotModDef,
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

function main() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(__dirname, '..');
  const pob2SrcDir =
    '/home/sasanmartin/.gemini/antigravity/brain/3b795627-b858-4850-8c9c-aa44b2ed665d/scratch/PathOfBuilding-PoE2/src';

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

  const miscSrc = fs.readFileSync(path.join(pob2SrcDir, 'Data', 'Misc.lua'), 'utf8');
  const monsterAccuracyTable = extractNumberArrayFromMisc(miscSrc, 'monsterAccuracyTable');
  const monsterDamageTable = extractNumberArrayFromMisc(miscSrc, 'monsterDamageTable');
  const monsterArmourTable = extractNumberArrayFromMisc(miscSrc, 'monsterArmourTable');
  const monsterEvasionTable = extractNumberArrayFromMisc(miscSrc, 'monsterEvasionTable');

  const esRechargePerMin = extractCharacterConstant(
    miscSrc,
    'energy_shield_recharge_rate_per_minute_%',
    1980,
  );
  const maxPdr = extractCharacterConstant(miscSrc, 'maximum_physical_damage_reduction_%', 90);

  const pack: ItemsPack = {
    version: PACK_VERSION,
    pob2Commit: POB2_COMMIT,
    extractedAt: new Date().toISOString(),
    itemBases,
    runes,
    monsterAccuracyTable,
    monsterDamageTable,
    monsterArmourTable,
    monsterEvasionTable,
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
    },
  };

  const outPath = path.join(repoRoot, 'apps/desktop/public/packs', PACK_VERSION, 'items.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(pack));

  const bytes = fs.statSync(outPath).size;
  console.log(
    `Extracted ${Object.keys(itemBases).length} item bases and ${Object.keys(runes).length} runes/soul cores -> ${outPath} (${(bytes / 1024).toFixed(1)} KB)`,
  );
}

main();
