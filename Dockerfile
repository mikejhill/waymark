# Waymark: one container serving the API and the web app, with data on a volume.

# Build every package, then keep only the server's production files.
FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build
WORKDIR /src
RUN npm install --global pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/sync/package.json packages/sync/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile
COPY packages packages
# The app shows what is new in it.
COPY CHANGELOG.md ./
RUN pnpm --recursive run build \
  && pnpm --filter @waymark/server deploy --prod --legacy /app \
  && cp -r packages/web/dist /app/web

FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214
ENV NODE_ENV=production \
    WAYMARK_DATA_DIR=/data \
    WAYMARK_WEB_DIR=/app/web \
    WAYMARK_HOST=0.0.0.0
# The server needs only Node.js. The package managers in the base image bring their own
# dependencies, with their own vulnerabilities.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
# HTTPS, or 8080 where plain HTTP was asked for
EXPOSE 8443 8080
HEALTHCHECK --interval=30s --timeout=3s CMD ["node", "dist/health.js"]
CMD ["node", "dist/main.js"]
