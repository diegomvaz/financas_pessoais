# Deploy no Coolify

Produção roda **só a demonstração**, com o build pack **Docker Compose** do
Coolify, a partir do repositório git do projeto.

## Primeiro deploy

1. No Coolify: **New Resource → (repositório) → Build Pack: Docker Compose**, com o
   arquivo `docker-compose.yml`.
2. Em **Environment Variables**, cadastre `DEMO_CLIENT_ID`, `DEMO_CLIENT_SECRET` e
   `DEMO_ITEM_IDS` (veja [configuracao.md](configuracao.md)). **Não** cadastre `PLUGGY_*`.
3. Defina o domínio **somente no serviço `web`**, por exemplo
   `https://financas.seudominio.com`. O Coolify emite o certificado HTTPS.
4. Clique em **Deploy**. A `api` cria o banco e o `sync` baixa os dados da demo.

Para conferir:

- `https://seu-dominio/` abre direto o painel da demonstração, com a faixa amarela no topo.
- `https://seu-dominio/api/config` responde apenas o perfil `demo`.
- Nos logs do serviço `sync` aparece `demo | Pluggy Bank (UPDATED): N transações`.

## Atualizando da versão multiusuário

Nas variáveis do Coolify, apague as que não são mais usadas: `SECRET_KEY`,
`ENCRYPTION_KEY`, `ALLOW_SIGNUP` e `SESSION_COOKIE_SECURE`. Se ficarem, são
ignoradas, mas é melhor não guardar segredos sem uso.

Na primeira subida, o banco é migrado automaticamente para a versão 2. As contas de
usuário e os dados antigos são apagados (eram cache) e o sync baixa a demo de novo.

## Operação

**Logs**: pela interface do Coolify, em cada serviço. O `sync` registra cada rodada
e os erros por conexão.

**Sincronizar já**: no terminal do serviço `sync`, rode `python -m financas.sync`.

**Backup**: em produção só existem dados fictícios da demo, que voltam
sozinhos com o sync. O backup não é necessário.

## Testando a stack localmente

```powershell
# arquivo extra só para expor a porta localmente (não vai para o repositório)
@'
services:
  web:
    ports:
      - "18080:80"
'@ | Out-File -Encoding utf8 $env:TEMP\override.yml

docker compose -p financas-local -f docker-compose.yml -f $env:TEMP\override.yml up -d --build
# http://localhost:18080 (só a demo, como em produção). Para desmontar:
docker compose -p financas-local down -v
```
