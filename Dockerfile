# taflux: container image
#
# Reads the same with `docker build` and with `podman build`; Podman also
# accepts this file under the name `Containerfile`.
#
# THE IMPORTANT PART IS STAGE 3. The effectiveness test runs *inside the
# build*, not beside it. An image whose leak attempts succeeded cannot be
# built: so "on every deployment" is no longer an operating instruction
# someone has to follow, but a property of the artifact.
#
# It is the same idea as everywhere else in this design: an absence rather
# than a rule. There is no broken image that could be rolled out by
# mistake, because it never comes into being.

# ---- Precondition: the PostgreSQL image -------------------------------------
# The tests need PostgreSQL
# (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md#tfx-23ede69). Stage 3 is
# therefore built on the image from docker/postgres, as the named build
# context `pg`:
#   Compose:   build.additional_contexts: { pg: "service:postgres" }
#              (compose.yaml; Compose builds the PostgreSQL image first)
#   by hand:   docker build -t taflux-pg-test docker/postgres
#              docker build --build-context pg=docker-image://taflux-pg-test .
# Without this context the build stops at stage 3.

# ---- Versions of other projects ---------------------------------------------
# With the checksum behind it, a build next month uses the same image as
# today's; the version before it is only for people. Security updates no
# longer arrive by themselves: `bash scripts/images.sh` names newer images.
# The same Debian as docker/postgres, on which stage 3 runs the tests: so they
# use the git that the finished image has, too (ADR 0123).
ARG NODE_IMAGE=node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

# ---- Stage 1: dependencies --------------------------------------------------
# Tool chain for native extensions of npm packages; it stays as long as a
# package needs it.
# git belongs here too: stage 3 (verify) inherits from this stage, and the
# integration tests create real repositories (`git init`/`commit`). Without
# git they fail with `spawnSync git ENOENT`.
FROM ${NODE_IMAGE} AS deps
WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# pnpm in exactly the version `packageManager` in package.json names, so
# the image resolves the lock file as the Mac and the CI do; a different
# pnpm could resolve it differently. Node 26 no longer ships Corepack,
# which used to install it from that field.
COPY package.json ./
RUN npm install -g "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")"

# First the manifests, then the rest: so the install layer stays in the
# cache as long as no dependency changes.
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/knowledge-store/package.json packages/knowledge-store/
COPY packages/retrieval/package.json packages/retrieval/
COPY packages/editor/package.json packages/editor/
COPY packages/mcp-server/package.json packages/mcp-server/
RUN pnpm install --frozen-lockfile

# ---- Stage 2: build ---------------------------------------------------------
FROM deps AS build
COPY . .
# COPY takes over the rights of each file from the computer that builds.
# taflux does not run as root (stage 4) and could not read a file only its
# owner may read there: every service would then stop at the start.
RUN chmod -R a+rX packages package.json
# NEEDED before anything else: mcp-server and retrieval resolve
# @taflux/knowledge-store through dist/. Without this step stage 3 would run
# against an old state and turn green wrongly.
RUN pnpm build

# ---- Stage 3: the effectiveness test, as a build condition ------------------
# If one of these runs fails, no image comes into being.
#
# The leak attempts have a line of THEIR OWN after the others, on purpose:
# among the rest, a leak finding disappears in formatting messages, and exactly
# this finding must not be overlooked. They do not run a second time there:
# `test:leak --report` reads how they ended a line earlier, and a file that did
# not run or that skipped a test stops the build like a leak. Old reports are
# deleted first, so that none can come from the computer that builds.
#
# --no-sort: otherwise mcp-server would wait until the tests of retrieval are
# done. All packages are built already.
#
# On the PostgreSQL image (`pg`, see above): node and pnpm are added from
# stage 1, and every test step starts PostgreSQL itself
# (docker/verify-with-pg.sh), because a service from an earlier RUN step no
# longer runs.
FROM pg AS verify
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=deps /usr/local/lib/node_modules /usr/local/lib/node_modules
# pnpm came along in node_modules above, as npm installed it in stage 1:
# no second download, and the same version as in stage 1. pnpm is a native
# program: its install script put the one for this platform at
# node_modules/pnpm/pnpm, the file npm links as `pnpm` in stage 1.
# libatomic1: the Node binary copied above links against libatomic.so.1;
# the node image has it, the PostgreSQL image does not. Without it node
# does not start, and every check below fails with exit code 127.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates libatomic1 \
 && rm -rf /var/lib/apt/lists/* \
 && ln -s ../lib/node_modules/pnpm/pnpm /usr/local/bin/pnpm
WORKDIR /app
COPY --from=build /app /app
ENV TAFLUX_EMBEDDER=hashing
RUN rm -rf packages/*/.vitest \
 && bash docker/verify-with-pg.sh "pnpm typecheck && pnpm lint && pnpm -r --no-sort run test --reporter=default --reporter=json --outputFile.json=.vitest/report.json"
