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

/** The parts of the build that Vite has no setting for. */
class WebBuild {
  /** Serve the dev app like the API server `pnpm dev` starts: over HTTPS, unless plain HTTP is asked for. */
  static devServer(env: NodeJS.ProcessEnv): ServerOptions {
    const { tls, port } = ConfigReader.read(
      env,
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
  static nameLaterFiles(): Plugin {
    return {
      name: "waymark-later-files",
      transformIndexHtml: {
        order: "post",
        handler: (_html, { bundle }) =>
          Object.values(bundle ?? {})
            // Also those that only other later files are made from.
            .filter((file) =>
              file.type === "chunk"
                ? !file.isEntry
                : // A font, which only a style may name.
                  file.fileName.endsWith(".woff2"),
            )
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
}

export default defineConfig(({ command }) => ({
  plugins: [react(), WebBuild.nameLaterFiles()],
  define: { "import.meta.env.APP_VERSION": JSON.stringify(metadata.version) },
  resolve: { conditions: ["@waymark/source"] },
  ...(command === "serve" ? { server: WebBuild.devServer(process.env) } : {}),
  experimental: {
    // Scripts and styles find each other from where they are, so the app also works under a path.
    renderBuiltUrl: (_file, { hostType }) =>
      hostType === "html" ? undefined : { relative: true },
  },
  build: {
    sourcemap: true,
    target: "es2022",
    rolldownOptions: {
      input: { index: "index.html", sw: "src/service-worker/main.ts" },
      // A browser finds a new version of the worker by its address, which therefore stays the same.
      output: {
        entryFileNames: ({ name }) =>
          name === "sw" ? "sw.js" : "assets/[name]-[hash].js",
      },
    },
  },
}));
