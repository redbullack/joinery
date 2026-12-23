#!/bin/bash
# 앱 DB(joinery)와 예제 DB(shop)를 나누고, 예제 DB에는 읽기 전용 계정을 따로 둔다.
set -euo pipefail
psql -v ON_ERROR_STOP=1 -v password="$POSTGRES_PASSWORD" --username "$POSTGRES_USER" --dbname postgres <<'SQL'
CREATE ROLE shop_owner LOGIN PASSWORD :'password';
CREATE ROLE shop_reader LOGIN PASSWORD :'password';
CREATE DATABASE shop OWNER shop_owner;
REVOKE CONNECT ON DATABASE joinery FROM PUBLIC;
SQL
