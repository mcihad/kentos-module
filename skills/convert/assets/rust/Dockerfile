# Adapt: the name of the program, here app, as in Cargo.toml.
FROM rust:1.100-alpine AS build
WORKDIR /src
COPY . .
# The packages and what was compiled stay in a cache of the builder.
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/src/target \
    cargo build --release --locked && install -D target/release/app /out/app

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/app /app/app
ENTRYPOINT ["/app/app"]
