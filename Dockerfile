FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY client/package*.json ./client/
RUN npm --prefix client ci
COPY client ./client
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=80
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/client/dist ./client/dist
COPY package*.json ./
COPY server ./server
RUN mkdir -p /app/server/data
EXPOSE 80
CMD ["node", "server/src/index.js"]
