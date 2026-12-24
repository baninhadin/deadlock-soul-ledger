# Soul Ledger for the Raspberry Pi (linux/arm64). State is never in the image: see docker-compose.yml for the folders mounted over /app/out and the art.
FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY replay/package.json replay/package-lock.json replay/
# esbuild (build only) comes with the dev dependencies and is removed again once the viewer is built
RUN cd replay && NODE_ENV=development npm ci --no-audit --no-fund
COPY replay replay
COPY players.example.json ./
RUN node replay/build.mjs && cd replay && npm prune --omit=dev && npm cache clean --force && mkdir -p /app/out && chown -R node:node /app
USER node
EXPOSE 8126
# the server binds 127.0.0.1, so the compose file runs it on the host network
CMD ["node", "--disable-warning=ExperimentalWarning", "--max-old-space-size=1024", "replay/ledger.mjs"]
