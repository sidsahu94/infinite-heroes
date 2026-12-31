FROM node:22-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY shared ./shared
COPY client ./client

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    IH_TRUST_PROXY=1 \
    IH_PAYMENT_MODE=sandbox \
    IH_DB_PATH=/app/data/infinite-heroes.db

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
