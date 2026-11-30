import { Redis } from "@upstash/redis";

// Shared Redis (Upstash) for state that must be shared across serverless
// instances: the assistant's spend counters and rate limits. Returns null when
// UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set, so local dev
// and single-process Node hosts fall back to Nitro storage and in-memory maps.
let client: Redis | null | undefined;

export function useRedis(): Redis | null {
  if (client === undefined) {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    client = url && token ? new Redis({ url, token }) : null;
  }
  return client;
}
