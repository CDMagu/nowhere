import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        configure(proxy) {
          proxy.on("proxyReq", (proxyReq, req) => {
            // Translate only requests from this exact local development origin.
            // Preserve mismatched origins so the backend still rejects them.
            const host = req.headers.host ?? "";
            if (/^(127\.0\.0\.1|localhost)(?::[0-9]+)?$/.test(host) && req.headers.origin === `http://${host}`) {
              proxyReq.setHeader("origin", "http://127.0.0.1:8000");
            }
          });
        },
      },
    },
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("recharts")) return "charts";
          if (id.includes("d3-") || id.includes("victory-vendor"))
            return "chart-math";
          return "vendor";
        },
      },
    },
  },
});
