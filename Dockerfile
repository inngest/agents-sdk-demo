FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src

# Demo shortcut: the OpenRouter key is passed at build time (see README).
ARG OPENROUTER_API_KEY
ENV OPENROUTER_API_KEY=$OPENROUTER_API_KEY

EXPOSE 8080
CMD ["npx", "tsx", "src/server.ts"]
