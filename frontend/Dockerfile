# 1) Build do React
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# 2) nginx servindo os arquivos estáticos e repassando /api para o backend
FROM nginx:alpine
# Template processado com envsubst na inicialização (API_UPSTREAM)
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
