FROM node:22-slim AS dependencies

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    python3 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /home/dbgate-docker
COPY package.json ./
RUN yarn install

FROM node:22-slim

LABEL org.opencontainers.image.source="https://github.com/dbgate/dbgate"

RUN apt-get update && apt-get install -y \
    ca-certificates \
    iputils-ping \
    iproute2 \
    unixodbc \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /home/dbgate-docker

COPY . .
COPY --from=dependencies /home/dbgate-docker/node_modules ./node_modules

RUN node -e "const p = require('./package.json'); if (p.dependencies?.['@duckdb/node-api'] || p.optionalDependencies?.['@duckdb/node-api']) require('@duckdb/node-api')"

RUN ["chmod", "+x", "/home/dbgate-docker/entrypoint.sh"]

WORKDIR /home/dbgate-docker
EXPOSE 3000
VOLUME /root/.dbgate

CMD ["/home/dbgate-docker/entrypoint.sh"]
