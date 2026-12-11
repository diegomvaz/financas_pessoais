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
│              └────────┬────────┘                        │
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

- **web**: único serviço com domínio público. Serve o frontend e repassa `/api/` para o backend.
- **api**: Flask com 2 workers gunicorn. Ao subir, cria ou migra o banco e
  registra as conexões listadas nas variáveis `*_ITEM_IDS`.
- **sync**: a cada `SYNC_INTERVAL_SECONDS`, sincroniza todos os perfis configurados.
  A falha de um perfil não interrompe o outro.

Em desenvolvimento, o mesmo backend roda com `flask run` e o frontend com `npm run dev`.

## Perfis

Não há usuários nem login. O app tem dois perfis fixos, definidos em `financas/profiles.py`:

| Perfil | Credenciais | Somente leitura |
|---|---|---|
| `pessoal` (Minha conta) | `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS` | não |
| `demo` (Demonstração) | `DEMO_CLIENT_ID`, `DEMO_CLIENT_SECRET`, `DEMO_ITEM_IDS` | sim |

- Um perfil só existe se o Client ID e o Client Secret dele estiverem definidos.
  `GET /api/config` lista os perfis ativos.
- O frontend envia o perfil escolhido no cabeçalho `X-Profile`. Um perfil
  inexistente ou não configurado responde 404.
- Escritas (adicionar ou remover conexão, sincronizar, atualizar com o banco,
  abrir o widget) respondem 403 na demo.
- **Por que a conta pessoal não aparece no site público:** o `docker-compose.yml` só
  repassa `DEMO_*` aos containers. Mesmo que `PLUGGY_*` seja cadastrada no Coolify
  por engano, ela não chega ao app, e o perfil pessoal não existe lá.
  Como não há login, isso é o que protege seus dados. **Não adicione `PLUGGY_*` a esse compose.**
