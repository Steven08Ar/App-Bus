FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY scripts/descargar-assets.mjs ./scripts/descargar-assets.mjs
RUN node scripts/descargar-assets.mjs

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/assets ./assets
COPY --chown=node:node estilos ./estilos
COPY --chown=node:node public ./public
COPY --chown=node:node servidor ./servidor
COPY --chown=node:node package.json ./

RUN mkdir -p /app/descargas && chown node:node /app/descargas

USER node

EXPOSE 8080

CMD ["node", "servidor/index.mjs"]
