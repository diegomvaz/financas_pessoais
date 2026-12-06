# Finanças pessoais

App web para acompanhar as finanças de todos os bancos num lugar só, usando o
Open Finance através da [Pluggy](https://pluggy.ai) — em especial o
[Meu Pluggy](https://meu.pluggy.ai), gratuito para uso pessoal.

Cada pessoa cria uma conta no app e cadastra **as próprias credenciais da Pluggy**;
o app sincroniza contas e transações e mostra um painel com saldos, receitas,
despesas e gastos por categoria. Há também uma **conta de demonstração**, sem
login, com dados fictícios do sandbox da Pluggy.

## Funcionalidades

- Cadastro e login com email e senha (ou cadastro desativado, para uso privado)
- Demonstração pública e somente leitura (`/#demo` abre direto)
- Credenciais Pluggy por usuário, validadas na Pluggy e guardadas criptografadas
- Conexões bancárias adicionadas pelo Item ID ou pelo widget Pluggy Connect
- Sincronização automática (padrão: a cada 6h) e sob demanda
- Painel: saldo em contas, receitas e despesas do mês, evolução de 6 meses,
  despesas por categoria, contas e transações
- Exclusão da própria conta com todos os dados (LGPD)

## Stack

| Parte | Tecnologia |
|---|---|
| Backend | Python 3.12+, Flask, gunicorn |
| Banco | SQLite (arquivo único, em volume Docker) |
| Frontend | React 18 + Vite, servido por nginx |
| Sync | processo Python em loop (`python -m financas.sync --loop`) |
| Deploy | Docker Compose no Coolify |

## Rodando localmente

Pré-requisitos: Python 3.12+ e Node.js 20.19+ (recomendado o LTS mais recente).

```powershell
# 1. Backend
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env        # preencha SECRET_KEY, ENCRYPTION_KEY e, se quiser, DEMO_*
.venv\Scripts\python -m flask --app financas.api run --port 5000 --debug

# 2. Sync (outro terminal) — uma rodada; use --loop para repetir
.venv\Scripts\python -m financas.sync

# 3. Frontend (outro terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173 (repassa /api para a porta 5000)
```

Testes do backend (a Pluggy é simulada, nada sai para a internet):

```powershell
.venv\Scripts\python -m pytest
```

Lint do frontend: `cd frontend && npx eslint src`.

## Estrutura

```
financas/            backend (pacote Python)
  api.py             rotas Flask: autenticação, configurações, conexões, painel
  sync.py            sincronização com a Pluggy (CLI e funções usadas pela API)
  reports.py         consultas do painel (sempre filtradas por usuário)
  db.py              schema SQLite, migração e gravação
  pluggy.py          cliente da API da Pluggy
  crypto.py          criptografia das credenciais dos usuários
frontend/            React (Vite) + nginx
  src/pages/         Login, Painel, Configurações
  src/components/    gráficos
  nginx/             configuração do nginx (proxy /api, limite de tentativas)
tests/               testes da API (pytest)
docs/                documentação
Dockerfile           imagem dos serviços api e sync
docker-compose.yml   stack de produção (Coolify)
```

## Documentação

- [Arquitetura](docs/arquitetura.md): componentes, modelo de dados, sincronização, segurança e decisões
- [Configuração](docs/configuracao.md): todas as variáveis de ambiente
- [Deploy no Coolify](docs/deploy.md): passo a passo, atualização e backup
- [Guia do usuário](docs/guia-do-usuario.md): como criar conta e conectar a Pluggy
