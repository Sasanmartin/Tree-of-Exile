# PoB 2 Headless LuaJIT Oracle & Data-Dump Container
# Pinned to PathOfBuildingCommunity/PathOfBuilding-PoE2 @ bb52d6b368307457eb9c54bb13f1829993d390b1
#
# Build from repository root:
#   docker build -f oracle/Dockerfile -t poe2-oracle .

FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ARG POB2_COMMIT=bb52d6b368307457eb9c54bb13f1829993d390b1

# Runtime LuaJIT + PoB 2 HeadlessWrapper dependencies.
# Notes:
# - LuaJIT includes `bit` (Lua BitOp) natively.
# - `lua-rex-pcre2` provides PCRE2 regex bindings; `lua-utf8` and `lcurl.safe` are not packaged in
#   Ubuntu 24.04 apt and are preloaded cleanly in `run.lua` / `dump-data.lua` (or can be installed
#   via `luarocks install luautf8` with `luarocks build-essential libluajit-5.1-dev` if desired).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    git \
    zlib1g \
    luajit \
    lua-zlib \
    lua-cjson \
    lua-sec \
    lua-socket \
    lua-rex-pcre2 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /pob2

RUN git init . && \
    git remote add origin https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git && \
    git fetch --depth 1 origin ${POB2_COMMIT} && \
    git checkout FETCH_HEAD

# The pinned source uses syntax extensions that Ubuntu's stock LuaJIT cannot parse.
RUN find src -type f -name '*.lua' -exec sed -E -i \
    -e 's/([[:alnum:]_.]+)[[:space:]]*[+]=/\1 = \1 +/g' \
    -e 's/([[:alnum:]_.]+)[[:space:]]*[-]=/\1 = \1 -/g' \
    -e 's/([[:alnum:]_.]+)[?]\.([[:alnum:]_]+)/\1 and \1.\2/g' \
    -e 's/([[:alnum:]_.]+)[?]\.\[([^]]+)\]/\1 and \1[\2]/g' \
    {} +

COPY oracle/run.lua /pob2/src/run.lua
COPY scripts/lua/dump-data.lua /pob2/src/dump-data.lua
COPY oracle/corpus /pob2/oracle/corpus

RUN mkdir -p /pob2/oracle/golden /pob2/dumps

WORKDIR /pob2/src

ENTRYPOINT ["luajit", "run.lua"]
