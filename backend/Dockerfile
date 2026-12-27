FROM node:22-slim

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations

RUN mkdir -p /app/data /app/storage

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

EXPOSE 8080
CMD ["node", "src/server.js"]
