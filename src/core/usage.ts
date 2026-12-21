import type { Usage } from "@earendil-works/pi-ai";
import type { UsageState } from "@earendil-works/pi-durable";

/** Tokens of one group of conversations, split the way providers report them. */
export type UsageGroup = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
};

/** The chat's spend as the UI shows it, with a breakdown by main chat and subagents. */
export type ChatUsage = {
  tokens: number;
  cost: number;
  stats?: {
    main: UsageGroup;
    subagents: UsageGroup;
    /** Subagent conversations, including those that spent nothing yet. */
    count: number;
    turns: number;
    steps: number;
  };
};

/**
 * Sum spends into one. Missing numbers read as 0, so usage read back from storage, which may
 * predate a field, still adds up.
 */
export function addUsage(total: Usage | undefined, usage: Usage): Usage {
  if (!total) return structuredClone(usage);
  const sum = (a: number | undefined, b: number | undefined) => (a ?? 0) + (b ?? 0);
  // Breakdowns only some providers report: kept when either side has one, absent otherwise.
  const optional = (key: "cacheWrite1h" | "reasoning" | "imageOutput") =>
    total[key] === undefined && usage[key] === undefined
      ? {}
      : { [key]: sum(total[key], usage[key]) };
  return {
    input: sum(total.input, usage.input),
    output: sum(total.output, usage.output),
    ...optional("reasoning"),
    ...optional("imageOutput"),
    cacheRead: sum(total.cacheRead, usage.cacheRead),
    cacheWrite: sum(total.cacheWrite, usage.cacheWrite),
    ...optional("cacheWrite1h"),
    totalTokens: sum(total.totalTokens, usage.totalTokens),
    cost: {
      input: sum(total.cost?.input, usage.cost?.input),
      output: sum(total.cost?.output, usage.cost?.output),
      cacheRead: sum(total.cost?.cacheRead, usage.cost?.cacheRead),
      cacheWrite: sum(total.cost?.cacheWrite, usage.cost?.cacheWrite),
      total: sum(total.cost?.total, usage.cost?.total),
      // Billed only when every part was billed; one catalog estimate makes the sum an estimate.
      ...(total.cost?.totalFromProvider && usage.cost?.totalFromProvider
        ? { totalFromProvider: true }
        : {}),
    },
  };
}

/**
 * Sum every conversation's spend into the chat total, keeping the main chat's usage apart from
 * its subagents'. Tokens and cost add up exactly as the plain total did: every model and tool
 * bucket counts, missing numbers count as 0.
 */
export function summarizeChatUsage(
  rows: Iterable<{ subagent: boolean; usage: UsageState | undefined }>,
  turns: number,
  steps: number,
): ChatUsage {
  const main = emptyGroup();
  const subagents = emptyGroup();
  let count = 0;
  let cost = 0;
  for (const row of rows) {
    if (row.subagent) count += 1;
    const group = row.subagent ? subagents : main;
    for (const bucket of [row.usage?.models ?? {}, row.usage?.tools ?? {}]) {
      for (const item of Object.values(bucket)) {
        group.input += item.input ?? 0;
        group.output += item.output ?? 0;
        group.cacheRead += item.cacheRead ?? 0;
        group.cacheWrite += item.cacheWrite ?? 0;
        group.totalTokens += item.totalTokens ?? 0;
        cost += item.cost?.total ?? 0;
      }
    }
  }
  return {
    tokens: main.totalTokens + subagents.totalTokens,
    cost,
    stats: { main, subagents, count, turns, steps },
  };
}

/** Share of prompt tokens served from cache, as a percentage; undefined before any prompt tokens. */
export function cacheHitRate(group: UsageGroup): number | undefined {
  const denominator = group.input + group.cacheRead + group.cacheWrite;
  return denominator === 0 ? undefined : (group.cacheRead / denominator) * 100;
}

function emptyGroup(): UsageGroup {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
}
