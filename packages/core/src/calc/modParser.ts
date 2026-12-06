// Ported from src/Modules/ModParser.lua @ bb52d6b

import {
  KeywordFlag,
  ModFlag,
  or64,
  SkillType,
  type Mod,
  type ModTag,
  type ModType,
  type UnsupportedModLine,
} from './types';

function makeMod(
  name: string,
  type: ModType,
  value: any,
  source: string,
  flags = 0,
  keywordFlags = 0,
  tags: ModTag[] = [],
  parsedLine?: string,
): Mod {
  return {
    name,
    type,
    value,
    source,
    flags,
    keywordFlags,
    tags: tags.map((t) => ({ ...t })),
    ...(parsedLine !== undefined ? { parsedLine } : {}),
  };
}

function expandLuaCharClassToken(ch: string, inBracket: boolean): string {
  switch (ch) {
    case 'd':
      return '\\d';
    case 'D':
      return '\\D';
    case 's':
      return '\\s';
    case 'S':
      return '\\S';
    case 'a':
      return inBracket ? 'a-zA-Z' : '[a-zA-Z]';
    case 'A':
      if (inBracket) {
        throw new Error(`Unsupported negated Lua class %A inside bracket expression`);
      }
      return '[^a-zA-Z]';
    case 'w':
      return inBracket ? 'a-zA-Z0-9' : '[a-zA-Z0-9]';
    case 'W':
      if (inBracket) {
        throw new Error(`Unsupported negated Lua class %W inside bracket expression`);
      }
      return '[^a-zA-Z0-9]';
    case 'l':
      return inBracket ? 'a-z' : '[a-z]';
    case 'L':
      if (inBracket) {
        throw new Error(`Unsupported negated Lua class %L inside bracket expression`);
      }
      return '[^a-z]';
    case 'u':
      return inBracket ? 'A-Z' : '[A-Z]';
    case 'U':
      if (inBracket) {
        throw new Error(`Unsupported negated Lua class %U inside bracket expression`);
      }
      return '[^A-Z]';
    case 'p':
      if (inBracket) {
        throw new Error(`Unsupported punctuation Lua class %p inside bracket expression`);
      }
      return '[^\\w\\s]';
    case 'c':
      return inBracket ? '\\x00-\\x1f\\x7f' : '[\\x00-\\x1f\\x7f]';
    case '%':
      return '%';
    case '-':
      return '\\-';
    case '+':
      return inBracket ? '+' : '\\+';
    case '.':
      return inBracket ? '.' : '\\.';
    case '(':
      return inBracket ? '(' : '\\(';
    case ')':
      return inBracket ? ')' : '\\)';
    case '[':
      return '\\[';
    case ']':
      return '\\]';
    case '*':
      return inBracket ? '*' : '\\*';
    case '?':
      return inBracket ? '?' : '\\?';
    case '^':
      return '\\^';
    case '$':
      return inBracket ? '$' : '\\$';
    case '/':
      return '\\/';
    default:
      if (/[1-9]/.test(ch)) {
        if (inBracket) {
          throw new Error(`Backreference %${ch} is not valid inside a character class`);
        }
        return `\\${ch}`;
      }
      if ('{}|\\'.includes(ch)) {
        return `\\${ch}`;
      }
      return ch;
  }
}

/**
 * Converts a Lua pattern string to a JavaScript RegExp.
 * Ported for PoB 2 ModParser pattern translation (@ bb52d6b).
 */
export function luaPatternToRegex(luaPattern: string, flags = 'i'): RegExp {
  if (typeof luaPattern !== 'string') {
    throw new Error('Lua pattern must be a string');
  }

  let out = '';
  let i = 0;
  const len = luaPattern.length;
  let inBracket = false;
  let bracketStart = -1;

  while (i < len) {
    const ch = luaPattern[i]!;

    if (ch === '%') {
      if (i + 1 >= len) {
        throw new Error(`Invalid Lua pattern "${luaPattern}": trailing '%'`);
      }
      const next = luaPattern[i + 1]!;

      if (next === 'b') {
        throw new Error(`Unsupported Lua balanced pattern '%b' in "${luaPattern}"`);
      }

      if (next === 'f') {
        if (inBracket) {
          throw new Error(`Invalid frontier pattern '%f' inside character class in "${luaPattern}"`);
        }
        if (luaPattern[i + 2] !== '[') {
          throw new Error(`Invalid frontier pattern '%f' without '[set]' in "${luaPattern}"`);
        }
        let j = i + 3;
        let negated = false;
        if (luaPattern[j] === '^') {
          negated = true;
          j++;
        } else if (
          luaPattern[j] === '%' &&
          j + 2 < len &&
          luaPattern[j + 2] === ']' &&
          'ADWSLU'.includes(luaPattern[j + 1]!)
        ) {
          // Lua frontier pattern with single negated class e.g. %f[%A] -> equivalent to %f[^%a]
          negated = true;
          const lowerClass = luaPattern[j + 1]!.toLowerCase();
          const setInner = expandLuaCharClassToken(lowerClass, true);
          const positiveClass = `[${setInner}]`;
          out += `(?<=${positiveClass})(?!${positiveClass})`;
          i = j + 3;
          continue;
        }
        let setInner = '';
        while (j < len && luaPattern[j] !== ']') {
          if (luaPattern[j] === '%') {
            if (j + 1 >= len) {
              throw new Error(`Unclosed frontier pattern in "${luaPattern}"`);
            }
            setInner += expandLuaCharClassToken(luaPattern[j + 1]!, true);
            j += 2;
          } else {
            const c = luaPattern[j]!;
            if (c === '\\') {
              setInner += '\\\\';
            } else {
              setInner += c;
            }
            j++;
          }
        }
        if (j >= len || luaPattern[j] !== ']') {
          throw new Error(`Unclosed frontier pattern '%f[...]' in "${luaPattern}"`);
        }
        const positiveClass = `[${setInner}]`;
        if (negated) {
          out += `(?<=${positiveClass})(?!${positiveClass})`;
        } else {
          out += `(?<!${positiveClass})(?=${positiveClass})`;
        }
        i = j + 1;
        continue;
      }

      const expanded = expandLuaCharClassToken(next, inBracket);
      out += expanded;
      i += 2;

      // Check for Lua non-greedy '-' quantifier immediately following a %x class outside brackets
      if (!inBracket && i < len && luaPattern[i] === '-') {
        out += '*?';
        i++;
      }
      continue;
    }

    if (inBracket) {
      if (ch === ']' && i > bracketStart + 1) {
        inBracket = false;
        out += ']';
        i++;
        if (i < len && luaPattern[i] === '-') {
          out += '*?';
          i++;
        }
        continue;
      }
      if (ch === '\\') {
        out += '\\\\';
      } else {
        out += ch;
      }
      i++;
      continue;
    }

    if (ch === '[') {
      inBracket = true;
      bracketStart = i;
      out += '[';
      if (i + 1 < len && luaPattern[i + 1] === '^') {
        out += '^';
        i += 2;
        bracketStart = i - 1;
        continue;
      }
      i++;
      continue;
    }

    if (ch === '^') {
      out += i === 0 ? '^' : '\\^';
      i++;
      continue;
    }

    if (ch === '$') {
      out += i === len - 1 ? '$' : '\\$';
      i++;
      continue;
    }

    if (ch === '.') {
      if (i + 1 < len && luaPattern[i + 1] === '-') {
        out += '.*?';
        i += 2;
        continue;
      }
      out += '.';
      i++;
      continue;
    }

    if (ch === ')') {
      out += ')';
      i++;
      if (i < len && luaPattern[i] === '-') {
        out += '*?';
        i++;
      }
      continue;
    }

    if ('{}|\\'.includes(ch)) {
      out += `\\${ch}`;
      i++;
      continue;
    }

    out += ch;
    i++;
    if (
      i < len &&
      luaPattern[i] === '-' &&
      ch !== '(' &&
      ch !== '^' &&
      !'+*?'.includes(ch) &&
      i + 1 < len &&
      luaPattern[i - 2] === '%'
    ) {
      // Handled above for %x-, keep normal literal '-' for words like "off-hand" or "non-curse"
    }
  }

  if (inBracket) {
    throw new Error(`Unclosed character class '[' in Lua pattern "${luaPattern}"`);
  }

  return new RegExp(out, flags);
}

/**
 * Sanitizes raw PoE 2 / PoB 2 stat text before pattern matching:
 * - Strips PoB color codes (^xRRGGBB, ^0..^9)
 * - Unwraps PoE 2 bracketed tooltip links ([Key|Label] -> Label, [Label] -> Label)
 * - Normalizes whitespace and trims
 */
