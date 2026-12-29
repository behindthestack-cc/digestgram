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

# Claude Code, for a Claude subscription: one exact version, the one the tests' recordings were made with. Not a
# package of the app, because an install without Docker uses the user's own. Its postinstall puts the program in
# place, and npm 12 runs that only when it is allowed by name; `claude --version` fails the build without it.
RUN npm install -g --allow-scripts=@anthropic-ai/claude-code @anthropic-ai/claude-code@2.1.356 \
 && claude --version \
 && npm cache clean --force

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
