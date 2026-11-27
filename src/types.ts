export type ModuleStatus = 'unchanged' | 'added' | 'modified' | 'deleted' | 'impacted';

export interface EntityInfo {
  name: string;
  kind: 'component' | 'hook' | 'route' | 'function' | 'class' | 'type' | 'const';
  exported?: boolean;
  params?: string[];
  doc?: string;
  file?: string;
}

export interface SkeletonModule {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  description: string;
  fileCount: number;
  files: string[];
  lineCount: number;
  inDegree: number;
  outDegree: number;
  roleSummary: string;
  capabilities: string[];
  externalDeps: string[];
  entities: EntityInfo[];
}

export interface SkeletonEdge {
  id: string;
  source: string;
  target: string;
  weight: number;
  fileLinks: Array<{ from: string; to: string }>;
}

export interface ProjectSkeleton {
  projectName: string;
  repoRoot: string;
  totalFiles: number;
  totalModules: number;
  modules: SkeletonModule[];
  edges: SkeletonEdge[];
}

export interface ChangeBullet {
  type: 'added' | 'modified' | 'removed' | 'edge-added' | 'edge-removed' | 'capability';
  text: string;
}

export interface ModuleChangeDetail {
  moduleId: string;
  moduleName: string;
  status: 'added' | 'modified' | 'deleted';
  fileChanges: Array<{
    path: string;
    status: string;
    beforeLines: number;
    afterLines: number;
  }>;
  upstreamModules: Array<{ id: string; name: string; hop: number }>;
  entitiesDelta: {
    added: EntityInfo[];
    removed: EntityInfo[];
    modified: Array<EntityInfo & { beforeParams?: string[]; afterParams?: string[]; paramChanged?: boolean }>;
  };
  beforeSummary: string;
  afterSummary: string;
  bullets: ChangeBullet[];
  impactSummary: string;
  riskLevel: 'low' | 'medium' | 'high';
  checkTip?: string;
  aiEnhanced?: boolean;
}

export interface ChangesReport {
  gitAvailable: boolean;
  mode: string;
  commit?: string | null;
  label: string;
  changedFileCount: number;
  changedModules: Record<string, ModuleChangeDetail>;
  impactedModuleIds: string[];
  overallSummary: string;
}

export interface CommitSummary {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  relativeDate: string;
}

export interface AnalysisResponse {
  skeleton: ProjectSkeleton;
  changes: ChangesReport;
  commits: CommitSummary[];
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}
