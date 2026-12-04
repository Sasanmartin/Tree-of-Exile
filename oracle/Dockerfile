# PoB 2 Headless LuaJIT Oracle & Data-Dump Container
# Pinned to PathOfBuildingCommunity/PathOfBuilding-PoE2 @ bb52d6b368307457eb9c54bb13f1829993d390b1
#
# Build from repository root:
#   docker build -f oracle/Dockerfile -t poe2-oracle .

FROM ubuntu:24.04 AS luajit-builder

ENV DEBIAN_FRONTEND=noninteractive

# Build modern LuaJIT v2.1 from upstream so LuaJIT #1476 syntax extensions
# (compound assignments such as `+=` used in PoB 2 Modules/Main.lua) are supported.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    git \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

RUN git clone --branch v2.1 --depth 1 https://github.com/LuaJIT/LuaJIT.git /tmp/luajit && \
    make -C /tmp/luajit -j"$(nproc)" && \
    make -C /tmp/luajit install PREFIX=/usr/local && \
    /usr/local/bin/luajit -e 'local x = 1; x += 2; assert(x == 3)' && \
    rm -rf /tmp/luajit

FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ARG POB2_COMMIT=bb52d6b368307457eb9c54bb13f1829993d390b1

# Runtime dependencies (without Ubuntu's older `luajit` package).
# Note: `lua-utf8` and `lcurl.safe` are preloaded cleanly in `run.lua` / `dump-data.lua`.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    git \
    zlib1g \
    lua-zlib \
    lua-cjson \
    lua-sec \
    lua-socket \
    lua-rex-pcre2 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=luajit-builder /usr/local /usr/local
RUN ldconfig

ENV LUA_PATH="/usr/share/lua/5.1/?.lua;/usr/share/lua/5.1/?/init.lua;;"
ENV LUA_CPATH="/usr/lib/x86_64-linux-gnu/lua/5.1/?.so;/usr/lib/x86_64-linux-gnu/lua/5.1/?/?.so;/usr/lib/aarch64-linux-gnu/lua/5.1/?.so;/usr/lib/lua/5.1/?.so;;"

RUN luajit -e 'local x = 1; x += 2; assert(x == 3); require("cjson"); require("zlib"); require("rex_pcre2")'

WORKDIR /pob2

RUN git init . && \
    git remote add origin https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git && \
    git fetch --depth 1 origin ${POB2_COMMIT} && \
    git checkout FETCH_HEAD

COPY oracle/run.lua /pob2/src/run.lua
COPY scripts/lua/dump-data.lua /pob2/src/dump-data.lua
COPY oracle/corpus /pob2/oracle/corpus

RUN mkdir -p /pob2/oracle/golden /pob2/dumps

WORKDIR /pob2/src

RUN luajit -e 'assert(loadfile("Modules/Main.lua"))' && \
    luajit run.lua ../oracle/corpus/rungs/rung-01-naked-arc-lv1.xml > /tmp/smoke.json && \
    cat /tmp/smoke.json && \
    rm -f /tmp/smoke.json

ENTRYPOINT ["luajit", "run.lua"]