RUN echo "== Effectiveness test: a successful leak attempt is a failure ==" \
 && pnpm test:leak --report packages/mcp-server/.vitest/report.json \
 && rm -rf packages/*/.vitest

# ---- Stage 4: runtime (the editor's user interface) -------------------------
# Who reads it: the browser, through the entrance on 127.0.0.1:8848.
# What is in it: only the finished files of the user interface (HTML,
# JavaScript, CSS) and a small server that serves them (static-web-server,
# written in Rust, a single executable without an operating system around
# it).
# What is NOT in it: the knowledge base, credentials, the taflux server.
#
# The files come from the stage `verify`, not from `build`. So this image
# comes into being only if all tests and the effectiveness test were green
# before.
#
# Stands BEFORE the runtime stage: `docker build .` without `--target`
# builds the last stage of the file, and that should stay the taflux image.
FROM ghcr.io/static-web-server/static-web-server:2.44.4@sha256:9816c7236b4ff2b591f0866870943efd56887803bf6fd4e7d7195790933b58d9 AS editor-ui
COPY --from=verify /app/packages/editor/dist /public
COPY docker/editor-ui.toml /editor-ui.toml
# Explicit instead of silent defaults: folder and port under which the
# entrance (docker/rpxy/editor.toml) expects the user interface.
ENV SERVER_ROOT=/public \
    SERVER_PORT=80 \
    SERVER_CONFIG_FILE=/editor-ui.toml

# ---- Stage 4: runtime -------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app

# git is needed at runtime: every change of state is a commit.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Copy from `verify`, not from `build`. So the runtime image depends on the
# tested stage: the test layer is a real dependency in the graph and is not
# skipped as an unused side branch.
COPY --from=verify /app/node_modules ./node_modules
COPY --from=verify /app/packages ./packages
COPY --from=verify /app/package.json ./package.json

# Not as root. The knowledge base is mounted and belongs to the operator.
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin taflux \
 && git config --system --add safe.directory /bundle \
 # Inbox repo of the cloud endpoint and the editor's copy (step 8): a named
 # volume takes over owner and permissions of these folders.
 # The same for the encrypted log of what agents received (ADR 0113).
 && mkdir -p /inbox /inbox-copy /state /delivery-log \
 && chown taflux:taflux /inbox /inbox-copy /state /delivery-log
USER taflux
# As this user, not as root like the tests above: an image it cannot read
# does not come into being.
RUN unreadable="$(find package.json packages ! -type l ! -readable -print -quit)" \
 && if [ -n "$unreadable" ]; then echo "taflux cannot read $unreadable"; exit 1; fi

# The default is the most closed space, as everywhere else. An image that
# starts without configuration must do the restrictive thing.
ENV TAFLUX_BUNDLE_ROOT=/bundle \
    TAFLUX_TRANSPORT=http \
    TAFLUX_HTTP_PORT=8848 \
    TAFLUX_ACTOR=agent \
    NODE_ENV=production

EXPOSE 8848

# No HEALTHCHECK with curl: the image brings no curl, and adding one only so
# a health check runs enlarges the attack surface for a convenience.
# Compose checks through node itself instead.

CMD ["node", "packages/mcp-server/dist/server.js"]
