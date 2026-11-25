// Without codemode the declared proxy tool (call_tool) reaches the hidden tools.
import { test, expect, beforeEach } from "bun:test";
import { makeHost, clearCfg, clearOff, resetUsage, type Host } from "./host.ts";
import { TOOLS } from "./fixtures.ts";

const NO_CM = TOOLS.filter((t) => t.name !== "codemode");
let h: Host;
beforeEach(async () => { resetUsage(); clearCfg(); clearOff(); h = makeHost(NO_CM); await h.emit("session_start"); });

test("extension tools are active but undeclared; call_tool is declared; catalog points to it and is stable", async () => {
  const cat = await h.prompt("hi");
  expect(h.active()).toContain("beta_1");
  expect(h.declared()).not.toContain("beta_1");
  expect(h.declared()).toContain("call_tool");
  expect(cat).toMatch(/through `call_tool`/);
  expect(cat).toContain("beta_1");
  expect(await h.prompt("use beta_1 now")).toBe(cat);
});

test("call_tool: name only returns the schema; with args it runs the tool and returns its result untouched", async () => {
  const schema = await h.call("beta_1");
  expect(schema.content[0].text).toContain('"input"');
  const result = { content: [{ type: "text", text: "done" }], details: { x: 1 } };
  expect(await h.call("beta_1", { input: "a" }, { isError: false, result })).toBe(result);
  expect(h.calls).toEqual([["beta_1", { input: "a" }]]);
});

test("call_tool: a failed call throws the tool's error plus its parameters; unknown, off and declared tools are refused", async () => {
  const fail = { isError: true, result: { content: [{ type: "text", text: "Invalid parameter: query." }] } };
  await expect(h.call("beta_1", { query: "a" }, fail)).rejects.toThrow(/Invalid parameter: query\.\n.*input\?: string.*call_tool/);
  await expect(h.call("nope", {})).rejects.toThrow(/No deferred tool named nope.*beta_2 \(Tool beta_2\.\)/);
  await h.cmd("off beta_1");
  await expect(h.call("beta_1", {})).rejects.toThrow(/No deferred tool/);
  await expect(h.call("read", {})).rejects.toThrow(/No deferred tool/);
});

test("tool without parameters: listed as name() and run by call_tool without args", async () => {
  h.add({ name: "zero", description: "Zero.", parameters: { type: "object", properties: {} }, sourceInfo: { source: "npm:z", path: "npm:z" } });
  expect(await h.prompt("hi")).toContain("zero()");
  await h.call("zero");
  expect(h.calls).toEqual([["zero", {}]]);
});

test("codemode switched on mid-session: call_tool is hidden too and the catalog points to codemode", async () => {
  await h.prompt("hi");
  h.add({ ...TOOLS.find((t) => t.name === "codemode")! });
  const cat = await h.prompt("hi");
  expect(h.declared()).not.toContain("call_tool");
  expect(h.declared()).not.toContain("beta_2");
  expect(h.active()).toContain("beta_2");
  expect(cat).toMatch(/codemode script/);
});
