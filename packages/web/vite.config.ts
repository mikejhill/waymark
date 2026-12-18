/** @file Vite configuration: React, workspace sources, and the dev proxy to the API server. */

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: { conditions: ["@waymark/source"] },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8080",
      "/feeds": "http://localhost:8080",
    },
  },
  build: { sourcemap: true, target: "es2022" },
});
