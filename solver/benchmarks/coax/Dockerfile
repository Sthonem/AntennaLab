FROM ubuntu:24.04@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git
WORKDIR /src
RUN git clone --branch v0.37.0 --single-branch --depth 1 --shallow-submodules --recurse-submodules \
    https://github.com/thliebig/openEMS-Project.git openEMS-Project
WORKDIR /src/openEMS-Project
RUN test "$(git rev-parse HEAD)" = 974294ba7d812ef5a46a4760593057aee7ce6866
RUN ./scripts/install_deps.sh --auto --python --disable-gui \
    && apt-get install -y --no-install-recommends python3-dev python3-vtk9 zlib1g-dev
RUN ./update_openEMS.sh /opt/openems --python --disable-GUI --skip-dep-check --njobs=4 --verbose \
    && test -x /opt/openems/venv/bin/python
