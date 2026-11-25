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

test("off survives reload and resume; the rest is re-activated", async () => {
  await h.cmd("off beta_1");
  await h.emit("session_shutdown", { reason: "reload" });
  for (const reason of ["reload", "resume"]) {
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
  await h.emit("tool_call", { toolName: "gamma_1" });
  h = makeHost(TOOLS); await h.emit("session_start"); // session 2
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

test("corrupt config triggers a 'corrupt' notice at session_start", async () => {
  writeText(CFG_PATH, "{not json");
  h = makeHost(TOOLS);
  await h.emit("session_start");
  expect(h.notes.some((m) => m.includes("corrupt"))).toBe(true);
});
