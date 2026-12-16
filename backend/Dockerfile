FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
RUN mkdir -p uploads/avatars uploads/vault-docs && chown -R node:node uploads

USER node
EXPOSE 4000
CMD ["node", "src/server.js"]
