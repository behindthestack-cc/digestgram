# syntax=docker/dockerfile:1

# ---- build: install everything, build the web UI, then drop dev deps ----
FROM node:26-slim AS build
WORKDIR /app

# toolchain for native modules (bufferutil, utf-8-validate)
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ---- runtime ----
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node config ./config
COPY --chown=node:node src ./src

# listen on all interfaces inside the container (changes the image's copy only)
RUN sed -i 's|^  host: 127.0.0.1$|  host: 0.0.0.0|' config/config.yaml \
 && grep -q '^  host: 0.0.0.0$' config/config.yaml

# SQLite database + Telegram session live here — mount a volume to keep them
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME ["/app/data"]

USER node
EXPOSE 4477
# the server runs TypeScript directly, with tsx from node_modules (as npm start). Not through the tsx
# command: it kills a server that doesn't react at once, before the server has closed its database
CMD ["node", "--import", "tsx", "src/server/main.ts"]
