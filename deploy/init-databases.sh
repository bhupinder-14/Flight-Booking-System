#!/bin/bash
# The official MySQL entrypoint sources non-executable scripts on first init.
# Use a subshell so neither secrets nor shell options escape into its caller.
(
  set -eu
  export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"
  create_schema() {
    local schema="$1" account="$2" password="$3"
    # Only generated hex passwords and the literal identifiers below enter SQL.
    [[ "$password" =~ ^[0-9a-fA-F]{64}$ ]] || { echo 'Expected a 32-byte hex DB password' >&2; exit 1; }
    mysql --protocol=socket -uroot <<SQL
CREATE DATABASE \`$schema\` CHARACTER SET utf8mb4;
CREATE USER '$account'@'%' IDENTIFIED BY '$password';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
  ON \`$schema\`.* TO '$account'@'%';
SQL
  }
  create_schema api_gateway_db aero_gateway "$GATEWAY_PASSWORD"
  create_schema flight_service_db aero_flight "$FLIGHT_PASSWORD"
  create_schema booking_service_db aero_booking "$BOOKING_PASSWORD"
  create_schema notification_service_db aero_notification "$NOTIFICATION_PASSWORD"
)
