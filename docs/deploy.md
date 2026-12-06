# Deploy no Coolify

A stack roda com o build pack **Docker Compose** do Coolify, a partir do repositório
git do projeto.

## Primeiro deploy

1. Envie o projeto para um repositório git **privado**. O `.gitignore` já impede o
   envio de `.env`, `data/` e `.venv/`.
2. No Coolify: **New Resource → (repositório) → Build Pack: Docker Compose**, com o
   arquivo `docker-compose.yml`.
3. Em **Environment Variables**, cadastre pelo menos `SECRET_KEY` e `ENCRYPTION_KEY`
   e, para a demo, `DEMO_CLIENT_ID`, `DEMO_CLIENT_SECRET` e `DEMO_ITEM_IDS`.
   Veja [configuracao.md](configuracao.md).
4. Defina o domínio **somente no serviço `web`**, por exemplo
   `https://financas.seudominio.com`. O Coolify emite o certificado HTTPS.
   Os serviços `api` e `sync` ficam acessíveis só na rede interna.
5. Clique em **Deploy**. Na primeira subida, a `api` cria o banco e o usuário demo,
   e o `sync` baixa os dados da demo em seguida.

Para conferir:

- `https://seu-dominio/` mostra a tela de login, com o botão "Ver demonstração".
- `https://seu-dominio/#demo` abre a demonstração direto.
- Nos logs do serviço `sync` aparece `demo | Pluggy Bank (UPDATED): N transações`.

## Atualizando da versão de usuário único

A versão anterior protegia o site com usuário e senha no nginx e lia as
credenciais Pluggy de `CLIENT_ID`/`CLIENT_SECRET`. Para migrar, nas variáveis do Coolify:

| Antes | Agora |
|---|---|
| `CLIENT_ID` | renomeie para `DEMO_CLIENT_ID` |
| `CLIENT_SECRET` | renomeie para `DEMO_CLIENT_SECRET` |
| `PLUGGY_ITEM_IDS` | renomeie para `DEMO_ITEM_IDS` |
| `BASIC_AUTH_USER`, `BASIC_AUTH_PASSWORD` | apague: o app agora tem login próprio |
| — | crie `SECRET_KEY` e `ENCRYPTION_KEY` |

Na primeira subida, o banco é migrado automaticamente. As tabelas antigas de dados
são recriadas (eram só cache) e o sync baixa tudo de novo.

**Atenção:** a conexão sandbox que antes era "sua" passa a ser da **demonstração**,
visível para qualquer visitante. Para ver seus dados pessoais, crie sua conta no app
e cadastre nela as credenciais e conexões do seu Meu Pluggy. Não use as mesmas
conexões da demo.

## Operação

**Logs**: pela interface do Coolify, em cada serviço. O `sync` registra cada rodada
e os erros por conexão; o erro também aparece em Configurações → Conexões bancárias.

**Sincronizar já**: o próprio usuário pode usar Configurações → "Sincronizar agora".
Para todos de uma vez, no terminal do serviço `sync`: `python -m financas.sync`.

**Backup**: todo o estado está no volume `financas-data` (`/app/data/financas.db`).
Exemplo de cópia consistente, rodado no terminal do serviço `api`:

```sh
python -c "import sqlite3; sqlite3.connect('/app/data/financas.db').backup(sqlite3.connect('/app/data/backup.db'))"
```

Depois copie `backup.db` para fora do servidor. O backup tem dados pessoais e as
credenciais criptografadas; guarde a `ENCRYPTION_KEY` **separada** dele.

**Fechar o cadastro**: `ALLOW_SIGNUP=false` e um novo deploy.

## Testando a stack localmente

```powershell
# arquivo extra só para expor a porta localmente (não vai para o repositório)
@'
services:
  web:
    ports:
      - "18080:80"
'@ | Out-File -Encoding utf8 $env:TEMP\override.yml

$env:SESSION_COOKIE_SECURE = "false"
docker compose -p financas-local -f docker-compose.yml -f $env:TEMP\override.yml up -d --build
# http://localhost:18080 — para desmontar:
docker compose -p financas-local down -v
```
