# Imagen para infraestructura propia de Elemento (alternativa a Vercel)
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
RUN addgroup -S app && adduser -S app -G app && mkdir -p /app/storage && chown -R app:app /app/storage
USER app
EXPOSE 3000
CMD ["sh", "-c", "npm run db:migrate && npm start"]
