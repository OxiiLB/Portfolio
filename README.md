# Romain Giraud · Portfolio

Nuxt 3 site (light theme, English at / and French at /fr): token-style hero with attention-weight hover, an embedding-map background, link hub, AI projects, services, and a RAG assistant that answers questions about Romain.

## Setup

```bash
npm install
cp .env.example .env   # then paste your Anthropic API key
npm run dev            # http://localhost:3000
```

Without `ANTHROPIC_API_KEY` the site works, and the assistant replies that it isn't switched on yet.

## Editing content

- **`data/profile.ts`**: headline, links, projects, services, suggested questions. Shown on the page **and** indexed by the assistant.
- **`server/knowledge/*.md`**: extra facts for the assistant only (bio, how missions work, FAQ). Each `## Heading` becomes one searchable passage. Add a file and it is picked up automatically.

Search for `TODO(Romain)` to find everything that still holds placeholder content.

## How the assistant works

`server/api/ask.post.ts` → `server/utils/knowledge.ts`

1. Profile data and markdown are split into short passages.
2. The visitor's question is matched against them with BM25 keyword search (top 4 passages).
3. Claude Haiku 5.5 (`claude-haiku-5-5`) answers using only those passages and streams the reply back as NDJSON; the passages used are shown as sources.
4. Requests are rate limited per IP (8/minute, 40/hour).

## Cost limits

The assistant can never spend more than **$2.50 a month (under €3)**. See `server/utils/usage.ts`.

- Before each call it reserves the worst-case cost of one answer (~$0.0005); after the call it records the real cost from the API's token usage.
- When the month's budget is used up, or after 200 questions in a day, it politely refuses and points visitors to your contact links.
- Change the limits on the host with `NUXT_ASSISTANT_MONTHLY_BUDGET_USD` and `NUXT_ASSISTANT_DAILY_QUESTIONS`.
- Counters and rate limits live in **Upstash Redis** when `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are set: the check-and-increment is a single Lua script, so the cap holds across serverless instances. Without them (local dev, a single Node server) counters fall back to `.data/assistant-usage` and rate limits to memory.
- Extra safety net: use a dedicated API key in its own Console workspace, with prepaid credits and auto-reload off.

## Deploying (Vercel + Upstash, giraudlabs.com)

The site is not public yet. Setup, done once:

1. **Upstash**: create a free Redis database in an EU region (e.g. `eu-west-1`) and copy its REST URL and token.
2. **Vercel**: import the GitHub repo (framework: Nuxt, auto-detected). In Settings → Environment Variables, for Production and Preview, set:
   - `ANTHROPIC_API_KEY` (a dedicated key in its own Console workspace, prepaid credits, auto-reload off)
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
   - `NUXT_PUBLIC_SITE_URL=https://giraudlabs.com`
3. Functions run in `cdg1` (Paris) with `maxDuration: 30`, set in `nuxt.config.ts` → `nitro.vercel`.
4. Pushing a branch gives a Preview URL (protected by Vercel auth by default). Check that answers stream progressively and that `usage:*` keys appear in Upstash.

To build the Vercel output locally: `NITRO_PRESET=vercel npm run build` (writes `.vercel/output`).

### Go-live checklist (when the content is ready)

1. `grep -rn "TODO(Romain)"` returns nothing but docs.
2. Vercel → Project → Domains: add `giraudlabs.com` and `www.giraudlabs.com` (redirect www → apex).
3. Cloudflare → DNS for giraudlabs.com:
   - `A` `@` → `76.76.21.21`
   - `CNAME` `www` → `cname.vercel-dns.com`
   - Both **DNS only (grey cloud)**: Vercel issues the TLS certificate, and the Cloudflare proxy would buffer the streamed answers.
4. Promote the deployment to Production. Check `https://giraudlabs.com/robots.txt`, `/sitemap.xml`, both languages and the assistant.

Any other Node host (a VPS) also works: `npm run build`, then `node .output/server/index.mjs` with the same env vars (Upstash optional there).
