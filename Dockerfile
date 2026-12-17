FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/schemas/package.json packages/schemas/package.json
COPY packages/rule-engine/package.json packages/rule-engine/package.json
COPY packages/tutor-guardrails/package.json packages/tutor-guardrails/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm ci

COPY packages ./packages
COPY apps ./apps
COPY scripts ./scripts

RUN npm run build

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "apps/api/dist/index.js"]
