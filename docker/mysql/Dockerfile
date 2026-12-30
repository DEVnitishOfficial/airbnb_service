# MySQL with the per-service databases and users created on first start.
# The script is baked in rather than bind-mounted, so this works on any Docker
# host, including ones that can't share folders from this machine.
FROM mysql:8.4@sha256:40cbe63f35f4ebcf8261d4bf3eceabce8a7d0043fef38b36315206a0c91a60ea
COPY --chmod=0755 init/ /docker-entrypoint-initdb.d/
