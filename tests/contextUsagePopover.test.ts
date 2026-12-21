// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import type { ChatUsage, UsageGroup } from "../src/core/usage";
import { ContextUsagePopover } from "../src/ui/ContextUsagePopover";

type Props = Parameters<typeof ContextUsagePopover>[0];
const zero: UsageGroup = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
const group = (overrides: Partial<UsageGroup> = {}): UsageGroup => ({ ...zero, ...overrides });
const mounted: Array<{ root: HTMLElement; shell: HTMLElement }> = [];

afterEach(() => {
  for (const { root, shell } of mounted.splice(0)) {
    act(() => render(null, root));
    root.remove();
    shell.remove();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(overrides: Partial<Props> = {}, rects: { shell?: DOMRect; anchor?: DOMRect } = {}) {
  const shell = document.body.appendChild(document.createElement("div"));
  shell.className = "agent-shell";
  const anchor = shell.appendChild(document.createElement("button"));
  const shellRect = rects.shell ?? new DOMRect(0, 0, 400, 800);
  const anchorRect = rects.anchor ?? new DOMRect(330, 750, 30, 24);
  shell.getBoundingClientRect = () => shellRect;
  anchor.getBoundingClientRect = () => anchorRect;
  const root = document.body.appendChild(document.createElement("div"));
  mounted.push({ root, shell });
  const props: Props = {
    anchor,
    usage: { tokens: 0, cost: 0 },
    contextTokens: 0,
    contextWindow: 0,
    canCompact: false,
    onCompact: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  act(() => render(h(ContextUsagePopover, props), root));
  const popover = () => root.querySelector<HTMLElement>(".usage-pop")!;
  const rows = () =>
    Object.fromEntries(
      [...root.querySelectorAll<HTMLElement>(".usage-pop > div, .usage-pop > b")].map((row) => [
        row.children[0]?.textContent ?? "",
        row.children[1]?.textContent ?? "",
      ]),
    ) as Record<string, string>;
  const labels = () => Object.keys(rows());
  return { props, root, shell, anchor, popover, rows, labels };
}

test("hides the zero token title value but keeps the row and Context", () => {
  const { popover, rows } = mount({
    usage: { tokens: 0, cost: 0 },
  });
  expect(rows()).toMatchObject({ "Token usage": "", Context: "0" });
  expect(popover().textContent).not.toContain("0 tok");
});

test("hides a 0% main cache hit and a zero-spend subagents row", () => {
  const { popover, rows, labels } = mount({
    usage: {
      tokens: 50,
      cost: 0,
      stats: {
        main: group({ cacheWrite: 50, totalTokens: 50 }),
        subagents: zero,
        count: 2,
        turns: 0,
        steps: 0,
      },
    },
  });
  expect(rows()["Cache hit"]).toBeUndefined();
  expect(rows().Uncached).toBe("50 tok");
  expect(labels().some((label) => label.startsWith("Subagents"))).toBe(false);
  expect(popover().textContent).not.toContain("%");
});

test("hides a 0% subagent suffix while keeping its token spend", () => {
  const { popover, rows } = mount({
    usage: {
      tokens: 20,
      cost: 0,
      stats: {
        main: zero,
        subagents: group({ cacheWrite: 20, totalTokens: 20 }),
        count: 1,
        turns: 1,
        steps: 1,
      },
    },
  });
  expect(rows()["Subagents (1)"]).toBe("20 tok");
  expect(popover().textContent).not.toContain("0%");
});

test("shows cumulative cache hit rates for the main chat and subagents", () => {
  const usage: ChatUsage = {
    tokens: 160,
    cost: 0,
    stats: {
      main: group({ input: 20, cacheRead: 60, cacheWrite: 20, totalTokens: 100 }),
      subagents: group({ input: 25, output: 10, cacheRead: 50, cacheWrite: 25, totalTokens: 60 }),
      count: 2,
      turns: 3,
      steps: 5,
    },
  };
  const { rows } = mount({ usage });
  expect(rows()).toMatchObject({
    "Token usage": "160 tok",
    "Cache hit": "60%",
    Uncached: "40 tok",
    "Cache read": "60 tok",
    "Subagents (2)": "60 tok · 50%",
    Session: "3 turns · 5 steps",
  });
  expect(rows().Output).toBeUndefined();
});

test("clicking Compact context runs the compaction callback", () => {
  const onCompact = vi.fn();
  const { root } = mount({ canCompact: true, onCompact });
  const button = root.querySelector<HTMLButtonElement>(".usage-compact");
  expect(button?.textContent).toBe("Compact context");
  act(() => button!.click());
  expect(onCompact).toHaveBeenCalledOnce();
});

test("clamps above the visible keyboard bottom without forcing 96px height or 160px width", () => {
  vi.stubGlobal("visualViewport", {
    offsetLeft: 0,
    offsetTop: 40,
    width: 120,
    height: 60,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const { popover } = mount(
    {},
    { shell: new DOMRect(0, 0, 400, 800), anchor: new DOMRect(100, 700, 40, 24) },
  );
  const style = popover().style;
  expect(parseFloat(style.width)).toBe(108);
  expect(parseFloat(style.maxHeight)).toBe(54);
  expect(parseFloat(style.bottom)).toBe(706);
  expect(parseFloat(style.right)).toBe(286);
});

const pointerDown = (target: EventTarget) =>
  target.dispatchEvent(
    new Event("pointerdown", { bubbles: true, composed: true, cancelable: true }),
  );

test("a composed pointerdown on the anchor inside a shadow root does not close", () => {
  const onClose = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const shadow = host.attachShadow({ mode: "open" });
  const anchor = shadow.appendChild(document.createElement("button"));
  const inner = anchor.appendChild(document.createElement("span"));
  try {
    mount({ anchor, onClose });
    // happy-dom does not retarget target across a shadow boundary like browsers do,
    // so emulate a browser's composed path: target is the host, path reaches the anchor.
    const event = new Event("pointerdown", { bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(event, "target", { value: host, configurable: true });
    Object.defineProperty(event, "composedPath", {
      value: () => [inner, anchor, shadow, host, document],
      configurable: true,
    });
    act(() => {
      document.dispatchEvent(event);
    });
    expect(onClose).not.toHaveBeenCalled();
  } finally {
    host.remove();
  }
});

test("a composed pointerdown inside the popover does not close", () => {
  const onClose = vi.fn();
  const { popover } = mount({ onClose });
  act(() => {
    pointerDown(popover());
  });
  expect(onClose).not.toHaveBeenCalled();
});

test("a pointerdown outside the anchor and popover closes", () => {
  const onClose = vi.fn();
  mount({ onClose });
  const outside = document.body.appendChild(document.createElement("div"));
  try {
    act(() => {
      pointerDown(outside);
    });
    expect(onClose).toHaveBeenCalledOnce();
  } finally {
    outside.remove();
  }
});
