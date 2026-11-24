#!/usr/bin/env node
/**
 * Architectural boundary linter for the PoE 2 Build Planner monorepo.
 *
 * Enforces package isolation rules across:
 *   - packages/planner/src/**: forbid @tauri-apps/*, next/*, node:*, new Worker(
 *   - packages/core/src/**:    forbid react, react-dom, @poe2/planner, @poe2/pob2, @tauri-apps/*, next/*
 *   - packages/pob2/src/**:    forbid react, react-dom, @poe2/planner, @tauri-apps/*, next/*
 *
 * Vitest test files (*.test.* / *.spec.*) run in Node (`environment: 'node'`) and
 * may use `node:*` built-ins (or `@poe2/pob2` in core integration tests), while
 * runtime framework boundaries (@tauri-apps/*, next/*, react, new Worker() in
 * planner) are still enforced everywhere.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts']);
const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx|mts|cts)$/i;

/**
 * Package boundary rules.
 * `forbiddenPackages` matches exact package names or `<pkg>/*` subpaths.
 * `forbiddenPrefixes` matches any specifier starting with the prefix.
 */
const BOUNDARY_RULES = [
  {
    name: 'packages/planner',
    root: path.join(REPO_ROOT, 'packages/planner/src'),
    forbiddenPackages: [],
    forbiddenPrefixes: ['@tauri-apps/', 'next/', 'node:'],
    forbidNewWorker: true,
    allowInTests: {
      prefixes: ['node:'],
      packages: [],
    },
  },
  {
    name: 'packages/core',
    root: path.join(REPO_ROOT, 'packages/core/src'),
    forbiddenPackages: ['react', 'react-dom', '@poe2/planner', '@poe2/pob2'],
    forbiddenPrefixes: ['@tauri-apps/', 'next/'],
    forbidNewWorker: false,
    allowInTests: {
      prefixes: [],
      packages: ['@poe2/pob2'],
    },
  },
  {
    name: 'packages/pob2',
    root: path.join(REPO_ROOT, 'packages/pob2/src'),
    forbiddenPackages: ['react', 'react-dom', '@poe2/planner'],
    forbiddenPrefixes: ['@tauri-apps/', 'next/'],
    forbidNewWorker: false,
    allowInTests: {
      prefixes: [],
      packages: [],
    },
  },
];

function walkSourceFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      results.push(...walkSourceFiles(fullPath));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Replaces JS/TS comments (`// ...` and `/* ... *\/`) with spaces while
 * preserving newlines and string/template literals so line numbers stay exact.
 */
