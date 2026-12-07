# Nó Tailscale do deploy da conta pessoal (docker-compose.pessoal.yml).
# Entra na sua rede Tailscale e publica o serviço "web" só lá dentro, em HTTPS.
FROM tailscale/tailscale:stable
COPY serve.json /config/serve.json
ENV TS_SERVE_CONFIG=/config/serve.json \
    TS_STATE_DIR=/var/lib/tailscale \
    TS_USERSPACE=true
