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
        if (
          !req.url ||
          (!req.url.startsWith("/api/market/") &&
            !req.url.startsWith("/api/shariah/") &&
            !req.url.startsWith("/api/broker/robinhood/") &&
            !req.url.startsWith("/api/broker/alpaca/") &&
            !req.url.startsWith("/api/hf-proxy/"))
        ) {
          return next();
        }
        try {
          // @ts-expect-error -- JS worker module imported at dev runtime
          const mod = await import("./worker/index.js");
          const fullUrl = `http://localhost:3001${req.url}`;
          const method = req.method || "GET";
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === "string") headers.set(k, v);
            else if (Array.isArray(v)) headers.set(k, v.join(", "));
          }
          let body: string | undefined;
          if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
            body = await new Promise<string>((resolve) => {
              let chunks = "";
              req.on("data", (c: Buffer) => {
                chunks += c.toString();
              });
              req.on("end", () => resolve(chunks));
            });
          }
          const webReq = new Request(fullUrl, { method, headers, body });
          let webRes: Response;
          if (req.url.startsWith("/api/shariah/")) {
            webRes = await mod.handleShariahApiRequest(webReq);
          } else if (req.url.startsWith("/api/broker/robinhood/")) {
            webRes = await mod.handleRobinhoodRelayRequest(webReq);
          } else if (req.url.startsWith("/api/broker/alpaca/")) {
            webRes = await mod.handleAlpacaRelayRequest(webReq);
          } else if (req.url.startsWith("/api/hf-proxy/")) {
            webRes = await mod.handleHfProxyRequest(webReq);
          } else {
            webRes = await mod.handleMarketApiRequest(webReq);
          }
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
