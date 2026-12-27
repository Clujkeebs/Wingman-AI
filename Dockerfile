# Wingman brain. Node 22 (built-in SQLite + FTS5), Claude Code (Agent SDK runtime), optional Codex CLI.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates curl ripgrep ffmpeg python3 python3-pip jq \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends gh \
 && npm i -g @railway/cli vercel netlify-cli --no-audit --no-fund \
 && rm -rf /var/lib/apt/lists/*
# What agents need for real files: spreadsheets, Word, slides, PDFs, charts, reading scans. Ready, so nobody installs it each time.
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr imagemagick zip unzip fonts-dejavu-core fonts-liberation && rm -rf /var/lib/apt/lists/* \
 && pip3 install --no-cache-dir --break-system-packages pandas openpyxl matplotlib python-docx python-pptx reportlab pypdf pdfplumber pillow beautifulsoup4 lxml
WORKDIR /app
COPY package.json package-lock.json ./
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
# Agents may start Claude Code but not read it. Linux then keeps what it was started with and holds in memory, such as the sign-ins
# of linked accounts, from their shells, which run as the same user.
RUN npm ci --no-audit --no-fund && chmod 711 node_modules/@anthropic-ai/claude-agent-sdk-linux-*/claude
# The agents' own browser (brain/hands/browser.ts): Chromium without a window, and the libraries it needs.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN npx playwright-core install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
COPY evals ./evals
# Compiles, and puts the files beside the program that are no TypeScript (test/build.test.ts checks that none is missing).
RUN npm run build && npm prune --omit=dev --no-audit --no-fund && npm i --no-save --no-audit --no-fund tsx \
 && rm -rf node_modules/onnxruntime-node/bin/napi-v*/darwin node_modules/onnxruntime-node/bin/napi-v*/win32 \
 && test "$(find node_modules -type d -name onnxruntime-node | wc -l)" = 1
# The build ends here if an agent's user can't start Claude Code, or can read it.
RUN setpriv --reuid=10001 --regid=10001 --clear-groups sh -c 'c=node_modules/@anthropic-ai/claude-agent-sdk-linux-$(node -p process.arch)/claude; "$c" --version && ! test -r "$c"'
# Dictation and the voice share that one ONNX Runtime (see "overrides" in package.json).
# Official account/device-code protocol and read-only Codex requests from the native app.
RUN npm i -g @openai/codex@0.179.0 --no-audit --no-fund && codex --version
ENV NODE_ENV=production WINGMAN_DATA=/data PORT=8787 HOME=/data/home
# Railway mounts the volume at /data as root; the brain creates its folders there at boot.
EXPOSE 8787
# Optional, revision-bound offline maintenance runs before any request or worker.
# Keep job data out of the server and every child it starts, even after a rejected job.
CMD ["sh", "-c", "if [ -n \"$WINGMAN_OWNER_JOB\" ]; then node --no-warnings=ExperimentalWarning dist/brain/owner-maintenance.js; unset WINGMAN_OWNER_JOB; fi; exec \"$@\"", "wingman", "node", "--no-warnings=ExperimentalWarning", "dist/brain/main.js"]
