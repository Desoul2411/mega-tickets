# Pin the linux/amd64 manifest to keep native build and runtime libraries aligned.
FROM node:26-bookworm@sha256:1e2d0e413b1af97c7c1c5a893569856bf532bb2fec0ab3877d213089c4f7a013 AS base
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"

FROM scratch AS context-audit
COPY . /context/

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @mega/auth-service... build

FROM base AS production-dependencies
COPY . .
RUN pnpm install --prod --frozen-lockfile

FROM node:26-bookworm@sha256:1e2d0e413b1af97c7c1c5a893569856bf532bb2fec0ab3877d213089c4f7a013 AS runtime
ARG REVISION
LABEL org.opencontainers.image.source="https://github.com/desoul2411/mega-tickets" \
      org.opencontainers.image.revision="${REVISION}"
WORKDIR /workspace
COPY --from=production-dependencies /workspace/node_modules ./node_modules
COPY --from=production-dependencies /workspace/package.json ./package.json
COPY --from=production-dependencies /workspace/apps/auth-service/node_modules ./apps/auth-service/node_modules
COPY --from=production-dependencies /workspace/apps/auth-service/package.json ./apps/auth-service/package.json
COPY --from=production-dependencies /workspace/apps/auth-service/prisma.config.ts ./apps/auth-service/prisma.config.ts
COPY --from=production-dependencies /workspace/apps/auth-service/prisma ./apps/auth-service/prisma
COPY --from=production-dependencies /workspace/packages/common/node_modules ./packages/common/node_modules
COPY --from=production-dependencies /workspace/packages/common/package.json ./packages/common/package.json
COPY --from=production-dependencies /workspace/packages/contracts/node_modules ./packages/contracts/node_modules
COPY --from=production-dependencies /workspace/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /workspace/apps/auth-service/dist ./apps/auth-service/dist
COPY --from=build /workspace/packages/common/dist ./packages/common/dist
COPY --from=build /workspace/packages/contracts/dist ./packages/contracts/dist
WORKDIR /workspace/apps/auth-service
ENV PORT=3001
USER node
CMD ["node", "dist/main.js"]