export function sanitizeModLine(rawLine: string): string {
  return rawLine
    .replace(/\^x[0-9a-fA-F]{6}/g, '')
    .replace(/\^[0-9]/g, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const ELEMENT_MAP: Record<string, 'Physical' | 'Lightning' | 'Cold' | 'Fire' | 'Chaos'> = {
  physical: 'Physical',
  lightning: 'Lightning',
  cold: 'Cold',
  fire: 'Fire',
  chaos: 'Chaos',
};

const ELEMENT_KEYWORD_FLAG: Record<string, number> = {
  Physical: KeywordFlag.Physical,
  Lightning: KeywordFlag.Lightning,
  Cold: KeywordFlag.Cold,
  Fire: KeywordFlag.Fire,
  Chaos: KeywordFlag.Chaos,
};

interface DamageScopeFlags {
  modNames: string[];
  flags: number;
  keywordFlags: number;
  tags?: ModTag[];
}

function resolveWeaponOrSkillScope(
  rawScope: string,
): { flags: number; keywordFlags: number; tags?: ModTag[] } | null {
  const s = rawScope
    .trim()
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ');

  if (s === 'one handed melee weapons' || s === 'one handed melee weapon') {
    return { flags: or64(ModFlag.Weapon1H, ModFlag.WeaponMelee), keywordFlags: 0 };
  }
  if (s === 'two handed melee weapons' || s === 'two handed melee weapon') {
    return { flags: or64(ModFlag.Weapon2H, ModFlag.WeaponMelee), keywordFlags: 0 };
  }
  if (s === 'one handed weapons' || s === 'one handed weapon') {
    return { flags: ModFlag.Weapon1H, keywordFlags: 0 };
  }
  if (s === 'two handed weapons' || s === 'two handed weapon') {
    return { flags: ModFlag.Weapon2H, keywordFlags: 0 };
  }
  if (s === 'bows' || s === 'bow' || s === 'bow skills') {
    return { flags: ModFlag.Bow, keywordFlags: 0 };
  }
  if (s === 'crossbows' || s === 'crossbow' || s === 'crossbow skills') {
    return { flags: ModFlag.Crossbow, keywordFlags: 0 };
  }
  if (s === 'maces' || s === 'mace' || s === 'mace skills') {
    return { flags: ModFlag.Mace, keywordFlags: 0 };
  }
  if (s === 'quarterstaves' || s === 'quarterstaff' || s === 'staves' || s === 'staff') {
    return { flags: ModFlag.Staff, keywordFlags: 0 };
  }
  if (s === 'swords' || s === 'sword') {
    return { flags: ModFlag.Sword, keywordFlags: 0 };
  }
  if (s === 'axes' || s === 'axe') {
    return { flags: ModFlag.Axe, keywordFlags: 0 };
  }
  if (s === 'spears' || s === 'spear') {
    return { flags: ModFlag.Spear, keywordFlags: 0 };
  }
  if (s === 'flails' || s === 'flail') {
    return { flags: ModFlag.Flail, keywordFlags: 0 };
  }
  if (s === 'daggers' || s === 'dagger') {
    return { flags: ModFlag.Dagger, keywordFlags: 0 };
  }
  if (s === 'claws' || s === 'claw') {
    return { flags: ModFlag.Claw, keywordFlags: 0 };
  }
  if (s === 'wands' || s === 'wand') {
    return { flags: ModFlag.Wand, keywordFlags: 0 };
  }
  if (s === 'talismans' || s === 'talisman') {
    return { flags: ModFlag.Talisman, keywordFlags: 0 };
  }
  if (s === 'unarmed') {
    return { flags: ModFlag.Unarmed, keywordFlags: 0 };
  }
  if (s === 'spells' || s === 'spell' || s === 'spell skills') {
    return { flags: ModFlag.Spell, keywordFlags: 0 };
  }
  if (s === 'spells that cost life') {
    return { flags: ModFlag.Spell, keywordFlags: 0, tags: [{ type: 'Condition', var: 'SkillCostsLife' }] };
  }
  if (s === 'attacks' || s === 'attack' || s === 'attack skills' || s === 'attack damage') {
    return { flags: ModFlag.Attack, keywordFlags: 0 };
  }
  if (s === 'melee' || s === 'melee damage' || s === 'melee hits' || s === 'melee attacks') {
    return { flags: ModFlag.Melee, keywordFlags: 0 };
  }
  if (s === 'projectiles' || s === 'projectile' || s === 'projectile skills') {
    return { flags: ModFlag.Projectile, keywordFlags: 0 };
  }
  if (s === 'traps' || s === 'trap' || s === 'trap skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Trap };
  }
  if (s === 'totems' || s === 'totem' || s === 'totem skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Totem };
  }
  if (s === 'ballistas' || s === 'ballista' || s === 'ballista skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Totem, tags: [{ type: 'SkillName', skillName: 'Ballista', partialMatch: true } as unknown as ModTag] };
  }
  if (s === 'warcries' || s === 'warcry' || s === 'warcry skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Warcry };
  }
  if (s === 'channelling skills' || s === 'channelling') {
    return { flags: 0, keywordFlags: 0, tags: [{ type: 'SkillType', skillType: SkillType.Channel }] };
  }
  if (s === 'elemental skills') {
    return {
      flags: 0,
      keywordFlags: or64(KeywordFlag.Fire, KeywordFlag.Cold, KeywordFlag.Lightning),
    };
  }
  if (s === 'lightning skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Lightning };
  }
  if (s === 'cold skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Cold };
  }
  if (s === 'fire skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Fire };
  }
  if (s === 'chaos skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Chaos };
  }
  if (s === 'physical skills') {
    return { flags: 0, keywordFlags: KeywordFlag.Physical };
  }
  if (s === 'empowered attacks') {
    return { flags: ModFlag.Attack, keywordFlags: 0, tags: [{ type: 'Condition', var: 'EmpoweredAttack' }] };
  }
  if (s === 'critical hits' || s === 'critical strikes') {
    return { flags: ModFlag.Hit, keywordFlags: 0, tags: [{ type: 'Condition', var: 'CriticalStrike' }] };
  }
  return null;
}

function resolveDamageScope(rawScope: string): DamageScopeFlags | null {
  const s = rawScope
    .trim()
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ');

  if (s === '' || s === 'all' || s === 'global') {
    return { modNames: ['Damage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'spell') {
    return { modNames: ['Damage'], flags: ModFlag.Spell, keywordFlags: 0 };
  }
  if (s === 'spell hit' || s === 'spell hits') {
    return { modNames: ['Damage'], flags: ModFlag.Spell | ModFlag.Hit, keywordFlags: 0 };
  }
  if (s === 'attack') {
    return { modNames: ['Damage'], flags: ModFlag.Attack, keywordFlags: 0 };
  }
  if (s === 'attack hit' || s === 'attack hits') {
    return { modNames: ['Damage'], flags: or64(ModFlag.Attack, ModFlag.Hit), keywordFlags: 0 };
  }
  if (s === 'attack area' || s === 'area attack') {
    return { modNames: ['Damage'], flags: or64(ModFlag.Attack, ModFlag.Area), keywordFlags: 0 };
  }
  if (s === 'spell area' || s === 'area spell') {
    return { modNames: ['Damage'], flags: or64(ModFlag.Spell, ModFlag.Area), keywordFlags: 0 };
  }
  if (s === 'melee' || s === 'melee attack' || s === 'melee hit') {
    return { modNames: ['Damage'], flags: ModFlag.Melee, keywordFlags: 0 };
  }
  if (s === 'projectile') {
    return { modNames: ['Damage'], flags: ModFlag.Projectile, keywordFlags: 0 };
  }
  if (s === 'area') {
    return { modNames: ['Damage'], flags: ModFlag.Area, keywordFlags: 0 };
  }
  if (s === 'two handed' || s === 'two handed weapon' || s === 'two handed weapons') {
    return { modNames: ['Damage'], flags: ModFlag.Weapon2H, keywordFlags: 0 };
  }
  if (s === 'one handed' || s === 'one handed weapon' || s === 'one handed weapons') {
    return { modNames: ['Damage'], flags: ModFlag.Weapon1H, keywordFlags: 0 };
  }
  if (s === 'one handed melee weapon' || s === 'one handed melee weapons') {
    return { modNames: ['Damage'], flags: or64(ModFlag.Weapon1H, ModFlag.WeaponMelee), keywordFlags: 0 };
  }
  if (s === 'two handed melee weapon' || s === 'two handed melee weapons') {
    return { modNames: ['Damage'], flags: or64(ModFlag.Weapon2H, ModFlag.WeaponMelee), keywordFlags: 0 };
  }
  if (s === 'sword' || s === 'swords') {
    return { modNames: ['Damage'], flags: ModFlag.Sword, keywordFlags: 0 };
  }
  if (s === 'axe' || s === 'axes') {
    return { modNames: ['Damage'], flags: ModFlag.Axe, keywordFlags: 0 };
  }
  if (s === 'spear' || s === 'spears') {
    return { modNames: ['Damage'], flags: ModFlag.Spear, keywordFlags: 0 };
  }
  if (s === 'crossbow' || s === 'crossbows') {
    return { modNames: ['Damage'], flags: ModFlag.Crossbow, keywordFlags: 0 };
  }
  if (s === 'flail' || s === 'flails') {
    return { modNames: ['Damage'], flags: ModFlag.Flail, keywordFlags: 0 };
  }
  if (s === 'dagger' || s === 'daggers') {
    return { modNames: ['Damage'], flags: ModFlag.Dagger, keywordFlags: 0 };
  }
  if (s === 'claw' || s === 'claws') {
    return { modNames: ['Damage'], flags: ModFlag.Claw, keywordFlags: 0 };
  }
  if (s === 'wand' || s === 'wands') {
    return { modNames: ['Damage'], flags: ModFlag.Wand, keywordFlags: 0 };
  }
  if (s === 'talisman' || s === 'talismans') {
    return { modNames: ['Damage'], flags: ModFlag.Talisman, keywordFlags: 0 };
  }
  if (s === 'unarmed') {
    return { modNames: ['Damage'], flags: ModFlag.Unarmed, keywordFlags: 0 };
  }
  if (s === 'totem' || s === 'totems') {
    return { modNames: ['TotemDamage'], flags: 0, keywordFlags: KeywordFlag.Totem };
  }
  if (s === 'trap' || s === 'traps') {
    return { modNames: ['TrapDamage'], flags: 0, keywordFlags: KeywordFlag.Trap };
  }
  if (s === 'ballista' || s === 'ballistas') {
    return { modNames: ['BallistaDamage'], flags: 0, keywordFlags: KeywordFlag.Totem };
  }
  if (s === 'parry') {
    return { modNames: ['ParryDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'slam') {
    return { modNames: ['SlamDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'warcry') {
    return { modNames: ['WarcryDamage'], flags: 0, keywordFlags: KeywordFlag.Warcry };
  }
  if (s === 'banner') {
    return { modNames: ['BannerDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'mark') {
    return { modNames: ['MarkDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'thorns') {
    return { modNames: ['ThornsDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'empowered attack' || s === 'empowered attacks') {
    return { modNames: ['EmpoweredAttackDamage'], flags: ModFlag.Attack, keywordFlags: 0 };
  }
  if (s === 'triggered spell' || s === 'triggered spells') {
    return { modNames: ['TriggeredSpellDamage'], flags: ModFlag.Spell, keywordFlags: 0 };
  }
  if (s === 'invocated' || s === 'invocated spell' || s === 'invocated spells') {
    return { modNames: ['InvocatedSpellDamage'], flags: ModFlag.Spell, keywordFlags: 0 };
  }
  if (s === 'hazard' || s === 'hazards') {
    return { modNames: ['HazardDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'grenade' || s === 'grenades') {
    return { modNames: ['GrenadeDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'minion' || s === 'companion') {
    return { modNames: ['MinionDamage'], flags: 0, keywordFlags: KeywordFlag.Minion };
  }
  if (s === 'bleeding' || s === 'bleed') {
    return { modNames: ['Damage'], flags: ModFlag.Ailment, keywordFlags: KeywordFlag.Bleed };
  }
  if (s === 'poison') {
    return { modNames: ['Damage'], flags: ModFlag.Ailment, keywordFlags: KeywordFlag.Poison };
  }
  if (s === 'ignite') {
    return { modNames: ['Damage'], flags: ModFlag.Ailment, keywordFlags: KeywordFlag.Ignite };
  }
  if (s === 'ailment') {
    return { modNames: ['Damage'], flags: ModFlag.Ailment, keywordFlags: 0 };
  }
  if (s === 'bow') {
    return { modNames: ['Damage'], flags: ModFlag.Bow, keywordFlags: 0 };
  }
  if (s === 'mace' || s === 'maces') {
    return { modNames: ['Damage'], flags: ModFlag.Mace, keywordFlags: 0 };
  }
  if (s === 'quarterstaff' || s === 'quarterstaves' || s === 'staff') {
    return { modNames: ['Damage'], flags: ModFlag.Staff, keywordFlags: 0 };
  }
  if (s === 'hit' || s === 'hits') {
    return { modNames: ['Damage'], flags: ModFlag.Hit, keywordFlags: 0 };
  }
  if (s === 'damage over time' || s === 'dot') {
    return { modNames: ['Damage'], flags: ModFlag.Dot, keywordFlags: 0 };
  }
  if (s === 'elemental') {
    return { modNames: ['ElementalDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'spell elemental' || s === 'elemental spell') {
    return { modNames: ['ElementalDamage'], flags: ModFlag.Spell, keywordFlags: 0 };
  }
  if (s === 'attack elemental' || s === 'elemental attack') {
    return { modNames: ['ElementalDamage'], flags: ModFlag.Attack, keywordFlags: 0 };
  }

  for (const [key, elem] of Object.entries(ELEMENT_MAP)) {
    if (s === key) {
      return { modNames: [`${elem}Damage`], flags: 0, keywordFlags: 0 };
    }
    if (s === `spell ${key}` || s === `${key} spell`) {
      return { modNames: [`${elem}Damage`], flags: ModFlag.Spell, keywordFlags: 0 };
    }
    if (s === `attack ${key}` || s === `${key} attack`) {
      return { modNames: [`${elem}Damage`], flags: ModFlag.Attack, keywordFlags: 0 };
    }
    if (s === `${key} hit` || s === `${key} hits`) {
      return { modNames: [`${elem}Damage`], flags: ModFlag.Hit, keywordFlags: 0 };
    }
  }

  return null;
}

function parseTrailingConditionTags(text: string): { coreText: string; tags: ModTag[] } {
  let coreText = text.trim();
  const tags: ModTag[] = [];

  const rules: Array<{
    regex: RegExp;
    buildTag: (m: RegExpExecArray) => ModTag | ModTag[];
  }> = [
    {
      regex: /\s+if you(?:'ve| have) dealt a critical (?:hit|strike) recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'CritRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) shocked an enemy recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'ShockedEnemyRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) ignited an enemy recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'IgnitedEnemyRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) frozen an enemy recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'FrozenEnemyRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) killed recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'KilledRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) not crit recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'CritRecently', neg: true }),
    },
    {
      regex: /\s+while stationary$/i,
      buildTag: () => ({ type: 'Condition', var: 'Stationary' }),
    },
    {
      regex: /\s+while moving$/i,
      buildTag: () => ({ type: 'Condition', var: 'Moving' }),
    },
    {
      regex: /\s+while on full life$/i,
      buildTag: () => ({ type: 'Condition', var: 'FullLife' }),
    },
    {
      regex: /\s+while on low life$/i,
      buildTag: () => ({ type: 'Condition', var: 'LowLife' }),
    },
    {
      regex: /\s+while on full energy shield$/i,
      buildTag: () => ({ type: 'Condition', var: 'FullEnergyShield' }),
    },
    {
      regex: /\s+while on low mana$/i,
      buildTag: () => ({ type: 'Condition', var: 'LowMana' }),
    },
    {
      regex: /\s+while not on low mana$/i,
      buildTag: () => ({ type: 'Condition', var: 'LowMana', neg: true }),
    },
    {
      regex: /\s+while you have arcane surge$/i,
      buildTag: () => ({ type: 'Condition', var: 'HaveArcaneSurge' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) shocked enemies$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'Shocked' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) ignited enemies$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'Ignited' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) chilled enemies$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'Chilled' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) frozen enemies$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'Frozen' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) enemies with elemental ailments$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'ElementalAilment' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) enemies(?: that are)? on full life$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'FullLife' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) enemies(?: that are)? on low life$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'LowLife' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) enemies affected by elemental ailments$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'ElementalAilment' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) blinded enemies$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'Blinded' }),
    },
    {
      regex: /\s+while your companion is in your presence$/i,
      buildTag: () => ({ type: 'Condition', var: 'CompanionInPresence' }),
    },
    {
      regex: /\s+while you have an ally in your presence$/i,
      buildTag: () => ({ type: 'Condition', var: 'AllyInPresence' }),
    },
    {
      regex: /\s+while wielding a (two handed|one handed) weapon$/i,
      buildTag: (m) => ({
        type: 'Condition',
        var: m[1]!.toLowerCase() === 'two handed' ? 'UsingTwoHandedWeapon' : 'UsingOneHandedWeapon',
      }),
    },
    {
      regex: /\s+while wielding a shield$/i,
      buildTag: () => ({ type: 'Condition', var: 'UsingShield' }),
    },
    {
      regex: /\s+while holding a shield$/i,
      buildTag: () => ({ type: 'Condition', var: 'UsingShield' }),
    },
    {
      regex: /\s+while wielding a melee weapon$/i,
      buildTag: () => ({ type: 'Condition', var: 'UsingMeleeWeapon' }),
    },
    {
      regex: /\s+while wielding a (quarterstaff|bow|crossbow|mace|sword|axe|spear|flail|dagger|claw|staff|wand|focus|talisman)$/i,
      buildTag: (m) => {
        const w = m[1]!.toLowerCase();
        return {
          type: 'Condition',
          var: `Using${w.charAt(0).toUpperCase() + w.slice(1)}`,
        };
      },
    },
    {
      regex: /\s+while dual wielding$/i,
      buildTag: () => ({ type: 'Condition', var: 'DualWielding' }),
    },
    {
      regex: /\s+while in your presence$/i,
      buildTag: () => ({ type: 'Condition', var: 'InPresence' }),
    },
    {
      regex: /\s+while surrounded$/i,
      buildTag: () => ({ type: 'Condition', var: 'Surrounded' }),
    },
    {
      regex: /\s+while shapeshifted$/i,
      buildTag: () => ({ type: 'Condition', var: 'Shapeshifted' }),
    },
    {
      regex: /\s+while sprinting$/i,
      buildTag: () => ({ type: 'Condition', var: 'Sprinting' }),
    },
    {
      regex: /\s+while parrying$/i,
      buildTag: () => ({ type: 'Condition', var: 'Parrying' }),
    },
    {
      regex: /\s+while channelling$/i,
      buildTag: () => ({ type: 'Condition', var: 'Channelling' }),
    },
    {
      regex: /\s+while leeching$/i,
      buildTag: () => ({ type: 'Condition', var: 'Leeching' }),
    },
    {
      regex: /\s+while bleeding$/i,
      buildTag: () => ({ type: 'Condition', var: 'Bleeding' }),
    },
    {
      regex: /\s+while actively blocking$/i,
      buildTag: () => ({ type: 'Condition', var: 'ActivelyBlocking' }),
    },
    {
      regex: /\s+while affected by a herald$/i,
      buildTag: () => ({ type: 'Condition', var: 'AffectedByHerald' }),
    },
    {
      regex: /\s+while affected by any damaging ailment$/i,
      buildTag: () => ({ type: 'Condition', var: 'AffectedByDamagingAilment' }),
    },
    {
      regex: /\s+while a rare or unique enemy is in your presence$/i,
      buildTag: () => ({ type: 'Condition', var: 'RareOrUniqueInPresence' }),
    },
    {
      regex: /\s+while an enemy with an open weakness is in your presence$/i,
      buildTag: () => ({ type: 'Condition', var: 'EnemyOpenWeaknessInPresence' }),
    },
    {
      regex: /\s+while you have energy shield$/i,
      buildTag: () => ({ type: 'Condition', var: 'HaveEnergyShield' }),
    },
    {
      regex: /\s+while you have no life flask uses left$/i,
      buildTag: () => ({ type: 'Condition', var: 'NoLifeFlaskUses' }),
    },
    {
      regex: /\s+while on low energy shield$/i,
      buildTag: () => ({ type: 'Condition', var: 'LowEnergyShield' }),
    },
    {
      regex: /\s+when not on full life$/i,
      buildTag: () => ({ type: 'Condition', var: 'FullLife', neg: true }),
    },
    {
      regex: /\s+used when on low life$/i,
      buildTag: () => ({ type: 'Condition', var: 'LowLife' }),
    },
    {
      regex: /\s+if you(?:'ve| have) blocked recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'BlockedRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) been hit recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'BeenHitRecently' }),
    },
    {
      regex: /\s+if you haven't been hit recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'BeenHitRecently', neg: true }),
    },
    {
      regex: /\s+if you(?:'ve| have) hit an enemy recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'HitRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) stunned an enemy(?: with a [a-z0-9\s-]+ weapon)? recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'StunnedEnemyRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) been heavy stunned recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'HeavyStunnedRecently' }),
    },
    {
      regex: /\s+if you haven't been stunned recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'StunnedRecently', neg: true }),
    },
    {
      regex: /\s+if you haven't dealt a critical (?:hit|strike) recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'CritRecently', neg: true }),
    },
    {
      regex: /\s+if you(?:'ve| have) dealt a critical (?:hit|strike) in the past (?:\d+|eight|four) seconds$/i,
      buildTag: () => ({ type: 'Condition', var: 'CritRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) dealt a (projectile attack|melee) hit in the past (?:\d+|eight|four) seconds$/i,
      buildTag: (m) => ({
        type: 'Condition',
        var: /projectile/i.test(m[1]!) ? 'DealtProjectileAttackHitRecently' : 'DealtMeleeHitRecently',
      }),
    },
    {
      regex: /\s+if you(?:'ve| have) consumed an? (power|frenzy|endurance) charge recently$/i,
      buildTag: (m) => {
        const ch = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
        return { type: 'Condition', var: `Consumed${ch}ChargeRecently` };
      },
    },
    {
      regex: /\s+if you(?:'ve| have) consumed an elemental infusion recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'ConsumedElementalInfusionRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) triggered a skill recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'TriggeredSkillRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) consumed a corpse recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'ConsumedCorpseRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) summoned a totem recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'SummonedTotemRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) shapeshifted to(?:\s+an?)?\s+(animal|human) form recently$/i,
      buildTag: (m) => ({
        type: 'Condition',
        var: `ShapeshiftedTo${m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase()}Recently`,
      }),
    },
    {
      regex: /\s+if you(?:'ve| have) (used a warcry|parried|used a movement skill|spent mana|dodged) recently$/i,
      buildTag: (m) => {
        const raw = m[1]!.toLowerCase();
        const varMap: Record<string, string> = {
          'used a warcry': 'UsedWarcryRecently',
          parried: 'ParriedRecently',
          'used a movement skill': 'UsedMovementSkillRecently',
          'spent mana': 'SpentManaRecently',
          dodged: 'DodgedRecently',
        };
        return { type: 'Condition', var: varMap[raw] ?? 'Recently' };
      },
    },
    {
      regex: /\s+(?:with hits |for hits )?(?:against|on) (burning|bleeding|poisoned|immobilised|pinned|dazed|heavy stunned|stunned|electrocuted|hindered|cursed|slowed|taunted|maimed) enemies$/i,
      buildTag: (m) => {
        const w = m[1]!.toLowerCase().replace(/\s+/g, '');
        const varMap: Record<string, string> = {
          burning: 'Burning',
          bleeding: 'Bleeding',
          poisoned: 'Poisoned',
          immobilised: 'Immobilised',
          pinned: 'Pinned',
          dazed: 'Dazed',
          heavystunned: 'HeavyStunned',
          stunned: 'Stunned',
          electrocuted: 'Electrocuted',
          hindered: 'Hindered',
          cursed: 'Cursed',
          slowed: 'Slowed',
          taunted: 'Taunted',
          maimed: 'Maimed',
        };
        return { type: 'ActorCondition', actor: 'enemy', var: varMap[w] ?? 'Ailment' };
      },
    },
    {
      regex: /\s+(?:with hits )?against enemies (?:with (?:fully broken armour|an open weakness)|affected by (?:incision|ailments|damaging ailments|blood boils)|that have entered your presence recently)$/i,
      buildTag: (m) => {
        const phrase = m[0].toLowerCase();
        const varName = phrase.includes('broken armour')
          ? 'FullyBrokenArmour'
          : phrase.includes('open weakness')
            ? 'OpenWeakness'
            : phrase.includes('incision')
              ? 'Incision'
              : phrase.includes('blood boils')
                ? 'BloodBoils'
                : phrase.includes('entered your presence')
                  ? 'EnteredPresenceRecently'
                  : 'Ailment';
        return { type: 'ActorCondition', actor: 'enemy', var: varName };
      },
    },
    {
      regex: /\s+(?:against|with hits against) (?:rare or unique enemies|humanoids|demons|undead|beasts|constructs)$/i,
      buildTag: (m) => {
        const p = m[0].toLowerCase();
        const varName = p.includes('rare or unique')
          ? 'RareOrUnique'
          : p.includes('humanoids')
            ? 'TypeHumanoid'
            : p.includes('demons')
              ? 'TypeDemon'
              : p.includes('undead')
                ? 'TypeUndead'
                : p.includes('beasts')
                  ? 'TypeBeast'
                  : 'TypeConstruct';
        return { type: 'ActorCondition', actor: 'enemy', var: varName };
      },
    },
    {
      regex: /\s+(?:on )?targets that are not poisoned$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'Poisoned', neg: true }),
    },
    {
      regex: /\s+(?:against enemies (?:further than|within) [\d.]+\s*(?:m|metres)(?: distance of you)?|at close range)$/i,
      buildTag: (m) => ({
        type: 'Condition',
        var: /further than/i.test(m[0]) ? 'EnemyAtDistance' : 'CloseRange',
      }),
    },
    {
      regex: /\s+with critical (?:hits|strikes)$/i,
      buildTag: () => ({ type: 'Condition', var: 'CriticalStrike' }),
    },
    {
      regex: /\s+with hits$/i,
      buildTag: () => ({ type: 'Condition', var: 'HitCondition' }),
    },
    {
      regex: /\s+for each(?: type of)? elemental ailment on(?: the)? enemy$/i,
      buildTag: () => ({ type: 'Multiplier', actor: 'enemy', var: 'ElementalAilmentOnEnemy' }),
    },
    {
      regex: /\s+for each shock on(?: the)? enemy$/i,
      buildTag: () => ({ type: 'Multiplier', actor: 'enemy', var: 'ShockOnEnemy' }),
    },
    {
      regex: /\s+per power charge$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'PowerCharge' }),
    },
    {
      regex: /\s+per frenzy charge$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'FrenzyCharge' }),
    },
    {
      regex: /\s+per endurance charge$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'EnduranceCharge' }),
    },
    {
      regex: /\s+per (endurance|frenzy|power) charge consumed recently$/i,
      buildTag: (m) => {
        const ch = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase();
        return { type: 'Multiplier', var: `${ch}ChargeConsumedRecently` };
      },
    },
    {
      regex: /\s+per summoned totem$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'SummonedTotem' }),
    },
    {
      regex: /\s+for each different spell you(?:'ve| have) cast in the last (?:eight|\d+) seconds$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'DifferentSpellsCastRecently' }),
    },
    {
      regex: /\s+for each time you(?:'ve| have) been hit by an enemy recently(?:, up to \d+%)?$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'TimesHitRecently' }),
    },
    {
      regex: /\s+for each different type of persistent minion in your presence$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'DifferentPersistentMinions' }),
    },
    {
      regex: /\s+for each connected notable passive skill allocated$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'ConnectedAllocatedNotables' }),
    },
    {
      regex: /\s+per (\d+) item armour and evasion on equipped shield$/i,
      buildTag: (m) => ({ type: 'PerStat', stat: 'ShieldArmourAndEvasion', div: Number(m[1]) }),
    },
    {
      regex: /\s+per connected (red|green|blue) support gem$/i,
      buildTag: (m) => ({
        type: 'Multiplier',
        var: `Connected${m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1).toLowerCase()}Supports`,
      }),
    },
    {
      regex: /\s+per (\d+) (red|green|blue) support gems socketed$/i,
      buildTag: (m) => ({
        type: 'Multiplier',
        var: `Socketed${m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase()}SupportGroups`,
        div: Number(m[1]),
      }),
    },
    {
      regex: /\s+per (idol|non-idol augment) in your equipment$/i,
      buildTag: (m) => ({
        type: 'Multiplier',
        var: m[1]!.toLowerCase() === 'idol' ? 'EquippedIdols' : 'EquippedNonIdolAugments',
      }),
    },
    {
      regex: /\s+per (\d+)% missing unreserved life$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'MissingLifePct5' }),
    },
    {
      regex: /\s+per ten percent missing mana$/i,
      buildTag: () => ({ type: 'Multiplier', var: 'MissingManaPct10' }),
    },
    {
      regex: /\s+per (\d+)% chaos resistance$/i,
      buildTag: (m) => ({ type: 'PerStat', stat: 'ChaosResist', div: Number(m[1]) }),
    },
    {
      regex: /\s+per (\d+) (?:maximum |current )?(strength|dexterity|intelligence|mana|life|energy shield|spirit)$/i,
      buildTag: (m) => {
        const div = Number(m[1]);
        const rawStat = m[2]!.toLowerCase();
        const statMap: Record<string, string> = {
          strength: 'Str',
          dexterity: 'Dex',
          intelligence: 'Int',
          mana: 'Mana',
          life: 'Life',
          'energy shield': 'EnergyShield',
          spirit: 'Spirit',
        };
        return { type: 'PerStat', stat: statMap[rawStat] ?? 'Int', div };
      },
    },
    {
      regex: /\s+per (strength|dexterity|intelligence)$/i,
      buildTag: (m) => {
        const statMap: Record<string, string> = {
          strength: 'Str',
          dexterity: 'Dex',
          intelligence: 'Int',
        };
        return { type: 'PerStat', stat: statMap[m[1]!.toLowerCase()] ?? 'Dex', div: 1 };
      },
    },
  ];

  let matched = true;
  while (matched) {
    matched = false;
    for (const rule of rules) {
      const m = rule.regex.exec(coreText);
      if (m) {
        const built = rule.buildTag(m);
        if (Array.isArray(built)) {
          tags.unshift(...built);
        } else {
          tags.unshift(built);
        }
        coreText = coreText.slice(0, m.index).trim();
        matched = true;
        break;
      }
    }
  }

  return { coreText, tags };
}

