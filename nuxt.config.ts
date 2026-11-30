// Public address of the site, e.g. https://romaingiraud.dev (no trailing slash).
// Needed at build time: it makes hreflang, canonical, og:image and the sitemap
// absolute, which search engines and social previews require.
const siteUrl = (process.env.NUXT_PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");

export default defineNuxtConfig({
  compatibilityDate: "2024-11-01",
  devtools: { enabled: true },
  css: ["~/assets/css/main.css"],
  modules: ["@nuxtjs/i18n"],

  i18n: {
    // English at /, French at /fr. UI strings live in i18n/locales/*.json;
    // profile content (projects, services…) is translated in data/profile.ts.
    locales: [
      { code: "en", language: "en-US", name: "English", file: "en.json" },
      { code: "fr", language: "fr-FR", name: "Français", file: "fr.json" },
    ],
    defaultLocale: "en",
    baseUrl: siteUrl,
    strategy: "prefix_except_default",
    detectBrowserLanguage: { useCookie: true, cookieKey: "i18n_lang", redirectOn: "root" },
  },

  runtimeConfig: {
    // Assistant spend limits. Override on the host with
    // NUXT_ASSISTANT_MONTHLY_BUDGET_USD and NUXT_ASSISTANT_DAILY_QUESTIONS.
    // $2.50 stays under €3 at any usual exchange rate.
    assistantMonthlyBudgetUsd: 2.5,
    assistantDailyQuestions: 200,
    public: { siteUrl },
  },

  nitro: {
    // Markdown files in server/knowledge/ are bundled and indexed by the assistant.
    serverAssets: [{ baseName: "knowledge", dir: "./knowledge" }],
    // Fallback store for the assistant's spend counters, used only when
    // UPSTASH_REDIS_REST_URL/TOKEN are not set (see server/utils/redis.ts).
    // A file on disk is fine on a single Node server; on Vercel set the
    // Upstash variables, since the filesystem there is ephemeral and per instance.
    storage: {
      "assistant-usage": { driver: "fs", base: "./.data/assistant-usage" },
    },
    devStorage: {
      "assistant-usage": { driver: "fs", base: "./.data/assistant-usage" },
    },
    // Vercel preset (auto-detected on Vercel): run functions in Paris and give
    // streamed answers enough time to finish.
    vercel: {
      functions: { maxDuration: 30, regions: ["cdg1"] },
    },
  },

  app: {
    head: {
      title: "Romain Giraud · Freelance AI engineer",
      meta: [
        { charset: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        {
          name: "description",
          content:
            "Romain Giraud, freelance AI engineer. RAG assistants, LLM agents and AI features for your business. Ask my assistant anything about my work.",
        },
        { name: "theme-color", content: "#FAF9F3" },
      ],
      link: [
        { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,300..800&family=JetBrains+Mono:wght@400;500;600&display=swap",
        },
      ],
    },
  },
});
