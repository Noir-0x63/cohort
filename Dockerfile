# Stage 1: Build client & server
FROM node:20-alpine AS builder
WORKDIR /app

RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json tsconfig.server.json vite.config.ts index.html ./
COPY src ./src
COPY server ./server

RUN npm run build

# Stage 2: Production runtime (<150 MB RAM footprint)
FROM node:20-alpine
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

RUN apk add --no-cache libstdc++

COPY package.json package-lock.json* ./
RUN apk add --no-cache --virtual .build-deps python3 make g++ \
  && npm install --omit=dev \
  && apk del .build-deps

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server/schema.sql ./server/schema.sql

RUN mkdir -p /app/data/blobs && chown -R node:node /app
USER node

EXPOSE 3000
CMD ["node", "--max-old-space-size=128", "dist/server.mjs"]
