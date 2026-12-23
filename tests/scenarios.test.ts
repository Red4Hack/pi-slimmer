import { test, expect, beforeEach } from "bun:test";
import { makeHost, writeCfg, clearCfg, clearOff, resetUsage, est, CFG_PATH, USE_PATH, readRaw, writeText, type Host } from "./host.ts";
import { TOOLS, isExt } from "./fixtures.ts";

let h: Host;
const start = async (cfg?: unknown, tools = TOOLS) => {
  resetUsage(); clearOff();
  if (cfg) writeCfg(cfg); else clearCfg();
  h = makeHost(tools);
  await h.emit("session_start");
};
beforeEach(() => start());
const CORE = ["read", "bash", "edit", "write", "grep", "find", "ls"];
const ext = (name: string, source: string) => ({ ...TOOLS[0], name, sourceInfo: { source, path: source } });

test("core stays declared; extension tools stay active (callable) but are not declared", () => {
  const on = new Set(h.active()), dec = new Set(h.declared());
  for (const n of [...CORE, "codemode"]) expect(dec.has(n)).toBe(true);
  for (const t of TOOLS.filter(isExt)) { expect(on.has(t.name)).toBe(true); expect(dec.has(t.name)).toBe(false); }
  expect(dec.has("call_tool")).toBe(false);
});

test("declared cost is far below full cost", () => {
  expect(h.cost()).toBeLessThan(TOOLS.reduce((s, t) => s + est(t), 0) * 0.3);
});

test("MCP tools are ignored: stay declared, absent from catalog", async () => {
  expect(await h.prompt("hi")).not.toContain("mcp");
  expect(h.declared()).toContain("mcp__github__a");
});

test("catalog points to codemode, collapses large groups, and is stable across prompts", async () => {
  const cat = await h.prompt("hi");
  expect(cat).toMatch(/codemode script/);
  expect(cat).toMatch(/- npm:alpha: 10 tools/);
  expect(cat).toContain("beta_1");
  expect(cat).not.toContain("call_tool");
  const active = h.active();
  expect(await h.prompt("use beta_1 now")).toBe(cat); // naming a tool changes nothing: no load, no cache bust
  expect(h.active()).toEqual(active);
});

test("/slimmer off makes a tool inactive and drops it from the catalog; on brings it back hidden", async () => {
  await h.cmd("off beta_1");
  expect(h.active()).not.toContain("beta_1");
  expect(await h.prompt("hi")).not.toContain("beta_1");
  await h.cmd("on beta_1");
  expect(h.active()).toContain("beta_1");
  expect(h.declared()).not.toContain("beta_1");
  expect(await h.prompt("hi")).toContain("beta_1");
});

test("/slimmer off cannot drop core", async () => {
  await h.cmd("off @builtin");
  expect(h.active()).toContain("read");
});

test("off is saved at once (no shutdown needed) and survives reload, resume and startup; the rest is re-activated", async () => {
  await h.cmd("off beta_1");
  for (const reason of ["reload", "resume", "startup"]) {
    const r = makeHost(TOOLS);
    r.setActive([...CORE, "codemode"]); // an old transcript had removed the lazy tools
    await r.emit("session_start", { reason });
    await r.prompt("continue");
    expect(r.active()).not.toContain("beta_1");
    expect(r.active()).toContain("beta_2");
    expect(r.declared()).not.toContain("beta_2");
  }
});

test("tool registered after session_start is hidden and joins the catalog", async () => {
  await h.prompt("hi");
  h.add(ext("late_x", "npm:late-ext"));
  expect(h.declared()).not.toContain("late_x");
  expect(await h.prompt("hi")).toContain("late_x");
});

test("another extension dropping a lazy tool: active again at the next prompt", async () => {
  await h.prompt("hi");
  h.setActive(h.active().filter((n) => n !== "beta_1"));
  await h.prompt("hi");
  expect(h.active()).toContain("beta_1");
});

test("tool used often stays hidden and gets a signature in the catalog, up to catalogMaxSignatures", async () => {
  await start({ autoPinMinSessions: 2, autoPinThreshold: 0.5 });
  await h.prompt("hi"); // a session counts from its first prompt
  await h.emit("tool_call", { toolName: "gamma_1" });
  h = makeHost(TOOLS); await h.emit("session_start"); await h.prompt("hi"); // session 2
  h = makeHost(TOOLS); await h.emit("session_start");
  expect(h.declared()).not.toContain("gamma_1");
  expect(await h.prompt("hi")).toContain("gamma_1(input?: string)");
  writeCfg({ autoPinMinSessions: 2, autoPinThreshold: 0.5, catalogMaxSignatures: 0 });
  h = makeHost(TOOLS); await h.emit("session_start", { reason: "reload" });
  expect(await h.prompt("hi")).not.toContain("gamma_1(");
});

