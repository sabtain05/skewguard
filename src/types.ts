export type SkewKind =
  | "webpack"
  | "turbopack"
  | "vite"
  | "safari-mime"
  | "server-action"
  | "dynamic-import"
  | "asset-load"
  | "build-id";

export type SkewSource =
  | "error"
  | "unhandledrejection"
  | "vite:preloadError"
  | "fetch-header"
  | "manual";

export type SkewMode = "auto-reload" | "prompt";

export interface SkewMatchInput {
  message: string;
  name?: string;
  url?: string;
}

export interface SkewMatch {
  kind: SkewKind;
  message: string;
  url?: string;
}

export interface SkewEvent {
  kind: SkewKind;
  message: string;
  url?: string;
  source: SkewSource;
  timestamp: number;
  willReload: boolean;
  budgetExhausted: boolean;
  preservedFields: number;
}

export interface SkewPromptContext {
  event: SkewEvent;
  reload: () => boolean;
  dismiss: () => void;
}

export type SkewMatcher = (input: SkewMatchInput) => SkewKind | null | undefined;

export interface SkewGuardOptions {
  maxReloadsPerWindow?: number;
  windowMs?: number;
  preserveFormState?: boolean;
  formStateTtlMs?: number;
  mode?: SkewMode;
  storageKeyPrefix?: string;
  cacheBustParam?: string | false;
  buildIdHeader?: string | string[];
  initialBuildId?: string;
  interceptNavigationOnStale?: boolean;
  customMatchers?: SkewMatcher[];
  onSkewDetected?: (event: SkewEvent) => void;
  onReloadBlocked?: (event: SkewEvent) => void;
  onPrompt?: (context: SkewPromptContext) => void;
  onFormRestored?: (count: number) => void;
  reload?: (targetUrl: string) => void;
  storage?: Storage;
  window?: Window;
  document?: Document;
  now?: () => number;
}

export interface SkewGuardHandle {
  destroy: () => void;
  isStale: () => boolean;
  triggerRecovery: (
    reason?: Partial<Pick<SkewEvent, "kind" | "message" | "url">>
  ) => boolean;
  restoreFormState: () => number;
  resetBudget: () => void;
  getReloadCount: () => number;
}
