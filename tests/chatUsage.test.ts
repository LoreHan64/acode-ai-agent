import type { Usage } from "@earendil-works/pi-ai";
import type { UsageState } from "@earendil-works/pi-durable";
import { expect, test } from "vitest";
import { cacheHitRate, summarizeChatUsage, type UsageGroup } from "../src/core/usage";

function usage(overrides: Partial<Usage> = {}): Usage {
  return {
    input: 100,
    output: 20,
    cacheRead: 50,
    cacheWrite: 10,
    totalTokens: 180,
    cost: {
      input: 0.01,
      output: 0.02,
      cacheRead: 0.001,
      cacheWrite: 0.002,
      total: 0.033,
    },
    ...overrides,
  };
}

function state(models: Record<string, Usage> = {}, tools: Record<string, Usage> = {}): UsageState {
  return { models, tools } as UsageState;
}

const zero: UsageGroup = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };

test("summarizeChatUsage keeps main and subagent spend apart and adds them up", () => {
  const result = summarizeChatUsage(
    [
      {
        subagent: false,
        usage: state({ "anthropic/claude": usage() }, { bash: usage({ totalTokens: 40 }) }),
      },
      { subagent: false, usage: state({ "openai/gpt": usage({ totalTokens: 60, output: 5 }) }) },
      { subagent: true, usage: state({ "anthropic/claude": usage({ totalTokens: 30 }) }) },
    ],
    2,
    7,
  );
  expect(result.stats).toEqual({
    main: {
      input: 300,
      output: 45,
      cacheRead: 150,
      cacheWrite: 30,
      totalTokens: 180 + 40 + 60,
    },
    subagents: { input: 100, output: 20, cacheRead: 50, cacheWrite: 10, totalTokens: 30 },
    count: 1,
    turns: 2,
    steps: 7,
  });
  expect(result.tokens).toBe(180 + 40 + 60 + 30);
  expect(result.cost).toBeCloseTo(0.033 * 4);
});

test("summarizeChatUsage counts subagents without usage and tolerates missing fields", () => {
  const legacy = { totalTokens: 12, cost: { total: 0.5 } } as unknown as Usage;
  const result = summarizeChatUsage(
    [
      { subagent: false, usage: state({ m: legacy }) },
      { subagent: true, usage: undefined },
      { subagent: true, usage: state() },
      { subagent: true, usage: { models: {}, tools: {} } as UsageState },
    ],
    0,
    0,
  );
  expect(result.tokens).toBe(12);
  expect(result.cost).toBe(0.5);
  expect(result.stats?.count).toBe(3);
  expect(result.stats?.main).toEqual({ ...zero, totalTokens: 12 });
  expect(result.stats?.subagents).toEqual(zero);
});

test("summarizeChatUsage totals nothing for an empty chat", () => {
  const result = summarizeChatUsage([], 0, 0);
  expect(result).toEqual({
    tokens: 0,
    cost: 0,
    stats: { main: zero, subagents: zero, count: 0, turns: 0, steps: 0 },
  });
});

test("cacheHitRate is the cached share of prompt tokens, or undefined without any", () => {
  expect(cacheHitRate({ ...zero, input: 20, cacheRead: 60, cacheWrite: 20 })).toBe(60);
  expect(cacheHitRate({ ...zero, cacheWrite: 50 })).toBe(0);
  expect(cacheHitRate(zero)).toBeUndefined();
  // Output tokens never enter the rate.
  expect(cacheHitRate({ ...zero, cacheRead: 30, output: 70 })).toBe(100);
});
