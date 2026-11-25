import { test, expect, mock } from "bun:test";
import { makeHost, clearCfg, resetUsage } from "./host.ts";
import { TOOLS } from "./fixtures.ts";

// pi-tui resolves only inside pi; stub the bits src/tui.ts uses. Key names double as input strings.
mock.module("@earendil-works/pi-tui", () => ({
  Key: { up: "up", down: "down", left: "left", right: "right", space: "space", enter: "enter", escape: "escape", backspace: "backspace" },
  matchesKey: (d: string, k: string) => d === k,
  truncateToWidth: (s: string, w: number) => s.slice(0, w),
  visibleWidth: (s: string) => s.length,
}));

const theme = { fg: (_c: string, s: string) => s, bold: (s: string) => s };

async function openPanel() {
  resetUsage(); clearCfg();
  const h = makeHost(TOOLS);
  await h.emit("session_start");
  let comp: any, finish!: () => void;
  const closed = new Promise<void>((r) => (finish = r));
  const ui = {
    notify: () => {}, setStatus: () => {},
    custom: (factory: any) => { comp = factory({ requestRender() {} }, theme, {}, finish); return closed; },
  };
  const run = h.cmdWith("", { mode: "tui", ui });
  await new Promise((r) => setTimeout(r, 0)); // dynamic import resolves, then custom() runs
  return { h, comp: () => comp, closed, run };
}

test("TUI renders groups and closes on q", async () => {
  const t = await openPanel();
  const out = t.comp().render().join("\n");
  expect(out).toContain("Slimmer");
  expect(out).toContain("npm:alpha");
  t.comp().handleInput("q");
  await t.run;
});

test("TUI space switches a tool off (stays off after /reload), space again switches it back on hidden", async () => {
  const t = await openPanel();
  const c = t.comp();
  c.handleInput("/");
  for (const ch of "beta_1") c.handleInput(ch);
  c.handleInput("enter");
  c.handleInput("space"); // cursor on the group header, filtered to beta_1 only: off
  expect(t.h.active()).not.toContain("beta_1");
  expect(t.h.active()).toContain("beta_2");
  await t.h.emit("session_shutdown", { reason: "reload" });
  const r = makeHost(TOOLS); // pi's reload: every extension tool active
  await r.emit("session_start", { reason: "reload" });
  await r.prompt("continue");
  expect(r.active()).not.toContain("beta_1");

  c.handleInput("space"); // on
  expect(t.h.active()).toContain("beta_1");
  expect(t.h.declared()).not.toContain("beta_1");
  c.handleInput("q");
  await t.run;
});
