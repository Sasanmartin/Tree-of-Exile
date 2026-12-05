import type { PassiveNode } from '@poe2/core';

export type NodeTypeToken = 'keystone' | 'notable' | 'socket' | 'small' | 'attribute';

export interface NodeQueryClause {
  textTerms: string[];
  typeFilter?: NodeTypeToken;
  allocFilter?: boolean;
}

export interface ParsedNodeQuery {
  isEmpty: boolean;
  orClauses: NodeQueryClause[];
}

function splitOrSegments(input: string): string[] {
  const segments: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === '|' && !inQuotes) {
      segments.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  segments.push(current);
  return segments;
}

function tokenizeClause(segment: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

const TYPE_ALIASES: Record<string, NodeTypeToken> = {
  'type:keystone': 'keystone',
  'is:keystone': 'keystone',
  'type:notable': 'notable',
  'is:notable': 'notable',
  'type:socket': 'socket',
  'type:jewel': 'socket',
  'is:socket': 'socket',
  'type:small': 'small',
  'type:normal': 'small',
  'type:attribute': 'attribute',
  'type:attr': 'attribute',
};

const ALLOC_ALIASES: Record<string, boolean> = {
  'alloc:true': true,
  'alloc:yes': true,
  'is:allocated': true,
  'alloc:false': false,
  'alloc:no': false,
  'is:unallocated': false,
};

export function parseNodeQuery(rawQuery: string): ParsedNodeQuery {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { isEmpty: true, orClauses: [] };
  }

  const orClauses: NodeQueryClause[] = [];

  for (const segment of splitOrSegments(trimmed)) {
    const tokens = tokenizeClause(segment);
    const clause: NodeQueryClause = { textTerms: [] };

    for (const rawToken of tokens) {
      const lower = rawToken.toLowerCase();
      const mappedType = TYPE_ALIASES[lower];
      if (mappedType) {
        clause.typeFilter = mappedType;
        continue;
      }

      const mappedAlloc = ALLOC_ALIASES[lower];
      if (mappedAlloc !== undefined) {
        clause.allocFilter = mappedAlloc;
        continue;
      }

      if (lower.length > 0) {
        clause.textTerms.push(lower);
      }
    }

    if (
      clause.textTerms.length > 0 ||
      clause.typeFilter !== undefined ||
      clause.allocFilter !== undefined
    ) {
      orClauses.push(clause);
    }
  }

  if (orClauses.length === 0) {
    return { isEmpty: true, orClauses: [] };
  }

  return { isEmpty: false, orClauses };
}

function matchesTypeFilter(node: PassiveNode, typeFilter: NodeTypeToken): boolean {
  const isKeystone = node.type === 'Keystone' || Boolean(node.isKeystone);
  const isNotable = node.type === 'Notable' || Boolean(node.isNotable);
  const isSocket = node.type === 'Socket' || Boolean(node.isJewelSocket);
  const isAttribute = Boolean(node.isAttribute);

  switch (typeFilter) {
    case 'keystone':
      return isKeystone;
    case 'notable':
      return isNotable;
    case 'socket':
      return isSocket;
    case 'attribute':
      return isAttribute;
    case 'small':
      return !isKeystone && !isNotable && !isSocket && !isAttribute;
  }
}

export function matchesNodeQuery(
  node: PassiveNode,
  parsed: ParsedNodeQuery,
  allocatedSet: ReadonlySet<number>,
): boolean {
  if (parsed.isEmpty) {
    return true;
  }

  const nameLower = node.name.toLowerCase();
  const typeLower = node.type.toLowerCase();
  const ascLower = (node.ascendancyName ?? '').toLowerCase();
  const idStr = String(node.id);
  const statsLower = node.stats.map((s) => s.toLowerCase());

  return parsed.orClauses.some((clause) => {
    if (clause.typeFilter && !matchesTypeFilter(node, clause.typeFilter)) {
      return false;
    }
    if (clause.allocFilter !== undefined && allocatedSet.has(node.id) !== clause.allocFilter) {
      return false;
    }

    for (const term of clause.textTerms) {
      const matchedTerm =
        nameLower.includes(term) ||
        typeLower.includes(term) ||
        ascLower.includes(term) ||
        idStr === term ||
        statsLower.some((s) => s.includes(term));
      if (!matchedTerm) {
        return false;
      }
    }

    return true;
  });
}

function getNodeSortRank(node: PassiveNode): number {
  if (node.type === 'Keystone' || node.isKeystone) return 0;
  if (node.type === 'Notable' || node.isNotable) return 1;
  if (node.type === 'Socket' || node.isJewelSocket) return 2;
  return 3;
}

export function sortMatchedNodes(nodes: readonly PassiveNode[]): PassiveNode[] {
  return [...nodes].sort((a, b) => {
    const rankDiff = getNodeSortRank(a) - getNodeSortRank(b);
    if (rankDiff !== 0) return rankDiff;
    const nameDiff = a.name.localeCompare(b.name);
    if (nameDiff !== 0) return nameDiff;
    return a.id - b.id;
  });
}
