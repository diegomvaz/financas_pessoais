# Configuração

Todas as configurações vêm de variáveis de ambiente: em desenvolvimento, do arquivo
`.env` na raiz (modelo em `.env.example`); em produção, da aba *Environment
Variables* do Coolify.

| Variável | Onde | Padrão | Descrição |
|---|---|---|---|
| `PLUGGY_CLIENT_ID` | **só dev** | — | Client ID da sua aplicação Pluggy. Ativa o perfil "Minha conta". |
| `PLUGGY_CLIENT_SECRET` | **só dev** | — | Client Secret da sua aplicação Pluggy. |
| `PLUGGY_ITEM_IDS` | **só dev** | — | IDs das suas conexões, separados por vírgula. Também dá para adicioná-las pela tela Conexões. |
| `DEMO_CLIENT_ID` | dev e produção | — | Client ID usado pela demonstração. Obrigatória no compose. |
| `DEMO_CLIENT_SECRET` | dev e produção | — | Client Secret da demonstração. Obrigatória no compose. |
| `DEMO_ITEM_IDS` | dev e produção | — | IDs das conexões do **sandbox** exibidas na demo, separados por vírgula. |
| `SYNC_INTERVAL_SECONDS` | dev e produção | `21600` (6h) | Intervalo entre as rodadas do sync automático (`--loop`). |
| `DB_PATH` | dev e produção | `data/financas.db` (local), `/app/data/financas.db` (Docker) | Caminho do arquivo SQLite. |

Um perfil só aparece se o Client ID **e** o Client Secret dele estiverem definidos.

## Conta pessoal só em desenvolvimento

O `docker-compose.yml` não repassa `PLUGGY_*` aos containers. Mesmo que essas
variáveis sejam cadastradas no Coolify, o perfil pessoal não existe em produção.
Como o app não tem login, essa é a proteção dos seus dados: **não acrescente
`PLUGGY_*` ao compose.**

## Credenciais da demonstração

Podem ser da mesma aplicação Pluggy que você usa na conta pessoal, porque a demo só
mostra os itens listados em `DEMO_ITEM_IDS`. Coloque ali **apenas** conexões do
sandbox (Pluggy Bank), porque qualquer visitante as vê.

Um mesmo Item ID não pode estar nos dois perfis. Se aparecer em `PLUGGY_ITEM_IDS`
e em `DEMO_ITEM_IDS`, fica com o perfil pessoal.
