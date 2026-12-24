# ERP Demo: one container, files as the database (data/ on a persistent volume).
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production PORT=3100 SEED_SET=demo

# Dependencies first: this layer is reused from the build cache while package*.json are unchanged.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# The app itself (rebuilt on every code change; fast).
COPY . .
# data/ belongs to the "node" user; a new named volume takes this owner, so the app runs as non-root.
RUN mkdir -p /app/data && chown node:node /app/data
USER node

# Mount a volume here so the data survives deploys. Empty on first start = sample data is created.
VOLUME ["/app/data"]
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

CMD ["node", "server/index.js"]
