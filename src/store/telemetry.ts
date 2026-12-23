import { getDb } from "./db.ts";

// Log of savings and use: start{active,full,catalog} (active = declared tokens), hit{names} (first call per session of a hidden tool).
export const tel = {
  log(ev: Record<string, unknown>) {
    try { getDb().prepare("INSERT INTO tel(ts,ev) VALUES(?,?)").run(Date.now(), JSON.stringify(ev)); } catch { /* ignore */ }
  },
};

export function summarize(): string {
  let lines: any[] = [];
  try { lines = (getDb().prepare("SELECT ev FROM tel ORDER BY rowid").all() as { ev: string }[]).map((r) => JSON.parse(r.ev)); } catch { return "No telemetry yet."; }
  const starts = lines.filter((l) => l.e === "start"), hits = lines.filter((l) => l.e === "hit").flatMap((l) => l.names);
  const sum = (a: any[], k: string) => a.reduce((s, l) => s + (l[k] ?? 0), 0);
  const saved = sum(starts, "full") - sum(starts, "active") - sum(starts, "catalog"); // older rows have no catalog
  return [
    `sessions ${starts.length}: baseline saved ~${starts.length ? Math.round(saved / starts.length) : 0}t per prompt (active ${starts.length ? Math.round(sum(starts, "active") / starts.length) : 0}t of ${starts.length ? Math.round(sum(starts, "full") / starts.length) : 0}t)`,
    `hidden tools used: ${hits.length} first calls${hits.length ? " (" + [...new Set(hits)].join(", ") + ")" : ""}`,
  ].join("\n");
}
