# For Next.js with output: "standalone" in next.config. Adapt: remove the lines of Prisma and of public if the
# application has none.
FROM node:24-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
# Prisma: the task that prepares the database needs its command line, which the server does not contain.
RUN npm install --no-save --prefix /migrate "prisma@$(node -p 'require("prisma/package.json").version')"

FROM gcr.io/distroless/nodejs24-debian13:nonroot
WORKDIR /app
# The heap may take 70% of the memory that KentOS gives the process. Without HOSTNAME, Next.js would listen only on
# the name of the container, because Docker sets this variable.
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size-percentage=70 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Prisma:
COPY --from=build /migrate/node_modules /migrate/node_modules
COPY prisma.config.ts /migrate/
COPY prisma /migrate/prisma
CMD ["server.js"]
