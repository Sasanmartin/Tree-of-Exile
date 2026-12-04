# PoB 2 Headless LuaJIT Oracle & Data-Dump Container
# Pinned to PathOfBuildingCommunity/PathOfBuilding-PoE2 @ bb52d6b368307457eb9c54bb13f1829993d390b1
#
# Build from repository root:
#   docker build -f oracle/Dockerfile -t poe2-oracle .

FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ARG POB2_COMMIT=bb52d6b368307457eb9c54bb13f1829993d390b1
ARG LUAJIT_COMMIT=2460b3ff93a1c955de3d62cfc825de7d68dc272e

# Runtime LuaJIT + PoB 2 HeadlessWrapper dependencies.
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    ca-certificates \
    curl \
    git \
    libreadline-dev \
    zlib1g \
    lua-zlib \
    lua-cjson \
    lua-sec \
    lua-socket \
    lua-rex-pcre2 \
    && rm -rf /var/lib/apt/lists/*

ENV LUA_PATH="/usr/share/lua/5.1/?.lua;/usr/share/lua/5.1/?/init.lua;;"
ENV LUA_CPATH="/usr/lib/x86_64-linux-gnu/lua/5.1/?.so;/usr/lib/x86_64-linux-gnu/lua/5.1/?/?.so;;"

WORKDIR /pob2

RUN git init /tmp/LuaJIT && \
    git -C /tmp/LuaJIT remote add origin https://github.com/LuaJIT/LuaJIT.git && \
    git -C /tmp/LuaJIT fetch --depth 1 origin ${LUAJIT_COMMIT} && \
    git -C /tmp/LuaJIT checkout FETCH_HEAD && \
    make -C /tmp/LuaJIT -j"$(nproc)" && \
    make -C /tmp/LuaJIT install && \
    ldconfig && \
    rm -rf /tmp/LuaJIT

RUN git init . && \
    git remote add origin https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git && \
    git fetch --depth 1 origin ${POB2_COMMIT} && \
    git checkout FETCH_HEAD

COPY oracle/run.lua /pob2/src/run.lua
COPY scripts/lua/dump-data.lua /pob2/src/dump-data.lua
COPY oracle/corpus /pob2/oracle/corpus

RUN mkdir -p /pob2/oracle/golden /pob2/dumps

WORKDIR /pob2/src

ENTRYPOINT ["luajit", "run.lua"]
