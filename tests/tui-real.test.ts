// Real pi session: drive the /slimmer TUI with raw key bytes (search, space, q), then session.reload().
// Skipped when the pi install is missing (set PI_PATH / PI_TUI_PATH to point at the dist entries).
import { test, expect, mock } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PI = process.env.PI_PATH ?? "/home/hack/.bun/install/global/node_modules/@earendil-works/pi-coding-agent/dist/index.js";
const PI_TUI = process.env.PI_TUI_PATH ?? "/home/hack/.bun/install/global/node_modules/@earendil-works/pi-tui/dist/index.js";
const HAS_PI = existsSync(PI) && existsSync(PI_TUI);

// src/pi/tui.ts imports "@earendil-works/pi-tui" by name, which resolves only inside pi.
// Forward it to the real install (keeps real Key/matchesKey, so raw key bytes work).
if (HAS_PI) mock.module("@earendil-works/pi-tui", async () => await import(PI_TUI));

const home = mkdtempSync(join(tmpdir(), "slimmer-tui-real-"));
process.env.PI_SLIMMER_DIR = join(home, "db");
const pi: any = HAS_PI ? await import(PI) : {};
const { createAgentSession, SessionManager, DefaultResourceLoader } = pi;
const slimmer = (await import("../src/pi/index.ts")).default;

const tool = (name: string) => ({
  name, description: `${name} tool`, parameters: { type: "object", properties: {} },
  execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }),
});
const fake = (p: any) => { for (const n of ["beta_1", "beta_2"]) p.registerTool(tool(n)); };
const ui = { notify() {}, setStatus() {}, custom: async () => undefined };
const theme = { fg: (_c: string, s: string) => s, bold: (s: string) => s, italic: (s: string) => s };
const K = { space: " ", enter: "\r", slash: "/", q: "q" };
const search = (s: string) => [K.slash, ...s.split(""), K.enter];
const tick = () => new Promise((r) => setTimeout(r, 0));

async function setup() {
  const agentDir = join(home, "agent");
  const rl = new DefaultResourceLoader({ cwd: home, agentDir,
    extensionFactories: [{ name: "slimmer", factory: slimmer }, { name: "fake", factory: fake }] });
  await rl.reload();
  const { session } = await createAgentSession({ cwd: home, agentDir, resourceLoader: rl, sessionManager: SessionManager.inMemory(home) } as any);
  await session.bindExtensions({ uiContext: ui as any });
  const beta = () => session.getActiveToolNames().filter((n: string) => n.startsWith("beta")).sort();
  const openPanel = async () => {
    let comp: any; let done!: () => void;
    const closed = new Promise<void>((r) => (done = r));
    const ctx = { mode: "tui", ui: { notify() {}, custom: (f: any) => { comp = f({ requestRender() {} }, theme, {}, done); return closed; } } };
    const run = session.extensionRunner.getCommand("slimmer")!.handler("", ctx);
    for (let i = 0; i < 100 && !comp; i++) await tick(); // openTui awaits a dynamic import first
    const keys = async (...ks: string[]) => { for (const k of ks) comp.handleInput(k); await tick(); };
    return { keys, run };
  };
  return { session, beta, openPanel };
}

// no codemode in this SDK session: proxy mode, extension tools start active (hidden)
test.skipIf(!HAS_PI)("TUI: search + space off, space on", async () => {
  const { session, beta, openPanel } = await setup();
  const p = await openPanel();
  await p.keys(...search("beta_1"), K.space);
  expect(beta()).toEqual(["beta_2"]);
  await p.keys(K.space);
  expect(beta()).toEqual(["beta_1", "beta_2"]);
  await p.keys(K.q); await p.run;
  session.dispose();
});

test.skipIf(!HAS_PI)("TUI: off, then reload keeps it off", async () => {
  const { session, beta, openPanel } = await setup();
  const p = await openPanel();
  await p.keys(...search("beta_1"), K.space);
  expect(beta()).toEqual(["beta_2"]);
  await p.keys(K.q); await p.run;
  await session.reload();
  expect(beta()).toEqual(["beta_2"]);
  session.dispose();
});
