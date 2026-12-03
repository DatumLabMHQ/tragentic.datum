# Tragentic on a server. Secrets never go into the image: the host passes them in as variables at
# run time, and the ledger lives on a persistent volume mounted at TREASURER_DATA_DIR.
FROM node:24-bookworm-slim

# better-sqlite3 is a native module. These are only used if no prebuilt binary matches.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx next build

ENV NODE_ENV=production
ENV TREASURER_ROOT=/app
EXPOSE 8080
CMD ["npx", "tsx", "scripts/serve.ts"]
