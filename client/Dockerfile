# Smart Farm web app — production image: the built React app served by Caddy,
# which also proxies /api to the server and gets the HTTPS certificate
# (deploy/Caddyfile, see DEPLOY.md). Local development does not use Docker.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /app/dist /srv
