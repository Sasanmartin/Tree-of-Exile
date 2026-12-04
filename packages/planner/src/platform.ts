import type {
  Build,
  CalcSnapshot,
  GameData,
  ItemsPack,
  NodeDeltaCandidate,
  NodeDeltaReport,
  NodeDeltaResult,
  PassiveTreePack,
  SkillsPack,
} from '@poe2/core';

export type {
  GameData,
  NodeDeltaCandidate,
  NodeDeltaReport,
  NodeDeltaResult,
};

export interface SavedBuildSummary {
  id: string;
  name: string;
  classId: number;
  ascendancyId: string;
  level: number;
  updatedAt: string;
}

export interface GameRepository {
  loadPack?(version: string): Promise<GameData>;
  loadTreePack(treeVersion: string): Promise<PassiveTreePack>;
  loadSkillsPack?(version: string): Promise<SkillsPack>;
  loadItemsPack?(version: string): Promise<ItemsPack>;
}

export interface BuildStoreAdapter {
  list(): Promise<SavedBuildSummary[]>;
  load(id: string): Promise<Build | null>;
  save(id: string, build: Build): Promise<SavedBuildSummary>;
  remove(id: string): Promise<void>;
}

export interface ClipboardAdapter {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}

export class CalcSupersededError extends Error {
  readonly code = 'CALC_SUPERSEDED';

  constructor(message = 'Calculation superseded by a newer build update') {
    super(message);
    this.name = 'CalcSupersededError';
  }
}

export function isCalcSupersededError(err: unknown): boolean {
  if (err instanceof CalcSupersededError) return true;
  if (typeof err === 'object' && err !== null) {
    const record = err as { name?: unknown; code?: unknown };
    return (
      record.name === 'CalcSupersededError' ||
      record.code === 'CALC_SUPERSEDED'
    );
  }
  return false;
}

export interface CalcEngineAdapter {
  calculateBuild(
    build: Build,
    tree: PassiveTreePack,
    skills: SkillsPack,
    items?: ItemsPack,
  ): Promise<CalcSnapshot>;
  calculateBatch?(
    builds: Build[],
    tree: PassiveTreePack,
    skills: SkillsPack,
    items?: ItemsPack,
  ): Promise<CalcSnapshot[]>;
  calculateNodeDeltas?(
    build: Build,
    candidates: NodeDeltaCandidate[],
    tree: PassiveTreePack,
    skills: SkillsPack,
    items?: ItemsPack,
  ): Promise<NodeDeltaReport>;
  dispose?(): void;
}

export interface Platform {
  repo: GameRepository;
  builds: BuildStoreAdapter;
  clipboard: ClipboardAdapter;
  calc?: CalcEngineAdapter;
  getAssetUrl(relativePath: string): string;
  openExternal(url: string): void;
  fetchShareLink?(url: string): Promise<string>;
  getShareableWebUrl?(shareCode: string): string;
}
