/**
 * Supported package managers
 */
export type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun';

/**
 * Package.json structure (partial)
 */
export interface PackageJson {
  name?: string;
  version?: string;
  type?: 'module' | 'commonjs';
  main?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  workspaces?: string[] | { packages: string[] };
  scripts?: Record<string, string>;
}

/**
 * Workspace information
 */
export interface WorkspaceInfo {
  isMonorepo: boolean;
  workspaceRoot: string | null;
  packageRoot: string;
  workspaceType: 'pnpm' | 'yarn' | 'npm' | 'lerna' | null;
}

/**
 * Project context discovered by CLI
 */
export interface ProjectContext {
  cwd: string;
  packageRoot: string;
  packageJson: PackageJson;
  packageJsonPath: string;
  packageManager: PackageManager;
  lockfilePath: string | null;
  workspace: WorkspaceInfo;
  hasTypeScript: boolean;
  isEsm: boolean;
}

/**
 * Existing instrumentation file detection
 */
export interface InstrumentationFile {
  path: string;
  isCliOwned: boolean;
  sections: InstrumentationSection[];
}

/**
 * Section markers in instrumentation file
 */
export type InstrumentationSection =
  | 'BACKEND'
  | 'PLUGINS'
  | 'SUBSCRIBERS'
  | 'BACKEND_CONFIG'
  | 'SUBSCRIBERS_CONFIG'
  | 'PLUGIN_INIT';

/**
 * Configuration detection result
 */
export interface ConfigDetection {
  found: boolean;
  type: 'cli-owned' | 'user-created' | 'autotel-yaml' | 'none';
  path: string | null;
  instrumentationFile: InstrumentationFile | null;
}

/**
 * Global CLI options
 */
export interface GlobalOptions {
  cwd: string;
  dryRun: boolean;
  noInstall: boolean;
  printInstallCmd: boolean;
  verbose: boolean;
  quiet: boolean;
  workspaceRoot: boolean;
}

/**
 * Init command options
 */
export interface InitOptions extends GlobalOptions {
  yes: boolean;
  preset?: string;
  force: boolean;
  // Detection-driven flow flags
  noDetect: boolean;
  detectOnly: boolean;
  /** Path to a pre-built InitPlan JSON. Skips detection. */
  plan?: string;
  /** Stdin if "-" else path to a JSON plan/overrides. */
  input?: string;
  /** Consent to read .env / .env.local for backend detection. */
  scanEnv: boolean;
  // Agent-native I/O flags
  json: boolean;
  outputFile?: string;
  noSecrets: boolean;
  noInteractive: boolean;
}

/**
 * Doctor command options
 */
export interface DoctorOptions extends GlobalOptions {
  json: boolean;
  fix: boolean;
  listChecks: boolean;
  envFile?: string;
  /** Also report which capture surfaces this project can observe. */
  capture: boolean;
}

/**
 * Add command options
 */
export interface AddOptions extends GlobalOptions {
  list: boolean;
  yes: boolean;
  force: boolean;
  json: boolean;
}

/**
 * Map command options
 */
export interface MapOptions extends GlobalOptions {
  /** Inspect one entry point by route path or file path. */
  entry?: string;
  /** Override framework detection. */
  framework?: string;
  /** A module default-exporting the project's own route adapter. */
  adapter?: string;
  /** Show every entry point as a check matrix. */
  all: boolean;
  /** Exit 1 when the global score is below this threshold. */
  minScore?: string;
  /** Compare against a committed map: a path, `git:<ref>`, or `true`. */
  baseline?: string | boolean;
  /**
   * Exit 1 when the committed `autotel.map.json` no longer matches the code.
   * Never writes the map.
   */
  check?: boolean;
  /** With a baseline, exit 1 when a new entry point's trace check fails. */
  requireTraceOnNew?: boolean;
  /** Write `autotel.map.json`. */
  write: boolean;
  json: boolean;
  /** `human` (default), `json` (same as `--json`), or `github` (workflow annotations). */
  format?: string;
  /** Most annotations `--format github` emits. */
  limit?: string;
  outputFile?: string;
}

/**
 * Codemod trace command options
 */
export interface CodemodTraceOptions extends GlobalOptions {
  path: string;
  namePattern?: string;
  skip?: string[];
  printFiles?: boolean;
}
