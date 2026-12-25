# PC에서 Cloudflare와 같은 코드를 켠다. 배포에는 쓰지 않는다(npm run deploy).
FROM node:24
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV HOST=0.0.0.0 PORT=3000 WRANGLER_SEND_METRICS=false
CMD ["node", "--no-warnings", "scripts/dev.ts", "--built"]
