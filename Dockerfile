# --- Stage 1: Build Frontend (React / Vite) ---
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# --- Stage 2: Build Backend (Rust / Loco.rs) ---
FROM rust:1-bookworm AS backend-builder
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    libssl-dev \
    && rm -rf /var/lib/apt/lists/*

COPY Cargo.toml Cargo.lock ./
COPY migration/ ./migration/
COPY src/ ./src/

RUN cargo build --release --bin main

# --- Stage 3: Runtime Image ---
FROM debian:bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -u 10001 -s /usr/sbin/nologin managisp \
    && mkdir -p /app/uploads /app/frontend/dist /app/config \
    && chown -R managisp:managisp /app

COPY --from=backend-builder /app/target/release/main /app/main
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist
COPY config/ /app/config/

RUN chown -R managisp:managisp /app

USER managisp

ENV APP_ENV=production \
    APP_PORT=5157

EXPOSE 5157

CMD ["/app/main", "start", "-e", "production"]
