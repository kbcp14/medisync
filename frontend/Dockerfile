# Stage 1: build the site with Node
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG APP_VERSION=1.0.0
ARG ACCENT=#0e7c86
ENV VITE_APP_VERSION=$APP_VERSION VITE_ACCENT=$ACCENT
RUN npm run build

# Stage 2: serve only the finished files with nginx
FROM nginx:1.27-alpine
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV DNS_RESOLVER=127.0.0.11
ENV SERVICE_SUFFIX=""
EXPOSE 80

