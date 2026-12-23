// Overlay panel in the style of pi-msg: rounded box, title on the border, content rows, legend line.
import type { Deps } from "./deps.ts";
import { CARRIER, groupOf, isExternal as isExt, est } from "../core/tools.ts";

const isExternal = (t: any) => isExt(t) && t.name !== CARRIER;

export interface TuiActions { disable(names: string[]): unknown; togglePin(target: string): void }
type Row = { kind: "group"; g: string; names: string[]; cost: number } | { kind: "tool"; t: any };

const BAR = 16;

// Keys: up/down move, left/right fold, space toggle, p pin, / search, esc close.
export async function openTui(ctx: any, d: Deps, a: TuiActions): Promise<void> {
  // dynamic: these packages resolve only inside pi, so the bun tests never load them
  const { matchesKey, Key, truncateToWidth, visibleWidth } = await import("@earendil-works/pi-tui");
  return ctx.ui.custom(
    (tui: any, theme: any, _kb: any, done: () => void) => {
      let sel = 0, top = 0, query = "", searching = false;
      let note: { msg: string; until: number } | null = null;
      const on = () => new Set<string>(d.pi.getActiveTools());
      // groups with nothing declared start folded
      const folded = new Set<string>();
      {
        const active = on(), used = new Map<string, boolean>();
        for (const t of (d.pi.getAllTools() as any[]).filter(isExternal))
          used.set(groupOf(t), (used.get(groupOf(t)) ?? false) || (active.has(t.name) && !d.hidden().has(t.name)));
        for (const [g, u] of used) if (!u) folded.add(g);
      }
      const flash = (msg: string) => { note = { msg, until: Date.now() + 4000 }; };

      const rows = (): Row[] => {
        const q = query.toLowerCase();
        const groups = new Map<string, any[]>();
        for (const t of (d.pi.getAllTools() as any[]).filter(isExternal)) {
          const g = groupOf(t);
          if (q && !`${g} ${t.name} ${t.description}`.toLowerCase().includes(q)) continue;
          groups.set(g, [...(groups.get(g) ?? []), t]);
        }
        return [...groups].sort((x, y) => x[0].localeCompare(y[0])).flatMap(([g, ts]) => [
          { kind: "group", g, names: ts.map((t) => t.name), cost: ts.reduce((s, t) => s + est(t), 0) } as Row,
          ...(folded.has(g) && !q ? [] : ts.map((t) => ({ kind: "tool", t }) as Row)),
        ]);
      };
      const tag = (t: any) => d.tagOf(t);
      const pinned = (r: Row) => (r.kind === "group" ? d.cfg().pinnedSources.includes(r.g) : d.cfg().pinned.includes(r.t.name));
      const move = (n: number) => { const len = rows().length; if (len) sel = (sel + n + len) % len; };
      const toggle = (r: Row) => {
        const names = r.kind === "group" ? r.names : [r.t.name];
        if (names.every((n) => on().has(n))) a.disable(names); else d.enable(names);
      };
      const groupIndex = (g: string) => rows().findIndex((r) => r.kind === "group" && r.g === g);

      const width = () => Math.min(100, Math.max(40, process.stdout.columns ?? 90));

      const render = (): string[] => {
        const w = width(), innerW = w - 2, sectionW = innerW - 2;
        const dim = (s: string) => theme.fg("dim", s);
        const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - visibleWidth(s)));
        const row = (c: string) => dim("│") + pad(` ${truncateToWidth(c.replace(/[\r\n\t]/g, " "), sectionW)}`, innerW) + dim("│");

        const rs = rows(), active = on(), hid = d.hidden();
        const all = d.pi.getAllTools() as any[];
        const cost = all.filter((t) => active.has(t.name) && !hid.has(t.name) && t.name !== CARRIER).reduce((s, t) => s + est(t), 0);
        const full = all.reduce((s, t) => s + est(t), 0) || 1;
        const fill = Math.min(BAR, Math.round((cost / full) * BAR));
        const H = Math.max(8, Math.min(20, (process.stdout.rows ?? 24) - 8));
        sel = Math.max(0, Math.min(sel, rs.length - 1));
        if (sel < top) top = sel;
        if (sel >= top + H) top = sel - H + 1;

        const title = `${theme.fg("accent", "Slimmer")} ─ ${dim(process.cwd().split("/").pop() ?? "")} ─ ${dim("Esc:Close")}`;
        const bl = Math.max(0, innerW - visibleWidth(title) - 2);
        const lines = [dim(`╭${"─".repeat(Math.floor(bl / 2))}`) + ` ${title} ` + dim(`${"─".repeat(bl - Math.floor(bl / 2))}╮`)];

        const nOn = rs.filter((r) => r.kind === "tool" && active.has(r.t.name)).length;
        lines.push(row(`${theme.fg("success", "█".repeat(fill))}${dim("░".repeat(BAR - fill))} ~${cost}t / ~${full}t │ ${nOn} on │ ${dim(`sessions ${d.sessions()}`)}`));
        lines.push(row(`${searching ? theme.fg("accent", "/ ") : dim("/ ")}${query || dim("search")}${searching ? "█" : ""}`));
        lines.push(row(""));

        const content: string[] = [];
        if (!rs.length) content.push(theme.fg("warning", "No deferred tools match."));
        rs.slice(top, top + H).forEach((r, i) => {
          const cur = top + i === sel ? theme.fg("accent", "▸ ") : "  ";
          const star = pinned(r) ? theme.fg("warning", " ★") : "";
          if (r.kind === "group") {
            const n = r.names.filter((x) => active.has(x)).length;
            const arrow = folded.has(r.g) && !query ? "▸" : "▾";
            content.push(`${cur}${theme.fg("accent", `${arrow} ${r.g}`)} ${dim(`${n}/${r.names.length} on │ ~${r.cost}t`)}${star}`);
          } else {
            const box = hid.has(r.t.name) ? dim("◐") : active.has(r.t.name) ? theme.fg("success", "●") : dim("○"); // ◐ = callable from codemode, not declared
            content.push(`${cur}  ${box} ${r.t.name} ${dim(`~${est(r.t)}t [${tag(r.t)}]`)}${star}`);
          }
        });
        if (rs.length > H) content.push(dim(`  ${top + 1}-${Math.min(top + H, rs.length)} of ${rs.length}`));
        while (content.length < H) content.push("");
        content.slice(0, H + 1).forEach((l) => lines.push(row(l)));

        lines.push(dim(`├${"─".repeat(innerW)}┤`));
        const N = note && Date.now() < note.until ? note.msg : "";
        lines.push(row(searching
          ? theme.fg("accent", "Enter:Keep  Esc:Clear  (type to filter)")
          : N ? theme.fg("warning", N) : dim("↑↓:Move ←→:Fold space:Toggle p:Pin /:Search q:Close")));
        lines.push(dim(`╰${"─".repeat(innerW)}╯`));
        return lines;
      };

      const handleInput = (data: string): void => {
        const is = (k: Parameters<typeof matchesKey>[1]) => matchesKey(data, k);
        if (is(Key.up)) move(-1);
        else if (is(Key.down)) move(1);
        else if (searching) {
          if (is(Key.escape)) { query = ""; searching = false; }
          else if (is(Key.enter)) searching = false;
          else if (is(Key.backspace)) query = query.slice(0, -1);
          else if (data.length === 1 && data >= " " && data !== "\x7f") query += data;
          else return;
          if (!is(Key.enter)) { sel = 0; top = 0; }
        } else if (is(Key.escape) || data === "q") return done();
        else {
          const r = rows()[sel];
          if (data === "/") searching = true;
          else if (!r) return;
          else if (is(Key.space) || is(Key.enter)) toggle(r);
          else if (data === "p") {
            const wasPinned = pinned(r);
            a.togglePin(r.kind === "group" ? "@" + r.g : r.t.name);
            flash(`${wasPinned ? "unpinned" : "pinned"} ${r.kind === "group" ? r.g : r.t.name}`);
          } else if (is(Key.left) || is(Key.right)) {
            const g = r.kind === "group" ? r.g : groupOf(r.t);
            if (is(Key.left)) { folded.add(g); sel = Math.max(0, groupIndex(g)); } else folded.delete(g);
          } else return;
        }
        tui.requestRender();
      };

      return {
        get width() { return width(); },
        focused: false,
        render,
        invalidate() {},
        handleInput,
      };
    },
    { overlay: true },
  );
}