function parseSingleClause(clause: string, source: string, originalLine: string): Mod[] | null {
  const { coreText, tags } = parseTrailingConditionTags(clause);
  let m: RegExpExecArray | null;

  // 0. Smith of Kitava ("Body Armour grants <Modifier>") unwrap
  if ((m = /^body armour grants (.+)$/i.exec(coreText))) {
    const inner = parseSingleClause(m[1]!.trim(), source, originalLine);
    if (inner && inner.length > 0) {
      return inner.map((mod) => ({
        ...mod,
        tags: [...mod.tags, { type: 'Condition', var: 'UsingNormalBodyArmour' }, ...tags],
      }));
    }
  }

  // ---------------------------------------------------------------------------
  // 1. Keystones & Special Flags / Mechanics
  // ---------------------------------------------------------------------------
  if (
    /^chaos inoculation$/i.test(coreText) ||
    /^maximum life becomes 1, immune to chaos damage$/i.test(coreText) ||
    /^maximum life is 1$/i.test(coreText)
  ) {
    return [
      makeMod('ChaosInoculation', 'FLAG', true, source, 0, 0, tags, originalLine),
      makeMod('Life', 'OVERRIDE', 1, source, 0, 0, tags, originalLine),
    ];
  }
  if (/^immune to chaos damage(?: and bleeding)?$/i.test(coreText)) {
    const res: Mod[] = [
      makeMod('ChaosInoculation', 'FLAG', true, source, 0, 0, tags, originalLine),
      makeMod('ChaosDamageTaken', 'MORE', -100, source, 0, 0, tags, originalLine),
    ];
    if (/bleeding/i.test(coreText)) {
      res.push(makeMod('BleedImmune', 'FLAG', true, source, 0, 0, tags, originalLine));
    }
    return res;
  }
  if (/^eldritch battery$/i.test(coreText) || /^converts all energy shield to mana$/i.test(coreText)) {
    return [
      makeMod('EldritchBattery', 'FLAG', true, source, 0, 0, tags, originalLine),
      makeMod('EnergyShieldConvertToMana', 'BASE', 100, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^convert (\d+(?:\.\d+)?)% of maximum energy shield to maximum mana$/i.exec(coreText))) {
    const pct = Number(m[1]);
    const mods = [makeMod('EnergyShieldConvertToMana', 'BASE', pct, source, 0, 0, tags, originalLine)];
    if (pct >= 100) {
      mods.unshift(makeMod('EldritchBattery', 'FLAG', true, source, 0, 0, tags, originalLine));
    }
    return mods;
  }
  if (/^(?:doubles mana costs|mana costs are doubled)$/i.test(coreText)) {
    return [makeMod('ManaCost', 'MORE', 100, source, 0, 0, tags, originalLine)];
  }
  if (/^converts all evasion rating to armour$/i.test(coreText)) {
    return [
      makeMod('IronReflexes', 'FLAG', true, source, 0, 0, tags, originalLine),
      makeMod('EvasionConvertToArmour', 'BASE', 100, source, 0, 0, tags, originalLine),
    ];
  }
  if (/^accuracy rating is doubled$/i.test(coreText)) {
    return [makeMod('Accuracy', 'MORE', 100, source, 0, 0, tags, originalLine)];
  }
  if (/^inherent life granted by strength is halved$/i.test(coreText)) {
    return [makeMod('HalvesLifeFromStrength', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^you can wield two-handed axes, maces and swords in one hand$/i.test(coreText)) {
    return [makeMod('GiantsBlood', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^triple attribute requirements of martial weapons$/i.test(coreText)) {
    return [makeMod('GiantsBloodReq', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^mind over matter$/i.test(coreText) || /^all damage(?: from hits)? is taken from(?: your)? mana before life$/i.test(coreText)) {
    return [makeMod('DamageTakenFromManaBeforeLife', 'BASE', 100, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:you have )?(\d+(?:\.\d+)?)% (increased|reduced|more|less) mana (?:regeneration|recovery) rate$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const isRecovery = /recovery/i.test(coreText);
    return [
      makeMod(
        isRecovery ? 'ManaRecoveryRate' : 'ManaRegen',
        modType,
        rawVal * sign,
        source,
        0,
        0,
        tags,
        originalLine,
      ),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of small passive skills$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('SmallPassiveSkillEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if (/^(\d+)% of damage is taken from mana before life$/i.test(coreText)) {
    m = /^(\d+)% of damage is taken from mana before life$/i.exec(coreText)!;
    return [
      makeMod('DamageTakenFromManaBeforeLife', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine),
    ];
  }
  if (
    /^cannot deal critical (?:hits|strikes)$/i.test(coreText) ||
    /^never deal critical (?:hits|strikes)$/i.test(coreText) ||
    /^deals no critical (?:hits|strikes)$/i.test(coreText)
  ) {
    return [makeMod('NeverCrit', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage(?: (?:with|from) hits)? contributes to shock(?: chance| magnitude)?$/i.test(coreText)) {
    return [makeMod('AllDamageShocks', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage(?: (?:with|from) hits)? contributes to chill(?: magnitude| build-?up)?$/i.test(coreText)) {
    return [makeMod('AllDamageChills', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage(?: (?:with|from) hits)? contributes to freeze(?: build-?up)?$/i.test(coreText)) {
    return [makeMod('AllDamageFreezes', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage(?: (?:with|from) hits)? contributes to ignite(?: chance| magnitude)?$/i.test(coreText) ||
      /^contributes to flammability and ignite magnitudes$/i.test(coreText) ||
      /^elemental damage also contributes to bleeding magnitude$/i.test(coreText)) {
    const modName = /bleeding/i.test(coreText) ? 'ElementalDamageContributesToBleed' : 'AllDamageIgnites';
    return [makeMod(modName, 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage from you and allies in your presence$/i.test(coreText)) {
    return [makeMod('AllDamageIgnitesPresencePrefix', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^hits against Enemies can apply an additional shock$/i.test(coreText) || /^can apply an additional shock$/i.test(coreText) || /^enemies you shock can have (\d+) additional shock$/i.test(coreText)) {
    m = /^enemies you shock can have (\d+) additional shock$/i.exec(coreText);
    const count = m ? Number(m[1]) : 1;
    return [makeMod('ShockStacks', 'BASE', count, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:enemies|targets) can be affected by (\+?\d+|two|three) of your (shocks|chills|poisons) at the same time$/i.exec(coreText))) {
    const rawNum = m[1]!.toLowerCase();
    const isPlus = rawNum.startsWith('+');
    const count = rawNum === 'two' ? 2 : rawNum === 'three' ? 3 : Number(rawNum);
    const kind = m[2]!.toLowerCase();
    const stat = kind === 'shocks' ? 'ShockStacks' : kind === 'chills' ? 'ChillStacks' : 'PoisonStacksMax';
    const finalVal = kind === 'poisons' ? count : isPlus ? count : count - 1;
    return [makeMod(stat, 'BASE', finalVal, source, 0, 0, tags, originalLine)];
  }
  if (/^double the number of your poisons that targets can be affected by at the same time$/i.test(coreText)) {
    return [makeMod('PoisonStacksMax', 'MORE', 100, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^grants (\d+) passive skill points?$/i.exec(coreText))) {
    return [makeMod('GrantedPassivePoints', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^grants skill:\s*(.+)$/i.exec(coreText))) {
    return [makeMod(`GrantedSkill:${m[1]!.trim()}`, 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^grants (unravelling|sands of time)$/i.exec(coreText))) {
    return [makeMod(`GrantedMechanic:${m[1]!.trim()}`, 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^your chills can slow targets by up to a maximum of (\d+(?:\.\d+)?)%$/i.exec(coreText))) {
    return [makeMod('EnemyChillSlowMax', 'OVERRIDE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^shocks you inflict spread to other enemies within [\d.]+ metres$/i.test(coreText)) {
    return [makeMod('ShockProliferation', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance to gain arcane surge when you deal a critical hit$/i.exec(coreText))) {
    return [makeMod('Condition:HaveArcaneSurge', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  // Ascendancy & Keystone mechanics across the 12 classes
  if (/^inherent bonuses gained from attributes are doubled$/i.test(coreText)) {
    return [makeMod('DoubledInherentAttributeBonuses', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^attribute requirements of gems can be satis?fied by your highest attribute$/i.test(coreText)) {
    return [makeMod('GemAttrReqHighest', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^equipment and skill gems have (\d+(?:\.\d+)?)% (reduced|increased) attribute requirements$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('AttributeRequirements', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if (/^(\d+(?:\.\d+)?)% (?:base )?critical hit chance for spells is (\d+(?:\.\d+)?)%$/i.test(coreText) ||
      /^base critical hit chance for spells is (\d+(?:\.\d+)?)%$/i.test(coreText)) {
    m = /(\d+(?:\.\d+)?)%$/i.exec(coreText)!;
    return [makeMod('CritChanceBase', 'OVERRIDE', Number(m[1]), source, ModFlag.Spell, 0, tags, originalLine)];
  }
  if ((m = /^gain additional maximum life equal to (\d+(?:\.\d+)?)% of the item energy shield on equipped body armour$/i.exec(coreText))) {
    return [makeMod('BodyArmourESAsLife', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^skills gain a base life cost equal to base mana cost$/i.test(coreText)) {
    return [makeMod('Sanguimancy', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^\+?(\d+(?:\.\d+)?) to spirit for every (\d+(?:\.\d+)?) item (energy shield|evasion rating) on equipped body armour$/i.exec(coreText))) {
    const val = Number(m[1]);
    const div = Number(m[2]);
    const stat = /energy shield/i.test(m[3]!) ? 'BodyArmourESPerSpirit' : 'BodyArmourEvasionPerSpirit';
    return [makeMod(stat, 'BASE', val > 0 ? div / val : div, source, 0, 0, tags, originalLine)];
  }
  if (/^cannot gain spirit from equipment$/i.test(coreText)) {
    return [makeMod('NoSpiritFromEquipment', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^you have no spirit$/i.test(coreText)) {
    return [makeMod('Spirit', 'OVERRIDE', 0, source, 0, 0, tags, originalLine)];
  }
  if (/^chaos resistance is doubled$/i.test(coreText)) {
    return [makeMod('ChaosResist', 'MORE', 100, source, 0, 0, tags, originalLine)];
  }
  if (/^physical damage reduction from armour is based on your combined armour and evasion rating$/i.test(coreText)) {
    return [makeMod('ArmourAndEvasionForPDR', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^critical hits ignore non-negative enemy monster elemental resistances$/i.test(coreText)) {
    return [makeMod('IgnoreElementalResistanceOnCrit', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of current energy shield is added to your armour for determining your physical damage reduction from armour$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% of your current energy shield is added to your armour for determining your physical damage reduction from armour$/i.exec(coreText))) {
    return [makeMod('ESAddedToArmour', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^defend with (\d+(?:\.\d+)?)% of armour$/i.test(coreText)) {
    m = /^defend with (\d+(?:\.\d+)?)% of armour$/i.exec(coreText)!;
    const pct = Number(m[1]);
    return [makeMod('ArmourDefendMult', 'MORE', pct - 100, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^maximum (block chance|chance to evade|physical damage reduction) is (\d+(?:\.\d+)?)%$/i.exec(coreText))) {
    const kind = m[1]!.toLowerCase();
    const stat =
      kind === 'block chance'
        ? 'BlockChanceMax'
        : kind === 'chance to evade'
          ? 'EvadeChanceMax'
          : 'PhysicalDamageReductionMax';
    return [makeMod(stat, 'OVERRIDE', Number(m[2]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to maximum block chance$/i.exec(coreText))) {
    return [makeMod('BlockChanceMax', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain (\d+(?:\.\d+)?)% base chance to block from equipped shield instead of the shield's value$/i.exec(coreText))) {
    return [makeMod('ShieldBlockChanceOverride', 'OVERRIDE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^you take (\d+(?:\.\d+)?)% of damage from blocked hits$/i.exec(coreText))) {
    return [makeMod('BlockedHitDamageTakenPct', 'OVERRIDE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+)% of life loss from hits is prevented, then that much life is lost over 4 seconds instead$/i.exec(coreText))) {
    return [makeMod('LifeLossPrevented', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of evasion rating also grants elemental damage reduction$/i.exec(coreText))) {
    return [makeMod('EvasionAppliesToElementalDamageTaken', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^evasion rating from equipped helmet, gloves and boots is doubled$/i.test(coreText)) {
    return [
      makeMod('Evasion', 'MORE', 100, source, 0, 0, [{ type: 'SlotName', slotName: 'Helmet' }, ...tags], originalLine),
      makeMod('Evasion', 'MORE', 100, source, 0, 0, [{ type: 'SlotName', slotName: 'Gloves' }, ...tags], originalLine),
      makeMod('Evasion', 'MORE', 100, source, 0, 0, [{ type: 'SlotName', slotName: 'Boots' }, ...tags], originalLine),
    ];
  }
  if (/^evasion rating from equipped body armour is halved$/i.test(coreText)) {
    return [makeMod('Evasion', 'MORE', -50, source, 0, 0, [{ type: 'SlotName', slotName: 'Body Armour' }, ...tags], originalLine)];
  }
  if (/^chance to hit with attacks can exceed 100%$/i.test(coreText)) {
    return [makeMod('ExcessAccuracyEnabled', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain additional critical hit chance equal to (\d+(?:\.\d+)?)% of excess chance to hit with attacks$/i.exec(coreText))) {
    return [makeMod('CritChanceFromExcessAccuracy', 'BASE', Number(m[1]), source, ModFlag.Attack, 0, tags, originalLine)];
  }
  if ((m = /^attacks using your weapons have added physical damage equal to (\d+(?:\.\d+)?)% of the accuracy rating on the weapon$/i.exec(coreText))) {
    return [makeMod('WeaponAccuracyAsPhys', 'BASE', Number(m[1]), source, ModFlag.Attack, 0, tags, originalLine)];
  }
  if (/^modifiers to maximum fire resistance also grant maximum cold and lightning resistance$/i.test(coreText)) {
    return [makeMod('FireResistMaxAppliesToColdAndLightning', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^modifiers to fire resistance also grant cold and lightning resistance at (\d+(?:\.\d+)?)% of their value$/i.exec(coreText))) {
    return [makeMod('FireResistAppliesToColdAndLightning', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^can only use a normal body armour$/i.test(coreText)) {
    return [makeMod('NormalBodyArmourOnly', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^no inherent mana regeneration$/i.test(coreText)) {
    return [makeMod('Condition:NoInherentManaRegen', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^regenerate mana equal to (\d+(?:\.\d+)?)% of maximum life per second$/i.exec(coreText))) {
    return [makeMod('ManaRegenFromLifePercent', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^spells consume a power charge if able to deal (\d+(?:\.\d+)?)% more damage$/i.test(coreText)) {
    m = /^spells consume a power charge if able to deal (\d+(?:\.\d+)?)% more damage$/i.exec(coreText)!;
    return [makeMod('Damage', 'MORE', Number(m[1]), source, ModFlag.Spell, 0, [{ type: 'Condition', var: 'HavePowerCharge' }, ...tags], originalLine)];
  }
  if (/^every 2 rage also grants 1% more spell damage$/i.test(coreText)) {
    return [makeMod('RageSpellDamagePer2', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^take (\d+(?:\.\d+)?)% (less|more) (?:(elemental|physical|fire|cold|lightning|chaos) )?damage$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'less' ? -1 : 1);
    const kind = m[3]?.toLowerCase();
    const stat = !kind
      ? 'DamageTaken'
      : kind === 'elemental'
        ? 'ElementalDamageTaken'
        : `${ELEMENT_MAP[kind]!}DamageTaken`;
    return [makeMod(stat, 'MORE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^enemies in your presence are slowed by (\d+(?:\.\d+)?)%$/i.exec(coreText))) {
    return [makeMod('EnemyPresenceSlow', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^persistent buffs have (\d+(?:\.\d+)?)% (less|more|increased|reduced) reservation$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'less' || kw === 'reduced' ? -1 : 1);
    return [makeMod('PersistentBuffReservation', modType, val, source, 0, 0, tags, originalLine)];
  }
  if (/^inevitable critical hits$/i.test(coreText)) {
    return [makeMod('CritChance', 'OVERRIDE', 100, source, 0, 0, tags, originalLine)];
  }
  if (/^enemy critical hit chance against you is unlucky$/i.test(coreText) || /^damage of enemies hitting you is unlucky$/i.test(coreText)) {
    return [makeMod(/crit/i.test(coreText) ? 'EnemyCritUnlucky' : 'EnemyDamageUnlucky', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^(?:culling strike|decimating strike|your hits are crushing blows|strikes deal splash damage|your speed is unaffected by slows|unaffected by damaging ailments|cannot be heavy stunned while sprinting|energy shield does not recharge|life flask effects do not queue|ignore warcry cooldowns|take no damage from volatility|curses you inflict have infinite duration|your life cannot change while you have energy shield|you can equip a focus while wielding a staff|there is no limit on the number of banners you can place|walk the paths not taken|gain tailwind on skill use|lose all tailwind when hit|excess life recovery from regeneration is applied to energy shield|gain a stack of jade every second|25% chance on shocking enemies to created? shocked ground|on freezing enemies create chilled ground)$/i.test(coreText)) {
    const slug = coreText.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const stat = slug === 'energy shield does not recharge'
      ? 'NoEnergyShieldRecharge'
      : `Flag:${slug}`;
    return [makeMod(stat, 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^immune to (poison|bleeding|ignite|shock|chill|freeze|corrupted blood|elemental ailments|ailments)$/i.exec(coreText))) {
    return [makeMod(`ImmuneTo${m[1]!.replace(/\s+/g, '')}`, 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^(?:cascadable|repeatable) spells have (\d+(?:\.\d+)?)% chance to (?:echo|repeat)$/i.test(coreText)) {
    m = /(\d+(?:\.\d+)?)%/i.exec(coreText)!;
    return [makeMod('SpellRepeatChance', 'BASE', Number(m[1]), source, ModFlag.Spell, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of elemental damage is taken from mana before life$/i.exec(coreText))) {
    return [makeMod('ElementalDamageTakenFromManaBeforeLife', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to ring slots?$/i.exec(coreText))) {
    return [makeMod('RingSlots', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to limit for elemental skills$/i.exec(coreText))) {
    return [makeMod('ElementalSkillLimit', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% surpassing chance/i.exec(coreText))) {
    const pct = Number(m[1]);
    if (/additional arrow/i.test(coreText)) {
      return [makeMod('SurpassingArrowChance', 'BASE', pct, source, ModFlag.Bow, 0, tags, originalLine)];
    }
    if (/additional projectile/i.test(coreText)) {
      return [makeMod('SurpassingProjectileChance', 'BASE', pct, source, ModFlag.Projectile, 0, tags, originalLine)];
    }
    if (/puppet master/i.test(coreText)) {
      return [makeMod('PuppetMasterChance', 'BASE', pct, source, 0, 0, tags, originalLine)];
    }
  }
  if (/^lightning damage with non-critical (?:hits|strikes) is lucky$/i.test(coreText)) {
    return [
      makeMod(
        'LuckyHits',
        'FLAG',
        true,
        source,
        0,
        KeywordFlag.Lightning,
        [{ type: 'Condition', var: 'CriticalStrike', neg: true }, ...tags],
        originalLine,
      ),
    ];
  }
  if (/^lightning damage is lucky$/i.test(coreText)) {
    return [makeMod('LuckyHits', 'FLAG', true, source, 0, KeywordFlag.Lightning, tags, originalLine)];
  }
  if (/^your critical hit chance is lucky$/i.test(coreText) || /^critical strike chance is lucky$/i.test(coreText)) {
    return [makeMod('CritChanceLucky', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^you have arcane surge$/i.test(coreText) || /^gain arcane surge$/i.test(coreText)) {
    return [makeMod('Condition:HaveArcaneSurge', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain arcane surge when you spend (\d+)% of maximum mana$/i.exec(coreText))) {
    return [makeMod('Condition:HaveArcaneSurge', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 2. Attributes (+X to Strength/Dexterity/Intelligence/All Attributes)
  // ---------------------------------------------------------------------------
  if ((m = /^([+-]?\d+(?:\.\d+)?) to (strength|dexterity|intelligence|all attributes)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const target = m[2]!.toLowerCase();
    if (target === 'strength') {
      return [makeMod('Str', 'BASE', val, source, 0, 0, tags, originalLine)];
    }
    if (target === 'dexterity') {
      return [makeMod('Dex', 'BASE', val, source, 0, 0, tags, originalLine)];
    }
    if (target === 'intelligence') {
      return [makeMod('Int', 'BASE', val, source, 0, 0, tags, originalLine)];
    }
    return [
      makeMod('Str', 'BASE', val, source, 0, 0, tags, originalLine),
      makeMod('Dex', 'BASE', val, source, 0, 0, tags, originalLine),
      makeMod('Int', 'BASE', val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to (strength|dexterity|intelligence) and (strength|dexterity|intelligence)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const attrMap: Record<string, string> = {
      strength: 'Str',
      dexterity: 'Dex',
      intelligence: 'Int',
    };
    return [
      makeMod(attrMap[m[2]!.toLowerCase()]!, 'BASE', val, source, 0, 0, tags, originalLine),
      makeMod(attrMap[m[3]!.toLowerCase()]!, 'BASE', val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to any attribute$/i.exec(coreText))) {
    // PoE 2 selectable travel node default text before choice
    const val = Number(m[1]);
    return [makeMod('AnyAttribute', 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (strength|dexterity|intelligence|attributes)$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const target = m[3]!.toLowerCase();
    if (target === 'strength') {
      return [makeMod('Str', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (target === 'dexterity') {
      return [makeMod('Dex', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (target === 'intelligence') {
      return [makeMod('Int', modType, val, source, 0, 0, tags, originalLine)];
    }
    return [
      makeMod('Str', modType, val, source, 0, 0, tags, originalLine),
      makeMod('Dex', modType, val, source, 0, 0, tags, originalLine),
      makeMod('Int', modType, val, source, 0, 0, tags, originalLine),
    ];
  }

  // ---------------------------------------------------------------------------
  // 3. Pools & Defences (Life, Mana, Energy Shield, Spirit, Armour, Evasion)
  // ---------------------------------------------------------------------------
  if ((m = /^([+-]?\d+(?:\.\d+)?) to (?:maximum )?(life|mana|energy shield|spirit)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const pool = m[2]!.toLowerCase();
    const map: Record<string, string> = {
      life: 'Life',
      mana: 'Mana',
      'energy shield': 'EnergyShield',
      spirit: 'Spirit',
    };
    return [makeMod(map[pool]!, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to (armour|evasion rating|accuracy rating|stun threshold|freeze threshold|ailment threshold|elemental ailment threshold)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const stat = m[2]!.toLowerCase();
    const map: Record<string, string> = {
      armour: 'Armour',
      'evasion rating': 'Evasion',
      'accuracy rating': 'Accuracy',
      'stun threshold': 'StunThreshold',
      'freeze threshold': 'FreezeThreshold',
      'ailment threshold': 'ElementalAilmentThreshold',
      'elemental ailment threshold': 'ElementalAilmentThreshold',
    };
    return [makeMod(map[stat]!, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) maximum (life|mana|energy shield|spirit)$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const map: Record<string, string> = {
      life: 'Life',
      mana: 'Mana',
      'energy shield': 'EnergyShield',
      spirit: 'Spirit',
    };
    return [makeMod(map[m[3]!.toLowerCase()]!, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (energy shield|armour|evasion rating|evasion|spirit)$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const map: Record<string, string> = {
      'energy shield': 'EnergyShield',
      armour: 'Armour',
      'evasion rating': 'Evasion',
      evasion: 'Evasion',
      spirit: 'Spirit',
    };
    return [makeMod(map[m[3]!.toLowerCase()]!, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) maximum energy shield and mana$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [
      makeMod('EnergyShield', 'INC', val, source, 0, 0, tags, originalLine),
      makeMod('Mana', 'INC', val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to (armour and evasion(?: rating)?|armour and energy shield|evasion(?: rating)? and energy shield|armour, evasion(?: rating)? and energy shield)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const target = m[2]!.toLowerCase().replace(/\s+rating/g, '');
    const map: Record<string, string> = {
      'armour and evasion': 'ArmourAndEvasion',
      'armour and energy shield': 'ArmourAndEnergyShield',
      'evasion and energy shield': 'EvasionAndEnergyShield',
      'armour, evasion and energy shield': 'Defences',
    };
    return [makeMod(map[target]!, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (armour and evasion(?: rating)?|armour and energy shield|evasion(?: rating)? and energy shield|armour, evasion(?: rating)? and energy shield|defences)$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const target = m[3]!.toLowerCase().replace(/\s+rating/g, '');
    const map: Record<string, string> = {
      'armour and evasion': 'ArmourAndEvasion',
      'armour and energy shield': 'ArmourAndEnergyShield',
      'evasion and energy shield': 'EvasionAndEnergyShield',
      'armour, evasion and energy shield': 'Defences',
      defences: 'Defences',
    };
    return [makeMod(map[target]!, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (armour, evasion(?: rating)? and energy shield|armour and evasion(?: rating)?|armour and energy shield|evasion(?: rating)? and energy shield|armour|evasion rating|evasion|energy shield) from equipped (focus|body armour|helmet|gloves|boots|shield)$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = rawVal * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const statRaw = m[3]!.toLowerCase().replace(/\s+rating/g, '');
    const slotRaw = m[4]!.toLowerCase();
    const statMap: Record<string, string> = {
      armour: 'Armour',
      evasion: 'Evasion',
      'energy shield': 'EnergyShield',
      'armour and evasion': 'ArmourAndEvasion',
      'armour and energy shield': 'ArmourAndEnergyShield',
      'evasion and energy shield': 'EvasionAndEnergyShield',
      'armour, evasion and energy shield': 'Defences',
    };
    const slotMap: Record<string, string> = {
      focus: 'Weapon 2',
      shield: 'Weapon 2',
      'body armour': 'Body Armour',
      helmet: 'Helmet',
      gloves: 'Gloves',
      boots: 'Boots',
    };
    return [
      makeMod(
        statMap[statRaw]!,
        modType,
        val,
        source,
        0,
        0,
        [{ type: 'SlotName', slotName: slotMap[slotRaw]! }, ...tags],
        originalLine,
      ),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) deflection rating$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('DeflectionRating', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to deflection rating$/i.exec(coreText))) {
    return [makeMod('DeflectionRating', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain deflection rating equal to (\d+(?:\.\d+)?)% of (evasion rating|armour)$/i.exec(coreText))) {
    const stat = /armour/i.test(m[2]!) ? 'ArmourGainAsDeflection' : 'DeflectionRatingFromEvasion';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain additional (stun|ailment|freeze) threshold equal to (\d+(?:\.\d+)?)% of maximum energy shield$/i.exec(coreText)) ||
      (m = /^gain (\d+(?:\.\d+)?)% of maximum energy shield as additional (stun|ailment|freeze) threshold$/i.exec(coreText))) {
    const pct = /^\d/i.test(coreText) ? Number(m[1]) : Number(m[2]);
    const kind = (/^\d/i.test(coreText) ? m[2] : m[1])!.toLowerCase();
    if (kind === 'stun') {
      return [makeMod('StunThresholdFromES', 'BASE', pct, source, 0, 0, tags, originalLine)];
    }
    if (kind === 'freeze') {
      return [makeMod('FreezeThresholdFromES', 'BASE', pct, source, 0, 0, tags, originalLine)];
    }
    return [
      makeMod(
        'AilmentThreshold',
        'BASE',
        1,
        source,
        0,
        0,
        [...tags, { type: 'PercentStat', stat: 'EnergyShield', percent: pct }],
        originalLine,
      ),
    ];
  }
  if ((m = /^gain (\d+(?:\.\d+)?)% of evasion rating as extra (ailment threshold|armour)$/i.exec(coreText))) {
    const stat = /armour/i.test(m[2]!) ? 'EvasionGainAsArmour' : 'AilmentThresholdFromEvasion';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to (stun|ailment|freeze) threshold per (dexterity|strength|intelligence)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const kind = m[2]!.toLowerCase();
    const attr = m[3]!.toLowerCase() === 'strength' ? 'Str' : m[3]!.toLowerCase() === 'dexterity' ? 'Dex' : 'Int';
    const stat = kind === 'stun' ? 'StunThreshold' : kind === 'freeze' ? 'FreezeThreshold' : 'ElementalAilmentThreshold';
    return [makeMod(stat, 'BASE', val, source, 0, 0, [...tags, { type: 'PerStat', stat: attr, div: 1 }], originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:bonuses gained from equipped|effect of) (quiver|rings and amulets|focus|shield|body armour)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const what = m[3]!.toLowerCase();
    const stat =
      what === 'quiver'
        ? 'QuiverEffect'
        : what === 'rings and amulets'
          ? 'JewelleryEffect'
          : what === 'focus'
            ? 'FocusEffect'
            : what === 'shield'
              ? 'ShieldEffect'
              : 'BodyArmourEffect';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) darkness(?:\s+reservation)?$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) maximum darkness$/i.exec(coreText)) ||
      (m = /^([+-]?\d+) to maximum darkness(?: per level)?$/i.exec(coreText)) ||
      (m = /^base maximum darkness is (\d+)$/i.exec(coreText))) {
    if (/base maximum/i.test(coreText)) {
      return [makeMod('Darkness', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
    }
    if (/per level/i.test(coreText)) {
      return [makeMod('DarknessPerLevel', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
    }
    const val = Number(m[1]) * (m[2]?.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('Darkness', m[2] ? 'INC' : 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of maximum life converted to energy shield$/i.exec(coreText))) {
    return [makeMod('LifeConvertToEnergyShield', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of damage taken bypasses energy shield$/i.exec(coreText))) {
    return [makeMod('DamageBypassES', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^reserves (\d+(?:\.\d+)?)% of life$/i.exec(coreText))) {
    return [makeMod('LifeReservedPercent', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^prevent \+?(\d+(?:\.\d+)?)% of damage from deflected hits$/i.exec(coreText))) {
    return [makeMod('DeflectEffect', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (reduced|increased) movement speed penalty(?:\s+while actively blocking)?$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) block recovery$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const stat = /movement speed/i.test(coreText) ? 'MovementSpeedPenaltyWhileBlocking' : 'BlockRecovery';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) seconds? to base energy shield recharge delay$/i.exec(coreText))) {
    return [makeMod('EnergyShieldRechargeDelayBase', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^gain accuracy rating equal to your intelligence$/i.test(coreText)) {
    return [makeMod('Accuracy', 'BASE', 1, source, 0, 0, [...tags, { type: 'PerStat', stat: 'Int', div: 1 }], originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) metres? to melee strike range$/i.exec(coreText))) {
    return [makeMod('MeleeRange', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) light radius$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('LightRadius', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain (\d+(?:\.\d+)?)% of maximum mana as extra maximum energy shield$/i.exec(coreText))) {
    return [makeMod('ManaGainAsExtraES', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain (\d+(?:\.\d+)?)% of maximum life as extra maximum energy shield$/i.exec(coreText))) {
    return [makeMod('LifeGainAsExtraES', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) stun recovery$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('StunRecovery', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to(?: chance to)? block(?: chance)?$/i.exec(coreText)) ||
      (m = /^([+-]?\d+(?:\.\d+)?)% block chance$/i.exec(coreText))) {
    return [makeMod('BlockChance', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:chance to block|block chance)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('BlockChance', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% additional physical damage reduction$/i.exec(coreText))) {
    return [makeMod('PhysicalDamageReduction', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^\+?(\d+(?:\.\d+)?)% of armour also applies to (fire|cold|lightning|chaos|elemental) damage(?: taken(?: from hits)?)?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const target = m[2]!.toLowerCase();
    if (target === 'elemental') {
      return [
        makeMod('ArmourAppliesToFireDamageTaken', 'BASE', val, source, 0, 0, tags, originalLine),
        makeMod('ArmourAppliesToColdDamageTaken', 'BASE', val, source, 0, 0, tags, originalLine),
        makeMod('ArmourAppliesToLightningDamageTaken', 'BASE', val, source, 0, 0, tags, originalLine),
      ];
    }
    const elem = ELEMENT_MAP[target]!;
    return [makeMod(`ArmourAppliesTo${elem}DamageTaken`, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of (physical|fire|cold|lightning|chaos|elemental) damage( from hits)? taken as (physical|fire|cold|lightning|chaos) damage$/i.exec(coreText))) {
    const rawSrc = m[2]!.toLowerCase();
    const src = rawSrc === 'elemental' ? 'Elemental' : ELEMENT_MAP[rawSrc]!;
    const fromHits = Boolean(m[3]);
    const dst = ELEMENT_MAP[m[4]!.toLowerCase()]!;
    return [
      makeMod(
        `${src}Damage${fromHits ? 'FromHits' : ''}TakenAs${dst}`,
        'BASE',
        Number(m[1]),
        source,
        0,
        0,
        tags,
        originalLine,
      ),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of socketed (runes|soul cores|augments|augment items|items|idols)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const kind = m[3]!.toLowerCase();
    const stat =
      kind === 'runes'
        ? 'SocketedRuneEffect'
        : kind === 'soul cores'
          ? 'SocketedSoulCoreEffect'
          : 'SocketedAugmentItemEffect';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 4. Regeneration, Recharge, Recoup, Cost, Reservation
  // ---------------------------------------------------------------------------
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (life|mana|energy shield) recovery rate$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const pool = m[3]!.toLowerCase();
    const stat = pool === 'life' ? 'LifeRecoveryRate' : pool === 'mana' ? 'ManaRecoveryRate' : 'EnergyShieldRecoveryRate';
    return [makeMod(stat, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain (\d+(?:\.\d+)?) (life|mana|energy shield) per enemy killed$/i.exec(coreText))) {
    const pool = m[2]!.toLowerCase();
    const stat = pool === 'life' ? 'LifeOnKill' : pool === 'mana' ? 'ManaOnKill' : 'EnergyShieldOnKill';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^recover (\d+(?:\.\d+)?) (life|mana|energy shield) when you block$/i.exec(coreText))) {
    const pool = m[2]!.toLowerCase();
    const stat = pool === 'life' ? 'LifeOnBlock' : pool === 'mana' ? 'ManaOnBlock' : 'EnergyShieldOnBlock';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^recover (\d+(?:\.\d+)?)% of maximum (life and mana|life|mana|energy shield) (?:when you consume an?|for each) (power|frenzy|endurance) charge(?: consumed)?$/i.exec(coreText)) ||
      (m = /^recover (\d+(?:\.\d+)?)% of maximum (life and mana|life|mana|energy shield) when you use a warcry$/i.exec(coreText))) {
    const val = Number(m[1]);
    const pool = m[2]!.toLowerCase();
    const condVar = m[3]
      ? `Consume${m[3].charAt(0).toUpperCase() + m[3].slice(1).toLowerCase()}Charge`
      : 'UseWarcry';
    const out: Mod[] = [];
    if (pool === 'life' || pool === 'life and mana') {
      out.push(makeMod('LifeRecoverOnEventPct', 'BASE', val, source, 0, 0, [{ type: 'Condition', var: condVar }, ...tags], originalLine));
    }
    if (pool === 'mana' || pool === 'life and mana') {
      out.push(makeMod('ManaRecoverOnEventPct', 'BASE', val, source, 0, 0, [{ type: 'Condition', var: condVar }, ...tags], originalLine));
    }
    return out;
  }
  if ((m = /^regenerate (\d+(?:\.\d+)?)% of maximum life over (\d+(?:\.\d+)?) seconds? when stunned$/i.exec(coreText))) {
    return [makeMod('LifeRegenWhenStunnedPct', 'BASE', Number(m[1]) / Number(m[2]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^leech (life|mana) (\d+(?:\.\d+)?)% (faster|slower)$/i.exec(coreText))) {
    const val = Number(m[2]) * (m[3]!.toLowerCase() === 'slower' ? -1 : 1);
    const stat = m[1]!.toLowerCase() === 'life' ? 'LifeLeechSpeed' : 'ManaLeechSpeed';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (mana|life|energy shield) regeneration rate$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const map: Record<string, string> = {
      mana: 'ManaRegen',
      life: 'LifeRegen',
      'energy shield': 'EnergyShieldRegen',
    };
    return [makeMod(map[m[3]!.toLowerCase()]!, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^regenerate (\d+(?:\.\d+)?)% of(?: maximum)? (life|mana|energy shield) per second$/i.exec(coreText))) {
    const val = Number(m[1]);
    const map: Record<string, string> = {
      life: 'LifeRegenPercent',
      mana: 'ManaRegenPercent',
      'energy shield': 'EnergyShieldRegenPercent',
    };
    return [makeMod(map[m[2]!.toLowerCase()]!, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^regenerate (\d+(?:\.\d+)?) (life|mana|energy shield) per second$/i.exec(coreText))) {
    const val = Number(m[1]);
    const map: Record<string, string> = {
      life: 'LifeRegen',
      mana: 'ManaRegen',
      'energy shield': 'EnergyShieldRegen',
    };
    return [makeMod(map[m[2]!.toLowerCase()]!, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|faster|slower) energy shield recharge rate$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'slower' ? -1 : 1);
    return [makeMod('EnergyShieldRecharge', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% faster start of energy shield recharge$/i.exec(coreText))) {
    return [makeMod('EnergyShieldRechargeFaster', 'INC', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of (?:(physical|elemental|fire|cold|lightning|chaos) )?damage taken(?: from deflected hits)? recouped as (life, mana and energy shield|life|mana|energy shield)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const dmgScope = m[2] ? m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() : '';
    const dst = m[3]!.toLowerCase();
    const extraTags = /deflected hits/i.test(coreText) ? [{ type: 'Condition' as const, var: 'DeflectedHit' }, ...tags] : tags;
    if (dst === 'life, mana and energy shield') {
      return [
        makeMod(`${dmgScope}LifeRecoup`, 'BASE', val, source, 0, 0, extraTags, originalLine),
        makeMod(`${dmgScope}ManaRecoup`, 'BASE', val, source, 0, 0, extraTags, originalLine),
        makeMod(`${dmgScope}EnergyShieldRecoup`, 'BASE', val, source, 0, 0, extraTags, originalLine),
      ];
    }
    const map: Record<string, string> = {
      life: 'LifeRecoup',
      mana: 'ManaRecoup',
      'energy shield': 'EnergyShieldRecoup',
    };
    const statName = dmgScope ? `${dmgScope}${map[dst]!}` : map[dst]!;
    return [makeMod(statName, 'BASE', val, source, 0, 0, extraTags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of spell mana cost converted to life cost$/i.exec(coreText))) {
    return [makeMod('ManaCostConvertToLifeCost', 'BASE', Number(m[1]), source, ModFlag.Spell, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (mana )?cost of skills$/i.exec(coreText)) ||
      (m = /^skills have (\d+(?:\.\d+)?)% (increased|reduced|more|less) (mana )?cost$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const isMana = Boolean(m[3]);
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    return [makeMod(isMana ? 'ManaCost' : 'Cost', modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:mana )?cost efficiency$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('CostEfficiency', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to total mana cost of skills$/i.exec(coreText))) {
    return [makeMod('ManaCostNoMult', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(life|mana|life and mana) )?recovery from flasks$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;
    const target = (m[3] ?? 'life and mana').toLowerCase();
    if (target === 'life and mana') {
      return [
        makeMod('FlaskLifeRecovery', modType, val, source, 0, 0, tags, originalLine),
        makeMod('FlaskManaRecovery', modType, val, source, 0, 0, tags, originalLine),
      ];
    }
    return [makeMod(target === 'life' ? 'FlaskLifeRecovery' : 'FlaskManaRecovery', modType, val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) flask (life|mana) recovery rate$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const stat = m[3]!.toLowerCase() === 'life' ? 'FlaskLifeRecoveryRate' : 'FlaskManaRecoveryRate';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^has (\d+) charm slots?$/i.exec(coreText)) || (m = /^([+-]?\d+) (?:to )?charm slots?$/i.exec(coreText))) {
    return [makeMod('CharmLimit', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^cannot use charms$/i.test(coreText)) {
    return [makeMod('CannotUseCharms', 'FLAG', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?) to spirit for each of your empty charm slots$/i.exec(coreText))) {
    return [makeMod('Spirit', 'BASE', Number(m[1]), source, 0, 0, [...tags, { type: 'Multiplier', var: 'EmptyCharms' }], originalLine)];
  }
  if ((m = /^charms applied to you have (\d+(?:\.\d+)?)% (increased|reduced) effect per empty charm slot$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('CharmEffect', 'INC', val, source, 0, 0, [...tags, { type: 'Multiplier', var: 'EmptyCharms' }], originalLine)];
  }
  if ((m = /^(?:flasks|flask effects)(?: applied to you)? have (\d+(?:\.\d+)?)% (increased|reduced) effect$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:effect of flasks|flask effect)(?: on you)?$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FlaskEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^charms applied to you have (\d+(?:\.\d+)?)% (increased|reduced) effect$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:effect of charms|charm effect)(?: on you)?$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('CharmEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) charm effect duration$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('CharmDuration', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) flask and charm charges gained$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [
      makeMod('FlaskChargesGained', 'INC', val, source, 0, 0, tags, originalLine),
      makeMod('CharmChargesGained', 'INC', val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:(?:life|mana) )?flask charges used(?: from (?:life|mana) flasks)?$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FlaskChargesUsed', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) charm charges used$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('CharmChargesUsed', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if (/^(?:life flask effects|effect) (?:are|is) not removed when unreserved life is filled$/i.test(coreText)) {
    return [makeMod('LifeFlaskEffectNotRemoved', 'FLAG', 1, source, 0, 0, tags, originalLine)];
  }
  if (/^(?:mana flask effects|effect) (?:are|is) not removed when unreserved mana is filled$/i.test(coreText)) {
    return [makeMod('ManaFlaskEffectNotRemoved', 'FLAG', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:amount|life|mana) recovered$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    return [makeMod('FlaskRecovery', modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) recovery rate$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FlaskRecoveryRate', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of recovery applied instantly$/i.exec(coreText))) {
    return [makeMod('FlaskInstantRecovery', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^instant recovery$/i.test(coreText)) {
    return [makeMod('FlaskInstantRecovery', 'BASE', 100, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) duration$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    return [makeMod('Duration', modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) charges$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FlaskCharges', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) charges per use$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FlaskChargesUsed', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) charges gained$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FlaskChargesGained', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gains (\d+(?:\.\d+)?) charges? per second$/i.exec(coreText))) {
    return [makeMod('FlaskChargesGenerated', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^also grants (\d+(?:\.\d+)?) guard$/i.exec(coreText))) {
    return [makeMod('Guard', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if (/^grants onslaught during effect$/i.test(coreText)) {
    return [makeMod('Condition:Onslaught', 'FLAG', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (attack )?damage during any flask effect$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const flags = m[3] ? ModFlag.Attack : 0;
    return [makeMod('Damage', 'INC', val, source, flags, 0, [...tags, { type: 'Condition', var: 'UsingFlask' }], originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) attack speed during any flask effect$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('Speed', 'INC', val, source, ModFlag.Attack, 0, [...tags, { type: 'Condition', var: 'UsingFlask' }], originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) damage while you have an active charm$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('Damage', 'INC', val, source, 0, 0, [...tags, { type: 'Condition', var: 'UsingCharm' }], originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) movement speed while you have an active charm$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MovementSpeed', 'INC', val, source, 0, 0, [...tags, { type: 'Condition', var: 'UsingCharm' }], originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) attack and cast speed during effect of any mana flask$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('Speed', 'INC', val, source, ModFlag.Attack | ModFlag.Cast, 0, [...tags, { type: 'Condition', var: 'UsingManaFlask' }], originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) amount of (life|mana) leeched$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const stat = m[3]!.toLowerCase() === 'life' ? 'LifeLeechAmount' : 'ManaLeechAmount';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if (
    (m = /^(?:leeche?s?\s+)?(\d+(?:\.\d+)?)% of (?:(physical|fire|cold|lightning|chaos|elemental)\s+)?(attack\s+|spell\s+)?damage\s+(?:leeched\s+)?as (life|mana|energy shield)$/i.exec(coreText))
  ) {
    const val = Number(m[1]);
    const dmgWord = m[2] ? ELEMENT_MAP[m[2].toLowerCase()] ?? (m[2].toLowerCase() === 'elemental' ? 'Elemental' : '') : '';
    const scopeWord = m[3]?.trim().toLowerCase();
    const flags = scopeWord === 'attack' ? ModFlag.Attack : scopeWord === 'spell' ? ModFlag.Spell : 0;
    const resRaw = m[4]!.toLowerCase();
    const resName = resRaw === 'life' ? 'Life' : resRaw === 'mana' ? 'Mana' : 'EnergyShield';
    const modName = dmgWord ? `${dmgWord}Damage${resName}Leech` : `Damage${resName}Leech`;
    return [makeMod(modName, 'BASE', val, source, flags, 0, tags, originalLine)];
  }
  if ((m = /^(life|mana) flasks gain (\d+(?:\.\d+)?) charges? per second$/i.exec(coreText))) {
    const kind = m[1]!.toLowerCase() === 'life' ? 'LifeFlaskChargesGenerated' : 'ManaFlaskChargesGenerated';
    return [makeMod(kind, 'BASE', Number(m[2]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance for flasks you use to not consume charges$/i.exec(coreText))) {
    return [makeMod('FlaskChanceNoCharges', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance when a charm is used to use another charm without consuming charges$/i.exec(coreText))) {
    return [makeMod('CharmChanceTriggerAnotherFree', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) reservation efficiency(?: of (herald|aura|minion|companion|meta|persistent buff) skills| of skills)?$/i.exec(coreText)) ||
      (m = /^(companion|meta) skills have (\d+(?:\.\d+)?)% (increased|reduced) reservation efficiency$/i.exec(coreText))) {
    if (/^(companion|meta) skills/i.test(coreText)) {
      const scope = m[1]!.toLowerCase();
      const val = Number(m[2]) * (m[3]!.toLowerCase() === 'reduced' ? -1 : 1);
      const st = scope === 'companion' ? SkillType.Minion : SkillType.Triggers;
      return [makeMod('ReservationEfficiency', 'INC', val, source, 0, 0, [{ type: 'SkillType', skillType: st }, ...tags], originalLine)];
    }
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const scope = m[3]?.toLowerCase();
    const resTags = scope
      ? [{ type: 'SkillType' as const, skillType: scope === 'herald' ? SkillType.Herald : scope === 'aura' ? SkillType.Aura : scope === 'meta' ? SkillType.Triggers : SkillType.Minion }, ...tags]
      : tags;
    return [makeMod('ReservationEfficiency', 'INC', val, source, 0, 0, resTags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) speed of recoup effects$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('RecoupSpeed', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^recover (\d+(?:\.\d+)?)% of maximum (life|mana|energy shield) on kill$/i.exec(coreText))) {
    const pool = m[2]!.toLowerCase();
    const stat = pool === 'life' ? 'LifeOnKillPercent' : pool === 'mana' ? 'ManaOnKillPercent' : 'EnergyShieldOnKillPercent';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of skill mana costs converted to life costs$/i.exec(coreText))) {
    return [makeMod('ManaCostConvertToLifeCost', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) life cost of skills$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('LifeCost', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:life |mana )?flask charges gained$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) charm charges gained$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const stat = /charm/i.test(coreText) ? 'CharmChargesGained' : 'FlaskChargesGained';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) flask effect duration$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FlaskDuration', 'INC', val, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 5. Resistances & Max Resistances
  // ---------------------------------------------------------------------------
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to (fire|cold|lightning|chaos|all elemental) resistances?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const target = m[2]!.toLowerCase();
    if (target === 'all elemental') {
      return [makeMod('ElementalResist', 'BASE', val, source, 0, 0, tags, originalLine)];
    }
    const elem = ELEMENT_MAP[target]!;
    return [makeMod(`${elem}Resist`, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to (fire|cold|lightning|chaos) and (fire|cold|lightning|chaos) resistances$/i.exec(coreText))) {
    const val = Number(m[1]);
    const e1 = ELEMENT_MAP[m[2]!.toLowerCase()]!;
    const e2 = ELEMENT_MAP[m[3]!.toLowerCase()]!;
    return [
      makeMod(`${e1}Resist`, 'BASE', val, source, 0, 0, tags, originalLine),
      makeMod(`${e2}Resist`, 'BASE', val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to (?:maximum (fire|cold|lightning|chaos|all elemental)|all maximum elemental) resistances?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const target = (m[2] ?? 'all elemental').toLowerCase();
    if (target === 'all elemental') {
      return [
        makeMod('FireResistMax', 'BASE', val, source, 0, 0, tags, originalLine),
        makeMod('ColdResistMax', 'BASE', val, source, 0, 0, tags, originalLine),
        makeMod('LightningResistMax', 'BASE', val, source, 0, 0, tags, originalLine),
      ];
    }
    const elem = ELEMENT_MAP[target]!;
    return [makeMod(`${elem}ResistMax`, 'BASE', val, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 6. Penetration & Exposure
  // ---------------------------------------------------------------------------
  if ((m = /^(?:damage|hits|spells|attacks)?\s*penetrates? (\d+(?:\.\d+)?)% (?:of enemy )?(fire|cold|lightning|chaos|elemental) resistances?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const target = m[2]!.toLowerCase();
    let flags = 0;
    if (/^spells/i.test(coreText)) flags = ModFlag.Spell;
    if (/^attacks/i.test(coreText)) flags = ModFlag.Attack;
    if (target === 'elemental') {
      return [makeMod('ElementalPenetration', 'BASE', val, source, flags, 0, tags, originalLine)];
    }
    const elem = ELEMENT_MAP[target]!;
    return [makeMod(`${elem}Penetration`, 'BASE', val, source, flags, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) exposure effect$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('ExposureEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 7. Flat Added Damage ("Adds X to Y <Type> Damage [to Spells/Attacks]")
  // ---------------------------------------------------------------------------
  if ((m = /^adds (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?) (physical|lightning|cold|fire|chaos) damage(?: to (spells|attacks|hits))?$/i.exec(coreText))) {
    const min = Number(m[1]);
    const max = Number(m[2]);
    const elem = ELEMENT_MAP[m[3]!.toLowerCase()]!;
    const scope = m[4]?.toLowerCase();
    let flags = 0;
    if (scope === 'spells') flags = ModFlag.Spell;
    else if (scope === 'attacks') flags = ModFlag.Attack;
    else if (scope === 'hits') flags = ModFlag.Hit;

    return [
      makeMod(`${elem}Min`, 'BASE', min, source, flags, 0, tags, originalLine),
      makeMod(`${elem}Max`, 'BASE', max, source, flags, 0, tags, originalLine),
    ];
  }
  if ((m = /^deals (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?) (physical|lightning|cold|fire|chaos) damage$/i.exec(coreText))) {
    const min = Number(m[1]);
    const max = Number(m[2]);
    const elem = ELEMENT_MAP[m[3]!.toLowerCase()]!;
    return [
      makeMod(`${elem}Min`, 'BASE', min, source, 0, 0, tags, originalLine),
      makeMod(`${elem}Max`, 'BASE', max, source, 0, 0, tags, originalLine),
    ];
  }
  // Min / Max Damage multipliers ("10% more Maximum Lightning Damage")
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (maximum|minimum) (physical|lightning|cold|fire|chaos) damage$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const minOrMax = m[3]!.toLowerCase() === 'maximum' ? 'Max' : 'Min';
    const elem = ELEMENT_MAP[m[4]!.toLowerCase()]!;
    return [
      makeMod(`_${elem}${minOrMax}`.replace('_', `${elem}`), modType, rawVal * sign, source, 0, 0, tags, originalLine),
    ];
  }

  // ---------------------------------------------------------------------------
  // 8. Gain as Extra & Damage Conversion
  // ---------------------------------------------------------------------------
  if ((m = /^gain (\d+(?:\.\d+)?)% of (?:(physical|lightning|cold|fire|chaos|elemental|all) )?damage as extra (physical|lightning|cold|fire|chaos) damage$/i.exec(coreText)) ||
      (m = /^(?:(spells|attacks) )?gain (\d+(?:\.\d+)?)% of (?:(physical|lightning|cold|fire|chaos|elemental|all) )?damage as extra (physical|lightning|cold|fire|chaos) damage$/i.exec(coreText))) {
    // Handle both forms
    if (m.length === 5) {
      const scopeWord = m[1]?.toLowerCase();
      const val = Number(m[2]);
      const fromType = (m[3] ?? 'all').toLowerCase();
      const toElem = ELEMENT_MAP[m[4]!.toLowerCase()]!;
      const flags = scopeWord === 'spells' ? ModFlag.Spell : scopeWord === 'attacks' ? ModFlag.Attack : 0;
      if (fromType === 'all' || fromType === '') {
        return [makeMod(`DamageGainAs${toElem}`, 'BASE', val, source, flags, 0, tags, originalLine)];
      }
      if (fromType === 'elemental') {
        return [makeMod(`ElementalDamageGainAs${toElem}`, 'BASE', val, source, flags, 0, tags, originalLine)];
      }
      const fromElem = ELEMENT_MAP[fromType]!;
      return [makeMod(`${fromElem}DamageGainAs${toElem}`, 'BASE', val, source, flags, 0, tags, originalLine)];
    } else {
      const val = Number(m[1]);
      const fromType = (m[2] ?? 'all').toLowerCase();
      const toElem = ELEMENT_MAP[m[3]!.toLowerCase()]!;
      if (fromType === 'all' || fromType === '') {
        return [makeMod(`DamageGainAs${toElem}`, 'BASE', val, source, 0, 0, tags, originalLine)];
      }
      if (fromType === 'elemental') {
        return [makeMod(`ElementalDamageGainAs${toElem}`, 'BASE', val, source, 0, 0, tags, originalLine)];
      }
      const fromElem = ELEMENT_MAP[fromType]!;
      return [makeMod(`${fromElem}DamageGainAs${toElem}`, 'BASE', val, source, 0, 0, tags, originalLine)];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% of (physical|lightning|cold|fire|chaos|elemental) damage converted to (physical|lightning|cold|fire|chaos) damage$/i.exec(coreText))) {
    const val = Number(m[1]);
    const fromType = m[2]!.toLowerCase();
    const toElem = ELEMENT_MAP[m[3]!.toLowerCase()]!;
    if (fromType === 'elemental') {
      return [
        makeMod(`FireDamageConvertTo${toElem}`, 'BASE', val, source, 0, 0, tags, originalLine),
        makeMod(`ColdDamageConvertTo${toElem}`, 'BASE', val, source, 0, 0, tags, originalLine),
        makeMod(`LightningDamageConvertTo${toElem}`, 'BASE', val, source, 0, 0, tags, originalLine),
      ];
    }
    const fromElem = ELEMENT_MAP[fromType]!;
    return [makeMod(`${fromElem}DamageConvertTo${toElem}`, 'BASE', val, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 9. Critical Hit Chance & Critical Damage Bonus / Multiplier
  // ---------------------------------------------------------------------------
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(melee|ballista|trap|attack|spell) )?critical (?:hit|strike) chance(?:\s+(?:for|with)\s+([a-z0-9\s-]+))?$/i.exec(coreText)) ||
      (m = /^(spells|attacks|projectiles|invocated spells|invocation spells|traps|ballistas) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) critical (?:hit|strike) chance$/i.exec(coreText))) {
    let val: number;
    let kw: string;
    let preScope: string | undefined;
    let scope: string | undefined;
    if (/^(spells|attacks|projectiles|invocated|invocation|traps|ballistas)/i.test(coreText)) {
      scope = m[1]!.toLowerCase();
      val = Number(m[2]);
      kw = m[3]!.toLowerCase();
    } else {
      val = Number(m[1]);
      kw = m[2]!.toLowerCase();
      preScope = m[3]?.toLowerCase();
      scope = m[4]?.toLowerCase();
    }
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    let flags = 0;
    let keywordFlags = 0;
    const extraTags: ModTag[] = [...tags];
    let scopeValid = true;
    if (preScope) {
      const preResolved = resolveWeaponOrSkillScope(preScope);
      if (preResolved) {
        flags = or64(flags, preResolved.flags);
        keywordFlags = or64(keywordFlags, preResolved.keywordFlags);
        if (preResolved.tags) extraTags.unshift(...preResolved.tags);
      }
    }
    if (scope) {
      const resolved = resolveWeaponOrSkillScope(scope);
      if (resolved) {
        flags = or64(flags, resolved.flags);
        keywordFlags = or64(keywordFlags, resolved.keywordFlags);
        if (resolved.tags) extraTags.unshift(...resolved.tags);
      } else if (scope === 'invocated spells' || scope === 'invocation spells') {
        extraTags.unshift({ type: 'Condition', var: 'InvocatedSpell' });
        flags = or64(flags, ModFlag.Spell);
      } else {
        scopeValid = false;
      }
    }
    if (scopeValid) {
      return [makeMod('CritChance', modType, val * sign, source, flags, keywordFlags, extraTags, originalLine)];
    }
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to critical (?:hit|strike) chance(?:\s+(?:for|with)\s+(spells|attacks|[a-z0-9\s-]+))?$/i.exec(coreText)) ||
      (m = /^(spells|attacks) have ([+-]?\d+(?:\.\d+)?)% to base critical (?:hit|strike) chance$/i.exec(coreText))) {
    let val: number;
    let scope: string | undefined;
    if (/^(spells|attacks) have/i.test(coreText)) {
      scope = m[1]!.toLowerCase();
      val = Number(m[2]);
    } else {
      val = Number(m[1]);
      scope = m[2]?.toLowerCase();
    }
    const resolved = scope ? resolveWeaponOrSkillScope(scope) : null;
    const flags = resolved ? resolved.flags : scope === 'spells' ? ModFlag.Spell : scope === 'attacks' ? ModFlag.Attack : 0;
    return [makeMod('CritChance', 'BASE', val, source, flags, resolved?.keywordFlags ?? 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(spell|attack|melee|ballista|trap|thorns) )?critical(?: hit| strike)? (?:damage bonus|spell damage bonus|attack damage bonus|damage|multiplier)(?:\s+(?:for|with)\s+([a-z0-9\s-]+))?$/i.exec(coreText)) ||
      (m = /^(invocation spells|invocated spells|traps|ballistas) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) critical damage bonus$/i.exec(coreText))) {
    let rawVal: number;
    let kw: string;
    let preScope: string | undefined;
    let postScope: string | undefined;
    if (/^(invocation spells|invocated spells|traps|ballistas) have/i.test(coreText)) {
      preScope = m[1]!.toLowerCase();
      rawVal = Number(m[2]);
      kw = m[3]!.toLowerCase();
    } else {
      rawVal = Number(m[1]);
      kw = m[2]!.toLowerCase();
      preScope = m[3]?.toLowerCase();
      postScope = m[4]?.toLowerCase();
    }
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const phrase = coreText.toLowerCase();
    let flags = 0;
    let keywordFlags = 0;
    const extraTags: ModTag[] = [...tags];
    if (preScope === 'thorns') {
      return [makeMod('ThornsCritMultiplier', modType, rawVal * sign, source, 0, 0, tags, originalLine)];
    }
    if (phrase.includes('spell') || preScope === 'spell' || postScope?.startsWith('spell')) flags = ModFlag.Spell;
    else if (phrase.includes('attack') || preScope === 'attack' || postScope?.startsWith('attack')) flags = ModFlag.Attack;
    if (preScope === 'melee') flags = or64(flags, ModFlag.Melee);
    if (preScope === 'trap' || preScope === 'traps') keywordFlags = or64(keywordFlags, KeywordFlag.Trap);
    if (preScope === 'ballista' || preScope === 'ballistas') {
      keywordFlags = or64(keywordFlags, KeywordFlag.Totem);
      extraTags.unshift({ type: 'SkillName', skillName: 'Ballista', partialMatch: true } as unknown as ModTag);
    }
    let postResolvedValid = true;
    if (postScope && !['spells', 'attacks', 'spell damage', 'attack damage'].includes(postScope)) {
      const resolved = resolveWeaponOrSkillScope(postScope);
      if (resolved) {
        flags = or64(flags, resolved.flags);
        keywordFlags = or64(keywordFlags, resolved.keywordFlags);
        if (resolved.tags) extraTags.unshift(...resolved.tags);
      } else {
        postResolvedValid = false;
      }
    }
    if (postResolvedValid) {
      return [makeMod('CritMultiplier', modType, rawVal * sign, source, flags, keywordFlags, extraTags, originalLine)];
    }
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to (?:(spell|attack) )?critical(?: hit| strike)? (?:damage bonus|spell damage bonus|attack damage bonus|multiplier)(?:\s+for\s+(spells|attacks))?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const phrase = coreText.toLowerCase();
    let flags = 0;
    if (phrase.includes('spell') || m[2]?.toLowerCase() === 'spell' || m[3]?.toLowerCase() === 'spells') flags = ModFlag.Spell;
    else if (phrase.includes('attack') || m[2]?.toLowerCase() === 'attack' || m[3]?.toLowerCase() === 'attacks') flags = ModFlag.Attack;
    return [makeMod('CritMultiplier', 'BASE', val, source, flags, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 10. Speed (Cast Speed, Attack Speed, Skill Speed, Action Speed, Movement Speed, Cooldown)
  // ---------------------------------------------------------------------------
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(melee) )?(cast|attack|skill|action|movement|projectile|crossbow reload|reload|warcry|trap throwing|bolt) speed(?:\s+(?:with|for)\s+([a-z0-9\s-]+))?$/i.exec(coreText)) ||
      (m = /^(?:(mark|totem|banner) skills|attacks used by ballistas) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:use |attack )?speed$/i.exec(coreText))) {
    if (/^(mark|totem|banner|attacks used by ballistas)/i.test(coreText)) {
      const scope = (m[1] ?? 'ballista').toLowerCase();
      const rawVal = Number(m[2]);
      const kw = m[3]!.toLowerCase();
      const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
      const val = rawVal * (kw === 'reduced' || kw === 'less' ? -1 : 1);
      if (scope === 'mark') {
        return [makeMod('MarkSpeed', modType, val, source, 0, 0, tags, originalLine)];
      }
      if (/ballista/i.test(coreText)) {
        return [makeMod('Speed', modType, val, source, ModFlag.Attack, KeywordFlag.Totem, tags, originalLine)];
      }
      return [makeMod('Speed', modType, val, source, 0, KeywordFlag.Totem, tags, originalLine)];
    }
    const isMelee = Boolean(m[3]);
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;
    const speedType = m[4]!.toLowerCase();
    const scopeStr = m[5]?.toLowerCase();
    const resolvedScope = scopeStr ? resolveWeaponOrSkillScope(scopeStr) : null;
    if (!scopeStr || resolvedScope) {
      const wpnFlag = or64(isMelee ? ModFlag.Melee : 0, resolvedScope?.flags ?? 0);
      const kwFlag = resolvedScope?.keywordFlags ?? 0;
      const extraTags = resolvedScope?.tags ? [...resolvedScope.tags, ...tags] : tags;
      if (speedType === 'cast') {
        return [makeMod('Speed', modType, val, source, or64(ModFlag.Cast, wpnFlag), kwFlag, extraTags, originalLine)];
      }
      if (speedType === 'attack') {
        return [makeMod('Speed', modType, val, source, or64(ModFlag.Attack, wpnFlag), kwFlag, extraTags, originalLine)];
      }
      if (speedType === 'skill') {
        return [makeMod('Speed', modType, val, source, wpnFlag, kwFlag, extraTags, originalLine)];
      }
      if (speedType === 'action') {
        return [makeMod('ActionSpeed', modType, val, source, 0, 0, extraTags, originalLine)];
      }
      if (speedType === 'movement') {
        return [makeMod('MovementSpeed', modType, val, source, 0, 0, extraTags, originalLine)];
      }
      if (speedType === 'projectile') {
        return [makeMod('ProjectileSpeed', modType, val, source, wpnFlag, kwFlag, extraTags, originalLine)];
      }
      if (speedType === 'bolt') {
        return [makeMod('BoltSpeed', modType, val, source, ModFlag.Crossbow, 0, extraTags, originalLine)];
      }
      if (speedType === 'trap throwing') {
        return [makeMod('TrapThrowingSpeed', modType, val, source, 0, KeywordFlag.Trap, extraTags, originalLine)];
      }
      if (speedType === 'crossbow reload' || speedType === 'reload') {
        return [makeMod('ReloadSpeed', modType, val, source, 0, 0, extraTags, originalLine)];
      }
      if (speedType === 'warcry') {
        return [makeMod('WarcrySpeed', modType, val, source, 0, KeywordFlag.Warcry, extraTags, originalLine)];
      }
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) movement speed penalty from using skills(?: while moving)?$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MovementSpeedPenaltyWhileUsingSkills', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) attack and cast speed(?:\s+with\s+(lightning|cold|fire|chaos|physical|elemental) skills)?$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;
    const scope = m[3]?.toLowerCase();
    const elemKw =
      scope === 'elemental'
        ? or64(KeywordFlag.Fire, KeywordFlag.Cold, KeywordFlag.Lightning)
        : scope
          ? ELEMENT_KEYWORD_FLAG[ELEMENT_MAP[scope]!] ?? 0
          : 0;
    return [
      makeMod('Speed', modType, val, source, ModFlag.Attack, elemKw, tags, originalLine),
      makeMod('Speed', modType, val, source, ModFlag.Cast, elemKw, tags, originalLine),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(warcry|grenade|offering) )?cooldown recovery rate(?:\s+for\s+(grenade|warcry|offering|command) skills)?$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (faster|slower) curse activation$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (reduced|increased) grenade detonation time$/i.exec(coreText))) {
    if (/curse activation/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'slower' ? -1 : 1);
      return [makeMod('CurseActivationSpeed', 'INC', val, source, 0, KeywordFlag.Curse, tags, originalLine)];
    }
    if (/grenade detonation time/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
      return [makeMod('GrenadeDetonationTime', 'INC', val, source, 0, 0, tags, originalLine)];
    }
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const kind = (m[3] ?? m[4])?.toLowerCase();
    const stat =
      kind === 'warcry'
        ? 'WarcryCooldownRecovery'
        : kind === 'grenade'
          ? 'GrenadeCooldownRecovery'
          : kind === 'offering'
            ? 'OfferingCooldownRecovery'
            : kind === 'command'
              ? 'CommandCooldownRecovery'
              : 'CooldownRecovery';
    return [makeMod(stat, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 11. Chains, Projectiles, Pierce, Area of Effect, Duration
  // ---------------------------------------------------------------------------
  if ((m = /^(?:skills|projectiles|spells)?\s*chains? an additional time$/i.exec(coreText)) ||
      (m = /^\+?1 to number of chains$/i.exec(coreText))) {
    return [makeMod('ChainCountMax', 'BASE', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:skills|projectiles|spells)?\s*chains? ([+-]?\d+) (?:additional )?times?$/i.exec(coreText)) ||
      (m = /^([+-]?\d+) to number of chains$/i.exec(coreText))) {
    return [makeMod('ChainCountMax', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:projectiles have )?(\d+(?:\.\d+)?)% chance (?:for (lightning|cold|fire|chaos|physical) skills )?to chain an additional time(?:\s+from terrain)?$/i.exec(coreText))) {
    const kw = m[2] ? ELEMENT_KEYWORD_FLAG[ELEMENT_MAP[m[2].toLowerCase()]!] ?? 0 : 0;
    const modName = /from terrain/i.test(coreText) ? 'TerrainChainChance' : 'ChainChance';
    return [makeMod(modName, 'BASE', Number(m[1]), source, 0, kw, tags, originalLine)];
  }
  if ((m = /^(?:skills|spells|attacks|bow attacks)?\s*fire an additional projectile$/i.exec(coreText))) {
    return [makeMod('ProjectileCount', 'BASE', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:skills|spells|attacks|bow attacks)?\s*fire (\d+) additional projectiles$/i.exec(coreText))) {
    return [makeMod('ProjectileCount', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance for (spell skills|skills|attacks|bow attacks) to fire (\d+) additional projectiles?$/i.exec(coreText)) ||
      (m = /^projectiles have (\d+(?:\.\d+)?)% chance for an additional projectile when forking$/i.exec(coreText))) {
    if (/when forking/i.test(coreText)) {
      return [makeMod('ForkAdditionalProjectileChance', 'BASE', Number(m[1]), source, ModFlag.Projectile, 0, tags, originalLine)];
    }
    const scope = m[2]!.toLowerCase();
    const flag = scope.includes('spell') ? ModFlag.Spell : scope.includes('attack') ? ModFlag.Attack : 0;
    return [makeMod('ProjectileChance', 'BASE', Number(m[1]) * Number(m[3]), source, flag, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance for (?:(mace|shapeshift) )?slam skills you use yourself to cause an additional aftershock$/i.exec(coreText))) {
    const scopeFlag = m[2]?.toLowerCase() === 'mace' ? ModFlag.Mace : 0;
    return [makeMod('AftershockChance', 'BASE', Number(m[1]), source, scopeFlag, 0, tags, originalLine)];
  }
  if ((m = /^projectiles pierce an additional target$/i.exec(coreText))) {
    return [makeMod('PierceCount', 'BASE', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^projectiles pierce (\d+) additional targets$/i.exec(coreText))) {
    return [makeMod('PierceCount', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance (?:for projectiles )?to pierce (?:an enemy|enemies)$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) pierce chance$/i.exec(coreText))) {
    const val = m[2]?.toLowerCase() === 'reduced' ? -Number(m[1]) : Number(m[1]);
    return [makeMod('PierceChance', 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(presence|parry hit|hazard|grenade) )?area of effect(?:\s+(?:of|for|with)\s+(spells|attacks|curses|auras|ancestrally boosted attacks|skills used by totems|[a-z0-9\s-]+))?$/i.exec(coreText)) ||
      (m = /^(spell|attack|curse|aura|warcry|banner|detonator|slam|offering) skills have (\d+(?:\.\d+)?)% (increased|reduced|more|less) area of effect$/i.exec(coreText))) {
    let rawVal: number;
    let kw: string;
    let preScope: string | undefined;
    let postScope: string | undefined;
    if (/^(spell|attack|curse|aura|warcry|banner|detonator|slam|offering) skills have/i.test(coreText)) {
      preScope = m[1]!.toLowerCase();
      rawVal = Number(m[2]);
      kw = m[3]!.toLowerCase();
    } else {
      rawVal = Number(m[1]);
      kw = m[2]!.toLowerCase();
      preScope = m[3]?.toLowerCase();
      postScope = m[4]?.toLowerCase();
    }
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    let flags = 0;
    let keywordFlags = 0;
    let stat = 'AreaOfEffect';
    const scope = preScope ?? postScope;
    if (scope === 'spell' || scope === 'spells') flags = ModFlag.Spell;
    else if (scope === 'attack' || scope === 'attacks') flags = ModFlag.Attack;
    else if (scope === 'curse' || scope === 'curses') keywordFlags = KeywordFlag.Curse;
    else if (scope === 'aura' || scope === 'auras') keywordFlags = KeywordFlag.Aura;
    else if (scope === 'warcry') keywordFlags = KeywordFlag.Warcry;
    else if (scope === 'presence') stat = 'PresenceAreaOfEffect';
    else if (scope === 'parry hit') stat = 'ParryAreaOfEffect';
    else if (scope === 'hazard') stat = 'HazardAreaOfEffect';
    else if (scope === 'grenade') stat = 'GrenadeAreaOfEffect';
    else if (scope === 'detonator') stat = 'DetonatorAreaOfEffect';
    else if (scope === 'slam') stat = 'SlamAreaOfEffect';
    else if (scope === 'offering') stat = 'OfferingAreaOfEffect';
    else if (scope === 'banner') stat = 'BannerAreaOfEffect';
    else if (scope === 'ancestrally boosted attacks') {
      flags = ModFlag.Attack;
      stat = 'AncestralAreaOfEffect';
    } else if (scope === 'skills used by totems') {
      keywordFlags = KeywordFlag.Totem;
    } else if (scope) {
      const resolved = resolveWeaponOrSkillScope(scope);
      if (resolved) {
        flags = resolved.flags;
        keywordFlags = resolved.keywordFlags;
      } else {
        stat = '';
      }
    }
    if (stat) {
      return [makeMod(stat, modType, rawVal * sign, source, flags, keywordFlags, tags, originalLine)];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) endurance, frenzy and power charge duration$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    return [
      makeMod('EnduranceChargeDuration', modType, val, source, 0, 0, tags, originalLine),
      makeMod('FrenzyChargeDuration', modType, val, source, 0, 0, tags, originalLine),
      makeMod('PowerChargeDuration', modType, val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (skill effect|bleeding|poison|curse|power charge|frenzy charge|endurance charge|archon buff|minion|elemental infusion|pin|armour break|parried debuff|hazard|hinder) duration$/i.exec(coreText)) ||
      (m = /^(banner|mark|offering|shapeshift|warcry) skills have (\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:skill effect )?duration$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) duration of (ignite, shock and chill|poisons|bleeding|ignites|ailments)(?: you inflict)?(?: on (?:enemies|beasts))?$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:duration of (ailments|poison|freeze|shock|ignite|chill|bleeding)|(poison|freeze|shock|ignite|chill|bleeding) duration) on you$/i.exec(coreText))) {
    if (/^(banner|mark|offering|shapeshift|warcry) skills have/i.test(coreText)) {
      const kind = m[1]!.toLowerCase();
      const kw = m[3]!.toLowerCase();
      const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
      const val = Number(m[2]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
      return [makeMod(`${kind.charAt(0).toUpperCase() + kind.slice(1)}Duration`, modType, val, source, 0, 0, tags, originalLine)];
    }
    if (/on you$/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
      const kind = (m[3] ?? m[4])!.toLowerCase();
      return [makeMod(`Self${kind.charAt(0).toUpperCase() + kind.slice(1)}Duration`, 'INC', val, source, 0, 0, tags, originalLine)];
    }
    if (/duration of/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
      const what = m[3]!.toLowerCase();
      if (what === 'ignite, shock and chill') {
        return [
          makeMod('EnemyIgniteDuration', 'INC', val, source, 0, 0, tags, originalLine),
          makeMod('EnemyShockDuration', 'INC', val, source, 0, 0, tags, originalLine),
          makeMod('EnemyChillDuration', 'INC', val, source, 0, 0, tags, originalLine),
        ];
      }
      const stat = what === 'poisons' ? 'PoisonDuration' : what === 'bleeding' ? 'BleedDuration' : what === 'ignites' ? 'EnemyIgniteDuration' : 'EnemyAilmentDuration';
      return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
    }
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const kind = m[3]!.toLowerCase();
    const statMap: Record<string, string> = {
      'skill effect': 'Duration',
      bleeding: 'BleedDuration',
      poison: 'PoisonDuration',
      curse: 'CurseDuration',
      'power charge': 'PowerChargeDuration',
      'frenzy charge': 'FrenzyChargeDuration',
      'endurance charge': 'EnduranceChargeDuration',
      'archon buff': 'ArchonDuration',
      minion: 'MinionDuration',
      'elemental infusion': 'ElementalInfusionDuration',
      pin: 'PinDuration',
      'armour break': 'ArmourBreakDuration',
      'parried debuff': 'ParriedDebuffDuration',
      hazard: 'HazardDuration',
      hinder: 'HinderDuration',
    };
    return [makeMod(statMap[kind] ?? 'Duration', modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 12. Gem Levels ("+X to Level of all [Lightning/Cold/Fire/Chaos/Physical] Spell? Skill? Gems")
  // ---------------------------------------------------------------------------
  if ((m = /^([+-]?\d+) to level of all (?:(physical|lightning|cold|fire|chaos|minion|melee|projectile) )?(?:(spell|attack) )?skills?(?: gems)?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const elemOrType = m[2]?.toLowerCase();
    const spellOrAttack = m[3]?.toLowerCase();
    const gemTags: ModTag[] = [...tags];
    if (spellOrAttack) {
      gemTags.unshift({ type: 'GemTag', gemTag: spellOrAttack });
    }
    if (elemOrType) {
      gemTags.unshift({ type: 'GemTag', gemTag: elemOrType });
    }
    return [makeMod('GemLevel', 'BASE', val, source, 0, 0, gemTags, originalLine)];
  }
  if ((m = /^([+-]?\d+) to level of all skills with an? (strength|dexterity|intelligence) requirement$/i.exec(coreText))) {
    const val = Number(m[1]);
    const attrMap: Record<string, 'str' | 'dex' | 'int'> = {
      strength: 'str',
      dexterity: 'dex',
      intelligence: 'int',
    };
    return [
      makeMod(
        'GemLevel',
        'BASE',
        val,
        source,
        0,
        0,
        [{ type: 'GemAttrReq', attr: attrMap[m[2]!.toLowerCase()]! }, ...tags],
        originalLine,
      ),
    ];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to quality of all skills$/i.exec(coreText))) {
    return [makeMod('GemQuality', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }

  // Minions, Companions, Totems, Offerings & Allies
  if ((m = /^(?:minions|companions|totems) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:maximum )?(life|critical hit chance|critical damage bonus|evasion rating|armour|movement speed|attack speed|cast speed|attack and cast speed|skill speed|accuracy rating|area of effect)$/i.exec(coreText)) ||
      (m = /^(?:minions|companions|totems|offerings) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) maximum life$/i.exec(coreText)) ||
      (m = /^allies in your presence have (\d+(?:\.\d+)?)% (increased|reduced|more|less) (attack speed|cast speed|movement speed|critical hit chance|accuracy rating|damage)$/i.exec(coreText))) {
    const rawLineLower = coreText.toLowerCase();
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const what = (m[3] ?? 'maximum life').toLowerCase();
    if (rawLineLower.startsWith('allies')) {
      const statMap: Record<string, { name: string; flags: number }> = {
        'attack speed': { name: 'Speed', flags: ModFlag.Attack },
        'cast speed': { name: 'Speed', flags: ModFlag.Cast },
        'movement speed': { name: 'MovementSpeed', flags: 0 },
        'critical hit chance': { name: 'CritChance', flags: 0 },
        'accuracy rating': { name: 'Accuracy', flags: 0 },
        damage: { name: 'Damage', flags: 0 },
      };
      const entry = statMap[what]!;
      return [makeMod(`Ally${entry.name}`, modType, val, source, entry.flags, 0, tags, originalLine)];
    }
    const isMinionOrComp = rawLineLower.startsWith('minions') || rawLineLower.startsWith('companions');
    const prefix = rawLineLower.startsWith('totems')
      ? 'Totem'
      : rawLineLower.startsWith('offerings')
        ? 'Offering'
        : isMinionOrComp
          ? 'Minion'
          : 'Minion';
    const statSuffixMap: Record<string, string> = {
      life: 'Life',
      'maximum life': 'Life',
      'critical hit chance': 'CritChance',
      'critical damage bonus': 'CritMultiplier',
      'evasion rating': 'Evasion',
      armour: 'Armour',
      'movement speed': 'MovementSpeed',
      'attack speed': 'Speed',
      'cast speed': 'Speed',
      'attack and cast speed': 'Speed',
      'skill speed': 'Speed',
      'accuracy rating': 'Accuracy',
      'area of effect': 'AreaOfEffect',
    };
    const stat = `${prefix}${statSuffixMap[what] ?? 'Life'}`;
    const kwFlag = rawLineLower.startsWith('totems') ? KeywordFlag.Totem : KeywordFlag.Minion;
    return [makeMod(stat, modType, val, source, 0, kwFlag, tags, originalLine)];
  }
  if ((m = /^(?:minions|companions|allies in your presence) deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) damage(?:\s+with command skills)?$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const isCommand = /with command skills/i.test(coreText);
    const stat = isCommand
      ? 'MinionCommandDamage'
      : /^companions/i.test(coreText)
        ? 'CompanionDamage'
        : /^allies/i.test(coreText)
          ? 'AllyDamage'
          : 'MinionDamage';
    return [makeMod(stat, modType, val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^(minions|companions|totems) (?:have|gain) ([+-]?\d+(?:\.\d+)?)% to (chaos|fire|cold|lightning|all elemental|maximum fire|maximum cold|maximum lightning|maximum chaos|all maximum elemental) resistances?$/i.exec(coreText))) {
    const prefix = /^totems/i.test(m[1]!) ? 'Totem' : /^companions/i.test(m[1]!) ? 'Companion' : 'Minion';
    const val = Number(m[2]);
    const target = m[3]!.toLowerCase();
    const statMap: Record<string, string> = {
      chaos: `${prefix}ChaosResist`,
      fire: `${prefix}FireResist`,
      cold: `${prefix}ColdResist`,
      lightning: `${prefix}LightningResist`,
      'all elemental': `${prefix}ElementalResist`,
      'maximum fire': `${prefix}FireResistMax`,
      'maximum cold': `${prefix}ColdResistMax`,
      'maximum lightning': `${prefix}LightningResistMax`,
      'maximum chaos': `${prefix}ChaosResistMax`,
      'all maximum elemental': `${prefix}ElementalResistMax`,
    };
    const kwFlag = /^totems/i.test(m[1]!) ? KeywordFlag.Totem : KeywordFlag.Minion;
    return [makeMod(statMap[target]!, 'BASE', val, source, 0, kwFlag, tags, originalLine)];
  }
  if ((m = /^(minions|companions|totems) have (\d+(?:\.\d+)?)% additional physical damage reduction$/i.exec(coreText))) {
    const prefix = /^totems/i.test(m[1]!) ? 'Totem' : /^companions/i.test(m[1]!) ? 'Companion' : 'Minion';
    return [makeMod(`${prefix}PhysicalDamageReduction`, 'BASE', Number(m[2]), source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^minions revive (\d+(?:\.\d+)?)% (faster|slower)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'slower' ? -1 : 1);
    return [makeMod('MinionReviveSpeed', 'INC', val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^(?:minions|companions) gain (\d+(?:\.\d+)?)% damage as extra (physical|fire|cold|lightning|chaos) damage$/i.exec(coreText))) {
    const prefix = /^companions/i.test(coreText) ? 'Companion' : 'Minion';
    const elem = ELEMENT_MAP[m[2]!.toLowerCase()]!;
    return [makeMod(`${prefix}DamageGainAs${elem}`, 'BASE', Number(m[1]), source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^minions cause (\d+(?:\.\d+)?)% (increased|reduced) stun build-?up$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MinionStunBuildup', 'INC', val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^minions recoup (\d+(?:\.\d+)?)% of damage taken as life$/i.exec(coreText))) {
    return [makeMod('MinionLifeRecoup', 'BASE', Number(m[1]), source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+) to maximum number of summoned totems$/i.exec(coreText)) ||
      (m = /^temporary minion skills have ([+-]?\d+) to limit of minions summoned$/i.exec(coreText))) {
    const stat = /totems/i.test(coreText) ? 'ActiveTotemLimit' : 'TemporaryMinionLimit';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of damage from hits is taken from your (?:damageable companion's|nearest totem's) life before you$/i.exec(coreText))) {
    const stat = /totem/i.test(coreText) ? 'DamageTakenFromTotemLifePct' : 'DamageTakenFromCompanionLifePct';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^allies in your presence regenerate (\d+(?:\.\d+)?)% of your maximum life per second$/i.exec(coreText))) {
    return [makeMod('AllyLifeRegenPercent', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^minions have (\d+(?:\.\d+)?)% (increased|reduced) cooldown recovery rate for command skills$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MinionCommandCooldownRecovery', 'INC', val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) totem (life|placement speed|placement range)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const what = m[3]!.toLowerCase();
    const stat = what === 'life' ? 'TotemLife' : what === 'placement speed' ? 'TotemPlacementSpeed' : 'TotemPlacementRange';
    return [makeMod(stat, 'INC', val, source, 0, KeywordFlag.Totem, tags, originalLine)];
  }
  if ((m = /^(?:spells cast by totems|attacks used by totems|skills used by totems) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) (cast|attack|skill) speed$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const kind = m[3]!.toLowerCase();
    const flag = kind === 'cast' ? ModFlag.Cast : kind === 'attack' ? ModFlag.Attack : 0;
    return [makeMod('TotemSpeed', modType, val, source, flag, KeywordFlag.Totem, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 13. Shock / Ignite / Chill / Freeze / Electrocute / Ailments / Arcane Surge / Curse / Exposure
  // ---------------------------------------------------------------------------
  if ((m = /^(ignites|bleeding|poisons|damaging ailments)(?: you inflict)? deal damage (\d+(?:\.\d+)?)% (faster|slower)$/i.exec(coreText))) {
    const val = Number(m[2]) * (m[3]!.toLowerCase() === 'slower' ? -1 : 1);
    const kind = m[1]!.toLowerCase();
    const stat =
      kind === 'ignites'
        ? 'IgniteFaster'
        : kind === 'bleeding'
          ? 'BleedFaster'
          : kind === 'poisons'
            ? 'PoisonFaster'
            : 'DamagingAilmentFaster';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (shock|chill|ignite|bleed|bleeding|poison|ailment|elemental ailment|damaging ailment|non-damaging ailment) (?:effect|magnitude)$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) magnitude of (shock|chill|ignite|bleed|bleeding|poison|ailments|elemental ailments|damaging ailments|non-damaging ailments|jagged ground|daze) (?:you (?:inflict|create))?$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) magnitude of (jagged ground|daze)$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;
    const ailment = m[3]!.toLowerCase();
    if (ailment === 'shock') {
      return [makeMod('EnemyShockMagnitude', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (ailment === 'chill') {
      return [makeMod('EnemyChillMagnitude', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (ailment === 'ignite') {
      return [makeMod('AilmentMagnitude', modType, val, source, 0, KeywordFlag.Ignite, tags, originalLine)];
    }
    if (ailment === 'bleed' || ailment === 'bleeding') {
      return [makeMod('AilmentMagnitude', modType, val, source, 0, KeywordFlag.Bleed, tags, originalLine)];
    }
    if (ailment === 'poison') {
      return [makeMod('AilmentMagnitude', modType, val, source, 0, KeywordFlag.Poison, tags, originalLine)];
    }
    if (ailment === 'damaging ailment' || ailment === 'damaging ailments') {
      return [makeMod('DamagingAilmentMagnitude', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (ailment === 'non-damaging ailment' || ailment === 'non-damaging ailments') {
      return [makeMod('NonDamagingAilmentMagnitude', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (ailment === 'jagged ground' || ailment === 'daze') {
      return [makeMod(ailment === 'daze' ? 'DazeMagnitude' : 'JaggedGroundMagnitude', modType, val, source, 0, 0, tags, originalLine)];
    }
    return [
      makeMod('EnemyShockMagnitude', modType, val, source, 0, 0, tags, originalLine),
      makeMod('EnemyChillMagnitude', modType, val, source, 0, 0, tags, originalLine),
      makeMod('AilmentMagnitude', modType, val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) chance to (?:cause |inflict )?(shock|ignite|bleed|bleeding|poison)$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% chance to (?:cause |inflict )?(shock|ignite|bleed|bleeding|poison|impale)(?: on (?:spell )?hit)?$/i.exec(coreText)) ||
      (m = /^attacks have (\d+(?:\.\d+)?)% chance to (?:cause |inflict )?(bleed|bleeding|poison|ignite|maim|blind|impale)(?: on hit)?$/i.exec(coreText))) {
    const map: Record<string, string> = {
      shock: 'EnemyShockChance',
      ignite: 'EnemyIgniteChance',
      bleed: 'BleedChance',
      bleeding: 'BleedChance',
      poison: 'PoisonChance',
      impale: 'ImpaleChance',
      maim: 'MaimChance',
      blind: 'BlindChance',
    };
    if (/^attacks have/i.test(coreText)) {
      const val = Number(m[1]);
      const target = m[2]!.toLowerCase();
      return [makeMod(map[target]!, 'BASE', val, source, ModFlag.Attack, 0, tags, originalLine)];
    } else if (m.length === 4) {
      const rawVal = Number(m[1]);
      const kw = m[2]!.toLowerCase();
      const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
      const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
      const target = m[3]!.toLowerCase();
      return [makeMod(map[target]!, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
    } else {
      const val = Number(m[1]);
      const target = m[2]!.toLowerCase();
      const flag = /on spell hit/i.test(coreText) ? ModFlag.Spell : 0;
      return [makeMod(map[target]!, 'BASE', val, source, flag, 0, tags, originalLine)];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) chance to inflict ailments(?:\s+with\s+([a-z0-9\s-]+))?$/i.exec(coreText)) ||
      (m = /^attacks with one-handed weapons have (\d+(?:\.\d+)?)% (increased|reduced) chance to inflict ailments$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const scope = /^attacks with one-handed/i.test(coreText) ? 'one handed weapons' : m[3]?.toLowerCase();
    const resolved = scope ? resolveWeaponOrSkillScope(scope) : null;
    if (!scope || resolved) {
      const flags = or64(/^attacks/i.test(coreText) ? ModFlag.Attack : 0, resolved?.flags ?? 0);
      return [
        makeMod('EnemyShockChance', 'INC', val, source, flags, resolved?.keywordFlags ?? 0, tags, originalLine),
        makeMod('EnemyIgniteChance', 'INC', val, source, flags, resolved?.keywordFlags ?? 0, tags, originalLine),
        makeMod('BleedChance', 'INC', val, source, flags, resolved?.keywordFlags ?? 0, tags, originalLine),
        makeMod('PoisonChance', 'INC', val, source, flags, resolved?.keywordFlags ?? 0, tags, originalLine),
      ];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:shock chance|chance to shock)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('EnemyShockChance', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (shock|ignite|chill|freeze|ailment) duration(?: on enemies)?$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const target = m[3]!.toLowerCase();
    const map: Record<string, string> = {
      shock: 'EnemyShockDuration',
      ignite: 'EnemyIgniteDuration',
      chill: 'EnemyChillDuration',
      freeze: 'EnemyFreezeDuration',
      ailment: 'EnemyAilmentDuration',
    };
    return [makeMod(map[target]!, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(projectile|ballista|hazard|parry) )?(freeze|electrocute|stun|daze|pin|immobilisation) build-?up(?:\s+with\s+([a-z0-9\s-]+))?$/i.exec(coreText)) ||
      (m = /^parry has (\d+(?:\.\d+)?)% (increased|reduced) stun build-?up$/i.exec(coreText))) {
    if (/^parry has/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
      return [makeMod('ParryStunBuildup', 'INC', val, source, 0, 0, tags, originalLine)];
    }
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const preScope = m[3]?.toLowerCase();
    const target = m[4]!.toLowerCase();
    const postScope = m[5]?.toLowerCase();
    const resolved = postScope ? resolveWeaponOrSkillScope(postScope) : null;
    if (!postScope || resolved) {
      const map: Record<string, string> = {
        freeze: 'EnemyFreezeBuildup',
        electrocute: 'EnemyElectrocuteBuildup',
        stun: 'StunBuildup',
        daze: 'DazeBuildup',
        pin: 'PinBuildup',
        immobilisation: 'ImmobilisationBuildup',
      };
      const flags = or64(preScope === 'projectile' ? ModFlag.Projectile : 0, resolved?.flags ?? 0);
      const statPrefix = preScope === 'ballista' ? 'Ballista' : preScope === 'hazard' ? 'Hazard' : preScope === 'parry' ? 'Parry' : '';
      return [
        makeMod(
          `${statPrefix}${map[target]!}`,
          modType,
          rawVal * sign,
          source,
          flags,
          resolved?.keywordFlags ?? 0,
          resolved?.tags ? [...resolved.tags, ...tags] : tags,
          originalLine,
        ),
      ];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of arcane surge on you$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) arcane surge effect$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('ArcaneSurgeEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) flammability magnitude$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('EnemyFlammabilityMagnitude', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) slowing potency of debuffs on you$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('SlowPotencyOnSelf', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^debuffs you inflict have (\d+(?:\.\d+)?)% (increased|reduced) slow magnitude$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('EnemySlowMagnitude', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^debuffs on you expire (\d+(?:\.\d+)?)% (faster|slower)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'slower' ? -1 : 1);
    return [makeMod('DebuffExpiryRate', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:magnitude|effect) of (ignite|shock|chill|bleed|poison) on you$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const ail = m[3]!.charAt(0).toUpperCase() + m[3]!.slice(1).toLowerCase();
    return [makeMod(`Self${ail}Magnitude`, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:magnitude|effect) of (?:damaging ailments|ailments) on enemies$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) duration of damaging ailments on enemies$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const stat = /duration/i.test(coreText) ? 'DamagingAilmentDuration' : 'AilmentMagnitude';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:hits )?break (\d+(?:\.\d+)?)% (increased|reduced) armour(?:\s+on targets with ailments)?$/i.exec(coreText)) ||
      (m = /^break armour (?:on critical hit with spells )?equal to (\d+(?:\.\d+)?)% of (?:physical |hit )?damage dealt$/i.exec(coreText))) {
    if (/equal to/i.test(coreText)) {
      const flag = /with spells/i.test(coreText) ? ModFlag.Spell : 0;
      return [makeMod('ArmourBreakFromHitPct', 'BASE', Number(m[1]), source, flag, 0, tags, originalLine)];
    }
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const extraTags = /on targets with ailments/i.test(coreText)
      ? [{ type: 'ActorCondition' as const, actor: 'enemy', var: 'Ailment' }, ...tags]
      : tags;
    return [makeMod('ArmourBreak', 'INC', val, source, 0, 0, extraTags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (?:increased|reduced) armour break (?:taken)$/i.exec(coreText))) {
    const val = Number(m[1]) * (/reduced/i.test(coreText) ? -1 : 1);
    return [makeMod('SelfArmourBreak', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of fully broken armour$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FullyBrokenArmourEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance (?:to|for attack hits to) (daze|apply incision|blind enemies|hinder enemies|maim|impale)(?: on (?:hit|spell hit)(?: with (?:attacks|spells))?)?$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% chance to (?:gain )?(?:an? )?(volatility|additional remnant|endurance charge|frenzy charge|power charge)(?: (on kill|when you are stunned|when consuming corpses))?$/i.exec(coreText))) {
    if (/(volatility|remnant|charge)/i.test(m[2]!)) {
      const kind = m[2]!.toLowerCase();
      const stat =
        kind === 'volatility'
          ? 'VolatilityChance'
          : kind === 'additional remnant'
            ? 'AdditionalRemnantChance'
            : `Gain${kind.split(' ')[0]!.charAt(0).toUpperCase() + kind.split(' ')[0]!.slice(1)}ChargeChance`;
      return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
    }
    const val = Number(m[1]);
    const what = m[2]!.toLowerCase();
    const stat =
      what === 'daze'
        ? 'DazeChance'
        : what === 'apply incision'
          ? 'IncisionChance'
          : what === 'hinder enemies'
            ? 'HinderChance'
            : what === 'maim'
              ? 'MaimChance'
              : what === 'impale'
                ? 'ImpaleChance'
                : 'BlindChance';
    const flag = /spell/i.test(coreText) ? ModFlag.Spell : /attack/i.test(coreText) ? ModFlag.Attack : 0;
    return [makeMod(stat, 'BASE', val, source, flag, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) elemental ailment application$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('ElementalAilmentApplication', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance to build an additional combo on hit$/i.exec(coreText))) {
    return [makeMod('AdditionalComboChance', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance to create an additional remnant$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% chance to not destroy corpses when consuming corpses$/i.exec(coreText))) {
    const stat = /corpses/i.test(coreText) ? 'CorpseNotDestroyedChance' : 'AdditionalRemnantChance';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^remnants you create have (\d+(?:\.\d+)?)% (increased|reduced) effect$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('RemnantEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance that if you would gain (endurance|frenzy|power) charges, you instead gain up to (?:your )?(?:maximum (?:number of )?)?\2 charges$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% chance when you gain an? (endurance|frenzy|power) charge to gain an additional \2 charge$/i.exec(coreText))) {
    const ch = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase();
    const stat = /instead gain/i.test(coreText) ? `${ch}ChargeMaxGainChance` : `${ch}ChargeAdditionalChance`;
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (knockback distance|immobilisation buildup|parried debuff magnitude|blind effect|glory generation|effect of archon buffs on you|culling strike threshold|total power counted by warcries|parry damage|parry range|parry hit area of effect|effect of puppet master|withered magnitude|volatility explosion delay)$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) glory generation for banner skills$/i.exec(coreText)) ||
      (m = /^banner skills have (\d+(?:\.\d+)?)% (increased|reduced) (?:glory generation|aura magnitudes)$/i.exec(coreText)) ||
      (m = /^offering skills have (\d+(?:\.\d+)?)% (increased|reduced) buff effect$/i.exec(coreText))) {
    if (/^banner skills have/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
      const stat = /glory/i.test(coreText) ? 'BannerGloryGeneration' : 'BannerAuraEffect';
      return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
    }
    if (/^offering skills have/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
      return [makeMod('OfferingBuffEffect', 'INC', val, source, 0, 0, tags, originalLine)];
    }
    if (/for banner skills/i.test(coreText)) {
      const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
      return [makeMod('BannerGloryGeneration', 'INC', val, source, 0, 0, tags, originalLine)];
    }
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const statMap: Record<string, string> = {
      'knockback distance': 'KnockbackDistance',
      'immobilisation buildup': 'ImmobilisationBuildup',
      'parried debuff magnitude': 'ParriedDebuffMagnitude',
      'blind effect': 'BlindEffect',
      'glory generation': 'GloryGeneration',
      'effect of archon buffs on you': 'ArchonBuffEffect',
      'culling strike threshold': 'CullingStrikeThreshold',
      'total power counted by warcries': 'WarcryPowerCount',
      'parry damage': 'ParryDamage',
      'parry range': 'ParryRange',
      'parry hit area of effect': 'ParryAreaOfEffect',
      'effect of puppet master': 'PuppetMasterEffect',
      'withered magnitude': 'WitheredMagnitude',
      'volatility explosion delay': 'VolatilityDelay',
    };
    return [makeMod(statMap[m[3]!.toLowerCase()]!, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:meta skills gain|invocated skills have) (\d+(?:\.\d+)?)% (increased|reduced) (?:maximum )?energy$/i.exec(coreText)) ||
      (m = /^meta skills gain (\d+(?:\.\d+)?)% (more|less) energy$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    return [makeMod('MetaEnergyGain', modType, val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:buffs on you expire|inherent loss of rage is|archon recovery period expires) (\d+(?:\.\d+)?)% (faster|slower)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'slower' ? -1 : 1);
    const stat = /buffs/i.test(coreText)
      ? 'BuffExpiryRate'
      : /rage/i.test(coreText)
        ? 'RageLossRate'
        : 'ArchonRecoveryRate';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^inherent rage loss starts (\d+(?:\.\d+)?) seconds? later$/i.exec(coreText))) {
    return [makeMod('RageLossDelay', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^sealed skills have (\d+(?:\.\d+)?)% (increased|reduced) seal gain frequency$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('SealGainFrequency', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^hazards have (\d+(?:\.\d+)?)% chance to rearm after they are triggered$/i.exec(coreText))) {
    return [makeMod('HazardRearmChance', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^thorns damage has (\d+(?:\.\d+)?)% chance to ignore enemy armour$/i.exec(coreText))) {
    return [makeMod('ThornsIgnoreArmourChance', 'BASE', Number(m[1]), source, ModFlag.Thorns, 0, tags, originalLine)];
  }
  if ((m = /^(?:enemies blinded by you have|targets cursed by you have) (\d+(?:\.\d+)?)% (reduced|increased) (critical hit chance|life regeneration rate)$/i.exec(coreText)) ||
      (m = /^enemies frozen by you have ([+-]?\d+(?:\.\d+)?)% to cold resistance$/i.exec(coreText))) {
    if (/cold resistance/i.test(coreText)) {
      return [makeMod('FrozenEnemyColdResist', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
    }
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const stat = /crit/i.test(m[3]!) ? 'BlindedEnemyCritChance' : 'CursedEnemyLifeRegen';
    return [makeMod(stat, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain (\d+) rage (on melee hit|on melee axe hit|when hit by an enemy|when your hit ignites a target|on melee critical hit)$/i.exec(coreText))) {
    const cond = m[2]!.toLowerCase();
    const stat =
      cond === 'on melee hit'
        ? 'RageOnMeleeHit'
        : cond === 'when hit by an enemy'
          ? 'RageWhenHit'
          : 'RageOnHit';
    return [makeMod(stat, 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+) to maximum rage$/i.exec(coreText))) {
    return [makeMod('MaximumRage', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^remnants can be collected from (\d+(?:\.\d+)?)% further away$/i.exec(coreText))) {
    return [makeMod('RemnantPickupRange', 'INC', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of curses on you$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('SelfCurseEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:curse magnitudes|magnitudes of curses you inflict)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('CurseEffect', 'INC', val, source, 0, KeywordFlag.Curse, tags, originalLine)];
  }
  if ((m = /^(aura|mark) skills have (\d+(?:\.\d+)?)% (increased|reduced) (?:magnitudes|effect)$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of your mark skills$/i.exec(coreText))) {
    if (m.length === 4) {
      const val = Number(m[2]) * (m[3]!.toLowerCase() === 'reduced' ? -1 : 1);
      const isAura = m[1]!.toLowerCase() === 'aura';
      return [makeMod(isAura ? 'AuraEffect' : 'MarkEffect', 'INC', val, source, 0, isAura ? KeywordFlag.Aura : 0, tags, originalLine)];
    }
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MarkEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^you can apply (\d+|an?) additional curses?$/i.exec(coreText)) ||
      (m = /^enemies can have (\d+) additional curses?$/i.exec(coreText))) {
    const rawCount = m[1]!.toLowerCase();
    const val = rawCount === 'a' || rawCount === 'an' ? 1 : Number(rawCount);
    return [makeMod('EnemyCurseLimit', 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of(?: your)? curses$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) curse effect$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('CurseEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) accuracy rating(?:\s+with\s+([a-z0-9\s-]+))?$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const scope = m[3]?.toLowerCase();
    const resolved = scope ? resolveWeaponOrSkillScope(scope) : null;
    if (!scope || resolved) {
      return [makeMod('Accuracy', 'INC', val, source, resolved?.flags ?? 0, resolved?.keywordFlags ?? 0, tags, originalLine)];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (stun|freeze|ailment|elemental ailment) threshold$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const target = m[3]!.toLowerCase();
    const map: Record<string, string> = {
      stun: 'StunThreshold',
      freeze: 'FreezeThreshold',
      ailment: 'ElementalAilmentThreshold',
      'elemental ailment': 'ElementalAilmentThreshold',
    };
    return [makeMod(map[target]!, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+) to maximum (power|frenzy|endurance) charges$/i.exec(coreText))) {
    const val = Number(m[1]);
    const charge = m[2]!.charAt(0).toUpperCase() + m[2]!.slice(1).toLowerCase();
    return [makeMod(`${charge}ChargesMax`, 'BASE', val, source, 0, 0, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 14. Percentage Damage ("X% increased/reduced/more/less [Scope] Damage [with Hits/Spells/Attacks]")
  // ---------------------------------------------------------------------------
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(.*?) )?damage(?:\s+(with hits and ailments|with hits|with spells|with spells that cost life|with attacks|for spells|for attacks|with bows|with maces|with quarterstaves|with staves|with swords|with axes|with spears|with crossbows|with flails|with daggers|with claws|with wands|with talismans|with two handed weapons|with one handed weapons|with two handed melee weapons|with one handed melee weapons|with shields|with traps|with totems|with plant skills|with warcries|over time))?$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;

    const rawScope = (m[3] ?? '').trim();
    const suffix = (m[4] ?? '').toLowerCase();

    const scopeInfo = resolveDamageScope(rawScope);
    if (scopeInfo) {
      let flags = scopeInfo.flags;
      let keywordFlags = scopeInfo.keywordFlags;
      if (suffix === 'with hits') {
        flags = or64(flags, ModFlag.Hit);
      } else if (suffix === 'with hits and ailments') {
        flags = or64(flags, ModFlag.Hit, ModFlag.Ailment);
      } else if (suffix === 'with spells' || suffix === 'for spells') {
        flags = or64(flags, ModFlag.Spell);
      } else if (suffix === 'with spells that cost life') {
        flags = or64(flags, ModFlag.Spell);
        tags.unshift({ type: 'Condition', var: 'SkillCostsLife' });
      } else if (suffix === 'with attacks' || suffix === 'for attacks') {
        flags = or64(flags, ModFlag.Attack);
      } else if (suffix === 'with bows') {
        flags = or64(flags, ModFlag.Bow);
      } else if (suffix === 'with maces') {
        flags = or64(flags, ModFlag.Mace);
      } else if (suffix === 'with quarterstaves' || suffix === 'with staves') {
        flags = or64(flags, ModFlag.Staff);
      } else if (suffix === 'with swords') {
        flags = or64(flags, ModFlag.Sword);
      } else if (suffix === 'with axes') {
        flags = or64(flags, ModFlag.Axe);
      } else if (suffix === 'with spears') {
        flags = or64(flags, ModFlag.Spear);
      } else if (suffix === 'with crossbows') {
        flags = or64(flags, ModFlag.Crossbow);
      } else if (suffix === 'with flails') {
        flags = or64(flags, ModFlag.Flail);
      } else if (suffix === 'with daggers') {
        flags = or64(flags, ModFlag.Dagger);
      } else if (suffix === 'with claws') {
        flags = or64(flags, ModFlag.Claw);
      } else if (suffix === 'with wands') {
        flags = or64(flags, ModFlag.Wand);
      } else if (suffix === 'with talismans') {
        flags = or64(flags, ModFlag.Talisman);
      } else if (suffix === 'with two handed weapons') {
        flags = or64(flags, ModFlag.Weapon2H);
      } else if (suffix === 'with one handed weapons') {
        flags = or64(flags, ModFlag.Weapon1H);
      } else if (suffix === 'with two handed melee weapons') {
        flags = or64(flags, ModFlag.Weapon2H, ModFlag.WeaponMelee);
      } else if (suffix === 'with one handed melee weapons') {
        flags = or64(flags, ModFlag.Weapon1H, ModFlag.WeaponMelee);
      } else if (suffix === 'with totems') {
        keywordFlags = or64(keywordFlags, KeywordFlag.Totem);
      } else if (suffix === 'with warcries') {
        keywordFlags = or64(keywordFlags, KeywordFlag.Warcry);
      } else if (suffix === 'with traps') {
        keywordFlags = or64(keywordFlags, KeywordFlag.Trap);
      } else if (suffix === 'over time') {
        flags = or64(flags, ModFlag.Dot);
      }
      const allTags = [...(scopeInfo.tags ?? []), ...tags];
      return scopeInfo.modNames.map((modName) =>
        makeMod(modName, modType, val, source, flags, keywordFlags, allTags, originalLine),
      );
    }
  }

  // "(Spell/Attack/Channelling/Herald/Plant) Skills deal X% increased Damage" / "(Empowered/Ancestrally Boosted/Invocated) Spells/Attacks deal X% increased Damage"
  if ((m = /^(channelling|herald|totem|plant|banner|warcry|attack|spell|mark|offering) skills deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) damage$/i.exec(coreText)) ||
      (m = /^(empowered|ancestrally boosted|triggered|invocated) (attacks|spells) deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:spell |attack )?damage$/i.exec(coreText)) ||
      (m = /^(spells|attacks|projectiles|hits) deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(physical|lightning|cold|fire|chaos|elemental) )?damage with hits$/i.exec(coreText))) {
    if (/with hits$/i.test(coreText)) {
      const actorWord = m[1]!.toLowerCase();
      const rawVal = Number(m[2]);
      const kw = m[3]!.toLowerCase();
      const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
      const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
      const elemWord = (m[4] ?? '').toLowerCase();
      const actorFlag =
        actorWord === 'spells'
          ? ModFlag.Spell
          : actorWord === 'attacks'
            ? ModFlag.Attack
            : actorWord === 'projectiles'
              ? ModFlag.Projectile
              : ModFlag.Hit;
      const scopeInfo = resolveDamageScope(elemWord);
      if (scopeInfo) {
        return scopeInfo.modNames.map((modName) =>
          makeMod(modName, modType, rawVal * sign, source, or64(actorFlag, ModFlag.Hit, scopeInfo.flags), scopeInfo.keywordFlags, tags, originalLine),
        );
      }
    }
    if (m.length === 4) {
      const kind = m[1]!.toLowerCase();
      const kw = m[3]!.toLowerCase();
      const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
      const val = Number(m[2]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
      if (kind === 'attack' || kind === 'spell') {
        return [makeMod('Damage', modType, val, source, kind === 'attack' ? ModFlag.Attack : ModFlag.Spell, 0, tags, originalLine)];
      }
      const statMap: Record<string, string> = {
        channelling: 'ChannellingDamage',
        herald: 'HeraldDamage',
        totem: 'TotemDamage',
        plant: 'PlantDamage',
        banner: 'BannerDamage',
        warcry: 'WarcryDamage',
        mark: 'MarkDamage',
        offering: 'OfferingDamage',
      };
      return [makeMod(statMap[kind]!, modType, val, source, 0, 0, tags, originalLine)];
    }
    const prefix = m[1]!.toLowerCase();
    const kw = m[4]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[3]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const stat =
      prefix === 'empowered'
        ? 'EmpoweredAttackDamage'
        : prefix === 'ancestrally boosted'
          ? 'AncestralAttackDamage'
          : prefix === 'invocated'
            ? 'InvocatedSpellDamage'
            : 'TriggeredSpellDamage';
    const flag = m[2]!.toLowerCase() === 'attacks' ? ModFlag.Attack : ModFlag.Spell;
    return [makeMod(stat, modType, val, source, flag, 0, tags, originalLine)];
  }

  // "Deals X% more/less [Scope] Damage"
  if ((m = /^deals (\d+(?:\.\d+)?)% (more|less|increased|reduced) (?:(.*?) )?damage$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;
    const scopeInfo = resolveDamageScope(m[3] ?? '');
    if (scopeInfo) {
      return scopeInfo.modNames.map((modName) =>
        makeMod(modName, modType, val, source, scopeInfo.flags, scopeInfo.keywordFlags, tags, originalLine),
      );
    }
  }

  // "Damage with Hits is X% increased/more..." or "Spells deal X% increased/more Damage"
  if ((m = /^(spells|attacks|projectiles|hits) deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(physical|lightning|cold|fire|chaos|elemental) )?damage$/i.exec(coreText))) {
    const actorWord = m[1]!.toLowerCase();
    const rawVal = Number(m[2]);
    const kw = m[3]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const elemWord = (m[4] ?? '').toLowerCase();
    let flags = 0;
    if (actorWord === 'spells') flags = ModFlag.Spell;
    else if (actorWord === 'attacks') flags = ModFlag.Attack;
    else if (actorWord === 'projectiles') flags = ModFlag.Projectile;
    else if (actorWord === 'hits') flags = ModFlag.Hit;

    const scopeInfo = resolveDamageScope(elemWord);
    if (scopeInfo) {
      return scopeInfo.modNames.map((modName) =>
        makeMod(modName, modType, rawVal * sign, source, or64(flags, scopeInfo.flags), scopeInfo.keywordFlags, tags, originalLine),
      );
    }
  }

  if ((m = /^hits against you have (\d+(?:\.\d+)?)% (reduced|increased) critical damage bonus$/i.exec(coreText)) ||
      (m = /^(?:you )?take (\d+(?:\.\d+)?)% (reduced|increased) extra damage from critical (?:strikes|hits)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? 1 : -1);
    return [makeMod('CritExtraDamageReduction', 'BASE', val, source, 0, 0, tags, originalLine)];
  }

  return null;
}

/**
 * Parses a single human-readable modifier line into canonical PoB 2 Mod objects.
 * Ported from src/Modules/ModParser.lua @ bb52d6b.
 */
export function parseModLine(
  line: string,
  source = 'unknown',
): { mods: Mod[]; supported: boolean } {
  const cleaned = sanitizeModLine(line);
  if (!cleaned) {
    return { mods: [], supported: false };
  }

  const direct = parseSingleClause(cleaned, source, line);
  if (direct && direct.length > 0) {
    return { mods: direct, supported: true };
  }

  // Try splitting compound lines joined by ", and " or "; "
  if (cleaned.includes('; ')) {
    const parts = cleaned.split('; ').map((p) => p.trim()).filter(Boolean);
    const combined: Mod[] = [];
    for (const part of parts) {
      const sub = parseSingleClause(part, source, line);
      if (!sub) return { mods: [], supported: false };
      combined.push(...sub);
    }
    if (combined.length > 0) {
      return { mods: combined, supported: true };
    }
  }

  return { mods: [], supported: false };
}

/**
 * Parses an array of modifier lines into supported Mods and UnsupportedModLine diagnostics.
 * Ported from src/Modules/ModParser.lua @ bb52d6b.
 */
export function parseModLines(
  lines: string[],
  source = 'unknown',
): { mods: Mod[]; unsupported: UnsupportedModLine[] } {
  const mods: Mod[] = [];
  const unsupported: UnsupportedModLine[] = [];
  const flatLines: string[] = [];

  for (const rawLine of lines) {
    for (const sub of rawLine.split(/\r?\n/)) {
      const trimmed = sub.trim();
      if (trimmed) flatLines.push(trimmed);
    }
  }

  let i = 0;
  while (i < flatLines.length) {
    const subLine = flatLines[i]!;
    const res = parseModLine(subLine, source);
    if (res.supported) {
      mods.push(...res.mods);
      i += 1;
      continue;
    }
    if (i + 1 < flatLines.length) {
      const joinedRes = parseModLine(`${subLine} ${flatLines[i + 1]!}`, source);
      if (joinedRes.supported) {
        mods.push(...joinedRes.mods);
        i += 2;
        continue;
      }
    }
    unsupported.push({ line: subLine, source });
    i += 1;
  }

  return { mods, unsupported };
}
