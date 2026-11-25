import type { Deps } from "./deps.ts";
import { CFG_PATH, readRaw, writeJson } from "../store/config.ts";
import { summarize } from "../store/telemetry.ts";
import { openTui } from "./tui.ts";
import { CARRIER, groupOf, est } from "../core/tools.ts";

export function registerSlimmerCommand(d: Deps) {
  const { pi } = d;
  // pinned/core stay on, else they'd vanish from active and catalog
  const disable = (names: Set<string>) => {
    const keep = new Set((pi.getAllTools() as any[]).filter(d.isPinned).map((t) => t.name));
    names.forEach((n) => { if (!keep.has(n)) d.off.add(n); });
    d.apply();
  };
  // persist only the key we changed, on top of the user's raw file
  const setPin = (cmd: "pin" | "unpin", target: string) => {
    const cfg = d.cfg();
    const grp = target.startsWith("@");
    const key = grp ? "pinnedSources" : "pinned";
    const v = grp ? target.slice(1) : target;
    cfg[key] = cmd === "pin" ? [...new Set([...cfg[key], v])] : cfg[key].filter((x) => x !== v);
    writeJson(CFG_PATH, { ...readRaw(CFG_PATH), [key]: cfg[key] });
    d.enable(d.resolve(target)); // re-applies the loadout: pinned => declared, unpinned => hidden
  };
  d.pi.registerCommand("slimmer", {
    description: "slimmer [list|stats|on <x>|off <x>|pin <x>|unpin <x>|reload]  (x = name or @group)",
    handler: async (args: string, ctx: any) => {
      const [cmd = "list", ...rest] = args.trim().split(/\s+/);
      const target = rest.join(" ");
      const all = pi.getAllTools() as any[];
      const on = new Set<string>(pi.getActiveTools()), hid = d.hidden();
      const cfg = d.cfg();

      if (!args.trim() && ctx.mode === "tui" && ctx.ui.custom)
        return openTui(ctx, d, {
          disable: (ns) => disable(new Set(ns)),
          togglePin: (t) => {
            const g = t.startsWith("@");
            const pinned = g ? cfg.pinnedSources.includes(t.slice(1)) : cfg.pinned.includes(t);
            setPin(pinned ? "unpin" : "pin", t);
          },
        });

      if (cmd === "stats") return ctx.ui.notify(summarize(), "info");
      if (cmd === "on") return ctx.ui.notify(`Enabled: ${d.enable(d.resolve(target)).join(", ") || "none"}`, "info");
      if (cmd === "off") {
        const names = new Set(d.resolve(target));
        disable(names);
        return ctx.ui.notify(`Disabled: ${names.size}`, "info");
      }
      if (cmd === "pin" || cmd === "unpin") {
        setPin(cmd, target);
        return ctx.ui.notify(`${cmd}: ${target} (from the next request; the cached prompt is rebuilt once)`, "info");
      }
      if (cmd === "reload") {
        d.reloadCfg();
        return ctx.ui.notify("Config reloaded.", "info");
      }

      const rows = all
        .map((t) => ({
          name: t.name, grp: groupOf(t), src: String(t.sourceInfo?.source ?? ""), tok: est(t), on: on.has(t.name),
          tag: hid.has(t.name) ? "hidden" : d.tagOf(t),
        }))
        .sort((a, b) => b.tok - a.tok);
      const total = rows.filter((r) => r.on && r.tag !== "hidden" && r.name !== CARRIER).reduce((s, r) => s + r.tok, 0);
      const full = rows.reduce((s, r) => s + r.tok, 0);
      const byGroup = new Map<string, number>();
      rows.forEach((r) => byGroup.set(r.grp, (byGroup.get(r.grp) ?? 0) + r.tok));
      ctx.ui.notify(
        `declared ~${total}t | all tools ~${full}t | sessions ${d.sessions()}\n\n` +
        `By group:\n` + [...byGroup].sort((a, b) => b[1] - a[1]).map(([g, t]) => `  ${String(t).padStart(6)}  ${g}`).join("\n") +
        `\n\nTools:\n` + rows.map((r) => `${r.on ? "●" : "○"} ${String(r.tok).padStart(5)}  ${r.name} [${r.tag}] src=${r.src}`).join("\n"),
        "info",
      );
    },
  });
}
