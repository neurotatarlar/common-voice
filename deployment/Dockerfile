FROM node:24-trixie AS frontend
WORKDIR /app
COPY package.json yarn.lock tsconfig.base.json ./
COPY common/package.json common/
COPY web/package.json web/
COPY server/package.json server/
COPY maintenance/package.json maintenance/
RUN yarn install --ignore-scripts --frozen-lockfile --registry https://registry.npmjs.org
COPY common/ common/
COPY web/ web/
COPY locales/ locales/
RUN yarn build:common && yarn build:web

FROM node:24-trixie-slim
COPY --from=mwader/static-ffmpeg:7.1.1 /ffmpeg /usr/local/bin/ffmpeg
WORKDIR /app/deployment
COPY deployment/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/data/tt/ ../server/data/tt/
COPY deployment/*.mjs ./
COPY deployment/migrations/ migrations/
COPY --from=frontend /app/web/dist/ ../web/dist/
COPY --from=frontend /app/web/index.html ../web/
COPY web/img/ ../web/img/
COPY web/font/ ../web/font/
COPY web/favicon.ico ../web/
COPY web/locales/common-voice/tt/ ../web/locales/common-voice/tt/
COPY web/locales/common-voice/en/ ../web/locales/common-voice/en/
USER node
ENV NODE_ENV=production
CMD ["node","server.mjs"]