- **Conta pessoal na nuvem** (`docker-compose.pessoal.yml`): stack separado, com volume
  próprio e sem domínio nem porta aberta. Um nó Tailscale no próprio compose
  (`tailscale/`, `tailscale serve` → `web:80`) publica o app em HTTPS só para a sua
  tailnet. A api confere o cabeçalho `Tailscale-User-Login`, que o `serve` preenche,
  contra `ALLOWED_TAILSCALE_USERS` e responde 403 aos demais (`/api/health` fica livre
  para o healthcheck). Passo a passo em [deploy.md](deploy.md#conta-pessoal-só-pela-rede-tailscale).

### Por que não há login por pessoa

A Pluggy não oferece login de terceiros (OAuth) para identificar pessoas, e a
listagem de conexões (`GET /v2/items`) não é liberada para contas Meu Pluggy
(responde 403 `LIST_ITEMS_FEATURE_NOT_ENABLED`). Atender outras pessoas exigiria
que cada uma trouxesse as próprias credenciais, ou um plano empresarial da Pluggy
usando o widget. A decisão foi manter o app só com a conta pessoal (local) e a
demonstração (pública).

## Modelo de dados

```
items 1───n accounts 1───n transactions
  │
  └───n investments
```

| Tabela | Conteúdo |
|---|---|
| `items` | uma conexão bancária na Pluggy (`id` = Item ID), o perfil dono (`profile`), status e erro do último sync |
| `accounts` | contas do item: tipo (`BANK`, `CREDIT`...), nome, saldo |
| `transactions` | data, descrição, valor, categoria, status e o JSON completo da Pluggy (`raw`) |
| `investments` | investimentos do item (`GET /investments`): tipo, nome, saldo, status e o `raw`; trocados por inteiro a cada sync |
| `investment_transactions` | movimentações de cada investimento (`GET /investments/{id}/transactions`): tipo (`BUY`, `SELL`, `INTEREST`...), data, quantidade, preço, valor bruto e líquido e o `raw`. Trocadas por investimento a cada sync; as de investimentos já resgatados (`TOTAL_WITHDRAWAL`) que já estão gravadas não são consultadas de novo |
| `statements` | faturas de cartão importadas de arquivo (OFX), uma por cartão e mês de vencimento (`bill`, o `billForecastDate` da Pluggy): nome do arquivo, conta do arquivo e período |
| `statement_lines` | os lançamentos de cada fatura importada: data, valor (negativo = gasto), descrição, parcela e os campos do arquivo. Ver [Validação](#validação-faturas-em-ofx) |
| `balances` | saldo de cada conta (`kind = 'account'`) e de cada investimento (`'investment'`) por dia, como a Pluggy informou: o dia é o da última atualização do item (Brasília), gravado a cada sync (o último do dia vale). Também não volta se o banco for apagado. Ver [Extrato diário](#validação-extrato-diário) |
| `snapshots` | foto do patrimônio de cada perfil por dia (data de Brasília): investimentos, contas, total e a composição em JSON. Gravada ao fim de cada sync de item (a última do dia vale). A Pluggy só dá o saldo de agora, então este é o único histórico: **não volta** se o banco for apagado |

- Cada item pertence a um só perfil. Um Item ID que já está em outro perfil é recusado (409).
- As exclusões são em cascata: remover um item apaga suas contas e transações.
- A versão do schema fica em `PRAGMA user_version` (atual: 12). As migrações
  2 → 3 → … → 12 só adicionam o que falta: as colunas `transfer_pair`, `user_category`
  e `card_number` (final do cartão, preenchido a partir do `raw` na migração), a
  tabela `category_rules`, a coluna `category_rules.kind` e as tabelas `investments`, `extraordinary`, `snapshots` e `investment_transactions` (a 7 também
  converte a antiga categoria Extraordinário em marcação; a 9 recalcula a data das
  parcelas, ver Sincronização; a 11 cria `statements` e `statement_lines` e grava em reais
  as compras em moeda estrangeira; a 12 cria `balances` e a preenche com o saldo de cada investimento
  que já estava nos snapshots, `db.backfill_investment_balances`). Bancos mais antigos são recriados, porque
  os dados são só um cache da Pluggy e voltam no próximo sync.

## Sincronização

Usa `GET /v2/transactions` da Pluggy, com paginação por cursor. O `/transactions`
antigo responde 410 para aplicações criadas a partir de junho de 2026.

- **Primeira vez de cada conta**: baixa o histórico completo.
- **Depois**: baixa de novo a partir da última transação salva menos 30 dias.
  Isso pega transações novas e as pendentes que mudaram. A "última" é a mais recente
  até agora (`db.last_transaction_date`): as parcelas futuras do cartão, datadas meses à
  frente, e as provisórias ficam de fora, senão o sync pediria só transações do futuro e
  nunca mais baixaria as compras novas do cartão.
- **Compras em moeda estrangeira**: a Pluggy manda `amount` na moeda da compra (US$ 5) e
  o valor em reais, o que vai para a fatura, em `amountInAccountCurrency`. A coluna
  `amount` guarda o valor em reais (`db.transaction_amount`); o `raw`, os dois.
- As gravações usam upsert pelo `id` da Pluggy, então rodar várias vezes não duplica nada.
- **Parcelas do cartão** (`db.transaction_date`, `db.fix_installment_dates`): o Itaú
  manda as parcelas já lançadas (2ª em diante) com a **data da compra**, e as futuras
  com a data do mês delas. Sem ajuste, as passadas cairiam todas no mês da compra.
  Quando a parcela N ≥ 2 vem com a data da compra (dia de Brasília), a coluna `date`
  recebe a data da compra + (N − 1) meses (último dia do mês, se o dia não existir),
  a mesma regra das futuras. Entre essas, as da mesma compra na mesma fatura
  (`billId`) foram antecipadas e ficam todas na data da primeira delas. Parcelas que
  já vêm com a data da cobrança (antecipações no Nubank) ficam como vêm. O `raw`
  guarda a data original. Recalculado ao fim de cada sync, pois depende das outras
  parcelas da compra.
- Os investimentos de cada conexão são baixados inteiros a cada sync e substituem os
  anteriores. Se essa consulta falhar, o resto do sync segue e os saldos salvos ficam.
- As chamadas à Pluggy acontecem fora da transação do SQLite, para não segurar o
  lock de escrita enquanto espera a rede.
- As conexões feitas no Meu Pluggy são atualizadas pela própria Pluggy a cada 24h;
  o sync do app só lê o que já está lá.

### Atualizar com o banco (botão "Atualizar dados")

Para buscar transações que a Pluggy ainda não trouxe do banco, o frontend conduz três passos:

1. `POST /api/bank-update`: pede à Pluggy para consultar o banco agora (`PATCH /items/{id}`).
   A resposta volta na hora, com status `UPDATING`.
2. `GET /api/bank-update`: o frontend repete a cada 4 s até nenhuma conexão estar
   `UPDATING`, esperando no máximo 4 minutos. No sandbox, a consulta levou cerca de 12 s.
3. `POST /api/sync`: baixa o resultado. Cada item da resposta traz `new`, o número
   de transações novas.

A espera fica no navegador para que nenhuma requisição prenda um worker do gunicorn por minutos.

**Limite da Pluggy:** cada conexão só aceita uma atualização manual por hora. Antes
disso, o `PATCH` responde 409 `CLIENT_IS_UPDATING_BEFORE_ALLOWED_FREQUENCY`. O app
mostra esse caso como `TOO_SOON`, com o horário em que a próxima consulta fica
liberada, e baixa mesmo assim o que a Pluggy já tem. Os status finais
`LOGIN_ERROR` e `WAITING_USER_INPUT` significam que é preciso reconectar o banco.

**Conexões do Meu Pluggy não aceitam atualização manual.** O `PATCH` responde 400
`MEU_PLUGGY_ITEM_UPDATE_NOT_ALLOWED`, porque o próprio Meu Pluggy atualiza cada banco a
cada 24h. O app mostra esse caso como `AUTO_ONLY` e só baixa o que já chegou. Para
essas conexões, o botão funciona como uma sincronização.

**Limitação conhecida:** uma transação que some na Pluggy (por exemplo, uma
pendente cancelada) continua no banco local.

## Regras do painel

- **Receita × despesa** (`financas/reports.py`):
  - **Conta (BANK)**: o sinal decide. Positivo entrou, negativo saiu.
  - **Cartão (CREDIT)**: todo lançamento é despesa, e estornos e cashback abatem.
    O sinal do cartão muda conforme a fonte: nos dados reais, a compra vem positiva
    (`type = DEBIT`); no sandbox, negativa (`type = CREDIT`). Por isso a convenção é
    detectada em cada cartão pela maioria dos lançamentos, já que compras são muito
    mais numerosas que pagamentos.
  - A lista de transações recebe `flow`, o valor do ponto de vista do seu bolso
    (positivo entrou, negativo saiu). É ele que define o sinal exibido.
- **Regras de categoria suas** (`financas/rules.py`), de três tipos: a categoria
  escolhida para uma transação na lista do painel (`kind = 'transaction'`,
  `match` = id da transação; vence todas as outras), "descrição contém X →
  categoria Y" e "cartão final 1234 → categoria Y". O painel troca a categoria
  com `PUT /api/transactions/<id>/category` (`{"category": null}` volta à
  automática) e lista as opções com `GET /api/categories` (só as categorias com ao menos uma transação, em `income` as que têm entrada e em `expense` as que têm saída: a escolha mostra só as do sentido da transação; outra pode ser criada digitando o nome. No celular, a busca não recebe foco ao abrir, para o teclado não subir sozinho); a transação vem com
  `category_source` (`manual`, `rule` ou `pluggy`). A de
  cartão serve para cartões virtuais criados por tipo de gasto: o final vem em
  `creditCardMetadata.cardNumber` e fica em `transactions.card_number`. Ela vale
  só para contas de crédito e nunca muda o pagamento da fatura. Regras de
  descrição vencem as de cartão (servem de exceção); entre regras do mesmo tipo,
  vale a mais antiga. A regra vence a categoria da Pluggy, e as demais regras do painel usam essa
  categoria efetiva. Por exemplo, uma regra para `Investments` tira a transação
  dos totais. As regras ficam no banco local (tabela `category_rules`), e não no
  código, porque costumam ter dados pessoais. Elas são reaplicadas a cada sync e
  gravadas em `transactions.user_category`. A lista de transações devolve
  `category` (efetiva) e `pluggy_category` (original). Por enquanto, as regras
  são gerenciadas pela linha de comando:
  ```
  python -m financas.rules list
  python -m financas.rules add "TRECHO DA DESCRIÇÃO" "Categoria"
  python -m financas.rules add-card 1234 "Categoria"
  python -m financas.rules remove <id>
  ```
- **Transferências entre suas contas conectadas não contam** (`financas/transfers.py`).
  O app forma pares: uma saída numa conta bancária e a entrada do mesmo valor, ao
  centavo, em outra conta bancária do mesmo perfil, com até 3 dias de diferença
  (contados pela data em Brasília: sem horário, os bancos mandam 23:59:59 de
  Brasília, que em UTC já é o dia seguinte).
  Quem é dono de cada ponta vem do `paymentData` da Pluggy, que traz o CPF/CNPJ do
  pagador e do recebedor (presente em PIX e TED):
  - mesmo documento → é entre contas da mesma pessoa, e o par é confirmado;
  - documentos diferentes → é com terceiros e nunca forma par;
  - sem documentos → vale a categoria de transferência da Pluggy.

  Os pares são escolhidos do melhor para o pior: primeiro os confirmados, depois
  pela menor diferença de datas. Assim, um PIX para outra pessoa no mesmo valor e
  no mesmo dia não "rouba" o par. Os pares ficam em `transactions.transfer_pair`,
  são recalculados a cada sync e aparecem na lista como "entre suas contas". Uma
  transferência sem par continua contando.
- **Pagamento de fatura vindo da conta também forma par**
  (`transfers.find_bill_payments`): a saída da conta bancária (categoria de
  transferência ou de fatura) com o pagamento recebido no cartão (`Credit card
  payment`), mesmo valor ao centavo e até 3 dias. Alguns bancos (o Nubank, por
  exemplo) mandam essa saída como `Transfers`; sem o par, a fatura contaria como
  despesa além das compras. A ponta da conta passa a ser tratada como pagamento de
  fatura (`kind = 'internal'`, "fora do total"). O contrário também acontece: o
  Itaú manda a conta como `Credit card payment` e o cartão como `Transfers`
  ("PAGAMENTO COM SALDO"). Sem o par, a ponta do cartão contaria como estorno e
  abateria as despesas. Por isso, quando a saída da conta é pagamento de fatura, uma
  transferência no cartão também forma par (o `Credit card payment` no cartão tem
  preferência). Num pagamento de fatura, os documentos do `paymentData` não
  impedem o par: na fatura paga por boleto, quem recebe é o banco do cartão.
- **Investimentos ficam fora de receitas e despesas**: aplicar (inclusive comprar
  cripto, que a Pluggy classifica como `Variable income`) e resgatar só mudam o
  dinheiro de lugar. A lista marca essas linhas como "investimento". Rendimentos e dividendos continuam como receita. A lista de
  categorias está em `financas/reports.py` (`INVESTMENT_CATEGORIES`).
- **Extraordinário fica fora da visão mensal**: marcação sua, à parte da categoria
  (tabela `extraordinary`, por perfil e id da transação, sem chave estrangeira, como
  as regras), para valores grandes e pontuais, como compra de carro ou imóvel e
  quitação de empréstimo. A transação marcada mantém a categoria e fica fora de
  receitas, despesas, categorias e média; a marcação vence as outras classificações
  (um investimento marcado conta só como extraordinário). O resumo do mês traz
  `extraordinary` (saídas − entradas), que o cartão Resultado mostra à parte; a lista
  traz `extraordinary` (true/false) e `kind = 'extraordinary'`. Liga e desliga no
  modal de detalhes, com `PUT /api/transactions/<id>/extraordinary`
  (`{"extraordinary": true}`). Com `GET /api/dashboard?extraordinary=1` (o interruptor
  "Incluir extraordinárias" da visão Mensal), elas contam no resumo, nas categorias e na
  série (`with_extraordinary` em `month_summary` e `monthly_series`, como no Acumulado), e
  a resposta traz `with_extraordinary`. Cada mês da série traz também a parte
  extraordinária das despesas (`expenses_extra`, já somada nelas; zero com o interruptor
  desligado), e os gráficos de Mensal e Acumulado empilham, nas despesas, a parte normal e
  a extraordinária (`--extra-segment`); o resultado fica numa coluna só. As categorias do resumo
  trazem `extra` (a parte extraordinária do total), empilhada nas barras de `CategoryBars`. O painel guarda no cache por mês as duas versões
  separadas. Até a versão 6 do schema era uma categoria
  (`Extraordinary`); a migração 7 transformou essas escolhas em marcações, e as
  transações voltaram à categoria automática.
- **Acumulado** (`reports.period`, `GET /api/period?from=AAAA-MM&to=AAAA-MM`): os totais
  de `reports.period_summary` (a mesma conta do resumo do mês, `month_summary`, de
  `from` a `to`), a série mês a mês (`monthly_series`) e as transações do período.
  Padrão: de janeiro até o mês atual; `to` depois do mês atual vira o mês atual (só
  haveria parcelas futuras); no máximo 120 meses. `average_months`, o divisor da média
  mensal que a tela mostra: os meses do período a partir do primeiro com dados e até o
  mês atual. Página `Period.jsx`; a média é calculada no frontend (total ÷
  `average_months`). Com `extraordinary=1`, as extraordinárias contam nos totais, nas
  categorias e na série (`with_extraordinary` em `period_summary` e `monthly_series`);
  `summary.extraordinary` continua trazendo o saldo delas à parte.
- **Patrimônio** (`reports.wealth`, `GET /api/wealth?month=AAAA-MM` ou `?year=AAAA`): os 12 meses
  até o mês pedido (padrão: o atual), ou um ano, de janeiro a dezembro (no ano atual, até o
  mês atual; ano depois do atual responde 400). A resposta traz `year` (null nos 12 meses).
  A tela (`Wealth.jsx`) pede sempre um ano, o atual por padrão, escolhido no seletor Ano. Por mês: `income` e `expenses` da visão mensal
  (receitas do mês), `income_avg` (`_flat_income_average`: o total das receitas do
  período dividido pelos meses a partir do primeiro com dados, o mesmo valor em todos eles
  e zero antes; os centavos do arredondamento ficam no último mês. Não é a média móvel
  do painel: assim a soma das médias é o total das receitas. Com o alternante "Média 12
  meses", a tela troca `income` por ela e recalcula `result` e `free` no gráfico, em `frontend/src/incomeMode.js`, e o economizado somado mês a mês é o mesmo
  das receitas do mês; os cards do topo somam sempre a série com as receitas do mês, e
  batem com o Acumulado), `result` = receitas − despesas, `invested`
  (aplicado − resgatado), `extraordinary` (saídas − entradas) e `free` = result −
  invested − extraordinary, a sobra em conta, e `net_worth`, o patrimônio no fim do
  mês: o de hoje (`netWorth.total`) no mês atual, a última foto do mês (`snapshots`)
  quando há, e senão estimado a partir do mês seguinte, menos o que mudou nele
  (result − extraordinary), sem valorização dos investimentos (`net_worth_estimated`).
  Meses depois do atual não entram (só teriam parcelas futuras do cartão).
  `movements` (`reports.investment_movements`): as movimentações dos investimentos no
  período, com `key` igual à da linha da composição (`netWorth.items[].key`: conexão,
  nome, tipo e subtipo), o tipo traduzido em `label`, `amount` líquido e `flow`, o
  mesmo com o sinal da conta (aplicação e imposto negativos). Venda com a
  descrição "Rendimento" (como a Pluggy manda o rendimento de fundo imobiliário) vira
  `INTEREST`; as de menos de R$ 1 ficam de fora. Traz também as transações
  extraordinárias do período (com a categoria de cada uma) e `netWorth`
  (`reports.net_worth`): o patrimônio de agora, investimentos + contas `BANK`, com a
  composição em `items` (cada aplicação, as de mesmo nome na mesma conexão somadas,
  e as contas correntes numa linha só, com os bancos em `institution`; saldo, valor
  aplicado e vencimento quando a Pluggy informa; aplicações de menos de R$ 1 ficam
  fora da lista, mas entram nos totais; fundo que a Pluggy manda como imobiliário
  e cujo emissor tem "INFRA" no nome sai como `INFRASTRUCTURE_FUND`). A fatura dos cartões não entra (é gasto ainda a pagar), nem bens e dívidas
  de empréstimo. A sobra é aproximada: compras no cartão
  contam no mês da compra, e a conta paga a fatura depois.
- **Pagamento de fatura não é despesa**: a categoria `Credit card payment` fica
  fora dos totais e das categorias, porque os gastos já aparecem um a um no
  cartão. Na lista de transações, essas linhas aparecem esmaecidas. A lista de
  exclusões está em `financas/reports.py` (`EXCLUDED_CATEGORIES`).
- **Média de receitas** (`reports.monthly_series`, campo `income_avg`): a média
  mensal das receitas em 12 meses, o mês e os 11 anteriores. Sem histórico para trás,
  a janela começa no primeiro mês com dados e avança até completar 12. Ela nunca passa
  do mês atual, então com menos de 12 meses de dados a média é sobre os que existem.
  O mês atual, ainda em andamento, entra na janela. O gráfico mostra essa média por
  padrão; "Do mês" mostra `income`.
- **Saldo em contas** (`reports.bank_balance`, `balance` no `/api/dashboard`): soma só as
  contas `BANK`, sem o cartão, no fim do mês escolhido. No mês atual, o saldo de agora
  (`date` null); num mês passado, `snapshots.accounts` do último dia do mês, quando há a
  foto, e senão o saldo de agora menos as transações das contas `BANK` depois desse dia
  (`estimated: true`). A lista "Contas" continua com o saldo de agora de cada conta.
- **Mês**: agrupado pela data em UTC. Uma transação perto da meia-noite do último
  dia do mês pode cair no mês seguinte.
- As categorias chegam da Pluggy em inglês e são traduzidas no frontend
  (`frontend/src/format.js`). As que não estão no mapa aparecem como vieram.
  Várias categorias da Pluggy podem ter o mesmo nome em português (por exemplo,
  `Houseware`, `Bicycle` e `Shopping` são "Compras"): na tela elas são uma só, e o
  card de despesas por categoria soma os valores pelo nome. O banco continua
  guardando a categoria original.

## Validação (faturas em OFX)

A Pluggy demora a trazer os lançamentos do cartão do Nubank (às vezes só no fechamento
da fatura), mas o app do Nubank exporta a fatura, aberta ou fechada, em OFX. A tela
Validação (`Validation.jsx`) importa esses arquivos (`financas/statements.py`):

- **Leitura** (`parse_ofx`): OFX 1.x (SGML), fatura de cartão (`CCSTMTRS`). A fatura é
  o mês do `DTEND`, que é o do vencimento, o mesmo do `billForecastDate` da Pluggy. A
  chave de cada linha é o FITID mais a parcela ("3/4") ou ":iof": no Nubank o FITID se
  repete entre as parcelas da mesma compra e entre a compra internacional e o IOF dela.
- **Importação** (`POST /api/statements`, `{"filename", "content", "accountId"}`): o
  navegador lê o arquivo (UTF-8 ou Windows-1252) e manda o texto em JSON, como as outras
  escritas. Importar a mesma fatura de novo troca as linhas dela. Sem `accountId`, o
  cartão é o que já recebeu arquivos da mesma conta do OFX (`ACCTID`), o único cartão do
  perfil ou o que tem mais lançamentos de mesmo valor perto da fatura. Na demo, 403.
- **Conferência** (`compare`): cada linha do arquivo é casada com uma transação da
  Pluggy do mesmo cartão, de fatura igual ou vizinha e no mesmo sentido. Parcelas: o
  mesmo "n/total", em qualquer data (o arquivo põe a parcela no 1º dia da fatura; a
  Pluggy, no dia da compra de cada mês). Demais: até 7 dias de diferença. Valor igual,
  ou até 5 centavos de diferença, ou qualquer valor com a mesma descrição e até 3 dias.
  Os pares são escolhidos do melhor para o pior. Situações: `ok` (até 2 centavos de
  diferença, arredondamento), `diff` (valor diferente, acima disso), `provisional`,
  `only_file` e `only_api`.
- **Provisórias** (`reconcile`): uma linha sem par e com data depois da última compra que
  a Pluggy trouxe desse cartão (`cutoff`, sem as parcelas) vira uma transação no cartão,
  com id `ofx-…`, status `PROVISIONAL` e o `raw` com `source: "ofx"` e a linha do arquivo.
  Ela conta nos totais como as outras, com a categoria da compra mais recente da Pluggy
  de mesma descrição (pagamento: `Credit card payment`). A lista traz `provisional: true`.
  Sem par e com data até o `cutoff`, a linha é divergência (`only_file`) e não vira
  transação, para nada contar duas vezes. O reconcile roda a cada sync (antes dos pares e
  das regras), a cada importação e ao subir a api. Quando a Pluggy traz a transação, a
  provisória sai, e a categoria escolhida e a marcação de extraordinário passam para ela.
- **Consulta**: `GET /api/statements` (os cartões do perfil e as faturas com as contagens
  e os totais), `GET /api/statements/<conta>/<AAAA-MM>` (as linhas da conferência) e
  `DELETE` na mesma rota, que tira a fatura e as provisórias dela. Os totais somam os
  gastos menos estornos e créditos, sem o pagamento da fatura anterior. Na tela, as linhas
  (`StatementRows.jsx`) têm a busca, a ordenação e os filtros de data, descrição (as duas)
  e valor da tabela de transações, e o cabeçalho fixo.

## Validação (extrato diário)

A outra seção da Validação (`DailyLedger.jsx`, `financas/ledger.py`, `GET /api/ledger?month=AAAA-MM`,
padrão o mês atual; mês futuro ou inválido dá 400) confere se os dados da Pluggy fecham
dia a dia: saldos, transações e investimentos.

- **Saldos gravados** (`save_balances`): a Pluggy só dá o saldo de agora, sem saldo por
  transação. A cada sync (junto do snapshot) e ao subir a api, o saldo de cada conta e de
  cada investimento (menos os resgatados com saldo zero) vai para `balances`, no dia da
  última atualização do item. É a partir daí que dá para conferir; antes, o saldo de cada
  dia é reconstruído pelas transações e aparece como estimado.
- **Saldo esperado** (`_account_days`): parte do saldo gravado mais recente (âncora)
  menos o que as transações já somavam naquele momento; o saldo no fim de cada dia é essa
  base mais as transações até o dia. Para comparar com um saldo gravado, contam as
  transações que a Pluggy já tinha criado (`createdAt`) quando o saldo foi lido, e não a
  data delas, até o próximo dia útil: o banco data o que é do fim de semana no próximo
  dia útil, mas o saldo de domingo já o inclui (`ahead`); um débito agendado para depois,
  mesmo já criado, ainda não está no saldo (`_balance_day_limit`; feriados não contam). A diferença que sobra é erro: falta ou sobra transação.
- **Saldo calculado dos investimentos** (`_investment_day`): a gravação anterior mais o
  efeito das aplicações e resgates desde então (antes da primeira gravação, ela menos os
  movimentos até lá, estimado). No dia com saldo gravado, informado − calculado é o
  rendimento do período; `unexplained` (e o alerta `yield`) quando ele é negativo num CDB
  ou passa de 5% do saldo anterior.
- **Investimento ↔ conta** (`match_investments`): cada aplicação e resgate (as mesmas
  regras de `reports.investment_movements`) procura a transação na conta do mesmo banco,
  nesta ordem: vários movimentos do dia contra uma transação de mesmo valor; uma
  transação de mesmo valor em até 3 dias; duas transações que somam o valor (o resgate e
  o imposto) em até 5 dias; a soma do dia no mesmo sentido; o valor mais próximo (até 3%
  ou R$ 1) de categoria de investimento em até 5 dias, do melhor para o pior par; e,
  por fim, movimentos opostos no mesmo dia que se anulam (reaplicação, sem passar pela
  conta).
- **Alertas**: `balance` (o saldo informado não bate) e `investment_without_account`
  (movimento sem transação) são erros; os demais são para conferir: diferença de valor
  entre movimento e transação (`investment_amount_diff`), transação de investimento sem
  movimento (`account_without_investment`), transferência entre contas suas sem a outra
  ponta (`own_transfer`), pagamento de fatura sem o lado do cartão e o contrário
  (`bill_without_card`, `card_without_account`) e rendimento implícito do investimento
  acima de 5% entre duas gravações ou negativo (`yield`).
- **Para onde o dinheiro foi**: os fluxos do dia entre contas, cartões e investimentos
  (`transfer`, `card`, `investment`, `reinvest`), além das receitas e despesas.

## Frontend

React 19 com Vite, Tailwind CSS v4 e componentes do shadcn/ui (`src/components/ui`,
gerados pela CLI do shadcn; o lint os ignora). Só há o tema claro: as classes `dark:`
dos componentes ficam presas a um atributo `data-theme=dark` que o app nunca aplica.

- **App instalável**: `public/manifest.webmanifest` (`display: standalone`) e as tags
  `apple-mobile-web-app-*` do `index.html` fazem o atalho da tela inicial abrir sem a
  barra do navegador. Ícones em `public/` (`icon.svg` e os PNGs gerados dele; o
  `favicon.svg` é o da aba). A cor da barra de status (`theme-color`) é a do cabeçalho. O nginx serve o manifesto como
  `application/manifest+json`, que o `mime.types` dele não traz.
- **Funções puras** ficam em arquivos `.js` testáveis isoladamente: `format.js`
  (moeda, datas, tradução das categorias), `sort.js` (ordenação por várias colunas),
  `filters.js` (filtros por coluna) e `details.js` (códigos dos detalhes da transação).
- **Troca de mês**: o painel guarda num cache por mês as respostas de
  `/api/dashboard` e `/api/transactions` e pré-carrega o mês anterior e o seguinte.
  O título muda na hora e o conteúdo esmaece até os dados chegarem; a atualização
  roda em `startTransition`. O cache é esvaziado ao atualizar os dados ou trocar uma
  categoria. Respostas de um mês que já não é o escolhido são descartadas.
- **Visão por dia** (`dayView`, só no Mensal; `financas.transactionsView` no navegador):
  as linhas já filtradas e ordenadas são agrupadas por dia, na ordem da data (do mais
  antigo, se a ordem é por outra coluna), com o total do que não está esmaecido; os dias
  abertos ficam num `Set`. Na tabela, a linha do dia ocupa as colunas todas e o cabeçalho
  (ordem e filtros) continua fixo.
- **Lista de transações**: monta só o layout da tela atual (tabela a partir de 768 px,
  lista por dia abaixo disso, ou corrida quando ordenada por outra coluna que não a data), e o menu de categoria de cada linha só é criado ao ser
  aberto. Gráfico, categorias e lista são memorizados (`memo`) e só re-renderizam
  quando os dados mudam.
- **Ordenar sem a página pular** (`sortScroll.js`, na lista de transações e na de
  movimentações dos investimentos): os resultados têm `overflow-anchor: none`, porque, ao
  reordenar, o React move as linhas e o navegador rolava a página atrás da linha que usava
  de âncora. E, ao trocar a ordem, eles mantêm a altura que tinham até a lista mudar (no
  celular, a lista corrida é mais curta que a agrupada por dia e, no fim da página, o
  navegador subiria a tela).
- **Trocar de aba arrastando** (`swipe.js`, no celular): arrastar o conteúdo para a
  esquerda vai para a aba seguinte e para a direita, para a anterior, na ordem do menu, com
  a página voltando ao topo e uma entrada curta deslizando. Conta só um arraste rápido
  (até 800 ms), de pelo menos 70 px e duas vezes mais horizontal que vertical. Não conta
  o que começa num campo, num controle, em algo que rola para o lado, a 24 px da borda
  (o gesto de voltar do sistema) ou com texto selecionado. Os ouvintes ficam no `<main>`
  pelo DOM, então os toques em diálogos e menus (portais) não trocam de aba.
- **Detalhes da transação** (`TransactionDetail.jsx`): clicar numa linha (ou na
  descrição, pelo teclado) abre um modal que busca `GET /api/transactions/<id>`. O
  botão voltar do celular fecha o modal em vez de sair do app (`back.js`): pelo
  `CloseWatcher` onde existe (Chrome no Android), sem navegar no histórico e sem a
  animação de página deslizando; nos outros navegadores, por uma entrada no histórico. A resposta traz os campos da lista, o JSON completo da Pluggy (`raw`), a conexão, a
  regra que deu a categoria (`rule`, de `rules.applied_rule`) e a outra ponta de uma
  transferência ou pagamento de fatura (`pair`). Numa compra parcelada, `installments`
  traz o valor total: a Pluggy não o manda, então é a soma das parcelas da mesma compra
  (mesmo cartão, `purchaseDate` e `totalInstallments`) ou, faltando alguma, parcela ×
  quantidade (`exact: false`). Os códigos da Pluggy (tipo de
  operação, forma de pagamento, banco, MCC) são traduzidos em `details.js`. O horário
  só aparece quando a fonte informa um: meia-noite ou 23:59:59 de Brasília significam
  "sem horário"; no cartão vale `creditCardMetadata.transactionDateTime`.
- **Filtro pelas categorias**: os filtros da lista ficam no painel (`Dashboard.jsx`);
  clicar numa barra de "Despesas por categoria" marca só aquela categoria no filtro
  da coluna Categoria (sem rolar a página). Clicar de novo tira o filtro. Com alguma
  categoria filtrada (pela barra ou pelo filtro da coluna), o gráfico do mês e o do
  Acumulado (`Period.jsx`) mostram só as despesas dela mês a mês: cada mês de
  `monthly_series` traz `categories` (as despesas por categoria original, com as regras
  dos totais), e `frontend/src/categorySeries.js` soma as do mesmo rótulo em português.
- **Seletor de meses**: lista fixa dos últimos 12 meses (sem meses futuros, que só
  têm parcelas), do mais antigo (em cima) ao mais recente (embaixo); as setas vão até o mês mais antigo com dados (`months` do
  `/api/dashboard`).

## Segurança

| Ponto | Como é tratado |
|---|---|
| Dados pessoais no site público | o perfil pessoal não existe lá (o compose público não repassa `PLUGGY_*`) |
| Dados pessoais na nuvem | stack próprio só na rede Tailscale (sem domínio nem porta), regras da tailnet liberando só a porta 443 e login conferido pela api (`ALLOWED_TAILSCALE_USERS`) |
| Perda do banco na nuvem | `python -m financas.backup` diário pelas Scheduled Tasks do Coolify (14 cópias) e cópia fora da VPS |
| Demo alterada por visitantes | as rotas de escrita respondem 403 para a demo |
| Credenciais | só em variáveis de ambiente; o `.env` está no `.gitignore` |
| CSRF | escritas só aceitam `application/json`, que outro site não consegue enviar sem uma autorização CORS que este servidor não dá |
| Dados locais | `data/financas.db` fica fora do git (`.gitignore`) |
