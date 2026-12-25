# For pages that are only files, such as the result of "vite build". Adapt: the folder of the result, here dist.
FROM --platform=$BUILDPLATFORM node:24-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM ghcr.io/static-web-server/static-web-server:2.44.4 AS server

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=server /static-web-server /app/server
COPY --from=build /src/dist /app/pages
COPY server.toml /app/server.toml
# Every unknown path gives index.html, as an application with its own routes needs it. /health answers by itself.
ENV SERVER_PORT=8080 SERVER_ROOT=/app/pages SERVER_FALLBACK_PAGE=/app/pages/index.html SERVER_HEALTH=true \
    SERVER_CONFIG_FILE=/app/server.toml
ENTRYPOINT ["/app/server"]
