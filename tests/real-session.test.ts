// Real pi session (SDK, no model): /slimmer through the registered command, then reload and resume.
// Skipped when the pi install is missing (set PI_PATH to point at pi's dist/index.js).
import { test, expect } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "slimmer-real-"));
process.env.PI_SLIMMER_DIR = join(home, "db"); // set before the extension's db module loads
const PI = process.env.PI_PATH ?? "/home/hack/.bun/install/global/node_modules/@earendil-works/pi-coding-agent/dist/index.js";
const HAS_PI = existsSync(PI);
const pi: any = HAS_PI ? await import(PI) : {};
const { createAgentSession, SessionManager, DefaultResourceLoader } = pi;
const slimmer = (await import("../src/pi/index.ts")).default;

const tool = (name: string) => ({
  name, description: `${name} tool`, parameters: { type: "object", properties: {} },
  execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }),
});
const fake = (p: any) => { for (const n of ["beta_1", "beta_2"]) p.registerTool(tool(n)); };
// interactive pi binds a UI context; reload() only emits session_start when something is bound
const ui = { notify() {}, setStatus() {}, custom: async () => undefined };
const agentDir = join(home, "agent");
const sessDir = join(home, "sessions");

async function open(sessionManager: any, reason?: string) {
  const resourceLoader = new DefaultResourceLoader({
    cwd: home, agentDir,
    extensionFactories: [{ name: "slimmer", factory: slimmer }, { name: "fake", factory: fake }],
  });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd: home, agentDir, resourceLoader, sessionManager,
    ...(reason ? { sessionStartEvent: { type: "session_start", reason } } : {}),
  } as any);
  await session.bindExtensions({ uiContext: ui as any });
  return session;
}
const run = (s: any, args: string) =>
  s.extensionRunner.getCommand("slimmer")!.handler(args, s.extensionRunner.createCommandContext());
const beta = (s: any) => s.getActiveToolNames().filter((n: string) => n.startsWith("beta")).sort();

// the SDK session here has no codemode, so the extension runs in proxy mode (tools active, undeclared, reached through call_tool)
test.skipIf(!HAS_PI)("real pi proxy mode: tools hidden, call_tool declared, off survives reload", async () => {
  const s = await open(SessionManager.create(home, sessDir));
  expect(s.getActiveToolNames().includes("codemode")).toBe(false);
  expect(s.getActiveToolNames()).toContain("call_tool");
  expect([...s._hiddenDeclarations]).toContain("beta_1");
  expect([...s._hiddenDeclarations]).not.toContain("call_tool");
  expect(beta(s)).toEqual(["beta_1", "beta_2"]);
  await run(s, "off beta_1");
  expect(beta(s)).toEqual(["beta_2"]);
  await s.reload();
  expect(beta(s)).toEqual(["beta_2"]);
  await run(s, "on beta_1");
  expect(beta(s)).toEqual(["beta_1", "beta_2"]);
  s.dispose();
});

test.skipIf(!HAS_PI)("real pi proxy mode: off tool stays off after reopening the session (resume, or startup as from the command line), without a shutdown event", async () => {
  const sm = SessionManager.create(home, sessDir);
  const a = await open(sm);
  await run(a, "off beta_2");
  const file = sm.getSessionFile()!;
  a.dispose();
  for (const reason of ["resume", undefined]) { // undefined: pi's own default, "startup"
    const b = await open(SessionManager.open(file, sessDir), reason);
    expect(beta(b)).toEqual(["beta_1"]);
    b.dispose();
  }
});
