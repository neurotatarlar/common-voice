FROM node:24-trixie-slim
COPY --from=mwader/static-ffmpeg:7.1.1 /ffmpeg /usr/local/bin/ffmpeg
WORKDIR /app/deployment
COPY deployment/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/src/ ../web/src/
COPY server/data/tt/ ../server/data/tt/
COPY deployment/*.mjs deployment/client.js ./
COPY deployment/public/ public/
COPY deployment/migrations/ migrations/
RUN ./node_modules/.bin/esbuild client.js --bundle --minify --outfile=public/voice.js
RUN npm prune --omit=dev --no-audit --no-fund
USER node
ENV NODE_ENV=production
CMD ["node","server.mjs"]
