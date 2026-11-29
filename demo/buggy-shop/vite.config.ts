import { defineConfig, loadEnv } from "vite";

// Default: the "buggy-shop" project created by `seed_demo`.
const DEFAULT_DSN = "http://0996015a936e583a6b05b82ef974de86@localhost:8000/1";

export default defineConfig(({ mode }) => {
  const dsn = loadEnv(mode, process.cwd(), "VITE_").VITE_FAULTKEEPER_DSN || DEFAULT_DSN;
  const { origin, username: publicKey, pathname } = new URL(dsn);
  const projectId = pathname.replace(/\//g, "");

  // Ad blockers drop requests that look like Sentry ingest (`/envelope/?sentry_key=`).
  // The SDK's `tunnel` option sends events to this same-origin path instead, and the
  // dev server forwards them to Faultkeeper, the setup Sentry recommends for this.
  const tunnel = {
    "/tunnel": {
      target: origin,
      changeOrigin: true,
      rewrite: () => `/api/${projectId}/envelope/?sentry_key=${publicKey}`,
    },
  };

  return {
    define: { "import.meta.env.VITE_FAULTKEEPER_DSN": JSON.stringify(dsn) },
    server: { port: 5174, strictPort: true, proxy: tunnel },
    preview: { port: 5174, strictPort: true, proxy: tunnel },
    // Unminified until source-map symbolication lands (phase 3), so stack traces
    // stay readable and grouping stays stable across builds (ADR 0007).
    build: { minify: false, sourcemap: true },
  };
});
