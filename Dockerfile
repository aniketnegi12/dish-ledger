FROM node:22-slim

WORKDIR /app

# Install dependencies first so this layer is reused between builds.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV DATA_DIR=/var/data
ENV PORT=8080

EXPOSE 8080

CMD ["node", "server/index.js"]
