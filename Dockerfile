FROM docker.io/library/node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
ENV npm_config_nodedir=/usr/local
WORKDIR /opt/switchyard
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
WORKDIR /opt/harnesses
COPY deploy/harnesses/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM docker.io/library/node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git openssh-client ripgrep libgomp1 chromium fonts-liberation \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    HOME=/home/node \
    SWITCHYARD_BROWSER_HEADLESS=1 \
    SWITCHYARD_PORT=8787 \
    SWITCHYARD_WORKSPACES=/home/node/.local/share/Switchyard/workspaces \
    PATH="/home/node/.local/bin:/opt/harnesses/node_modules/.bin:${PATH}"
WORKDIR /opt/switchyard
COPY --from=build /opt/switchyard/node_modules ./node_modules
COPY --from=build /opt/harnesses /opt/harnesses
COPY package.json LICENSE NOTICE.md ./
COPY bin ./bin
COPY shared ./shared
COPY sidecar ./sidecar
COPY frontend ./frontend
# Generated shared modules can inherit a private umask. Keep root ownership
# and make the application code readable for the unprivileged controller.
# Either service may initialize the shared socket volume first.
RUN chmod -R a+rX ./shared && install -d -o node -g node -m 0700 /run/switchyard-runtime
USER node
HEALTHCHECK --start-period=45s --interval=30s --timeout=6s --retries=3 \
    CMD ["node","-e","fetch('http://127.0.0.1:8787/api/health',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","sidecar/index.js"]
