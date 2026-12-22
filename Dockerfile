# Zom's Feed in a container, for a homelab server.
#   docker compose up -d      (see docker-compose.yml)
FROM node:22-alpine
WORKDIR /app
COPY package.json LICENSE README.md ./
COPY server ./server
COPY web ./web
RUN mkdir -p /data && chown node:node /data
USER node
ENV ZOMS_FEED_DATA=/data ZOMS_FEED_LAN=1 ZOMS_FEED_PORT=4870
EXPOSE 4870
VOLUME /data
HEALTHCHECK --interval=1m --timeout=5s CMD wget -qO- http://127.0.0.1:4870/robots.txt >/dev/null || exit 1
CMD ["node", "server/index.mjs"]
