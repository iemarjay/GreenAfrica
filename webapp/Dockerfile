# syntax=docker/dockerfile:1
# Next.js 15 standalone build with npm, for the arm64 (t4g) amp10 server.
#
# Build-time vs run-time env, because Next.js splits them:
#   NEXT_PUBLIC_* are inlined into the client bundle by `next build`, so they
#   have to be present here, at build. They are public by design (the Firebase
#   web config ships to every browser).
#   Everything else (FIREBASE_PRIVATE_KEY, HEDERA_OPERATOR_KEY, ENCRYPTION_KEY,
#   TERMII_API_KEY) is read from process.env at run time and comes from
#   /home/ubuntu/.greenafrica/webapp.env on the server - never from this image.
#
# Both sets live in one place, webapp/.env.local, which Kamal hands to the build
# as a BuildKit secret (base64 so it survives as a single-line env var). The
# secret is mounted only for the `next build` layer and is never written into
# the image; the runtime stage copies just .next/standalone, .next/static and
# public/.

FROM node:22-alpine AS base
# libc6-compat: some Next.js native deps expect glibc symbols on Alpine.
RUN apk add --no-cache libc6-compat

# ---- Install dependencies (incl. dev: TypeScript and Tailwind run at build) ----
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Longer timeout + retries so a slow network doesn't fail the install on npm
# registry idle timeouts. The cache mount makes retries and rebuilds cheap.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --fetch-timeout=600000 --fetch-retries=5 --fetch-retry-maxtimeout=120000

# ---- Build ----
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
# `next build` (webpack) rather than the package.json `--turbopack` script:
# Turbopack builds are still beta in 15.5 and standalone output is the whole
# point of this image. Decoding into .env.production lets Next.js load the vars
# the same way it does locally.
#
# Both copies are deleted in this same RUN, so neither reaches a kept layer.
# The second one matters: `next build` copies .env* files into
# .next/standalone/, which the runtime stage below copies wholesale - leave it
# and the server-side keys ship inside the image.
RUN --mount=type=secret,id=WEBAPP_BUILD_ENV \
    base64 -d < /run/secrets/WEBAPP_BUILD_ENV > .env.production \
    && npx next build \
    && rm -f .env.production .next/standalone/.env.production

# ---- Minimal runtime image ----
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# Bind all interfaces so kamal-proxy can reach the container.
ENV HOSTNAME=0.0.0.0
RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
# public/ and .next/static are not copied into standalone by default.
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
