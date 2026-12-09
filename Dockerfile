FROM node:24-bookworm-slim

# ffmpeg arma los videos; DejaVu queda de respaldo para el nombre
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# Fuente del nombre sobre el video (Lobster, licencia libre OFL)
RUN mkdir -p /app/fuentes \
 && (curl -fsSL -o /app/fuentes/nombre.ttf https://github.com/google/fonts/raw/main/ofl/lobster/Lobster-Regular.ttf || true)
ENV FUENTE_NOMBRE=/app/fuentes/nombre.ttf

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .

ENV NODE_ENV=production
# data/ (base de datos y videos) va en un volumen de Railway montado en /app/data
CMD ["node", "server/index.js"]
