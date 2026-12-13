# Build context: the repo root (docker-compose.yml), because the workspaces share one lockfile.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY backend/package.json backend/
# The root holds TypeScript, so it is installed too; frontend dependencies are not.
RUN npm ci --workspace backend --include-workspace-root
COPY backend/ backend/
RUN npm run build -w backend

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
RUN npm ci --workspace backend --omit=dev && npm cache clean --force
COPY --from=build /app/backend/dist backend/dist
WORKDIR /app/backend
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
