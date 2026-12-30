# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS base
WORKDIR /app

# Compile TypeScript (needs dev dependencies)
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# What runs in production: compiled JavaScript and production dependencies only
FROM base AS runtime
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# Email templates are read from disk next to the compiled handler; tsc doesn't copy them
COPY --from=build /app/src/template/mailer ./dist/template/mailer
# The app writes rotating log files to ./logs
RUN mkdir logs && chown node:node logs
USER node
EXPOSE 3003
CMD ["node", "dist/server.js"]
