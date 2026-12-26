/** @file Vite configuration: React, workspace sources, and the dev server, which shares the API server's certificate. */

import path from "node:path";

import react from "@vitejs/plugin-react";
import {
  defineConfig,
  type Plugin,
  type ProxyOptions,
  type ServerOptions,
} from "vite";

import { SystemClock } from "../server/src/shared/clock.ts";
import { ConfigReader } from "../server/src/shared/config.ts";
import { TlsFiles } from "../server/src/tls/index.ts";
import metadata from "./package.json" with { type: "json" };

/** Serve the dev app like the API server `pnpm dev` starts: over HTTPS, unless plain HTTP is asked for. */
function devServer(): ServerOptions {
  const { tls, port } = ConfigReader.read(
    process.env,
    path.resolve(import.meta.dirname, "..", "server"),
  );
  const pair =
    tls === null ? null : new TlsFiles(tls, new SystemClock()).load();
  const api: ProxyOptions = {
    target: `${pair === null ? "http" : "https"}://localhost:${String(port)}`,
    ...(pair === null ? {} : { ca: pair.cert }),
  };
  return {
    port: 5173,
    ...(pair === null ? {} : { https: { cert: pair.cert, key: pair.key } }),
    proxy: { "/api": api, "/feeds": api },
  };
}

/**
 * Name the files that come later in the page, so the browser gets them when it has time, and
 * the service worker, which keeps all a page names, has them without a connection.
 */
function nameLaterFiles(): Plugin {
  return {
    name: "waymark-later-files",
    transformIndexHtml: {
      order: "post",
      handler: (_html, { bundle }) =>
        Object.values(bundle ?? {})
          .filter((file) => file.type === "chunk" && file.isDynamicEntry)
          .flatMap((file) => [
            file.fileName,
            ...(file.type === "chunk"
              ? (file.viteMetadata?.importedCss ?? [])
              : []),
          ])
          .map((fileName) => ({
            tag: "link",
            attrs: { rel: "prefetch", href: `/${fileName}` },
            injectTo: "head" as const,
          })),
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [react(), nameLaterFiles()],
  define: { "import.meta.env.APP_VERSION": JSON.stringify(metadata.version) },
  resolve: { conditions: ["@waymark/source"] },
  ...(command === "serve" ? { server: devServer() } : {}),
  build: { sourcemap: true, target: "es2022" },
}));
