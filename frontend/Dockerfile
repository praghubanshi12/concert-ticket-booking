# Build context: the repo root (docker-compose.yml), because the workspaces share one lockfile.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY frontend/package.json frontend/
# The root holds TypeScript, so it is installed too; backend dependencies are not.
RUN npm ci --workspace frontend --include-workspace-root
COPY frontend/ frontend/
RUN npm run build -w frontend

FROM nginx:alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
