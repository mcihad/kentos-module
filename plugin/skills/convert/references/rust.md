# Rust

Template: [files](files/rust.md). Tried with Rust 1.100, axum, and sqlx in `gcr.io/distroless/static-debian13:nonroot`: the image has 15 MB, and the server needs 3 MB of memory.

## The image

- `rust:alpine` makes one static file with musl. `--locked` needs `Cargo.lock` in the repository.
- Take `rustls` for encryption: `sqlx` with the feature `tls-rustls`. `reqwest` uses it by itself since 0.13, and an older one with `default-features = false` and `rustls-tls`. `openssl-sys` needs OpenSSL and stops the build.
- Musl is slow when many threads allocate memory. If this matters, set `mimalloc` as the allocator. Or use `rust:1.100-slim-trixie` with `gcr.io/distroless/cc-debian13:nonroot`, also for packages that need glibc.
- Compiling needs much time and memory, and KentOS gives a build only 2 GB. So publish an `image` instead of using `build`, and add `linux/arm64` only if servers need it: with emulation, the build takes many times longer.

## The code

- **SIGTERM:** wait for `tokio::signal::unix::signal(SignalKind::terminate())` in `with_graceful_shutdown`, not only for `ctrl_c()`. Then close the pool.
- **Address:** listen on `0.0.0.0:8080`, not on `127.0.0.1`.
- **Migrations:** `sqlx::migrate!()` puts the files into the program. Run them in a command of its own, such as `app migrate`, not at the start of the server. Diesel does the same with `diesel_migrations`.
- **Temporary files** (`tempfile`, large uploads) need `/tmp` in `temporary`. A program that is unpacked there does not start (`Permission denied (os error 13)`).
- **Time zone:** `chrono-tz` contains the time zones.
