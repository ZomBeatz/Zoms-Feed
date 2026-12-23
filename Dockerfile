# Zom's Feed in a container, for a homelab server. Everything it keeps lives in the /data volume.
#   docker compose up -d      (see docker-compose.yml)
FROM node:24-alpine
WORKDIR /app
COPY package.json LICENSE ./
COPY server ./server
COPY web ./web
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4870
ENV ZOMS_FEED_DATA=/data ZOMS_FEED_LAN=1 ZOMS_FEED_PORT=4870
HEALTHCHECK --interval=1m --timeout=5s CMD wget -qO- http://127.0.0.1:4870/healthz || exit 1
CMD ["node", "server/index.mjs"]
