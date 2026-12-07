FROM node:22-alpine3.22 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN node_modules/.bin/prisma generate
RUN npm run build

# Alpine закреплён: в новых версиях нет postgresql16-client (нужен pg_dump той же версии, что база)
FROM node:22-alpine3.22
# pg_dump той же версии, что и база (postgres:16) — для тревожной кнопки (services/panic.service.ts)
# ffmpeg — перекодирование видео из карточки записи в H.264 MP4 (utils/recordMediaOptimize.ts)
RUN apk add --no-cache postgresql16-client ffmpeg
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY migrate.js ./migrate.js
# Логотип и шрифт страницы записи для клиента (routes/publicPage.routes.ts)
COPY assets ./assets
EXPOSE 3001
# Сначала миграции (prisma migrate deploy — без молчаливого удаления данных), потом сервер
CMD ["sh", "-c", "node migrate.js && exec node dist/index.js"]
