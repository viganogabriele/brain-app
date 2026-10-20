# syntax=docker/dockerfile:1

ARG NODE_IMAGE=node:24-bookworm-slim

# ---- toolchain: pnpm and the compilers better-sqlite3 needs (it builds from source) ----
FROM ${NODE_IMAGE} AS toolchain
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable

# ---- build: install everything, build the web app ----
FROM toolchain AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
COPY examples/vault/package.json examples/vault/
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json vite.config.ts ./
COPY shared shared
COPY web web
RUN pnpm --filter @brain/web build

# ---- deps: production dependencies of the server only ----
FROM toolchain AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
COPY examples/vault/package.json examples/vault/
RUN pnpm install --frozen-lockfile --prod --filter @brain/server...

# ---- runtime ----
FROM ${NODE_IMAGE} AS runtime

ARG CLAUDE_CODE_VERSION=2.1.304
ARG CODEX_VERSION=0.163.0
ARG BRAIN_UID=1000
ARG BRAIN_GID=1000

RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 ca-certificates openssh-client tini \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" "@openai/codex@${CODEX_VERSION}" \
 && npm cache clean --force

# The base image ships a `node` user at uid 1000: replace it with `brain` at the requested ids.
RUN (userdel -r node 2>/dev/null || true) \
 && (groupdel node 2>/dev/null || true) \
 && groupadd --gid "${BRAIN_GID}" brain \
 && useradd --uid "${BRAIN_UID}" --gid "${BRAIN_GID}" --create-home --shell /bin/bash brain \
 && mkdir -p /data/vault /data/app /home/brain/.claude /home/brain/.codex /home/brain/.ssh \
 && chown -R brain:brain /data /home/brain \
 && git config --system --add safe.directory '*'

WORKDIR /app
COPY --from=deps --chown=brain:brain /app/node_modules node_modules
COPY --from=deps --chown=brain:brain /app/server/node_modules server/node_modules
COPY --from=deps --chown=brain:brain /app/shared/node_modules shared/node_modules
COPY --chown=brain:brain package.json pnpm-workspace.yaml ./
COPY --chown=brain:brain shared/package.json shared/
COPY --chown=brain:brain shared/src shared/src
COPY --chown=brain:brain server/package.json server/
COPY --chown=brain:brain server/src server/src
COPY --from=build --chown=brain:brain /app/web/dist web/dist

ENV NODE_ENV=production \
    HOME=/home/brain \
    WEB_DIST=/app/web/dist \
    HOST=0.0.0.0 \
    PORT=3000 \
    VAULT_PATH=/data/vault \
    DATA_PATH=/data/app \
    GIT_SSH_COMMAND="ssh -i /home/brain/.ssh/deploy_key -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/data/app/known_hosts"

USER brain
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"]

ENTRYPOINT ["tini", "--"]
CMD ["node", "server/src/main.ts"]
