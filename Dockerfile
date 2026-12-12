ARG RUST_VERSION=1.90-slim
# Compilation Rust (1.85+ requis : les dependances recentes utilisent edition2024).
# Cargo.lock + --locked : les memes versions que celles testees.
FROM rust:${RUST_VERSION} AS builder
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

# Image finale minimale (stable >= builder : compat glibc assuree vers l'avant)
FROM debian:stable-slim
WORKDIR /app
# ffmpeg : compression automatique des videos envoyees (src/media.rs).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
COPY --from=builder /build/target/release/mon-espace /app/mon-espace
COPY static ./static
COPY entrypoint.sh /entrypoint.sh
# Compte systeme dedie : l'appli ne tourne pas en root.
RUN useradd --system --uid 10001 --home /app --shell /usr/sbin/nologin app \
    && mkdir -p /app/data && chown app:app /app/data && chmod 755 /entrypoint.sh
ENV PORT=8080
EXPOSE 8080
ENTRYPOINT ["/entrypoint.sh"]
CMD ["./mon-espace"]
