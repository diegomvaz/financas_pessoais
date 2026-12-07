# Configuração

Todas as configurações vêm de variáveis de ambiente: em desenvolvimento, do arquivo
`.env` na raiz (modelo em `.env.example`); em produção, da aba *Environment
Variables* do Coolify.

| Variável | Onde | Padrão | Descrição |
|---|---|---|---|
| `PLUGGY_CLIENT_ID` | dev e stack pessoal | — | Client ID da sua aplicação Pluggy. Ativa o perfil "Minha conta". |
| `PLUGGY_CLIENT_SECRET` | dev e stack pessoal | — | Client Secret da sua aplicação Pluggy. |
| `PLUGGY_ITEM_IDS` | dev e stack pessoal | — | IDs das suas conexões, separados por vírgula. Também dá para adicioná-las pela tela Conexões. |
| `ALLOWED_TAILSCALE_USERS` | stack pessoal (obrigatória) | — | Logins Tailscale (e-mails) que podem usar a API, separados por vírgula. Vazia: sem essa conferência (dev e demo). |
| `TS_AUTHKEY` | stack pessoal | — | Chave de autenticação do Tailscale, só para o primeiro login do nó. Apague depois. |
| `TS_HOSTNAME` | stack pessoal | `app` | Nome do nó na tailnet: o app fica em `https://<nome>.<tailnet>.ts.net`. Use um nome neutro. |
| `DEMO_CLIENT_ID` | dev e stack público | — | Client ID usado pela demonstração. Obrigatória no compose público. |
| `DEMO_CLIENT_SECRET` | dev e stack público | — | Client Secret da demonstração. Obrigatória no compose público. |
| `DEMO_ITEM_IDS` | dev e stack público | — | IDs das conexões do **sandbox** exibidas na demo, separados por vírgula. |
| `SYNC_INTERVAL_SECONDS` | todos | `21600` (6h) | Intervalo entre as rodadas do sync automático (`--loop`). |
| `DB_PATH` | todos | `data/financas.db` (local), `/app/data/financas.db` (Docker) | Caminho do arquivo SQLite. |

Um perfil só aparece se o Client ID **e** o Client Secret dele estiverem definidos.

## Conta pessoal fora do site público

O app não tem login. Por isso, a conta pessoal nunca entra no stack público:

- O `docker-compose.yml` (demo) não repassa `PLUGGY_*` aos containers. Mesmo que essas
  variáveis sejam cadastradas no recurso público do Coolify, o perfil pessoal não existe
  lá. **Não acrescente `PLUGGY_*` a esse compose.**
- O `docker-compose.pessoal.yml` é o único que recebe `PLUGGY_*`. Ele não tem domínio
  nem porta aberta: só se chega a ele pela rede Tailscale, e a api ainda confere o
  login em `ALLOWED_TAILSCALE_USERS`. Ver [deploy.md](deploy.md#conta-pessoal-só-pela-rede-tailscale).

## Credenciais da demonstração

Podem ser da mesma aplicação Pluggy que você usa na conta pessoal, porque a demo só
mostra os itens listados em `DEMO_ITEM_IDS`. Coloque ali **apenas** conexões do
sandbox (Pluggy Bank), porque qualquer visitante as vê.

Um mesmo Item ID não pode estar nos dois perfis. Se aparecer em `PLUGGY_ITEM_IDS`
e em `DEMO_ITEM_IDS`, fica com o perfil pessoal.
