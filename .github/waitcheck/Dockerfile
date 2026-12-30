FROM golang:1.26.0-bookworm AS go
FROM node:22.16.0-bookworm
COPY --from=go /usr/local/go /usr/local/go
ENV PATH=/usr/local/go/bin:$PATH GOTOOLCHAIN=local GOPATH=/home/node/go PLAYWRIGHT_BROWSERS_PATH=/opt/pw
WORKDIR /work
COPY source/package.json source/package-lock.json ./
COPY source/helper/go.mod source/helper/go.sum ./helper/
RUN test "$(node -v)" = v22.16.0 && go version | grep -q ' go1.26.0 ' && \
    node -e 'for(const p of Object.values(require("./package-lock.json").packages)) if(p.resolved && (!p.integrity || !p.resolved.startsWith("https://registry.npmjs.org/"))) process.exit(1)' && \
    npm ci --ignore-scripts --no-audit --no-fund && \
    node node_modules/playwright-core/cli.js install --with-deps chromium webkit && \
    chown -R node:node /work
# Match the archive utilities used by the production Dockerfile and the appkit fixture.
RUN if command -v zip >/dev/null; then echo "zip already present"; else echo "zip missing before correction"; fi; \
    if command -v unzip >/dev/null; then echo "unzip already present"; else echo "unzip missing before correction"; fi; \
    apt-get update -qq && apt-get install -y --no-install-recommends zip=3.0-13 unzip=6.0-28 && \
    zip -v >/dev/null && unzip -v >/dev/null && echo "archive tools verified"
USER node
RUN cd helper && go mod download && go mod verify
# No application code in any networked RUN instruction.
COPY --chown=node:node source/ ./
COPY browser.mjs offline.sh /opt/
ENV HOME=/home/node npm_config_offline=true GOPROXY=off GOSUMDB=off GOTELEMETRY=off CI=true
