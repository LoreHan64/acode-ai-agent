import type { VNode } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { cacheHitRate, type ChatUsage } from "../core/usage";
import { backActionId, useBackAction } from "./actionStack";

type Props = {
  anchor: HTMLElement;
  usage: ChatUsage;
  contextTokens: number;
  contextWindow: number;
  canCompact: boolean;
  onCompact: () => void;
  onClose: () => void;
};

/** 1,431,910 */
const num = (n: number) => n.toLocaleString("en-US");
/** 32.46K, 1M */
const short = (n: number) =>
  n < 1000 ? String(n) : `${+(n < 1e6 ? n / 1e3 : n / 1e6).toFixed(2)}${n < 1e6 ? "K" : "M"}`;
/** 3.2%, 76% */
const pct = (n: number) => `${+n.toFixed(1)}%`;
const tok = (n: number) => `${num(n)} tok`;
/** A hit rate worth showing: undefined when unavailable or rounded to 0%. */
const hit = (rate: number | undefined) => {
  if (rate === undefined) return undefined;
  const label = pct(rate);
  return label === "0%" ? undefined : label;
};

/**
 * Token spend and context fill of the chat, floating above the context meter that opened it.
 * Rows are `<div>`s of two `<span>`s, except the title and Session rows (`<b>`) and the
 * Compact button, which is a direct child. Rows with nothing to say are left out; Context stays.
 */
export function ContextUsagePopover({
  anchor,
  usage,
  contextTokens,
  contextWindow,
  canCompact,
  onCompact,
  onClose,
}: Props) {
  useBackAction(backActionId("usage", true), onClose);
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Dims>();

  // Above the anchor, right-aligned, kept inside the part of the shell the visual viewport shows.
  useLayoutEffect(() => {
    const shell = anchor.closest<HTMLElement>(".agent-shell");
    if (!shell) return;
    const pad = 6;
    const update = () => {
      const s = shell.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      const vv = window.visualViewport;
      const vl = vv?.offsetLeft ?? 0;
      const vt = vv?.offsetTop ?? 0;
      const left = Math.max(s.left, vl);
      const right = Math.min(s.right, vl + (vv?.width ?? window.innerWidth));
      const top = Math.max(s.top, vt);
      const visibleBottom = Math.min(s.bottom, vt + (vv?.height ?? window.innerHeight));
      const width = Math.max(0, Math.min(300, right - left - pad * 2));
      const edge = Math.max(left + pad + width, Math.min(a.right, right - pad));
      const anchorTop = Math.min(a.top, visibleBottom);
      setPlace({
        right: Math.max(pad, s.right - edge),
        bottom: s.bottom - anchorTop + pad,
        width,
        maxHeight: Math.max(0, anchorTop - pad - top),
      });
    };
    update();
    const passive = { capture: true, passive: true } as const;
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, passive);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, passive);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
  }, [anchor]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const path = e.composedPath();
      if (path.includes(anchor) || (ref.current && path.includes(ref.current))) return;
      onClose();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [anchor, onClose]);

  const row = (label: string, value: string, bold = false) =>
    bold ? (
      <b key={label}>
        <span>{label}</span>
        <span>{value}</span>
      </b>
    ) : (
      <div key={label}>
        <span>{label}</span>
        <span>{value}</span>
      </div>
    );

  const stats = usage.stats;
  const main = stats?.main;
  const rows: VNode[] = [
    row("Token usage", usage.tokens > 0 ? tok(usage.tokens) : "", true),
    row(
      "Context",
      contextWindow > 0
        ? `${short(contextTokens)} / ${short(contextWindow)} · ${pct((contextTokens / contextWindow) * 100)}`
        : short(contextTokens),
    ),
  ];
  if (main) {
    const rate = hit(cacheHitRate(main));
    if (rate !== undefined) rows.push(row("Cache hit", rate));
    const uncached = main.input + main.cacheWrite;
    if (uncached > 0) rows.push(row("Uncached", tok(uncached)));
    if (main.cacheRead > 0) rows.push(row("Cache read", tok(main.cacheRead)));
    if (main.output > 0) rows.push(row("Output", tok(main.output)));
  }
  if (stats && stats.subagents.totalTokens > 0) {
    const rate = hit(cacheHitRate(stats.subagents));
    rows.push(
      row(
        stats.count > 0 ? `Subagents (${stats.count})` : "Subagents",
        tok(stats.subagents.totalTokens) + (rate !== undefined ? ` · ${rate}` : ""),
      ),
    );
  }
  if (stats) {
    const parts = [
      stats.turns > 0 ? `${stats.turns} turn${stats.turns === 1 ? "" : "s"}` : "",
      stats.steps > 0 ? `${stats.steps} step${stats.steps === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    if (parts.length) rows.push(row("Session", parts.join(" · "), true));
  }

  return (
    <div class="usage-pop" ref={ref} role="dialog" aria-label="Token usage" style={place}>
      {rows}
      {canCompact && (
        <button type="button" class="usage-compact" onClick={onCompact}>
          Compact context
        </button>
      )}
    </div>
  );
}

type Dims = { right: number; bottom: number; width: number; maxHeight: number };
