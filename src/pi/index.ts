import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { DEFAULTS, CFG_PATH, USE_PATH, state, readJson, readRaw, writeJson, delKey, bumpUsage, type Config, type Usage } from "../store/config.ts";
import { tel } from "../store/telemetry.ts";
import { CARRIER, srcKey, isExternal, est, tokens, resolveSpec, paramHint, noParams, firstSentence } from "../core/tools.ts";
import { makeCatalog, type Mode } from "../core/catalog.ts";
import { registerSlimmerCommand } from "./command.ts";

const offKey = (file: string) => `off:${file}`; // kv: tools switched off in that session; no row when none
// in-memory sessions have no file: fall back to the session id so /reload still keeps the set
const sessionKey = (ctx: any): string | undefined => ctx?.sessionManager?.getSessionFile?.() ?? ctx?.sessionManager?.getSessionId?.();

export default function (pi: ExtensionAPI) {
  if (process.env.PI_SLIMMER_OFF) return; // tests/bench.ts: same agent dir, extension off
  state.corruptCfg = false;
  let cfg: Config = readJson(CFG_PATH, DEFAULTS);
  let cwd = process.cwd(); // usage is per project: file maps cwd -> Usage, set at session_start
  let sessions = 0; // of this project, for display
  let counted = false; // a session counts from its first prompt, so opening pi and closing it does not dilute the usage share
  const usedThisSession = new Set<string>();
  // tools used often, most used first, in this project and in all of them; fixed at session_start so the catalog stays stable
  let ranked: string[] = [], rankedAll: string[] = [];
  const off = new Set<string>(); // switched off by the user (/slimmer off, TUI): not active, not callable
  let session: string | undefined; // key of the saved off set
  const saveOff = () => {
    if (!session) return;
    if (off.size) writeJson(offKey(session), { names: [...off] }); else delKey(offKey(session));
  };
  let applied = false; // the first prompt re-applies: other extensions register tools after our session_start

  const all = () => pi.getAllTools() as any[];
  const isPinned = (t: any) =>
    t.name === CARRIER ||
    cfg.always.includes(t.name) ||
    cfg.pinned.includes(t.name) ||
    cfg.pinnedSources.some((s) => srcKey(t).includes(s.toLowerCase()));
  const lazy = (t: any) => isExternal(t) && !isPinned(t);
  // Lazy tools stay active (always callable, never "not found") but requests leave their declarations out.
  // With codemode the model reaches them from scripts; without it, through the declared proxy tool (CARRIER).
  const codemode = () => pi.getActiveTools().includes("codemode");
  const mode = (): Mode => (codemode() ? "hidden" : "proxy");
  const hiddenOf = (active: string[]) => {
    const on = new Set(active);
    return all().filter((t) => lazy(t) && on.has(t.name));
  };
  const hidden = () => hiddenOf(pi.getActiveTools());
  // hidden tools used often get a signature in the catalog instead of a full declaration; capped to keep it cheap
  const sigs = () => {
    const h = new Set(hidden().map((t) => t.name));
    const own = ranked.filter((n) => h.has(n));
    return new Set((own.length ? own : rankedAll.filter((n) => h.has(n))).slice(0, cfg.catalogMaxSignatures));
  };
  const hint = (t: any) =>
    `${t.name} is a deferred tool; its parameters are: ${paramHint(t)}. ` +
    (codemode() ? `In a codemode script, \`await describeTool("${t.name}")\` returns the full schema.` : `${CARRIER} with only \`name\` returns the full schema.`);
  const tagOf = (t: any) => (cfg.always.includes(t.name) ? "core" : isPinned(t) ? "pin" : isExternal(t) ? "lazy" : "builtin");
  const catalog = makeCatalog(hidden, () => cfg, mode, sigs);

  // Only an active tool can hide declarations (prepareLoadout), so this one carries the hook.
  // With codemode it hides itself too; without codemode it is the declared proxy that runs hidden tools.
  pi.registerTool({
    name: CARRIER, label: CARRIER,
    description: "Run a deferred tool (see the deferred tools list). Omit `args` to get the tool's description and parameter schema.",
    parameters: {
      type: "object",
      properties: { name: { type: "string", description: "Deferred tool name" }, args: { type: "object", description: "Arguments for that tool", additionalProperties: true } },
      required: ["name"],
    },
    reachesTools: (input: any) => [String(input?.name ?? "")],
    prepareLoadout: (l: any) => {
      const names: string[] = l.declared.map((t: any) => t.name);
      const self = names.includes("codemode") ? [CARRIER] : [];
      try { return { hiddenDeclarations: [...self, ...hiddenOf(names).map((t) => t.name)] }; }
      catch { return { hiddenDeclarations: self }; } // registry not ready yet; session_start re-applies
    },
    execute: async (_id: string, p: any, signal: any, onUpdate: any, ctx: any) => {
      const t = hidden().find((x) => x.name === p?.name);
      if (!t) throw new Error(`No deferred tool named ${p?.name}. Deferred tools: ${hidden().sort((a, b) => (a.name < b.name ? -1 : 1)).map((x) => `${x.name} (${firstSentence(x.description, 60)})`).join("; ")}`); // discovery for unclear names, paid only when asked
      // a tool without parameters has no schema to show: run it
      if (p.args === undefined && !noParams(t)) return { content: [{ type: "text", text: `${t.description}\nParameters (JSON schema): ${JSON.stringify(t.parameters)}` }], details: {} };
      const out = await ctx.executeTool(t.name, p.args ?? {}, { signal, onUpdate });
      if (!out.isError) return out.result; // the tool's own result, untouched
      const text = (out.result?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
      throw new Error(`${text}\n${hint(t)}`);
    },
  } as any);

  // Every extension tool not switched off is active. setActiveTools re-runs the hook, so pin changes apply.
  // extra: tools to activate even if builtin (/slimmer on codemode)
  const apply = (force = true, extra: string[] = []) => {
    const on = pi.getActiveTools();
    const add = all().filter((t) => (isExternal(t) || extra.includes(t.name)) && !off.has(t.name) && !on.includes(t.name)).map((t) => t.name);
    if (force || add.length || on.some((n) => off.has(n))) pi.setActiveTools([...on.filter((n) => !off.has(n)), ...add]);
  };
  const enable = (names: string[]) => {
    const known = new Set(all().map((t) => t.name));
    const ok = names.filter((n) => known.has(n));
    ok.forEach((n) => off.delete(n));
    saveOff();
    apply(true, ok);
    return ok;
  };
  // pinned/core stay on, else they'd vanish from active and catalog
  const disable = (names: string[]) => {
    const ok = all().filter((t) => names.includes(t.name) && !isPinned(t)).map((t) => t.name);
    ok.forEach((n) => off.add(n));
    saveOff();
    apply();
    return ok;
  };
  const rank = (u: Usage) => u.sessions < cfg.autoPinMinSessions ? []
    : Object.entries(u.tools).filter(([, n]) => n / u.sessions >= cfg.autoPinThreshold)
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([name]) => name);

  pi.on("session_start", async (e: any, ctx: any) => {
    if (state.corruptCfg) ctx.ui.notify("pi-slimmer: config is corrupt, using defaults", "warning");
    cwd = ctx.cwd ?? process.cwd();
    counted = e?.reason === "reload"; // the same session
    applied = false;
    catalog.reset();
    off.clear();
    usedThisSession.clear();
    // pi's restored active set is not trusted: reload activates every extension tool, and old transcripts removed lazy tools
    // any reason: reopening a session from the command line is a "startup"; a new session has no saved set
    session = sessionKey(ctx);
    const from = e?.reason === "fork" ? e.previousSessionFile : session;
    if (from) (readRaw(offKey(from)).names as string[] | undefined)?.forEach((n) => off.add(n));
    if (e?.reason === "fork") saveOff();
    const byProject = readRaw(USE_PATH) as Record<string, Usage>;
    const usage = byProject[cwd] ?? { sessions: 0, tools: {} };
    sessions = usage.sessions;
    ranked = rank(usage);
    // used when this project has too little history or no hidden tool above the threshold
    rankedAll = rank(Object.values(byProject).reduce((s: Usage, u) => {
      s.sessions += u.sessions ?? 0;
      for (const [k, n] of Object.entries(u.tools ?? {})) s.tools[k] = (s.tools[k] ?? 0) + n;
      return s;
    }, { sessions: 0, tools: {} }));
    apply();
    const on = new Set(pi.getActiveTools());
    hidden().forEach((t) => on.delete(t.name));
    if (codemode()) on.delete(CARRIER);
    tel.log({ e: "start", active: all().filter((t) => on.has(t.name)).reduce((s, t) => s + est(t), 0), full: all().reduce((s, t) => s + est(t), 0), catalog: tokens(catalog.text()) });
  });

  pi.on("before_agent_start", async (event: any) => {
    apply(!applied);
    applied = true;
    if (!counted) { counted = true; sessions++; bumpUsage(cwd, (u) => { u.sessions++; }); }
    // mutate a prompt section instead of returning systemPrompt: pi keeps the cached prefix and appends a delta
    const text = catalog.text().trim();
    if (text) event.systemPromptOptions.sections = { ...event.systemPromptOptions.sections, deferred_tools: text };
  });

  // The model has no schema for a hidden tool, so a direct call often guesses the arguments wrong (weak models also
  // call describeTool as a tool). Add the fix to the failed result; nested calls never reach here.
  pi.on("message_end", async (event: any) => {
    const m = event.message;
    if (m?.role !== "toolResult" || !m.isError) return;
    const t = hidden().find((x) => x.name === m.toolName);
    const text = t ? hint(t)
      : codemode() && /^(describeTool|searchTools)$/.test(m.toolName) ? `${m.toolName} is not a tool: call it inside a codemode script.` : "";
    return text ? { message: { ...m, content: [...(m.content ?? []), { type: "text", text }] } } : undefined;
  });

  // also fires for nested calls (codemode scripts, the proxy), which is how hidden tools are reached
  pi.on("tool_call", async (event: any) => {
    const name = event.toolName;
    if (usedThisSession.has(name)) return;
    usedThisSession.add(name);
    if (hidden().some((t) => t.name === name)) tel.log({ e: "hit", names: [name] });
    bumpUsage(cwd, (u) => { u.tools[name] = (u.tools[name] ?? 0) + 1; });
  });

  registerSlimmerCommand({
    pi, cfg: () => cfg, reloadCfg: () => { cfg = readJson(CFG_PATH, DEFAULTS); catalog.reset(); apply(); },
    enable, disable, apply, resolve: (spec: string) => resolveSpec(spec, all()), isPinned, tagOf,
    hidden: () => new Set(hidden().map((t) => t.name)), sessions: () => sessions,
  });
}
