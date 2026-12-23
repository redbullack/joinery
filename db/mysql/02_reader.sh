#!/bin/bash
set -euo pipefail
mysql --user=root --password="$MYSQL_ROOT_PASSWORD" <<SQL
CREATE USER 'support_reader'@'%' IDENTIFIED BY '$MYSQL_ROOT_PASSWORD';
GRANT SELECT ON support.* TO 'support_reader'@'%';
SQL
