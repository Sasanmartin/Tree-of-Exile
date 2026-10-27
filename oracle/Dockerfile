# PoB 2 Headless LuaJIT Oracle Container
# Pinned to PathOfBuildingCommunity/PathOfBuilding-PoE2 @ bb52d6b368307457eb9c54bb13f1829993d390b1

FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive
ARG POB2_COMMIT=bb52d6b368307457eb9c54bb13f1829993d390b1

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    git \
    luajit \
    lua-zlib \
    lua-cjson \
    lua-sec \
    lua-socket \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /pob2

RUN git init . && \
    git remote add origin https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git && \
    git fetch --depth 1 origin ${POB2_COMMIT} && \
    git checkout FETCH_HEAD

COPY run.lua /pob2/src/run.lua

WORKDIR /pob2/src

ENTRYPOINT ["luajit", "run.lua"]
