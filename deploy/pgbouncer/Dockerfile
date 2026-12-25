# PgBouncer in transaction mode for the emulation profile
# (docker-compose.emulation.yml, profile `pgbouncer`; brief §10).
#
# Built on the same pinned postgres:16 base as the stack database, installing
# pgbouncer from that image's signed apt repositories (apt.postgresql.org /
# Debian) instead of a third-party image. The configuration is rendered from
# the environment at start (entrypoint.sh) because secrets must not be baked
# into the image.
#
# A literal FROM line, pinned by the multi-arch index digest, so Dependabot's
# docker ecosystem can propose digest bumps (it cannot follow ARG-based FROM
# lines; .github/dependabot.yml).
FROM postgres:16@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a

RUN apt-get update \
 && apt-get install -y --no-install-recommends pgbouncer \
 && rm -rf /var/lib/apt/lists/*

COPY --chmod=0755 entrypoint.sh /usr/local/bin/pgbouncer-entrypoint

# pgbouncer refuses to run as root.
USER postgres
EXPOSE 6432
HEALTHCHECK --interval=2s --timeout=3s --retries=30 \
    CMD ["pg_isready", "-h", "127.0.0.1", "-p", "6432"]
ENTRYPOINT ["/usr/local/bin/pgbouncer-entrypoint"]
