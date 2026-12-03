FROM ubuntu:24.04

ARG DEBIAN_FRONTEND=noninteractive

ENV MISE_DATA_DIR=/opt/mise \
    MISE_CONFIG_DIR=/opt/mise/config \
    MISE_CACHE_DIR=/opt/mise/cache \
    MISE_INSTALL_PATH=/usr/local/bin/mise \
    RUSTUP_HOME=/opt/mise/rustup \
    CARGO_HOME=/opt/mise/cargo \
    PATH=/opt/mise/shims:/usr/local/bin:$PATH

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      autoconf \
      build-essential \
      ca-certificates \
      curl \
      git \
      libncurses-dev \
      libssl-dev \
      locales \
      nodejs \
      m4 \
      unzip \
      wget \
      xz-utils && \
    rm -rf /var/lib/apt/lists/*

RUN curl https://mise.run | sh && \
    mkdir -p "$MISE_CONFIG_DIR" && \
    chmod -R a+rX /opt/mise

WORKDIR /opt/aiur

COPY mise.toml ./mise.toml

RUN mise trust ./mise.toml && \
    mise install && \
    mise exec -- mix local.hex --force && \
    mise exec -- mix local.rebar --force && \
    chmod -R a+rX /opt/mise

COPY packages/elixir/ ./packages/elixir/
COPY src/mix.exs src/mix.lock ./src/
COPY scripts/retry-mix-deps-get.sh ./scripts/retry-mix-deps-get.sh

RUN cd src && \
    bash ../scripts/retry-mix-deps-get.sh mise exec -- mix deps.get && \
    MIX_ENV=dev mise exec -- mix deps.compile && \
    MIX_ENV=test mise exec -- mix deps.compile

COPY . .

RUN cd src && \
    MIX_ENV=dev mise exec -- mix compile && \
    MIX_ENV=test mise exec -- mix compile && \
    MIX_ENV=dev mise exec -- mix run --no-start --no-compile -e '{:ok, "pong\n"} = VoiceConverse.Native.run(["ping"])' && \
    chmod -R a+rX /opt/aiur

WORKDIR /workspace
