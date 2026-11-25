// Fake pi host: loads src/pi/index.ts against an isolated HOME so the real config is never touched.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const HOME = mkdtempSync(join(tmpdir(), "slimmer-tests-"));
process.env.PI_SLIMMER_DIR = join(HOME, ".pi/agent"); // bun's homedir() ignores runtime HOME changes
const cfgMod = await import("../src/store/config.ts"); // after the env var, so the db lands in the temp dir
const { getDb } = await import("../src/store/db.ts");
export const { CFG_PATH, USE_PATH, readRaw, writeText } = cfgMod;
export const writeCfg = (c: unknown) => writeText(CFG_PATH, JSON.stringify(c));
export const clearCfg = () => cfgMod.delKey(CFG_PATH);
export const clearOff = () => cfgMod.delKey("off:/fake/session.jsonl"); // saved off set of the fake session file
export const resetUsage = () => cfgMod.delKey(USE_PATH);
export const clearTel = () => getDb().exec("DELETE FROM tel");
export const telemetry = () => (getDb().prepare("SELECT ev FROM tel").all() as { ev: string }[]).map((r) => r.ev).join("\n");

const mod = await import("../src/pi/index.ts");

export interface Tool {
  name: string;
  description: string;
  parameters: any;
  sourceInfo: { source: string; path: string };
}
// same formula as the extension's est(); duplicated on purpose so the tests measures independently
export const est = (t: Tool) => Math.ceil(JSON.stringify({ d: t.description, p: t.parameters }).length / 2.6);
export const BASE = "BASE-SYSTEM-PROMPT";

export function makeHost(initial: Tool[]) {
  const all = new Map<string, Tool>(initial.map((t) => [t.name, t]));
  let active = [...all.keys()]; // pi starts with everything active
  const handlers: Record<string, Function[]> = {};
  const commands = new Map<string, any>();
  const defs = new Map<string, any>();
  const notes: string[] = [];
  const calls: [string, unknown][] = []; // nested calls the proxy made through ctx.executeTool
  const ctx = { ui: { notify: (m: string) => void notes.push(m), setStatus: () => {} }, sessionManager: { getSessionFile: () => "/fake/session.jsonl" } };

  const add = (t: Tool) => {
    all.set(t.name, t);
    if (!active.includes(t.name)) active.push(t.name);
  };
  const pi = {
    on(ev: string, h: Function) { (handlers[ev] ??= []).push(h); return () => {}; },
    registerTool(d: any) {
      defs.set(d.name, d);
      add({ name: d.name, description: d.description, parameters: d.parameters, sourceInfo: { source: "pi-slimmer", path: "pi-slimmer" } });
    },
    registerCommand(n: string, o: any) { commands.set(n, o); },
    getAllTools: () => [...all.values()],
    getActiveTools: () => [...active],
    setActiveTools(n: string[]) { active = [...new Set(n.filter((x) => all.has(x)))]; }, // like pi: unknown names ignored, a set
  };
  mod.default(pi as any);

  const emit = async (ev: string, e: any = {}) => {
    let last: any;
    for (const h of handlers[ev] ?? []) { const r = await h(e, ctx); if (r !== undefined) last = r; }
    return last;
  };
  /** like pi's _applyToolLoadout: active tools minus the declarations that prepareLoadout hooks of active tools hide */
  const declared = () => {
    const tools = active.map((n) => all.get(n)!);
    const hide = new Set<string>();
    for (const n of active) for (const x of defs.get(n)?.prepareLoadout?.({ declared: tools })?.hiddenDeclarations ?? []) hide.add(x);
    return active.filter((n) => !hide.has(n));
  };
  return {
    add, emit, notes, declared, calls,
    /** the model calling the proxy tool; `outcome` is what the nested tool returns */
    call: (name: string, args?: unknown, outcome: any = { isError: false, result: { content: [], details: {} } }) =>
      defs.get("call_tool").execute("id", { name, args }, undefined, undefined, { executeTool: async (n: string, a: unknown) => { calls.push([n, a]); return outcome; } }),
    all: () => [...all.values()],
    active: () => [...active],
    setActive: (n: string[]) => pi.setActiveTools(n),
    /** tokens of the declarations a request carries */
    cost: () => declared().reduce((s, n) => s + est(all.get(n)!), 0),
    /** runs before_agent_start; returns only the appended catalog text ("" when none) */
    async prompt(text: string) {
      const opts: any = { sections: {} };
      await emit("before_agent_start", { type: "before_agent_start", messageType: "user", prompt: text, systemPrompt: BASE, systemPromptOptions: opts });
      return (opts.sections.deferred_tools ?? "") as string;
    },
    cmd: (args: string) => commands.get("slimmer").handler(args, ctx),
    cmdWith: (args: string, extra: any) => commands.get("slimmer").handler(args, { ...ctx, ...extra }),
  };
}
export type Host = ReturnType<typeof makeHost>;
