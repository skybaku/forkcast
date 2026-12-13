#!/bin/bash
# This script is for a disposable Debian 12 image, never a user's host.
set -euo pipefail
test -f /case/sources.json
. /etc/os-release
test "$VERSION_CODENAME" = bookworm
export DEBIAN_FRONTEND=noninteractive
opts=(-o Acquire::Retries=2 -o Dpkg::Use-Pty=0)
# A minimal Debian image needs the CA bundle for HTTPS package downloads.
if [ -r /tmp/ca.pem ]; then
  opts+=(-o Acquire::https::CaInfo=/tmp/ca.pem)
fi
if [ -r /tmp/ca.pem ] || [ -r /etc/ssl/certs/ca-certificates.crt ]; then
  sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources
fi
apt-get "${opts[@]}" -o APT::Update::Error-Mode=any update -qq
apt-get "${opts[@]}" install -qq -y --no-install-recommends \
  php8.2-cli php8.2-mysql php8.2-curl php8.2-mbstring php8.2-xml php8.2-gd php8.2-zip php8.2-bcmath \
  mariadb-server-core mariadb-client-core curl ca-certificates python3 unzip \
  chromium-headless-shell fonts-liberation fonts-dejavu-core >/tmp/fc-packages.log
for tool in mariadbd mariadb mariadb-install-db php python3 chromium-headless-shell; do command -v "$tool"; done

