import type { Config } from "../store/config.ts";

// Shared state/operations handed from index.ts to the command and TUI modules.
export interface Deps {
  pi: any;
  cfg: () => Config;
  reloadCfg: () => void;
  enable: (names: string[]) => string[]; // switch back on (hidden unless pinned)
  apply: () => void; // re-apply the loadout after a pin or off change
  off: Set<string>; // tools the user switched off
  resolve: (spec: string) => string[];
  isPinned: (t: any) => boolean;
  tagOf: (t: any) => string;
  hidden: () => Set<string>; // active tools whose declarations requests leave out
  sessions: () => number;
}
