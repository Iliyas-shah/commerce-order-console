FROM node:24-bookworm
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci
COPY web/package.json web/package-lock.json web/
RUN npm --prefix web ci

COPY . .
RUN npm run build

ENV PORT=3000 \
    DB_PATH=/data/orders.db
VOLUME /data
EXPOSE 3000
CMD ["node", "dist/server.js"]