test("new project: signatures come from the usage of all projects", async () => {
  resetUsage();
  writeText(USE_PATH, JSON.stringify({ "/other/project": { sessions: 10, tools: { gamma_1: 10 } } }));
  h = makeHost(TOOLS);
  await h.emit("session_start");
  expect(await h.prompt("hi")).toContain("gamma_1(input?: string)");
});

test("project with history but no hidden tool used often: falls back to all projects", async () => {
  writeText(USE_PATH, JSON.stringify({ [process.cwd()]: { sessions: 10, tools: { bash: 10 } }, "/other/project": { sessions: 10, tools: { gamma_1: 10 } } }));
  h = makeHost(TOOLS);
  await h.emit("session_start");
  expect(await h.prompt("hi")).toContain("gamma_1(input?: string)");
});

test("concurrent sessions add up; a session without a prompt is not counted", async () => {
  const a = makeHost(TOOLS), b = makeHost(TOOLS), idle = makeHost(TOOLS);
  for (const x of [a, b, idle]) await x.emit("session_start");
  for (const x of [a, b]) { await x.prompt("hi"); await x.prompt("again"); await x.emit("tool_call", { toolName: "beta_1" }); }
  expect((readRaw(USE_PATH) as any)[process.cwd()]).toEqual({ sessions: 2, tools: { beta_1: 2 } });
});

test("empty group, unknown and core names change nothing and say so", async () => {
  const before = h.declared();
  for (const c of ["pin @", "off @", "off typo_x", "on typo_x"]) await h.cmd(c);
  expect(h.notes.filter((n) => n.startsWith("No tool matches")).length).toBe(4);
  await h.cmd("off read");
  expect(h.notes.at(-1)).toContain("none");
  expect(h.declared()).toEqual(before);
  expect(readRaw(CFG_PATH)).toEqual({});
});

test("/slimmer on brings back a builtin tool; no off row is left behind", async () => {
  await h.cmd("off codemode");
  expect(h.active()).not.toContain("codemode");
  await h.cmd("on codemode");
  expect(h.active()).toContain("codemode");
  expect(readRaw("off:/fake/session.jsonl")).toEqual({});
});

test("catalog description: leading dashes and line breaks are cleaned", async () => {
  h.add({ ...ext("stop_x", "npm:stop"), description: "\n- Stops a task\n- Takes an id" });
  expect(await h.prompt("hi")).toContain("stop_x (Stops a task - Takes an id)");
});

test("pin declares the tool now and drops it from the catalog; unpin hides it again", async () => {
  await h.cmd("pin gamma_2");
  expect(h.declared()).toContain("gamma_2");
  expect(await h.prompt("hi")).not.toContain("gamma_2");
  await h.cmd("unpin gamma_2");
  expect(h.declared()).not.toContain("gamma_2");
});

test("@spec: exact source match beats substring (npm:foo vs npm:foo-extra)", async () => {
  await start(undefined, [...TOOLS, ext("foo_a", "npm:foo"), ext("foo_extra_b", "npm:foo-extra")]);
  await h.cmd("off @npm:foo");
  expect(h.active()).not.toContain("foo_a");
  expect(h.active()).toContain("foo_extra_b");
});

test("failed direct call to a hidden tool gets its parameters; describeTool as a tool gets a codemode hint", async () => {
  const fail = (toolName: string) => h.emit("message_end", { message: { role: "toolResult", toolName, isError: true, content: [{ type: "text", text: "Invalid parameter: query." }] } });
  const txt = (r: any) => r.message.content.map((c: any) => c.text).join("\n");
  expect(txt(await fail("beta_1"))).toMatch(/Invalid parameter: query\.\n.*input\?: string.*describeTool/);
  expect(txt(await fail("describeTool"))).toContain("codemode script");
  expect(await fail("read")).toBeUndefined();
});

test("pin writes only user keys + pinned (no defaults)", async () => {
  await start({ catalogMaxNamesPerGroup: 3 });
  await h.cmd("pin gamma_2");
  const saved = readRaw(CFG_PATH) as any;
  expect(Object.keys(saved).sort()).toEqual(["catalogMaxNamesPerGroup", "pinned"]);
  expect(saved.pinned).toContain("gamma_2");
});

test("corrupt config (bad JSON or a wrong type) triggers a 'corrupt' notice at session_start", async () => {
  for (const bad of ["{not json", '{"pinned":null}']) {
    writeText(CFG_PATH, bad);
    h = makeHost(TOOLS);
    await h.emit("session_start");
    expect(h.notes.some((m) => m.includes("corrupt"))).toBe(true);
  }
});
