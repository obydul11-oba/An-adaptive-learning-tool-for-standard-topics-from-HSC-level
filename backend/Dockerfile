FROM node:22-slim AS builder

WORKDIR /srv
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

FROM node:22-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr tesseract-ocr-ben tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV STORAGE_DIR=/srv/storage

WORKDIR /srv
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /srv/dist ./dist

RUN useradd -m app && mkdir -p /srv/storage && chown -R app:app /srv
USER app

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8000) + '/api/v1/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/src/startAll.js"]
