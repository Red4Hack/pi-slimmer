import { getDb } from "./db.ts";

export interface Config {
  always: string[];
  pinned: string[];
  pinnedSources: string[];
  autoPinThreshold: number;
  autoPinMinSessions: number;
  catalogDescChars: number;
  catalogMaxNamesPerGroup: number;
  catalogMaxSignatures: number;
}
export interface Usage { sessions: number; tools: Record<string, number> }

export const DEFAULTS: Config = {
  always: ["read", "bash", "edit", "write", "grep", "find", "ls"],
  pinned: [],
  pinnedSources: [],
  autoPinThreshold: 0.05, // share of sessions that used the tool; low because a signature is cheap and capped
  autoPinMinSessions: 5,
  catalogDescChars: 50, // names only (0) made the model pick the wrong tool for unclear names (bench: acp_delegate instead of msg)
  catalogMaxNamesPerGroup: 8,
  catalogMaxSignatures: 8,
};

export const CFG_PATH = "config", USE_PATH = "usage"; // kv keys

export const state = { corruptCfg: false }; // set by readJson when the config row exists but fails to parse

const getText = (k: string): string | undefined => {
  try { return (getDb().prepare("SELECT v FROM kv WHERE k=?").get(k) as { v: string } | undefined)?.v; } catch { return undefined; }
};
export const readJson = <T,>(k: string, fb: T): T => {
  const t = getText(k);
  if (t === undefined) return { ...fb };
  try { return { ...fb, ...JSON.parse(t) }; } catch { if (k === CFG_PATH) state.corruptCfg = true; return { ...fb }; }
};
export const readRaw = (k: string): Record<string, unknown> => {
  try { const t = getText(k); return t === undefined ? {} : JSON.parse(t); } catch { return {}; }
};
export const writeText = (k: string, t: string) => {
  try { getDb().prepare("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(k, t); } catch { /* ignore */ }
};
export const writeJson = (k: string, v: unknown) => writeText(k, JSON.stringify(v));
export const delKey = (k: string) => { try { getDb().prepare("DELETE FROM kv WHERE k=?").run(k); } catch { /* ignore */ } };
