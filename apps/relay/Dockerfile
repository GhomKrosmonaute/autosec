# Build from the repository root: docker build -f apps/relay/Dockerfile -t autosec-relay .
FROM node:26-alpine AS build
WORKDIR /repo
RUN npm install -g pnpm@10.33.2
COPY . .
RUN pnpm install --frozen-lockfile --filter autosec-relay... && pnpm --filter autosec-relay build

FROM node:26-alpine
WORKDIR /app
COPY --from=build /repo/apps/relay/dist/main.js ./main.js
RUN mkdir /data && chown node:node /data
USER node
ENV DATABASE_PATH=/data/relay.sqlite
VOLUME /data
EXPOSE 8787
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "main.js"]
