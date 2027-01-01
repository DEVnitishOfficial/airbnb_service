# syntax=docker/dockerfile:1

# Prisma's query engine needs OpenSSL, which the slim image leaves out
FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS base
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

# Compile TypeScript and generate the Prisma client (needs dev dependencies)
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

# One-shot job: apply the database migrations, then exit.
# Uses the build stage because the Prisma CLI is a dev dependency.
FROM build AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# What runs in production: compiled JavaScript and production dependencies only
FROM base AS runtime
ENV NODE_ENV=production
# More threads for DNS lookups and file I/O (default 4), so lookups for a
# dependency that is down cannot starve the health checks of the others
ENV UV_THREADPOOL_SIZE=16
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/dist ./dist
# The app writes rotating log files to ./logs
RUN mkdir logs && chown node:node logs
USER node
EXPOSE 3005
CMD ["node", "dist/server.js"]
