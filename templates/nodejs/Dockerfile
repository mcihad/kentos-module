# Adapt: the folders that the application needs while it runs, here dist, and its start file in CMD.
FROM node:24-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build --if-present && npm prune --omit=dev

FROM gcr.io/distroless/nodejs24-debian13:nonroot
WORKDIR /app
# The heap may take 70% of the memory that KentOS gives the process.
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size-percentage=70
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# This image starts node by itself, so only the arguments of node stand here.
CMD ["dist/server.js"]
