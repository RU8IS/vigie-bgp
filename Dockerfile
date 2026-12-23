FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY web ./web
COPY exemples ./exemples
COPY deploy/config.docker.json /etc/vigie-bgp/config.json
RUN mkdir /donnees && chown node:node /donnees
USER node
VOLUME /donnees
EXPOSE 8179
HEALTHCHECK --start-period=120s CMD wget -qO- http://127.0.0.1:8179/sante || exit 1
CMD ["node", "src/cli.mjs", "serveur", "--config", "/etc/vigie-bgp/config.json"]
