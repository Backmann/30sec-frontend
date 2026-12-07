# Node is pinned to an exact release, not a moving tag such as node:24-alpine.
# A moving tag is resolved once and then cached on the server, so security
# releases never arrived on their own. Dependabot (.github/dependabot.yml)
# proposes each new release as a pull request; CI builds and smoke-checks it,
# and the deploy smoke-checks it again and rolls back on failure.
# Alpine 3.23 matches the API image (30sec repo), so both move together.
FROM node:24.23.0-alpine3.23 AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY . .

# Tests run here, as part of the build, the same way the API's do. The
# production image is built on the server at deploy time, so this is the one
# place they will actually be run every time — and a broken rule stops the
# image from being produced rather than reaching anybody.
# They need no browser, no network and no API: everything under src/lib that
# makes a decision rather than draws something.
RUN npx vitest run

# Baked in at build time, which is what NEXT_PUBLIC_ means: the browser gets
# this value, so it cannot be changed by the running container. Production is
# the default; the browser tests (.github/workflows/web-e2e.yml) override it
# with --build-arg to point the same build at a throwaway API.
ARG NEXT_PUBLIC_API_URL=https://30sec.org/api
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN npm run build

FROM node:24.23.0-alpine3.23 AS production
WORKDIR /app
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
EXPOSE 3001
ENV PORT=3001
ENV HOSTNAME="0.0.0.0"
CMD ["node", "server.js"]
