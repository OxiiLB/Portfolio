// Spend guard for the assistant: a hard monthly budget in USD and a daily
// question cap. Before each call we reserve the worst-case cost of one answer;
// after the call we replace it with the real cost from the API's token usage.
// So the month can never go over budget, even with many visitors at once.
//
// Counters live in Upstash Redis when UPSTASH_REDIS_REST_* is set (required on
// serverless hosts such as Vercel), otherwise in Nitro storage "assistant-usage".

/** claude-haiku-5-5 prices in USD per token (prompts under 100K tokens). */
export const PRICE = { input: 0.1 / 1_000_000, output: 0.5 / 1_000_000 };

/** Hard cap on answer length (max_tokens) sent to the API. */
export const MAX_OUTPUT_TOKENS = 400;

/** Upper bound on one request's input: system prompt + 4 passages + trimmed history + question. */
const MAX_INPUT_TOKENS = 3_000;

/** Cost of the most expensive possible question, used as the reservation. */
export const WORST_CASE_USD = MAX_INPUT_TOKENS * PRICE.input + MAX_OUTPUT_TOKENS * PRICE.output;

interface Usage {
  usd: number;
  questions: number;
}

const storage = () => useStorage<Usage>("assistant-usage");

function periodKeys() {
  const now = new Date().toISOString(); // UTC
  return { month: `month-${now.slice(0, 7)}`, day: `day-${now.slice(0, 10)}` };
}

async function read(key: string): Promise<Usage> {
  return (await storage().getItem(key)) ?? { usd: 0, questions: 0 };
}

// Serialize read-modify-write so two requests at the same moment can't both slip under the cap.
let lock: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn, fn);
  lock = run.catch(() => {});
  return run;
}

export type Reservation = { ok: true; release: (actualUsd: number) => Promise<void> } | { ok: false; reason: "month" | "day" };

// --- Shared store (Upstash Redis) -------------------------------------------
// On serverless hosts many instances run at once, so the in-process lock above
// is not enough. Check-and-increment runs as one Lua script, which Redis
// executes atomically: two instances can't both slip under the cap.
// Each period is a hash { usd, questions } that expires on its own.

const MONTH_TTL_S = 40 * 24 * 3600;
const DAY_TTL_S = 2 * 24 * 3600;

// KEYS: month, day. ARGV: cost, monthly budget, daily questions, month TTL, day TTL.
const RESERVE_LUA = `
local cost = tonumber(ARGV[1])
local musd = tonumber(redis.call('HGET', KEYS[1], 'usd') or '0')
local dq = tonumber(redis.call('HGET', KEYS[2], 'questions') or '0')
if musd + cost > tonumber(ARGV[2]) then return 'month' end
if dq >= tonumber(ARGV[3]) then return 'day' end
redis.call('HINCRBYFLOAT', KEYS[1], 'usd', cost)
redis.call('HINCRBY', KEYS[1], 'questions', 1)
redis.call('HINCRBYFLOAT', KEYS[2], 'usd', cost)
redis.call('HINCRBY', KEYS[2], 'questions', 1)
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4]))
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[5]))
return 'ok'`;

// KEYS: month, day. ARGV: diff (actual - reserved). Never lets a counter go below 0.
const RELEASE_LUA = `
for i = 1, 2 do
  local v = tonumber(redis.call('HINCRBYFLOAT', KEYS[i], 'usd', ARGV[1]))
  if v < 0 then redis.call('HSET', KEYS[i], 'usd', 0) end
end
return 'ok'`;

async function reserveRedis(
  redis: NonNullable<ReturnType<typeof useRedis>>,
  monthlyBudgetUsd: number,
  dailyQuestions: number,
): Promise<Reservation> {
  const { month, day } = periodKeys();
  const keys = [`usage:${month}`, `usage:${day}`];
  const result = await redis.eval<string[], string>(RESERVE_LUA, keys, [
    String(WORST_CASE_USD),
    String(monthlyBudgetUsd),
    String(dailyQuestions),
    String(MONTH_TTL_S),
    String(DAY_TTL_S),
  ]);
  if (result === "month" || result === "day") return { ok: false, reason: result };

  let settled = false;
  return {
    ok: true,
    release: async (actualUsd: number) => {
      if (settled) return;
      settled = true;
      const diff = actualUsd - WORST_CASE_USD;
      if (diff === 0) return;
      try {
        await redis.eval<string[], string>(RELEASE_LUA, keys, [String(diff)]);
      } catch (err) {
        // Failing here only leaves the worst case counted, which is the safe side.
        console.error("[usage] release failed", err);
      }
    },
  };
}

/** Reserve the worst-case cost of one answer, or refuse if a cap would be crossed. */
export function reserve(monthlyBudgetUsd: number, dailyQuestions: number): Promise<Reservation> {
  const redis = useRedis();
  if (redis) return reserveRedis(redis, monthlyBudgetUsd, dailyQuestions);

  // Fallback for local dev and single-process Node hosts: Nitro storage + in-process lock.
  return locked(async () => {
    const { month, day } = periodKeys();
    const m = await read(month);
    const d = await read(day);
    if (m.usd + WORST_CASE_USD > monthlyBudgetUsd) return { ok: false, reason: "month" };
    if (d.questions >= dailyQuestions) return { ok: false, reason: "day" };

    await storage().setItem(month, { usd: m.usd + WORST_CASE_USD, questions: m.questions + 1 });
    await storage().setItem(day, { usd: d.usd + WORST_CASE_USD, questions: d.questions + 1 });

    let settled = false;
    return {
      ok: true,
      // Swap the reservation for what the call really cost (0 if it failed before any tokens).
      release: (actualUsd: number) =>
        locked(async () => {
          if (settled) return;
          settled = true;
          const diff = actualUsd - WORST_CASE_USD;
          const m2 = await read(month);
          const d2 = await read(day);
          await storage().setItem(month, { ...m2, usd: Math.max(0, m2.usd + diff) });
          await storage().setItem(day, { ...d2, usd: Math.max(0, d2.usd + diff) });
        }),
    };
  });
}

/** Real cost of a finished call, from the usage block the API returns. */
export function costOf(usage: { input_tokens: number; output_tokens: number } | undefined): number {
  if (!usage) return WORST_CASE_USD;
  return usage.input_tokens * PRICE.input + usage.output_tokens * PRICE.output;
}
