# Configuração

Todas as configurações vêm de variáveis de ambiente: em desenvolvimento, do arquivo
`.env` na raiz (modelo em `.env.example`); em produção, da aba *Environment
Variables* do Coolify.

| Variável | Obrigatória | Padrão | Usada por | Descrição |
|---|---|---|---|---|
| `SECRET_KEY` | sim | — | api | Assina o cookie de sessão. Se for trocada, todo mundo é deslogado. |
| `ENCRYPTION_KEY` | sim | — | api, sync | Chave Fernet que criptografa as credenciais Pluggy dos usuários. **Se for perdida ou trocada, as credenciais salvas ficam ilegíveis** e cada usuário precisa cadastrá-las de novo. |
| `DEMO_CLIENT_ID` | não | — | api, sync | Client ID da Pluggy usado só pela demonstração. |
| `DEMO_CLIENT_SECRET` | não | — | api, sync | Client Secret da demonstração. Sem ele e o `DEMO_CLIENT_ID`, a demo fica desativada. |
| `DEMO_ITEM_IDS` | não | — | api, sync | IDs das conexões do sandbox exibidas na demo, separados por vírgula. |
| `ALLOW_SIGNUP` | não | `true` | api | `false` desliga o cadastro de novas contas; o login continua funcionando. |
| `SYNC_INTERVAL_SECONDS` | não | `21600` (6h) | sync | Intervalo entre as rodadas de sincronização. |
| `SESSION_COOKIE_SECURE` | não | `true` | api | Cookie de sessão só por HTTPS. Use `false` apenas para testar a stack Docker localmente por HTTP. |
| `DB_PATH` | não | `data/financas.db` (local), `/app/data/financas.db` (Docker) | api, sync | Caminho do arquivo SQLite. |

## Gerando as chaves

```powershell
# SECRET_KEY
.venv\Scripts\python -c "import secrets; print(secrets.token_urlsafe(48))"

# ENCRYPTION_KEY
.venv\Scripts\python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Use valores diferentes em desenvolvimento e em produção. Guarde a `ENCRYPTION_KEY`
de produção num gerenciador de senhas.

## Credenciais da demonstração

Use credenciais de uma aplicação Pluggy que tenha apenas conexões do **sandbox**
(Pluggy Bank), porque qualquer visitante vê o que estiver em `DEMO_ITEM_IDS`.
**Nunca** coloque ali uma conexão com dados reais.
