FROM rust:1.93-bookworm AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src src
RUN cargo test --locked && cargo build --release --locked
FROM debian:bookworm-slim
RUN install -d -o 10001 -g 10001 /state
COPY --from=build /app/target/release/gate-device /usr/local/bin/gate-device
USER 10001:10001
ENTRYPOINT ["gate-device"]
CMD ["run"]
