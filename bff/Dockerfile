ARG NODE_IMAGE=node:24.22.1-bookworm-slim

FROM ${NODE_IMAGE} AS builder
WORKDIR /app

COPY package.json tsconfig.json ./
RUN npm install
COPY src ./src
RUN npm run build

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=9070
ENV HOST=0.0.0.0
ENV DATA_DIR=/data

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/dist ./dist

RUN mkdir -p /data/snapshots /data/skins /data/covers /data/cloud-inputs && chown -R node:node /data /app
USER node

EXPOSE 9070
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:9070/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
