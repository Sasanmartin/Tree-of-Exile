import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BOUNDARY_RULES,
  inspectSource,
  runBoundaryLint,
  stripCommentsPreserveLines,
} from './check-boundaries.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function getRule(name: string) {
  const rule = BOUNDARY_RULES.find((r) => r.name === name);
  if (!rule) {
    throw new Error(`Missing boundary rule: ${name}`);
  }
  return rule;
}

describe('scripts/check-boundaries.mjs', () => {
  it('strips comments while preserving line numbers and string literals', () => {
    const source = [
      "// import '@tauri-apps/api/app';",
      '/* multi-line',
      "   import 'next/dynamic'; */",
      'const msg = "import x from \'@tauri-apps/plugin-fs\'";',
      "import { something } from '@tauri-apps/plugin-fs';",
    ].join('\n');

    const stripped = stripCommentsPreserveLines(source);
    expect(stripped.split('\n')).toHaveLength(5);

    const plannerRule = getRule('packages/planner');
    const filePath = path.join(REPO_ROOT, 'packages/planner/src/Example.tsx');
    const { violations } = inspectSource(source, filePath, plannerRule);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      file: 'packages/planner/src/Example.tsx',
      line: 5,
      rule: 'packages/planner',
    });
  });

  it('catches static, side-effect, dynamic, CommonJS, and new Worker() violations in packages/planner', () => {
    const plannerRule = getRule('packages/planner');
    const filePath = path.join(REPO_ROOT, 'packages/planner/src/BadPlanner.tsx');

    const source = [
      "import { readText } from '@tauri-apps/plugin-clipboard-manager';",
      "export { default as NextDynamic } from 'next/dynamic';",
      "import 'next/head';",
      "const fsMod = import('node:fs');",
      "const osMod = require('node:os');",
      "const w = new Worker('/calcWorker.js');",
    ].join('\n');

    const { isTestFile, violations } = inspectSource(source, filePath, plannerRule);
    expect(isTestFile).toBe(false);
    expect(violations.map((v) => v.line)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('respects test-only exemptions while preserving hard framework boundaries', () => {
    const plannerRule = getRule('packages/planner');
    const plannerTestPath = path.join(REPO_ROOT, 'packages/planner/src/sample.test.ts');
    const plannerTestSource = [
      "import { readFileSync } from 'node:fs';",
      "const w = new Worker('/calc.js');",
      "import { invoke } from '@tauri-apps/api/core';",
    ].join('\n');

    const plannerRes = inspectSource(plannerTestSource, plannerTestPath, plannerRule);
    expect(plannerRes.isTestFile).toBe(true);
    expect(plannerRes.violations.map((v) => v.line)).toEqual([2, 3]);

    const coreRule = getRule('packages/core');
    const coreTestPath = path.join(REPO_ROOT, 'packages/core/src/core.test.ts');
    const coreRuntimePath = path.join(REPO_ROOT, 'packages/core/src/runtime.ts');
    const coreSource = [
      "import { decodePob2Build } from '@poe2/pob2';",
      "import React from 'react';",
    ].join('\n');

    // Test file allows @poe2/pob2 but still forbids react
    expect(inspectSource(coreSource, coreTestPath, coreRule).violations.map((v) => v.line)).toEqual([2]);
    // Runtime file forbids both @poe2/pob2 and react
    expect(inspectSource(coreSource, coreRuntimePath, coreRule).violations.map((v) => v.line)).toEqual([1, 2]);
  });

  it('forbids UI/shell dependencies inside packages/pob2', () => {
    const pob2Rule = getRule('packages/pob2');
    const filePath = path.join(REPO_ROOT, 'packages/pob2/src/codec.ts');
    const source = [
      "import { useState } from 'react';",
      "import { PlannerApp } from '@poe2/planner';",
      "import { readFile } from '@tauri-apps/plugin-fs';",
    ].join('\n');

    const { violations } = inspectSource(source, filePath, pob2Rule);
    expect(violations.map((v) => v.line)).toEqual([1, 2, 3]);
  });

  it('passes across all live repository source and test files with zero violations', () => {
    const report = runBoundaryLint();
    expect(report.runtimeFiles).toBeGreaterThan(0);
    expect(report.testFiles).toBeGreaterThan(0);
    expect(report.violations).toEqual([]);
  });
});
