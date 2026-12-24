# syntax=docker/dockerfile:labs

# =============================================================================
# BASE STAGE
# Output: Common env vars and `tini` entrypoint app
FROM node:26-alpine AS base

ENV NODE_ENV=production
ENV TMPDIR=/tmp/personal-space
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"

RUN mkdir -p $TMPDIR && chown node:node -R $TMPDIR && chmod -R 775 $TMPDIR

RUN npm install -g pnpm@12.30.1 --allow-scripts=pnpm
RUN apk add --no-cache tini && \
  apk --no-cache add ca-certificates && update-ca-certificates

WORKDIR /app


# =============================================================================
# MANIFESTS STAGE
# Output: A set of files that pnpm can use to install dependencies, with all non-essential fields removed
FROM base AS manifests
WORKDIR /usr/src
RUN apk add --no-cache jq
COPY --link --chmod=0755 <<'EOF' /bin/slim-manifest
#!/bin/sh
CONTENTS=$(jq 'pick(
    .name, .version, .private, .packageManager, .engines, .bin, .peerDependenciesMeta,
    .dependencies, .devDependencies, .peerDependencies, .optionalDependencies
) | del(.. | nulls)' $1)
echo ${CONTENTS} > $1
EOF
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY --link --parents **/package.json ./
RUN find . -name package.json -exec slim-manifest {} \;


# =============================================================================
# BUILD STAGE
# Output: A stage with the JavaScript files compiled from TypeScript sources
FROM base AS build
WORKDIR /usr/src
COPY --from=manifests /usr/src ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install \
  --prefer-offline \
  --frozen-lockfile \
  --filter=dependency-references \
  --filter=website...
COPY . ./

RUN --mount=type=secret,id=env,target=/usr/src/website/.env \
  --mount=type=cache,id=content-collections,target=/usr/src/website/.content-collections/cache \
  cd website && \
  # the same bug causes the prerenderd pages not to be copied into the output by nitro
  PRERENDER=true pnpm build && \
  # rebuild after prerendering to ensure the prerendered pages are included in the output
  PRERENDER=false pnpm build

# =============================================================================
# RELEASE STAGE
# Output: final stage (compiled code + dependencies) used for actual execution
FROM base AS release

COPY --from=build /usr/src/website/.output ./
# HACK: copy sitemap.xml from prerendered build
COPY --from=build /usr/src/website/dist/client/sitemap.xml ./public/sitemap.xml

USER 1000

EXPOSE 4000

ENTRYPOINT ["tini", "--"]

CMD ["node", "./server/index.mjs"]
