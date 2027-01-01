# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS base
WORKDIR /app

# Compile TypeScript (needs dev dependencies)
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# One-shot job: apply the database migrations, then exit.
# The migrations are TypeScript run by sequelize-cli through ts-node, both dev
# dependencies, so this uses the build stage with the full source.
FROM build AS migrate
CMD ["npx", "sequelize-cli", "db:migrate"]

# What runs in production: compiled JavaScript and production dependencies only
FROM base AS runtime
ENV NODE_ENV=production
# More threads for DNS lookups and file I/O (default 4), so lookups for a
# dependency that is down cannot starve the health checks of the others
ENV UV_THREADPOOL_SIZE=16
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# The app writes rotating log files to ./logs
RUN mkdir logs && chown node:node logs
USER node
EXPOSE 3001
CMD ["node", "dist/server.js"]
