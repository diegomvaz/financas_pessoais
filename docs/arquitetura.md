# Arquitetura

## Visão geral

```
                 Internet (HTTPS)
                        │
              Coolify / Traefik (TLS)
                        │
┌───────────────────────┼─────────────────────────────────┐
│ docker compose        ▼                                 │
│              ┌─────────────────┐                        │
│              │ web (nginx)     │  React compilado       │
│              │ porta 80        │  /api/* → api:5000     │
│              └────────┬────────┘  limite de login/IP    │
│                       ▼                                 │
│              ┌─────────────────┐        ┌────────────┐  │
│              │ api (gunicorn)  │        │ sync       │  │
│              │ Flask           │        │ loop 6h    │  │
│              └────────┬────────┘        └─────┬──────┘  │
│                       └──────┬────────────────┘         │
│                              ▼                          │
│                 volume financas-data                    │
│                 /app/data/financas.db (SQLite, WAL)     │
└─────────────────────────────────────────────────────────┘
                 api e sync ──► api.pluggy.ai
```

- **web**: único serviço com domínio público. Serve o frontend e repassa `/api/`
  para o backend. Limita `/api/auth/` a 10 requisições por minuto por IP (com
  rajada de 10), usando o IP real enviado pelo Traefik em `X-Forwarded-For`.
- **api**: Flask com 2 workers gunicorn. Ao subir, cria ou migra o banco e
  garante o usuário demo.
- **sync**: a cada `SYNC_INTERVAL_SECONDS`, sincroniza todos os usuários que têm
  credenciais e conexões. A falha de um usuário não interrompe os outros.

## Modelo de dados

```
users 1───n items 1───n accounts 1───n transactions
```

| Tabela | Conteúdo |
|---|---|
| `users` | email, hash da senha (scrypt), `is_demo`, credenciais Pluggy **criptografadas** |
| `items` | uma conexão bancária na Pluggy (`id` = Item ID), dona = `user_id`, status e erro do último sync |
| `accounts` | contas do item: tipo (`BANK`, `CREDIT`...), nome, saldo |
| `transactions` | data, descrição, valor, categoria, status e o JSON completo da Pluggy (`raw`) |

As exclusões são em cascata: apagar um usuário apaga conexões, contas e
transações. A versão do schema fica em `PRAGMA user_version`. A migração da
versão 0 (app de usuário único) para a 1 recria as tabelas de dados, que são
só um cache da Pluggy e voltam no próximo sync.

## Usuário demo

- Criado automaticamente quando `DEMO_CLIENT_ID` e `DEMO_CLIENT_SECRET` estão definidos.
- Suas conexões vêm de `DEMO_ITEM_IDS`; as credenciais são lidas do ambiente,
  nunca do banco.
- Entra sem senha (`POST /api/auth/demo`) e não pode entrar por senha.
- É **somente leitura**: as rotas de escrita respondem 403 para ele.

## Sincronização

Usa `GET /v2/transactions` da Pluggy, com paginação por cursor. O `/transactions`
antigo responde 410 para aplicações criadas a partir de junho de 2026.

- **Primeira vez de cada conta**: baixa o histórico completo.
- **Depois**: baixa de novo a partir da última transação salva menos 30 dias.
  Isso pega transações novas e as pendentes que mudaram.
- As gravações usam upsert pelo `id` da Pluggy, então rodar várias vezes não duplica nada.
- As chamadas à Pluggy acontecem fora da transação do SQLite, para não segurar o
  lock de escrita enquanto espera a rede.

**Limitação conhecida:** uma transação que some na Pluggy (por exemplo, uma
pendente cancelada) continua no banco local.

## Regras do painel

- **Entrada × saída pelo sinal do valor**: positivo entrou, negativo saiu. O campo
  `type` da Pluggy não serve para isso, porque no cartão de crédito as compras
  chegam com `type = CREDIT` e valor negativo.
- **Pagamento de fatura não é despesa**: a categoria `Credit card payment` fica
  fora dos totais e das categorias, porque os gastos já aparecem um a um no
  cartão. Na lista de transações, essas linhas aparecem esmaecidas. A lista de
  exclusões está em `financas/reports.py` (`EXCLUDED_CATEGORIES`).
- **Saldo em contas**: soma só as contas `BANK`, sem o cartão.
- **Mês**: agrupado pela data em UTC. Uma transação perto da meia-noite do último
  dia do mês pode cair no mês seguinte.
- As categorias chegam da Pluggy em inglês e são traduzidas no frontend
  (`frontend/src/format.js`). As que não estão no mapa aparecem como vieram.

## Segurança

| Ameaça | Proteção |
|---|---|
| Senhas vazadas do banco | hash scrypt (werkzeug); a senha nunca é guardada |
| Credenciais Pluggy vazadas do banco | criptografia Fernet com `ENCRYPTION_KEY`, que fica fora do banco |
| Um usuário ver dados de outro | toda consulta filtra por `items.user_id`; um Item ID que já pertence a outro usuário é recusado (409); testado em `tests/test_api.py` |
| Força bruta no login | limite por IP no nginx (429) e mesma mensagem de erro para email inexistente ou senha errada |
| Sessão roubada | cookie assinado, `HttpOnly`, `Secure`, `SameSite=Lax`, validade de 30 dias |
| CSRF | escritas só aceitam `application/json`, que outro site não consegue enviar sem uma autorização CORS que este servidor não dá; somado ao `SameSite=Lax` |
| Demo sendo alterada | as rotas de escrita bloqueiam o usuário demo |

## Privacidade e LGPD

Ao abrir o cadastro para terceiros, quem opera o servidor passa a guardar dados
financeiros de outras pessoas e é o **controlador** desses dados perante a LGPD. Pontos a considerar:

- Publicar uma política de privacidade dizendo o que é guardado e para quê.
- A exclusão de conta já existe (Configurações → Excluir minha conta) e apaga tudo.
- Fazer backup do volume com segurança (ver [deploy.md](deploy.md)), porque o backup
  também contém dados pessoais.
- Para uso só seu, ou de pessoas convidadas, use `ALLOW_SIGNUP=false` depois de
  criar as contas.
- Confira se os termos de uso da Pluggy e do Meu Pluggy permitem o uso pretendido.
