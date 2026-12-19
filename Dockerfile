# Wingman brain. Node 22 (built-in SQLite + FTS5), Claude Code (Agent SDK runtime), optional Codex CLI.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates curl ripgrep ffmpeg python3 python3-pip jq \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends gh \
 && npm i -g @railway/cli vercel netlify-cli --no-audit --no-fund \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
COPY evals ./evals
RUN npx tsc && npm prune --omit=dev --no-audit --no-fund && npm i --no-save --no-audit --no-fund tsx \
 && rm -rf node_modules/onnxruntime-node/bin/napi-v*/darwin node_modules/onnxruntime-node/bin/napi-v*/win32
# Codex CLI is the failover brain (ChatGPT plan); installed only when asked for at build time.
ARG WITH_CODEX=0
RUN if [ "$WITH_CODEX" = "1" ]; then npm i -g @openai/codex; fi
ENV NODE_ENV=production WINGMAN_DATA=/data PORT=8787 HOME=/data/home
# Railway mounts the volume at /data as root; the brain creates its folders there at boot.
EXPOSE 8787
CMD ["node", "--no-warnings=ExperimentalWarning", "dist/brain/main.js"]
