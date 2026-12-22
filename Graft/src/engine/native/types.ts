/** The "native" section of a language pack. Commands are always argument lists, never shell strings. */
export interface NativePreset { command: string; flags?: string[]; libs?: string[] }

export interface NativeProject {
  /** Path of the program's entry file, e.g. "src/main.rs". */
  entry: string;
  /** Put functions in their own file. `declare` lines go in the entry file, `prefix` before each definition. */
  functions?: { path: string; declare?: string[]; prefix?: string; header?: string[] };
  /** Extra files such as manifests, as lines of text. {name} is the project name. */
  files?: Record<string, string[]>;
  name?: string;
}

export interface NativeConfig {
  /** Choices offered in the Run panel; the first is the default. */
  presets: NativePreset[];
  /** Arguments of the build step. Present = compiled. Placeholders: {flags} {entry} {sources} {output} {libs}. */
  build?: string[];
  /** Interpreted: arguments for the command. Compiled: arguments for the built program. */
  run?: string[];
  /** What the build produces, when the build arguments do not use {output}. */
  artifact?: string;
  timeoutSecs?: number;
  buildTimeoutSecs?: number;
  /** Which error line to jump to; "last" suits tracebacks. */
  errorLine?: 'first' | 'last';
  project?: NativeProject;
}

/** What the person can change in the Run panel. */
export interface RunSettings { command: string; flags: string; libs: string; compiled: boolean; timeout: number }

export interface ProjectFile { path: string; content: string }
export interface RunStep { program: string; args: string[] }
export interface RunRequest {
  files: ProjectFile[];
  build: RunStep | null;
  /** program = null means "run the artifact". */
  run: { program: string | null; args: string[] };
  artifact: string | null;
  stdin: string;
  timeoutSecs: number;
  buildTimeoutSecs: number;
}
export interface RunResult { stage: 'compile' | 'run'; code: number | null; stdout: string; stderr: string }
