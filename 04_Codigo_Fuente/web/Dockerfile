FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_API_ORIGIN=http://localhost:3000
ARG VITE_MAP_STYLE_URL=http://localhost:8080/estilos/{theme}.json
ARG VITE_PRIVACY_POLICY_VERSION=0.1.0-borrador
ARG VITE_TELEMETRY_STALE_SECONDS=120

ENV VITE_API_ORIGIN=$VITE_API_ORIGIN
ENV VITE_MAP_STYLE_URL=$VITE_MAP_STYLE_URL
ENV VITE_PRIVACY_POLICY_VERSION=$VITE_PRIVACY_POLICY_VERSION
ENV VITE_TELEMETRY_STALE_SECONDS=$VITE_TELEMETRY_STALE_SECONDS

RUN npm run build

FROM nginx/nginx-unprivileged:alpine AS runner

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder --chown=101:101 /app/dist /usr/share/nginx/html

USER 101

EXPOSE 8080
