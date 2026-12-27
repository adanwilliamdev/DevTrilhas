# syntax=docker/dockerfile:1

# ---- Build stage ----
FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

RUN npm run build

# ---- Production stage ----
FROM node:24-alpine AS runner

LABEL org.opencontainers.image.title="devtrilhas" \
      org.opencontainers.image.description="Servidor MCP de trilhas de aprendizagem, desafios e certificados"

WORKDIR /app
ENV NODE_ENV=production \
    DEVTRILHAS_DATA_DIR=/data

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

# O servidor não roda como root. /data guarda progresso, certificados e o segredo de assinatura.
RUN addgroup -S devtrilhas && adduser -S devtrilhas -G devtrilhas \
    && mkdir -p /data && chown devtrilhas:devtrilhas /data
USER devtrilhas
VOLUME ["/data"]

# Por padrão o servidor MCP se comunica via stdio. O comando `http` (verificação pública, somente leitura) usa a porta 8080:
#   docker run --rm -p 8080:8080 -e DEVTRILHAS_HTTP_HOST=0.0.0.0 -v devtrilhas-data:/data devtrilhas http
# Rode o MCP com: docker run -i --rm -v devtrilhas-data:/data devtrilhas
EXPOSE 8080
ENTRYPOINT ["node", "dist/index.js"]
