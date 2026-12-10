# Smart Farm API server — production image (see DEPLOY.md).
# Local development does not use Docker.

# ── build: all dependencies + the generated Prisma client ──
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json prisma.config.js ./
COPY prisma ./prisma
RUN npm ci
COPY src ./src
COPY scripts ./scripts
RUN npx prisma generate

# ── migrate: one-shot `prisma migrate deploy` (and the seed), needs the Prisma CLI ──
FROM build AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# ── runtime: production dependencies only, runs as the unprivileged "node" user ──
FROM node:22-alpine AS runtime
# pg_dump/pg_restore (same major version as the database), rclone (encrypted
# off-site copy), tar, and tini so signals reach node.
RUN apk add --no-cache postgresql17-client rclone tar tini
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/prisma ./prisma
RUN mkdir -p /app/uploads /app/backups && chown node:node /app/uploads /app/backups
USER node
EXPOSE 4000
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/index.js"]
