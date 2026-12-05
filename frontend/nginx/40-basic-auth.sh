#!/bin/sh
# Gera o arquivo de senhas do nginx a partir das variáveis de ambiente.
set -eu

if [ -z "${BASIC_AUTH_USER:-}" ] || [ -z "${BASIC_AUTH_PASSWORD:-}" ]; then
    echo "ERRO: defina BASIC_AUTH_USER e BASIC_AUTH_PASSWORD" >&2
    exit 1
fi

printf '%s:%s\n' "$BASIC_AUTH_USER" "$(openssl passwd -apr1 "$BASIC_AUTH_PASSWORD")" > /etc/nginx/.htpasswd
chmod 640 /etc/nginx/.htpasswd
chown root:nginx /etc/nginx/.htpasswd
