/* Generated from packages/contracts/schema.json. Run npm run contracts:generate. */

export type ConfidenceTag = "EXTRACTED" | "INFERRED" | "AMBIGUOUS";
export type ShimPath =
  | "CLAUDE.md"
  | "AGENTS.md"
  | ".cursor/rules/codebase.mdc"
  | ".continue/rules/codebase.md"
  | ".claude/skills/codebase-exploring/SKILL.md"
  | ".claude/skills/codebase-debugging/SKILL.md"
  | ".claude/skills/codebase-impact-analysis/SKILL.md"
  | ".claude/skills/codebase-refactoring/SKILL.md"
  | ".claude/skills/codebase-onboarding/SKILL.md"
  | ".claude-plugin/plugin.json";

export interface RepositorySnapshot {
  repo: Repo;
  stats: Stats;
  confidence: ConfidenceCounts;
  nodes: GraphNode[];
  edges: GraphEdge[];
  hotpaths: Hotpath[];
  archaeology: Archaeology;
  files: FileDetail[];
  artifacts: Artifact[];
  warnings: string[];
  shimExport?: ShimExport;
}
export interface Repo {
  id: string;
  url: string;
  owner: string;
  name: string;
  defaultBranch: string;
  analyzedCommit: string;
  analyzedAt: string;
  engineVersion: string;
  origin: "live" | "fixture";
  historyLimit: number;
  historyTruncated: boolean;
  /**
   * Scope of historyLimit. Clone depth is not an exact total commit cap.
   */
  historyLimitKind?: "clone_depth" | "fixture_commits";
}
export interface Stats {
  supportedSourceFiles: number;
  sourceDefinitions: number;
  graphSymbolNodes: number;
  /**
   * Count of all Commit nodes in the engine graph, independent of the limited recent commit list.
   */
  commits: number;
  languages: LanguageCount[];
  /**
   * Legacy name: inventory files absent from the exported File nodes. May include ignored files; does not establish language support.
   */
  unsupportedFiles: number;
}
export interface LanguageCount {
  name: string;
  count: number;
}
export interface ConfidenceCounts {
  EXTRACTED: number;
  INFERRED: number;
  AMBIGUOUS: number;
}
export interface GraphNode {
  id: string;
  kind: string;
  name: string;
  path: string | null;
  language: string | null;
  centrality: number | null;
  symbolKind?: string | null;
  /**
   * Engine line value; zero means unknown in the verified fixture, not a reliable source span.
   */
  lineStart?: number | null;
  lineEnd?: number | null;
}
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: string;
  confidence: ConfidenceTag;
  evidence: string | null;
}
export interface Hotpath {
  id: string;
  name: string;
  path: string;
  language: string;
  callers: number;
  confidence: ConfidenceCounts;
}
export interface Archaeology {
  available: boolean;
  historyLimit: number;
  historyTruncated: boolean;
  churn: Churn[];
  authors: AuthorShare[];
  commits: Commit[];
  coChanges: CoChange[];
  warnings: string[];
  commitTotal?: number;
  commitsTruncated?: boolean;
  fileHistoryCoverage?: {
    graphFiles: number;
    queriedFiles: number;
    availableFiles: number;
  };
}
export interface Churn {
  path: string;
  commits: number;
}
export interface AuthorShare {
  name: string;
  commits: number;
  sharePercent: number;
}
export interface Commit {
  sha: string;
  date: string;
  author: string;
  message: string;
  filesTouchedCount?: number | null;
}
export interface CoChange {
  source: string;
  target: string;
  sharedCommits: number;
  confidence: ConfidenceTag;
}
export interface FileDetail {
  path: string;
  language: string | null;
  /**
   * Legacy flag: a file has an exported engine File node. False does not by itself prove an unsupported language. Directory entries use true.
   */
  supported: boolean;
  symbols: GraphNode[];
  imports: Relationship[];
  dependents: Relationship[];
  history: FileHistory;
  /**
   * API projection of actual outgoing DEFINES relationships from this File node. Optional for stored snapshot compatibility; absence never implies an EXTRACTED tag.
   */
  definitions?: Relationship[];
}
export interface Relationship {
  nodeId: string;
  name: string;
  path: string | null;
  kind: string;
  confidence: ConfidenceTag;
}
export interface FileHistory {
  available: boolean;
  totalCommits: number;
  authors: AuthorShare[];
  busFactor: number | null;
  coChanges: FileCoChange[];
  commits: Commit[];
  unavailableReason?: "not_exported" | "no_history_in_window" | null;
  defectProximity?: number | null;
  defectCommits?: number | null;
  recentCommitsTruncated?: boolean;
}
export interface FileCoChange {
  path: string;
  sharedCommits: number;
  confidence: ConfidenceTag;
}
export interface Artifact {
  name: string;
  markdown: string;
  /**
   * Legacy field name for wrapper capture time, or saved-fixture capture date. See timestampSource; not a claimed engine timestamp.
   */
  generatedAt: string;
  engineVersion: string;
  timestampSource?: "wrapper_capture" | "fixture_capture_day";
  analyzedCommit?: string;
}
export interface ShimExport {
  /**
   * @maxItems 10
   */
  files:
    | []
    | [GeneratedShim]
    | [GeneratedShim, GeneratedShim]
    | [GeneratedShim, GeneratedShim, GeneratedShim]
    | [GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim]
    | [GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim]
    | [GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim]
    | [GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim, GeneratedShim]
    | [
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim
      ]
    | [
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim
      ]
    | [
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim,
        GeneratedShim
      ];
  skippedExisting: ShimPath[];
  missing: ShimPath[];
  capturedAt: string;
  engineVersion: string;
  source: "worker" | "fixture_probe";
}
export interface GeneratedShim {
  path: ShimPath;
  content: string;
}
export interface User {
  id: string;
  login: string;
  avatarUrl: string | null;
}
export interface Session {
  user: User | null;
  githubConfigured: boolean;
  localMode: boolean;
}
export interface ErrorDetail {
  code: string;
  message: string;
  hint: string;
}
export interface ApiErrorResponse {
  error: ErrorDetail;
}
export interface HealthResponse {
  status: "ok";
}
export interface JobStep {
  key: string;
  label: string;
  state: "pending" | "active" | "done" | "failed";
}
export interface Job {
  id: string;
  repoId: string;
  repoName: string;
  url: string;
  state: "queued" | "running" | "completed" | "failed" | "cancelled";
  steps: JobStep[];
  startedAt: string | null;
  finishedAt: string | null;
  elapsedSeconds: number;
  error: ErrorDetail | null;
}
export interface FileEntry {
  path: string;
  name: string;
  kind: "file" | "directory";
  /**
   * Legacy flag: a file has an exported engine File node. False does not by itself prove an unsupported language. Directory entries use true.
   */
  supported: boolean;
}
export interface Summary {
  repo: Repo;
  stats: Stats;
  confidence: ConfidenceCounts;
  topHotpaths: Hotpath[];
  warnings: string[];
}
export interface Graph {
  /**
   * @maxItems 1000
   */
  nodes: GraphNode[];
  /**
   * @maxItems 2000
   */
  edges: GraphEdge[];
  totalNodes: number;
  totalEdges: number;
  truncated: boolean;
  nodeLimit: number;
  edgeLimit: number;
}
export interface NodeDetail {
  node: GraphNode;
  /**
   * This page of outgoing IMPORTS and CALLS in the stored code graph.
   *
   * @maxItems 100
   */
  imports: Relationship[];
  /**
   * This page of incoming IMPORTS and CALLS in the stored code graph.
   *
   * @maxItems 100
   */
  dependents: Relationship[];
  confidence: ConfidenceCounts;
  importsTotal: number;
  dependentsTotal: number;
  importsPage: number;
  dependentsPage: number;
  pageSize: number;
}
export interface HotpathDetail {
  /**
   * @maxItems 100
   */
  callers: Relationship[];
  /**
   * @maxItems 100
   */
  callees: Relationship[];
  /**
   * @maxItems 100
   */
  commits: Commit[];
  symbol: Hotpath;
  historyAvailable: boolean;
  historyUnavailableReason: "not_exported" | "no_history_in_window" | null;
  historyTotalCommits: number;
  /**
   * Null for legacy snapshots with unknown list completeness.
   */
  recentCommitsTruncated: boolean | null;
  pageSize: number;
  callersTotal: number;
  callersPage: number;
  calleesTotal: number;
  calleesPage: number;
  commitsTotal: number;
  commitsPage: number;
}
export interface GithubRepo {
  id: string;
  name: string;
  fullName: string;
  url: string;
  description: string | null;
}
export interface RecentJobs {
  items: Job[];
  total: number;
  page: number;
  pageSize: number;
}
export interface GithubRepos {
  items: GithubRepo[];
  total: number;
  page: number;
  pageSize: number;
}
export interface AccountRepository {
  id: string;
  name: string;
  url: string;
  analyzedAt: string | null;
  state: "analyzed" | "queued" | "running" | "failed" | "cancelled";
  commits: number;
  files: number;
  symbols: number;
}
export interface AccountActivity {
  date: string;
  count: number;
}
export interface AccountSummary {
  repositories: AccountRepository[];
  repositoryTotal: number;
  analyzedRepositories: number;
  commits: number;
  files: number;
  symbols: number;
  activity: AccountActivity[];
}
export interface Hotpaths {
  items: Hotpath[];
  total: number;
  page: number;
  pageSize: number;
}
export interface AnalyzeResponse {
  jobId: string;
  repoId: string;
}
export interface Files {
  items: FileEntry[];
}
export interface AnalyzeRequest {
  url: string;
}
export interface OkResponse {
  ok: true;
}
export interface DemoResponse {
  repoId: string;
}
export interface ArtifactBundle {
  artifactNames: string[];
  shimPaths: ShimPath[];
  shimStatus: "captured" | "not_captured";
  skippedExistingPaths: ShimPath[];
  missingShimPaths: ShimPath[];
  engineVersion: string;
  analyzedCommit: string;
  shimCapturedAt: string | null;
  shimSource: "worker" | "fixture_probe" | null;
}
