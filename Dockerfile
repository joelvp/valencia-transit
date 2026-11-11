FROM oven/bun:1.3.13 AS base
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

COPY . .

EXPOSE 3000
# main.ts applies pending migrations at startup.
CMD ["bun", "run", "src/main.ts"]
