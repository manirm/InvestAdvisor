import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import type { Plugin } from "vite";

function localYahooMarketDevPlugin(): Plugin {
  return {
    name: "local-yahoo-market-dev",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith("/api/market/")) {
          return next();
        }
        try {
          // @ts-expect-error -- JS worker module imported at dev runtime
          const mod = await import("./worker/index.js");
          const fullUrl = `http://localhost:3001${req.url}`;
          const webReq = new Request(fullUrl, { method: req.method || "GET" });
          const webRes: Response = await mod.handleMarketApiRequest(webReq);
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(await webRes.text());
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Dev API error" }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localYahooMarketDevPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          recharts: ["recharts"],
          webllm: ["@mlc-ai/web-llm"],
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
