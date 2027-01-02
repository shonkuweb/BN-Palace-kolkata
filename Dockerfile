# ---------- Stage 1: Build Frontend & Admin ----------
FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html room.html checkout.html admin.html vite.config.js ./
COPY src ./src
COPY public ./public
RUN npm run build

# ---------- Stage 2: Production Server (SQLite + R2 + Static) ----------
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080 \
    DB_PATH=/data/bnpalace.db \
    UPLOAD_DIR=/data/uploads

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder --chown=node:node /app/dist ./dist
COPY --chown=node:node server ./server
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node public ./public

RUN mkdir -p /data/uploads && chown node:node /data /data/uploads
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
