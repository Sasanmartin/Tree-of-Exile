export interface BoundaryRule {
  name: string;
  root: string;
  forbiddenPackages: string[];
  forbiddenPrefixes: string[];
  forbidNewWorker: boolean;
  allowInTests: {
    prefixes: string[];
    packages: string[];
  };
}

export interface BoundaryViolation {
  file: string;
  line: number;
  rule: string;
  reason: string;
}

export const BOUNDARY_RULES: BoundaryRule[];

export function stripCommentsPreserveLines(source: string): string;

export function checkForbiddenSpecifier(
  specifier: string,
  rule: BoundaryRule,
  isTestFile: boolean,
): string | null;

export function inspectSource(
  source: string,
  filePath: string,
  rule: BoundaryRule,
): { isTestFile: boolean; violations: BoundaryViolation[] };

export function inspectFile(
  filePath: string,
  rule: BoundaryRule,
): { isTestFile: boolean; violations: BoundaryViolation[] };

export function runBoundaryLint(rules?: BoundaryRule[]): {
  runtimeFiles: number;
  testFiles: number;
  violations: BoundaryViolation[];
};
