import { test, expect, beforeEach } from "bun:test";
import { makeHost, resetUsage, clearCfg, clearTel, telemetry, type Host } from "./host.ts";
import { TOOLS } from "./fixtures.ts";
import { summarize } from "../src/store/telemetry.ts";

let h: Host;
const rows = () => telemetry().split("\n").filter(Boolean).map((l) => JSON.parse(l));
beforeEach(async () => {
  resetUsage();
  clearCfg();
  clearTel();
  h = makeHost(TOOLS);
  await h.emit("session_start");
});

test("start logs declared tokens below the full set", () => {
  const s = rows().find((r) => r.e === "start");
  expect(s.active).toBe(h.cost());
  expect(s.active).toBeLessThan(s.full);
});

test("first call of a hidden tool logs a hit once; declared tools log none", async () => {
  await h.emit("tool_call", { toolName: "beta_1" });
  await h.emit("tool_call", { toolName: "beta_1" });
  await h.emit("tool_call", { toolName: "read" });
  expect(rows().filter((r) => r.e === "hit").map((r) => r.names)).toEqual([["beta_1"]]);
  expect(summarize()).toMatch(/hidden tools used: 1 first calls \(beta_1\)/);
});
