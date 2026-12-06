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

function resolveDamageScope(rawScope: string): DamageScopeFlags | null {
  const s = rawScope.trim().toLowerCase().replace(/\s+/g, ' ');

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
  if (s === 'melee') {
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
  if (s === 'totem' || s === 'totems') {
    return { modNames: ['TotemDamage'], flags: 0, keywordFlags: KeywordFlag.Totem };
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
  if (s === 'hazard' || s === 'hazards') {
    return { modNames: ['HazardDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'grenade' || s === 'grenades') {
    return { modNames: ['GrenadeDamage'], flags: 0, keywordFlags: 0 };
  }
  if (s === 'minion' || s === 'companion') {
    return { modNames: ['MinionDamage'], flags: 0, keywordFlags: KeywordFlag.Minion };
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
      regex: /\s+if you(?:'ve| have) blocked recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'BlockedRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) been hit recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'BeenHitRecently' }),
    },
    {
      regex: /\s+if you haven't been stunned recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'StunnedRecently', neg: true }),
    },
    {
      regex: /\s+if you(?:'ve| have) consumed a power charge recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'ConsumedPowerChargeRecently' }),
    },
    {
      regex: /\s+if you(?:'ve| have) consumed an elemental infusion recently$/i,
      buildTag: () => ({ type: 'Condition', var: 'ConsumedElementalInfusionRecently' }),
    },
    {
      regex: /\s+(?:against|with hits against|for hits against) rare or unique enemies$/i,
      buildTag: () => ({ type: 'ActorCondition', actor: 'enemy', var: 'RareOrUnique' }),
    },
    {
      regex: /\s+for each elemental ailment on(?: the)? enemy$/i,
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
      regex: /\s+per (\d+) (?:maximum )?(strength|dexterity|intelligence|mana|life|energy shield|spirit)$/i,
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
  if (/^all damage(?: with hits)? contributes to shock(?: chance| magnitude)?$/i.test(coreText)) {
    return [makeMod('AllDamageShocks', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage(?: with hits)? contributes to chill(?: magnitude| build-?up)?$/i.test(coreText)) {
    return [makeMod('AllDamageChills', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage(?: with hits)? contributes to freeze(?: build-?up)?$/i.test(coreText)) {
    return [makeMod('AllDamageFreezes', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage(?: with hits)? contributes to ignite(?: chance| magnitude)?$/i.test(coreText) ||
      /^contributes to flammability and ignite magnitudes$/i.test(coreText)) {
    return [makeMod('AllDamageIgnites', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^all damage from you and allies in your presence$/i.test(coreText)) {
    return [makeMod('AllDamageIgnitesPresencePrefix', 'FLAG', true, source, 0, 0, tags, originalLine)];
  }
  if (/^hits against Enemies can apply an additional shock$/i.test(coreText) || /^can apply an additional shock$/i.test(coreText) || /^enemies you shock can have (\d+) additional shock$/i.test(coreText)) {
    m = /^enemies you shock can have (\d+) additional shock$/i.exec(coreText);
    const count = m ? Number(m[1]) : 1;
    return [makeMod('ShockStacks', 'BASE', count, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^enemies can be affected by (\d+) of your shocks at the same time$/i.exec(coreText))) {
    return [makeMod('ShockStacks', 'BASE', Number(m[1]) - 1, source, 0, 0, tags, originalLine)];
  }
  if (/^shocks you inflict spread to other enemies within [\d.]+ metres$/i.test(coreText)) {
    return [makeMod('ShockProliferation', 'FLAG', true, source, 0, 0, tags, originalLine)];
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
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (strength|dexterity|intelligence|attributes)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const target = m[3]!.toLowerCase();
    if (target === 'strength') {
      return [makeMod('Str', 'INC', val, source, 0, 0, tags, originalLine)];
    }
    if (target === 'dexterity') {
      return [makeMod('Dex', 'INC', val, source, 0, 0, tags, originalLine)];
    }
    if (target === 'intelligence') {
      return [makeMod('Int', 'INC', val, source, 0, 0, tags, originalLine)];
    }
    return [
      makeMod('Str', 'INC', val, source, 0, 0, tags, originalLine),
      makeMod('Dex', 'INC', val, source, 0, 0, tags, originalLine),
      makeMod('Int', 'INC', val, source, 0, 0, tags, originalLine),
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
  if ((m = /^gain deflection rating equal to (\d+(?:\.\d+)?)% of evasion rating$/i.exec(coreText))) {
    return [makeMod('DeflectionRatingFromEvasion', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain additional (stun|ailment) threshold equal to (\d+(?:\.\d+)?)% of maximum energy shield$/i.exec(coreText))) {
    const val = Number(m[2]);
    if (m[1]!.toLowerCase() === 'stun') {
      return [makeMod('StunThresholdFromES', 'BASE', val, source, 0, 0, tags, originalLine)];
    }
    return [
      makeMod(
        'AilmentThreshold',
        'BASE',
        1,
        source,
        0,
        0,
        [...tags, { type: 'PercentStat', stat: 'EnergyShield', percent: val }],
        originalLine,
      ),
    ];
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
  if ((m = /^\+?(\d+(?:\.\d+)?)% of armour also applies to (fire|cold|lightning|elemental) damage(?: taken(?: from hits)?)?$/i.exec(coreText))) {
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
  if ((m = /^(\d+(?:\.\d+)?)% of damage taken recouped as (life|mana|energy shield)$/i.exec(coreText))) {
    const val = Number(m[1]);
    const map: Record<string, string> = {
      life: 'LifeRecoup',
      mana: 'ManaRecoup',
      'energy shield': 'EnergyShieldRecoup',
    };
    return [makeMod(map[m[2]!.toLowerCase()]!, 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% of elemental damage taken recouped as energy shield$/i.exec(coreText))) {
    return [makeMod('ElementalEnergyShieldRecoup', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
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
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) reservation efficiency(?: of (herald|aura|minion) skills| of skills)?$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const scope = m[3]?.toLowerCase();
    const resTags = scope
      ? [{ type: 'SkillType' as const, skillType: scope === 'herald' ? SkillType.Herald : scope === 'aura' ? SkillType.Aura : SkillType.Minion }, ...tags]
      : tags;
    return [makeMod('ReservationEfficiency', 'INC', val, source, 0, 0, resTags, originalLine)];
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
    (m = /^(?:leeche?s?\s+)?(\d+(?:\.\d+)?)% of (?:(physical|fire|cold|lightning|chaos|elemental)\s+)?(attack\s+)?damage\s+(?:leeched\s+)?as (life|mana|energy shield)$/i.exec(coreText))
  ) {
    const val = Number(m[1]);
    const dmgWord = m[2] ? ELEMENT_MAP[m[2].toLowerCase()] ?? '' : '';
    const flags = m[3] ? ModFlag.Attack : 0;
    const resRaw = m[4]!.toLowerCase();
    const resName = resRaw === 'life' ? 'Life' : resRaw === 'mana' ? 'Mana' : 'EnergyShield';
    const modName = dmgWord ? `${dmgWord}Damage${resName}Leech` : `Damage${resName}Leech`;
    return [makeMod(modName, 'BASE', val, source, flags, 0, tags, originalLine)];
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
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) critical (?:hit|strike) chance(?:\s+for\s+(spells|attacks)|\s+with\s+(spells|attacks|lightning skills|cold skills|fire skills))?$/i.exec(coreText)) ||
      (m = /^(spells|attacks) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) critical (?:hit|strike) chance$/i.exec(coreText))) {
    let val: number;
    let kw: string;
    let scope: string | undefined;
    if (/^(spells|attacks) have/i.test(coreText)) {
      scope = m[1]!.toLowerCase();
      val = Number(m[2]);
      kw = m[3]!.toLowerCase();
    } else {
      val = Number(m[1]);
      kw = m[2]!.toLowerCase();
      scope = (m[3] ?? m[4])?.toLowerCase();
    }
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    let flags = 0;
    let keywordFlags = 0;
    if (scope === 'spells') flags = ModFlag.Spell;
    else if (scope === 'attacks') flags = ModFlag.Attack;
    else if (scope === 'lightning skills') keywordFlags = KeywordFlag.Lightning;
    else if (scope === 'cold skills') keywordFlags = KeywordFlag.Cold;
    else if (scope === 'fire skills') keywordFlags = KeywordFlag.Fire;
    return [makeMod('CritChance', modType, val * sign, source, flags, keywordFlags, tags, originalLine)];
  }
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to critical (?:hit|strike) chance(?:\s+for\s+(spells|attacks))?$/i.exec(coreText)) ||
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
    const flags = scope === 'spells' ? ModFlag.Spell : scope === 'attacks' ? ModFlag.Attack : 0;
    return [makeMod('CritChance', 'BASE', val, source, flags, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(spell|attack) )?critical(?: hit| strike)? (?:damage bonus|spell damage bonus|attack damage bonus|damage|multiplier)(?:\s+for\s+(spells|attacks|spell damage|attack damage))?$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const phrase = coreText.toLowerCase();
    let flags = 0;
    if (phrase.includes('spell') || m[3]?.toLowerCase() === 'spell' || m[4]?.toLowerCase().startsWith('spell')) flags = ModFlag.Spell;
    else if (phrase.includes('attack') || m[3]?.toLowerCase() === 'attack' || m[4]?.toLowerCase().startsWith('attack')) flags = ModFlag.Attack;
    return [makeMod('CritMultiplier', modType, rawVal * sign, source, flags, 0, tags, originalLine)];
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
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (cast|attack|skill|action|movement|projectile|crossbow reload|reload|warcry) speed(?:\s+with\s+(bows|crossbows|maces|quarterstaves|staves|swords|axes|spears|daggers|claws))?$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;
    const speedType = m[3]!.toLowerCase();
    const wpn = m[4]?.toLowerCase();
    const wpnFlagMap: Record<string, number> = {
      bows: ModFlag.Bow,
      crossbows: ModFlag.Crossbow,
      maces: ModFlag.Mace,
      quarterstaves: ModFlag.Staff,
      staves: ModFlag.Staff,
      swords: ModFlag.Sword,
      axes: ModFlag.Axe,
      spears: ModFlag.Spear,
      daggers: ModFlag.Dagger,
      claws: ModFlag.Claw,
    };
    const wpnFlag = wpn ? (wpnFlagMap[wpn] ?? 0) : 0;
    if (speedType === 'cast') {
      return [makeMod('Speed', modType, val, source, or64(ModFlag.Cast, wpnFlag), 0, tags, originalLine)];
    }
    if (speedType === 'attack') {
      return [makeMod('Speed', modType, val, source, or64(ModFlag.Attack, wpnFlag), 0, tags, originalLine)];
    }
    if (speedType === 'skill') {
      return [makeMod('Speed', modType, val, source, wpnFlag, 0, tags, originalLine)];
    }
    if (speedType === 'action') {
      return [makeMod('ActionSpeed', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (speedType === 'movement') {
      return [makeMod('MovementSpeed', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (speedType === 'projectile') {
      return [makeMod('ProjectileSpeed', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (speedType === 'crossbow reload' || speedType === 'reload') {
      return [makeMod('ReloadSpeed', modType, val, source, 0, 0, tags, originalLine)];
    }
    if (speedType === 'warcry') {
      return [makeMod('WarcrySpeed', modType, val, source, 0, KeywordFlag.Warcry, tags, originalLine)];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) movement speed penalty from using skills(?: while moving)?$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MovementSpeedPenaltyWhileUsingSkills', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) attack and cast speed(?:\s+with\s+(lightning|cold|fire|chaos|physical) skills)?$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const val = rawVal * sign;
    const elemKw = m[3] ? ELEMENT_KEYWORD_FLAG[ELEMENT_MAP[m[3].toLowerCase()]!] ?? 0 : 0;
    return [
      makeMod('Speed', modType, val, source, ModFlag.Attack, elemKw, tags, originalLine),
      makeMod('Speed', modType, val, source, ModFlag.Cast, elemKw, tags, originalLine),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(warcry|grenade) )?cooldown recovery rate(?:\s+for\s+(grenade) skills)?$/i.exec(coreText))) {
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
  if ((m = /^(?:skills|spells|attacks|bow attacks)?\s*fire an additional projectile$/i.exec(coreText))) {
    return [makeMod('ProjectileCount', 'BASE', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(?:skills|spells|attacks|bow attacks)?\s*fire (\d+) additional projectiles$/i.exec(coreText))) {
    return [makeMod('ProjectileCount', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^projectiles pierce an additional target$/i.exec(coreText))) {
    return [makeMod('PierceCount', 'BASE', 1, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^projectiles pierce (\d+) additional targets$/i.exec(coreText))) {
    return [makeMod('PierceCount', 'BASE', Number(m[1]), source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance for projectiles to pierce enemies$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced) pierce chance$/i.exec(coreText))) {
    const val = m[2]?.toLowerCase() === 'reduced' ? -Number(m[1]) : Number(m[1]);
    return [makeMod('PierceChance', 'BASE', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(presence) )?area of effect(?:\s+(?:of|for|with)\s+(spells|attacks|curses|auras))?$/i.exec(coreText)) ||
      (m = /^(spell|attack|curse|aura|warcry|banner) skills have (\d+(?:\.\d+)?)% (increased|reduced|more|less) area of effect$/i.exec(coreText))) {
    let rawVal: number;
    let kw: string;
    let scope: string | undefined;
    if (/^(spell|attack|curse|aura|warcry|banner) skills have/i.test(coreText)) {
      scope = m[1]!.toLowerCase();
      rawVal = Number(m[2]);
      kw = m[3]!.toLowerCase();
    } else {
      rawVal = Number(m[1]);
      kw = m[2]!.toLowerCase();
      scope = (m[3] ?? m[4])?.toLowerCase();
    }
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    let flags = 0;
    let keywordFlags = 0;
    let stat = 'AreaOfEffect';
    if (scope === 'spell' || scope === 'spells') flags = ModFlag.Spell;
    else if (scope === 'attack' || scope === 'attacks') flags = ModFlag.Attack;
    else if (scope === 'curse' || scope === 'curses') keywordFlags = KeywordFlag.Curse;
    else if (scope === 'aura' || scope === 'auras') keywordFlags = KeywordFlag.Aura;
    else if (scope === 'warcry') keywordFlags = KeywordFlag.Warcry;
    else if (scope === 'presence') stat = 'PresenceAreaOfEffect';
    return [makeMod(stat, modType, rawVal * sign, source, flags, keywordFlags, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (skill effect|bleeding|poison|curse|power charge|frenzy charge|endurance charge|archon buff|minion|elemental infusion) duration$/i.exec(coreText))) {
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

  // Minions, Companions & Totems
  if ((m = /^(?:minions|companions) have (\d+(?:\.\d+)?)% (increased|reduced|more|less) maximum life$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const stat = /^companions/i.test(coreText) ? 'CompanionLife' : 'MinionLife';
    return [makeMod(stat, modType, val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^(?:minions|companions|allies in your presence) deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) damage$/i.exec(coreText))) {
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const val = Number(m[1]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
    const stat = /^companions/i.test(coreText)
      ? 'CompanionDamage'
      : /^allies/i.test(coreText)
        ? 'AllyDamage'
        : 'MinionDamage';
    return [makeMod(stat, modType, val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^(?:minions|companions) have (\d+(?:\.\d+)?)% (increased|reduced) (?:attack|attack and cast|cast) speed$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MinionSpeed', 'INC', val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^(?:minions|companions) have (\d+(?:\.\d+)?)% (increased|reduced) area of effect$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MinionAreaOfEffect', 'INC', val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^minions have ([+-]?\d+(?:\.\d+)?)% to (chaos|all elemental) resistances?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const target = m[2]!.toLowerCase();
    return [
      makeMod(
        target === 'chaos' ? 'MinionChaosResist' : 'MinionElementalResist',
        'BASE',
        val,
        source,
        0,
        KeywordFlag.Minion,
        tags,
        originalLine,
      ),
    ];
  }
  if ((m = /^minions have (\d+(?:\.\d+)?)% (increased|reduced) cooldown recovery rate for command skills$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MinionCommandCooldownRecovery', 'INC', val, source, 0, KeywordFlag.Minion, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) totem (life|placement speed)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const stat = m[3]!.toLowerCase() === 'life' ? 'TotemLife' : 'TotemPlacementSpeed';
    return [makeMod(stat, 'INC', val, source, 0, KeywordFlag.Totem, tags, originalLine)];
  }
  if ((m = /^(?:spells cast by totems|attacks used by totems) have (\d+(?:\.\d+)?)% (increased|reduced) (cast|attack) speed$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const flag = m[3]!.toLowerCase() === 'cast' ? ModFlag.Cast : ModFlag.Attack;
    return [makeMod('TotemSpeed', 'INC', val, source, flag, KeywordFlag.Totem, tags, originalLine)];
  }

  // ---------------------------------------------------------------------------
  // 13. Shock / Ignite / Chill / Freeze / Electrocute / Ailments / Arcane Surge / Curse / Exposure
  // ---------------------------------------------------------------------------
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (shock|chill|ignite|bleed|bleeding|poison|ailment|elemental ailment) (?:effect|magnitude)$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) magnitude of (shock|chill|ignite|bleed|bleeding|poison|ailments|elemental ailments) you inflict$/i.exec(coreText))) {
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
    return [
      makeMod('EnemyShockMagnitude', modType, val, source, 0, 0, tags, originalLine),
      makeMod('EnemyChillMagnitude', modType, val, source, 0, 0, tags, originalLine),
      makeMod('AilmentMagnitude', modType, val, source, 0, 0, tags, originalLine),
    ];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) chance to (?:cause |inflict )?(shock|ignite|bleed|bleeding|poison)$/i.exec(coreText)) ||
      (m = /^(\d+(?:\.\d+)?)% chance to (?:cause |inflict )?(shock|ignite|bleed|bleeding|poison)(?: on hit)?$/i.exec(coreText)) ||
      (m = /^attacks have (\d+(?:\.\d+)?)% chance to (?:cause |inflict )?(bleed|bleeding|poison|ignite)(?: on hit)?$/i.exec(coreText))) {
    const map: Record<string, string> = {
      shock: 'EnemyShockChance',
      ignite: 'EnemyIgniteChance',
      bleed: 'BleedChance',
      bleeding: 'BleedChance',
      poison: 'PoisonChance',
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
      return [makeMod(map[target]!, 'BASE', val, source, 0, 0, tags, originalLine)];
    }
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) chance to inflict ailments$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [
      makeMod('EnemyShockChance', 'INC', val, source, 0, 0, tags, originalLine),
      makeMod('EnemyIgniteChance', 'INC', val, source, 0, 0, tags, originalLine),
      makeMod('BleedChance', 'INC', val, source, 0, 0, tags, originalLine),
      makeMod('PoisonChance', 'INC', val, source, 0, 0, tags, originalLine),
    ];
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
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (freeze|electrocute|stun|daze|pin) build-?up$/i.exec(coreText))) {
    const rawVal = Number(m[1]);
    const kw = m[2]!.toLowerCase();
    const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
    const sign = kw === 'reduced' || kw === 'less' ? -1 : 1;
    const target = m[3]!.toLowerCase();
    const map: Record<string, string> = {
      freeze: 'EnemyFreezeBuildup',
      electrocute: 'EnemyElectrocuteBuildup',
      stun: 'StunBuildup',
      daze: 'DazeBuildup',
      pin: 'PinBuildup',
    };
    return [makeMod(map[target]!, modType, rawVal * sign, source, 0, 0, tags, originalLine)];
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
  if ((m = /^break (\d+(?:\.\d+)?)% (increased|reduced) armour$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('ArmourBreak', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) effect of fully broken armour$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('FullyBrokenArmourEffect', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% chance (?:to|for attack hits to) (daze|apply incision|blind enemies)(?: on hit)?$/i.exec(coreText))) {
    const val = Number(m[1]);
    const what = m[2]!.toLowerCase();
    const stat = what === 'daze' ? 'DazeChance' : what === 'apply incision' ? 'IncisionChance' : 'BlindChance';
    return [makeMod(stat, 'BASE', val, source, /attack/i.test(coreText) ? ModFlag.Attack : 0, 0, tags, originalLine)];
  }
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (knockback distance|immobilisation buildup|parried debuff magnitude|blind effect|glory generation|effect of archon buffs on you)$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    const statMap: Record<string, string> = {
      'knockback distance': 'KnockbackDistance',
      'immobilisation buildup': 'ImmobilisationBuildup',
      'parried debuff magnitude': 'ParriedDebuffMagnitude',
      'blind effect': 'BlindEffect',
      'glory generation': 'GloryGeneration',
      'effect of archon buffs on you': 'ArchonBuffEffect',
    };
    return [makeMod(statMap[m[3]!.toLowerCase()]!, 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^meta skills gain (\d+(?:\.\d+)?)% (increased|reduced) energy$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('MetaEnergyGain', 'INC', val, source, 0, 0, tags, originalLine)];
  }
  if ((m = /^gain (\d+) rage (on melee hit|when hit by an enemy)$/i.exec(coreText))) {
    const stat = /melee hit/i.test(m[2]!) ? 'RageOnMeleeHit' : 'RageWhenHit';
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
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) accuracy rating$/i.exec(coreText))) {
    const val = Number(m[1]) * (m[2]!.toLowerCase() === 'reduced' ? -1 : 1);
    return [makeMod('Accuracy', 'INC', val, source, 0, 0, tags, originalLine)];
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
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:(.*?) )?damage(?:\s+(with hits and ailments|with hits|with spells|with attacks|for spells|for attacks|with bows|with maces|with quarterstaves|with staves|with swords|with axes|with spears|with crossbows|with flails|with daggers|with claws|with wands|with two handed weapons|with one handed weapons|with shields|with traps|with totems|with plant skills|over time))?$/i.exec(coreText))) {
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
      } else if (suffix === 'with two handed weapons') {
        flags = or64(flags, ModFlag.Weapon2H);
      } else if (suffix === 'with one handed weapons') {
        flags = or64(flags, ModFlag.Weapon1H);
      } else if (suffix === 'with totems') {
        keywordFlags = or64(keywordFlags, KeywordFlag.Totem);
      } else if (suffix === 'over time') {
        flags = or64(flags, ModFlag.Dot);
      }
      const allTags = [...(scopeInfo.tags ?? []), ...tags];
      return scopeInfo.modNames.map((modName) =>
        makeMod(modName, modType, val, source, flags, keywordFlags, allTags, originalLine),
      );
    }
  }

  // "(Spell/Attack/Channelling/Herald/Plant) Skills deal X% increased Damage" / "(Empowered/Ancestrally Boosted) Attacks deal X% increased Damage"
  if ((m = /^(channelling|herald|totem|plant|banner|warcry) skills deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) damage$/i.exec(coreText)) ||
      (m = /^(empowered|ancestrally boosted|triggered) (attacks|spells) deal (\d+(?:\.\d+)?)% (increased|reduced|more|less) (?:spell |attack )?damage$/i.exec(coreText))) {
    if (m.length === 4) {
      const kind = m[1]!.toLowerCase();
      const kw = m[3]!.toLowerCase();
      const modType: ModType = kw === 'more' || kw === 'less' ? 'MORE' : 'INC';
      const val = Number(m[2]) * (kw === 'reduced' || kw === 'less' ? -1 : 1);
      const statMap: Record<string, string> = {
        channelling: 'ChannellingDamage',
        herald: 'HeraldDamage',
        totem: 'TotemDamage',
        plant: 'PlantDamage',
        banner: 'BannerDamage',
        warcry: 'WarcryDamage',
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

  for (const rawLine of lines) {
    // A single string might contain newline-separated lines
    const subLines = rawLine.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (const subLine of subLines) {
      const res = parseModLine(subLine, source);
      if (res.supported) {
        mods.push(...res.mods);
      } else {
        unsupported.push({
          line: subLine,
          source,
        });
      }
    }
  }

  return { mods, unsupported };
}
