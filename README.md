# Finanças pessoais

App web para acompanhar as finanças de todos os bancos num lugar só, usando o
Open Finance através da [Pluggy](https://pluggy.ai), em especial o
[Meu Pluggy](https://meu.pluggy.ai), gratuito para uso pessoal.

O app tem dois **perfis**, cada um com credenciais Pluggy próprias vindas de variáveis de ambiente:

| Perfil | Variáveis | Onde existe | Acesso |
|---|---|---|---|
| **Minha conta** (`pessoal`) | `PLUGGY_*` | desenvolvimento e um deploy próprio, só pela rede Tailscale | adiciona e remove conexões, sincroniza |
| **Demonstração** (`demo`) | `DEMO_*` | desenvolvimento e o deploy público | somente leitura, dados fictícios do sandbox |

Não há cadastro nem login. O site público abre direto na demonstração, e as
variáveis `PLUGGY_*` nem chegam aos containers dele. A conta pessoal roda num stack
separado, sem domínio nem porta aberta, alcançável só pelos seus aparelhos na rede
Tailscale ([deploy](docs/deploy.md#conta-pessoal-só-pela-rede-tailscale)).

## Funcionalidades

- Mensal: saldo em contas, receitas e despesas do mês, evolução de 12 meses, 6 no celular, das despesas ou do resultado, com a média (receitas
  pela média de 12 meses ou as do mês),
  despesas por categoria (clique para filtrar a lista e ver a evolução da categoria no gráfico), contas e transações; feito também para celular, onde pode ser instalado na tela inicial e abre como app, sem a barra do navegador
- Acumulado: receitas, despesas, resultado e despesas por categoria somados num período
  (um ano, parte dele, os últimos 12 meses ou um período personalizado), ou pela média mensal
  do período, com o gráfico do acumulado e as transações do período
- Totais sem dupla contagem: pagamento de fatura, transferências entre suas contas
  e investimentos ficam fora de receitas e despesas
- Patrimônio: o patrimônio de hoje (investimentos + contas) com a composição por
  aplicação e, no ano escolhido, o economizado, o extraordinário e o resultado
  (investido + extraordinário); valores grandes e pontuais (carro, imóvel, empréstimo)
  são marcados como extraordinários, mantêm a categoria e saem da visão mensal (ou entram, com "Incluir extraordinárias")
- Lista de transações com busca, ordenação por várias colunas (Ctrl+clique; no celular, por um menu),
  filtros por coluna, final do cartão usado e opção de ocultar o que fica fora dos totais (transferências, faturas, investimentos e extraordinários)
- Detalhes de cada transação num modal: horário, quem pagou e quem recebeu (PIX, TED,
  boleto), estabelecimento, parcelas e fatura do cartão, regra que deu a categoria e o JSON da Pluggy
- Categorias suas: troca por transação na lista, regras por descrição e por cartão
  (cartões virtuais por tipo de gasto)
- Conexões bancárias pelo Item ID, pelo widget Pluggy Connect ou pela lista em `PLUGGY_ITEM_IDS`
- Sincronização automática (padrão: a cada 6h) e sob demanda, com o botão "Atualizar dados"
- Validação: importa a fatura do cartão em OFX (Nubank), confere lançamento a lançamento
  com o que veio pela Pluggy e cria transações provisórias com o que ela ainda não trouxe,
  trocadas pelas de verdade quando chegam
- Extrato diário: grava os saldos de contas e investimentos a cada sync e confere, dia a
  dia, o saldo esperado pelas transações com o informado, os investimentos com as contas
  e as transferências entre contas, com alertas do que não fecha
- Seletor de perfil quando os dois estão configurados

## Stack

| Parte | Tecnologia |
|---|---|
| Backend | Python 3.12+, Flask, gunicorn |
| Banco | SQLite (arquivo único, em volume Docker) |
| Frontend | React 19 + Vite, Tailwind CSS e shadcn/ui; gráficos com Recharts; busca de categorias com cmdk; servido por nginx |
| Sync | processo Python em loop (`python -m financas.sync --loop`) |
| Deploy | Docker Compose no Coolify |

## Rodando localmente

Pré-requisitos: Python 3.12+ e Node.js 20.19+ (recomendado o LTS mais recente).

```powershell
# 1. Backend
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
copy .env.example .env        # preencha PLUGGY_* (sua conta) e/ou DEMO_*
.venv\Scripts\python -m flask --app financas.api run --port 5000 --debug

# 2. Sync (outro terminal): uma rodada; use --loop para repetir
.venv\Scripts\python -m financas.sync

# 3. Frontend (outro terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173 (repassa /api para a porta 5000)
```

Seus dados pessoais ficam só em `data/financas.db`, no seu computador (a pasta
está no `.gitignore`).

Testes do backend (a Pluggy é simulada, nada sai para a internet):

```powershell
.venv\Scripts\python -m pytest
```

Lint do frontend: `cd frontend && npx eslint src`.

## Estrutura

```
financas/            backend (pacote Python)
  api.py             rotas Flask: perfis, conexões, painel
  profiles.py        perfis "pessoal" e "demo" (credenciais do ambiente)
  sync.py            sincronização com a Pluggy (CLI e funções usadas pela API)
  reports.py         consultas do painel (sempre filtradas por perfil)
  transfers.py       pares de transferências entre suas contas e de pagamentos de fatura
  statements.py      faturas importadas em OFX: leitura, conferência e transações provisórias
  ledger.py          extrato diário: saldos gravados, saldo esperado e alertas
  rules.py           regras de categoria suas (transação, descrição, cartão) e CLI
  db.py              schema SQLite, migração e gravação
  backup.py          cópia consistente do banco (CLI)
  pluggy.py          cliente da API da Pluggy
frontend/            React (Vite) + nginx
  src/pages/         Mensal (Dashboard.jsx), Acumulado, Patrimônio, Validação e Conexões
  src/components/    gráficos, lista de transações etc.; ui/ = componentes do shadcn (gerados)
  src/*.js           funções puras (formatação, ordenação, filtros) e hooks (media query)
  nginx/             configuração do nginx (proxy /api)
tests/               testes da API, das regras, dos pares de transferência e das faturas (pytest)
docs/                documentação
Dockerfile           imagem dos serviços api e sync
docker-compose.yml   stack público (Coolify), só com a demonstração
docker-compose.pessoal.yml  stack da conta pessoal (Coolify), só pela rede Tailscale
tailscale/           imagem do nó Tailscale do stack pessoal (tailscale serve → web)
```

## Documentação

- [Arquitetura](docs/arquitetura.md): componentes, perfis, modelo de dados, sincronização e regras do painel
- [Configuração](docs/configuracao.md): todas as variáveis de ambiente
- [Deploy no Coolify](docs/deploy.md): passo a passo, atualização e backup
- [Guia de uso](docs/guia-do-usuario.md): conectar seus bancos e ler o painel