function stripCommentsPreserveLines(source) {
  const out = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // String literals ('...' or "...")
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out.push(ch);
      i++;
      while (i < len) {
        const c = source[i];
        out.push(c);
        if (c === '\\' && i + 1 < len) {
          i++;
          out.push(source[i]);
          i++;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }

    // Template literals (`...`) — preserve verbatim (simplifies escaping)
    if (ch === '`') {
      out.push(ch);
      i++;
      while (i < len) {
        const c = source[i];
        out.push(c);
        if (c === '\\' && i + 1 < len) {
          i++;
          out.push(source[i]);
          i++;
          continue;
        }
        i++;
        if (c === '`') break;
      }
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      out.push(' ', ' ');
      i += 2;
      while (i < len && source[i] !== '\n') {
        out.push(' ');
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < len) {
        if (source[i] === '*' && source[i + 1] === '/') {
          out.push(' ', ' ');
          i += 2;
          break;
        }
        out.push(source[i] === '\n' ? '\n' : ' ');
        i++;
      }
      continue;
    }

    out.push(ch);
    i++;
  }

  return out.join('');
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function matchesPackage(specifier, pkg) {
  return specifier === pkg || specifier.startsWith(`${pkg}/`);
}

function checkForbiddenSpecifier(specifier, rule, isTestFile) {
  for (const prefix of rule.forbiddenPrefixes) {
    if (specifier.startsWith(prefix)) {
      if (isTestFile && rule.allowInTests.prefixes.includes(prefix)) {
        return null;
      }
      return `forbidden import prefix "${prefix}*" (${specifier})`;
    }
  }

  for (const pkg of rule.forbiddenPackages) {
    if (matchesPackage(specifier, pkg)) {
      if (isTestFile && rule.allowInTests.packages.includes(pkg)) {
        return null;
      }
      return `forbidden package import "${pkg}" (${specifier})`;
    }
  }

  return null;
}

export {
  BOUNDARY_RULES,
  checkForbiddenSpecifier,
  inspectFile,
  inspectSource,
  runBoundaryLint,
  stripCommentsPreserveLines,
};

function inspectSource(source, filePath, rule) {
  const code = stripCommentsPreserveLines(source);
  const isTestFile = TEST_FILE_RE.test(filePath);
  const relPath = path.relative(REPO_ROOT, filePath).replace(/\\/g, '/');
  const violations = [];

  // 1a. Static ES import / export ... from '...' (never crosses ; or quotes)
  const fromImportRe =
    /(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?[^;'"]*\bfrom\s*(['"])([^'"]+)\1/g;
  for (const match of code.matchAll(fromImportRe)) {
    const specifier = match[2];
    const reason = checkForbiddenSpecifier(specifier, rule, isTestFile);
    if (reason) {
      const specifierOffset = match[0].lastIndexOf(specifier);
      const line = lineNumberAt(code, (match.index ?? 0) + Math.max(0, specifierOffset));
      violations.push({ file: relPath, line, rule: rule.name, reason });
    }
  }

  // 1b. Side-effect ES import '...'
  const sideEffectImportRe = /(?:^|[;\n])\s*import\s+(['"])([^'"]+)\1/g;
  for (const match of code.matchAll(sideEffectImportRe)) {
    const specifier = match[2];
    const reason = checkForbiddenSpecifier(specifier, rule, isTestFile);
    if (reason) {
      const specifierOffset = match[0].lastIndexOf(specifier);
      const line = lineNumberAt(code, (match.index ?? 0) + Math.max(0, specifierOffset));
      violations.push({ file: relPath, line, rule: rule.name, reason });
    }
  }

  // 2. Dynamic import('...')
  const dynamicImportRe = /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
  for (const match of code.matchAll(dynamicImportRe)) {
    const specifier = match[2];
    const reason = checkForbiddenSpecifier(specifier, rule, isTestFile);
    if (reason) {
      const line = lineNumberAt(code, match.index ?? 0);
      violations.push({ file: relPath, line, rule: rule.name, reason });
    }
  }

  // 3. CommonJS require('...')
  const requireRe = /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
  for (const match of code.matchAll(requireRe)) {
    const specifier = match[2];
    const reason = checkForbiddenSpecifier(specifier, rule, isTestFile);
    if (reason) {
      const line = lineNumberAt(code, match.index ?? 0);
      violations.push({ file: relPath, line, rule: rule.name, reason });
    }
  }

  // 4. Direct `new Worker(` construction
  if (rule.forbidNewWorker) {
    const newWorkerRe = /\bnew\s+Worker\s*\(/g;
    for (const match of code.matchAll(newWorkerRe)) {
      const line = lineNumberAt(code, match.index ?? 0);
      violations.push({
        file: relPath,
        line,
        rule: rule.name,
        reason: 'forbidden `new Worker(` call (must delegate via Platform calcPool/calc)',
      });
    }
  }

  violations.sort((a, b) => a.line - b.line);
  return { isTestFile, violations };
}

function inspectFile(filePath, rule) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return inspectSource(raw, filePath, rule);
}

function runBoundaryLint(rules = BOUNDARY_RULES) {
  let runtimeFiles = 0;
  let testFiles = 0;
  const violations = [];

  for (const rule of rules) {
    const files = walkSourceFiles(rule.root);
    for (const filePath of files) {
      const { isTestFile, violations: fileViolations } = inspectFile(filePath, rule);
      if (isTestFile) {
        testFiles++;
      } else {
        runtimeFiles++;
      }
      violations.push(...fileViolations);
    }
  }

  return { runtimeFiles, testFiles, violations };
}

function main() {
  const { runtimeFiles, testFiles, violations } = runBoundaryLint();

  if (violations.length > 0) {
    console.error(`Boundary lint failed with ${violations.length} violation(s):\n`);
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}: [${v.rule}] ${v.reason}`);
    }
    console.error('');
    process.exit(1);
  }

  console.log(
    `Boundary lint passed: ${runtimeFiles} runtime + ${testFiles} test file(s) checked across packages/planner, packages/core, packages/pob2 — 0 violations.`,
  );
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main();
}
