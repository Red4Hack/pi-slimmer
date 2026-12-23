import type { Config } from "../store/config.ts";

// Shared state/operations handed from index.ts to the command and TUI modules.
export interface Deps {
  pi: any;
  cfg: () => Config;
  reloadCfg: () => void;
  enable: (names: string[]) => string[]; // switch back on (hidden unless pinned); returns the known names
  disable: (names: string[]) => string[]; // switch off; returns the names it could switch off (known, not pinned or core)
  apply: () => void; // re-apply the loadout after a pin or off change
  resolve: (spec: string) => string[];
  isPinned: (t: any) => boolean;
  tagOf: (t: any) => string;
  hidden: () => Set<string>; // active tools whose declarations requests leave out
  sessions: () => number;
}
