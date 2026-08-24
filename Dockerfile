FROM node:22.13.0-bookworm-slim

RUN apt-get update \
    && apt-get install --no-install-recommends -y openjdk-17-jre-headless \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
COPY src ./src

ENTRYPOINT ["node", "--experimental-strip-types", "src/cli.ts"]
