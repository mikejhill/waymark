# Waymark: one container serving the API and the web app, with data on a volume.

# Build every package, then keep only the server's production files.
FROM node:26.15.1-bookworm-slim AS build
WORKDIR /src
RUN npm install --global pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/sync/package.json packages/sync/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile
COPY packages packages
RUN pnpm --recursive run build \
  && pnpm --filter @waymark/server deploy --prod --legacy /app \
  && cp -r packages/web/dist /app/web

FROM node:26.15.1-bookworm-slim
ENV NODE_ENV=production \
    WAYMARK_DATA_DIR=/data \
    WAYMARK_WEB_DIR=/app/web \
    WAYMARK_HOST=0.0.0.0 \
    WAYMARK_PORT=8080
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.js"]
