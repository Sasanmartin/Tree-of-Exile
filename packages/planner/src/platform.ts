import type {
  Build,
  CalcSnapshot,
  ItemsPack,
  PassiveTreePack,
  SkillsPack,
} from '@poe2/core';

export interface SavedBuildSummary {
  id: string;
  name: string;
  classId: number;
  ascendancyId: string;
  level: number;
  updatedAt: string;
}

export interface GameRepository {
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

export interface CalcEngineAdapter {
  calculateBuild(
    build: Build,
    tree: PassiveTreePack,
    skills: SkillsPack,
    items?: ItemsPack,
  ): Promise<CalcSnapshot>;
}

export interface Platform {
  repo: GameRepository;
  builds: BuildStoreAdapter;
  clipboard: ClipboardAdapter;
  calc?: CalcEngineAdapter;
  getAssetUrl(relativePath: string): string;
  openExternal(url: string): void;
}
