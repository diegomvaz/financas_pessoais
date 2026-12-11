# Guia de uso

O app junta as contas de todos os seus bancos num painel só. Ele não acessa seus
bancos diretamente: quem faz a conexão via Open Finance é a **Pluggy**, e o app lê
os dados da sua conta Pluggy.

No celular, as telas ficam no menu do canto; também dá para trocar de tela arrastando
para os lados: para a esquerda vai à seguinte (Mensal → Acumulado → Patrimônio →
Validação → Conexões) e para a direita, à anterior.

## Configurando sua conta (desenvolvimento)

1. Crie uma conta gratuita no [Meu Pluggy](https://meu.pluggy.ai) e conecte seus bancos.
2. No [dashboard da Pluggy](https://dashboard.pluggy.ai), copie o **Client ID** e o
   **Client Secret** da sua aplicação e os IDs das conexões. O
   [guia da API do Meu Pluggy](https://meu.pluggy.ai/api-guide) explica como tornar
   as conexões do Meu Pluggy disponíveis na API.
3. No `.env` da raiz do projeto, preencha:
   ```
   PLUGGY_CLIENT_ID=...
   PLUGGY_CLIENT_SECRET=...
   PLUGGY_ITEM_IDS=id-da-conexao-1,id-da-conexao-2
   ```
4. Reinicie o backend e rode o sync (`.venv\Scripts\python -m financas.sync`).
5. No app, escolha o perfil **Minha conta** no canto superior direito.

## Gerenciando conexões

Na tela **Conexões** (perfil Minha conta):

- **Adicionar pelo Item ID**: cole o ID (formato `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`)
  e clique em **Adicionar**. Contas e transações são baixadas na hora.
- **Pelo widget**: **Conectar um banco pelo widget da Pluggy** cria uma conexão nova
  na sua aplicação Pluggy e a adiciona aqui.
- **Sincronizar agora**: baixa o que a Pluggy já tem, sem esperar o sync automático.
  Para a Pluggy consultar o banco também, use **Atualizar dados** na visão Mensal.
- **remover**: apaga do app as contas e transações da conexão; nada é apagado na
  Pluggy. Se o ID estiver em `PLUGGY_ITEM_IDS`, ele volta na próxima sincronização.
  Para tirar de vez, apague-o do `.env` também.

Os IDs adicionados pela tela ficam salvos no banco local. Copie-os para
`PLUGGY_ITEM_IDS` se quiser que eles voltem num banco novo.

## Buscando transações novas

A Pluggy consulta seus bancos sozinha uma vez por dia. Para não esperar, clique em
**Atualizar dados** no topo da visão Mensal. O app:

1. pede à Pluggy para consultar seus bancos agora;
2. espera a consulta terminar (de alguns segundos a poucos minutos);
3. baixa as transações e avisa quantas são novas.

Abaixo do título, "Dados atualizados em" mostra quando foi a última atualização.

A Pluggy permite **uma consulta manual por banco a cada hora**. Se você clicar antes
disso, o app avisa o horário em que poderá consultar de novo e baixa o que a Pluggy
já tem. Se o banco recusar o acesso ou pedir uma confirmação, reconecte-o em
**Conexões**.

O **Sincronizar agora**, na tela Conexões, só baixa o que a Pluggy já tem, sem
consultar o banco.

## Entendendo a visão Mensal

| Item | O que mostra |
|---|---|
| Receitas | segue o alternador **Média 12 meses / Do mês**, acima dos cards, ao lado de "Incluir extraordinárias": a média mensal de 12 meses (padrão) ou tudo que entrou no mês escolhido |
| Despesas do mês | tudo que saiu, **sem** o pagamento da fatura do cartão |
| Resultado do mês | receitas (a média ou as do mês, conforme a escolha) menos despesas do mês |
| Saldo em contas | soma do saldo das contas bancárias (sem cartão de crédito). No mês atual, o de hoje; num mês passado, o do último dia do mês: o salvo pelo app naquele dia ou, sem ele, estimado (o saldo de hoje menos o que entrou e saiu das contas depois), com "estimado" na nota |
| Despesas / Resultado | os 12 meses até o mês escolhido (6 no celular), em colunas. O alternador do gráfico escolhe o que mostrar: **Despesas** (o padrão) ou **Resultado** (receitas − despesas; verde quando sobrou, vermelho e abaixo do zero quando gastou mais do que entrou). A linha tracejada é a média dos 12 meses (a partir do primeiro mês com dados, mesmo no celular, que mostra só 6). Os valores vêm escritos nas colunas de meses alternados (o mês escolhido sempre tem); passe o mouse para ver o mês, a média e, no resultado, as receitas e despesas. No **Resultado**, as receitas seguem o alternador acima dos cards: **Média 12 meses** (padrão), a média mensal do mês e dos 11 anteriores, que suaviza meses com entradas fora do comum (se o histórico não chega a 12 meses para trás, a média usa os meses seguintes até completar 12, sem passar do mês atual); e **Do mês**, o que entrou naquele mês. A escolha vale para os cards Receitas e Resultado, para o gráfico e para o gráfico do Patrimônio (lá, com a média do período inteiro), e fica salva no navegador |
| Despesas por categoria | onde o dinheiro foi gasto no mês, conforme a categoria da Pluggy ou a das suas regras (por descrição ou pelo cartão usado). Cada categoria é comparada com a média dela em 12 meses: um traço na barra marca a média, e ao lado do nome aparece quanto o mês ficou acima (↑, vermelho) ou abaixo (↓, verde) dela, ou "na média" quando a diferença é de até 5%. Passe o mouse para ver o valor da média. Clique numa categoria para ver só as transações dela na lista e, no gráfico ao lado, a evolução das despesas dela nos meses do gráfico, com a média; clique de novo para tirar o filtro e voltar. O gráfico também segue o filtro da coluna Categoria |

**Por que o pagamento da fatura não conta como despesa?** Cada compra no cartão já
aparece como despesa. Se o pagamento da fatura também contasse, o mesmo gasto
entraria duas vezes. Na lista de transações, esses pagamentos aparecem em cinza.

**E investimentos?** Aplicar, resgatar ou comprar cripto não é receita nem despesa:
o dinheiro só muda de lugar. Essas transações ficam fora dos totais, aparecem com o
selo "investimento" e as aplicações e resgates aparecem em **Patrimônio**. Rendimentos e dividendos contam como receita.

**E valores grandes e pontuais?** Compra de carro ou imóvel, quitação de empréstimo
e outros valores fora do comum distorcem o mês. Abra os detalhes da transação (clique
na linha) e ligue **Extraordinário**: ela sai de receitas, despesas, gráfico e média,
e ganha o selo "extraordinário". A
categoria continua a mesma (pode trocá-la normalmente), e a transação aparece na
página **Patrimônio**, somada na sua categoria. Vale para saídas e para entradas (por
exemplo, o dinheiro de um empréstimo ou a venda de um carro). Para ver o mês com elas,
ligue **Incluir extraordinárias**, abaixo do mês: as entradas extraordinárias contam como
receita e as saídas como despesa (nos cards, no gráfico, na média e nas categorias), e
deixam de ficar esmaecidas na lista. No gráfico de despesas, cada coluna empilha a parte normal
(em coral) e a extraordinária (em petróleo); o rótulo é o total e a dica mostra as duas
partes. O resultado continua numa coluna só. As barras de despesas por categoria também separam as duas partes. Desligado é o padrão, e a escolha não fica salva.

## Acumulado

A página **Acumulado** soma um período inteiro, com as mesmas regras da visão Mensal
(fatura, transferências entre suas contas, investimentos e extraordinários ficam fora).

- **Período**: um ano com dados (o atual é o padrão), **Últimos 12 meses** ou
  **Personalizado**. Trocar o ano escolhe o ano inteiro; para só uma parte dele, use
  **De** e **Até**, que vão de janeiro a dezembro do ano escolhido. No Personalizado,
  De e Até listam todos os meses com dados, do mais antigo ao atual, e o período pode
  atravessar anos. Meses depois do atual ficam desabilitados.
- **Acumulado / Média mensal**: mostra os valores somados no período ou divididos pelo
  número de meses. A média conta os meses do período a partir do primeiro com dados e
  até o mês atual, para meses sem histórico ou ainda por vir não puxarem a média para
  baixo. O número de meses aparece ao passar o mouse em **Média mensal**.
- **Incluir extraordinárias**: desligado (o padrão), as transações marcadas como
  extraordinárias ficam fora, como na visão Mensal. Ligado, as entradas extraordinárias
  contam como receita e as saídas como despesa, cada uma na sua categoria, e deixam de
  ficar esmaecidas na lista. No gráfico de despesas, as colunas empilham a parte
  normal e a extraordinária (em petróleo), como na visão Mensal, e as barras por categoria também.

| Parte | O que mostra |
|---|---|
| Receitas, Despesas, Resultado | somados no período (ou por mês), com o outro valor na nota. |
| Guardado das receitas | o resultado dividido pelas receitas do período, em % |
| Gráfico | o mesmo no Acumulado e na Média mensal. Em colunas, o que o alternador do gráfico escolher: **Despesas** (o padrão) ou **Resultado** de cada mês (verde quando sobrou, vermelho e abaixo do zero quando gastou mais do que entrou). Por cima, uma linha com o resultado acumulado (receitas − despesas desde o início do período) até cada mês, numa escala própria. Os valores vêm escritos em alguns meses; passe o mouse para ver o mês e, no resultado, as receitas e despesas |
| Despesas por categoria | somadas no período (ou por mês). Clique numa categoria para filtrar a lista e passar o gráfico às despesas dela mês a mês, com uma linha tracejada na média mensal do período; clique de novo para voltar |
| Transações | as do período, com a mesma busca, filtros, detalhes e troca de categoria da visão Mensal. Aparecem 200 por vez (um ano tem milhares); **Mostrar mais** e **Mostrar todas** trazem o resto. Busca e filtros procuram no período inteiro |

## Patrimônio

A página **Patrimônio** mostra um ano de outro ângulo: para onde foi o resultado de
cada mês. Abre no ano atual (de janeiro até o mês atual); no seletor **Ano**, à direita
do título, dá para escolher outro ano com dados, de janeiro a dezembro. Trocar o ano
limpa o filtro de data das listas de baixo.

| Item | O que mostra |
|---|---|
| Patrimônio hoje | investimentos + saldo das contas, agora. Só o que está conectado: bens (imóvel, carro), dívidas de empréstimo ou financiamento e as faturas dos cartões (gastos ainda a pagar) não entram |
| Composição do patrimônio | cada aplicação e, numa linha só, as contas correntes, com o saldo, a % do total e, quando o banco informa, o valor aplicado, o rendimento e o vencimento. Aplicações de menos de R$ 1 não aparecem na lista, mas contam no total. Clique numa aplicação para ver as movimentações dela na tabela de baixo; clique de novo para ver todas |
| Economizado | receitas − despesas no período, sem as extraordinárias, sempre com as receitas de cada mês (não muda com o alternante **Média 12 meses / Do mês** do gráfico). É o mesmo resultado do Acumulado no mesmo ano com "Incluir extraordinárias" desligado |
| Extraordinário | saldo das transações marcadas como extraordinárias no período (saídas − entradas) |
| Resultado do ano | economizado + extraordinário (+ entrou, − saiu): quanto o patrimônio mudou no período, sem contar a valorização dos investimentos. É o mesmo resultado do Acumulado no mesmo período com "Incluir extraordinárias" ligado |
| Para onde foi o dinheiro | mês a mês: em barras, o economizado (negativo quando gastou mais do que entrou) e o extraordinário (+ entrou, − saiu); em linha, o patrimônio no fim do mês, numa escala própria, sem os números à mostra, para as barras não ficarem achatadas (ponto cheio = real, ponto vazado = estimado). Os valores maiores e o patrimônio de hoje vêm escritos no gráfico. Passe o mouse para ver também o investido e a sobra em conta (economizado − investido − saídas extraordinárias). O alternante **Média 12 meses / Do mês** muda as receitas e, com elas, o economizado e a sobra; o patrimônio não muda, porque é o dinheiro real. Aqui a média é uma só para os 12 meses: o total das receitas do período dividido pelos meses (a partir do primeiro com dados), e não a média móvel da visão Mensal. Assim, somando os 12 meses, o economizado pela média é o mesmo que pelas receitas do mês e bate com o card |
| Extraordinários por categoria | ao lado da composição: o saldo das extraordinárias de cada categoria no período (+ entrou, − saiu). Clique numa categoria para filtrar a lista abaixo; clique de novo para tirar o filtro |
| Tabela de baixo | duas abas. **Extraordinárias**: a mesma lista de transações da visão Mensal (busca, ordenação, filtros, detalhes e troca de categoria), com as extraordinárias do período e a data com o ano; desligar "Extraordinário" nos detalhes devolve a transação à visão mensal. **Investimentos**: as movimentações das aplicações no período (aplicação, resgate, rendimento, imposto), com a instituição, quantidade × preço da cota e o valor líquido com o sinal da conta (aplicação saiu, −; resgate e rendimento entraram, +). Tem a mesma busca, ordenação e filtros por coluna da lista de transações (veja abaixo); "entradas" no filtro de valor são resgates e rendimentos. Movimentações de menos de R$ 1 ficam de fora |

**Patrimônio de cada mês.** A Pluggy só informa o saldo de agora, então o app guarda
uma foto do patrimônio a cada sincronização. Num mês com foto, o gráfico mostra o
valor real (a última foto do mês, com valorização e perdas). Nos meses anteriores às
fotos, o valor é estimado: o app parte do mês seguinte e desconta o que entrou e saiu
(investir só muda o dinheiro de lugar). A estimativa não vê a valorização ou a perda
dos investimentos nem o que não está conectado (cripto, bens, dívidas), então pode
ficar abaixo do real, até negativa no começo. A sobra também é aproximada: uma compra no cartão conta no mês
da compra, mas a conta só paga a fatura depois.

**Escolhendo o mês.** Clique no nome do mês para ver a lista dos últimos 12 meses
(o atual e os anteriores; a cada mês novo, o mais antigo sai). As setas ‹ › andam
mês a mês e vão além da lista, até o mês mais antigo com dados. Meses já abertos e
os vizinhos do mês atual ficam guardados, então abrem na hora.

### Lista de transações

- **Transações / Por dia** (na visão Mensal): em **Por dia**, cada dia vira uma linha com
  o número de transações e o total do dia (o que conta nos totais do mês: o que fica fora
  deles, esmaecido, não entra). Clique no dia para ver as transações dele, ou em
  **Expandir todos**. Busca, filtros e ordenação continuam valendo: a ordem vale dentro
  de cada dia, e os dias seguem a data. A escolha fica salva no navegador.
- **Buscar**: o campo no topo procura na descrição, na categoria e na conta.
- **Ordenar**: a lista começa por data, da mais antiga para a mais recente. Clique
  no cabeçalho de uma coluna; clique de novo para inverter e uma terceira vez para
  voltar à ordem por data. Com
  **Ctrl** (⌘ no Mac) pressionado, a coluna entra como critério seguinte, para
  ordenar por mais de uma. "Voltar à ordem por data" desfaz. No celular, use o
  botão de ordenar (setas) ao lado de **Filtros**: fora da ordem por data, a lista
  deixa de ser agrupada por dia e mostra a data em cada linha.
- **Filtrar**: o funil de cada coluna filtra por data, trecho da descrição,
  categorias, contas ou valor (entradas, saídas, mínimo e máximo). A data, na visão
  Mensal, vai por dias do mês; nas listas de vários meses (Acumulado e Patrimônio),
  pelos meses marcados e por um intervalo de datas (De, Até). Trocar o período do
  Acumulado limpa o filtro de data. No celular, os
  filtros ficam no botão **Filtros**, e a busca, os filtros e a ordenação ficam fixos no topo
  ao rolar a lista. Os filtros ativos aparecem como etiquetas acima
  da lista.
- **Ocultar transferências entre suas contas, faturas, investimentos e extraordinários**:
  o interruptor tira da lista tudo o que fica fora dos totais do mês. Vem ligado; se
  desligar, a escolha fica salva no navegador.
- **Conta e cartão**: compras no cartão mostram o final do cartão usado (ex.: "•• 1234"),
  o que separa os cartões virtuais.
- **Parcelas**: cada parcela aparece no mês dela. O Itaú informa as parcelas já
  cobradas com a data da compra, e o app as reposiciona (compra + parcela − 1 meses).
  Parcelas antecipadas ficam no mês em que a antecipação foi cobrada.
- **Detalhes**: clique numa transação (fora da categoria) para abrir os detalhes (no
  celular, o botão voltar fecha os detalhes). Aparece
  o que o banco informou: horário, quem pagou e quem recebeu um PIX, TED ou boleto (nome,
  CPF/CNPJ, banco, agência e conta), o estabelecimento (razão social, CNPJ, atividade),
  no cartão a parcela, a fatura e o tipo de estabelecimento (numa compra parcelada, também
  o valor total e a data e hora da compra; o total é estimado quando faltam parcelas antigas), de onde veio a categoria
  (Pluggy, regra sua ou escolhida por você) e, numa transferência entre suas contas,
  a outra ponta. O que o banco não manda não aparece. Em "Dados técnicos" está o JSON
  completo da Pluggy.

**Trocando a categoria de uma transação.** Na lista de transações, clique na
categoria e escolha outra, ou digite um nome novo e clique em **Criar**. A lista mostra
só as categorias que já têm transações no mesmo sentido: entradas para uma entrada,
saídas para uma saída. No celular, o teclado só aparece se você tocar na busca. A troca vale
só para aquela transação, vence as regras e a categoria da Pluggy, e é marcada com um
ponto ao lado do nome. Os totais mudam junto: escolher "Investimentos", por exemplo,
tira a transação das despesas. Para desfazer, clique de novo e escolha **Voltar à
automática**. Na demonstração, a categoria não pode ser trocada.

## Validação (faturas em OFX)

A Pluggy demora a trazer os lançamentos do cartão do Nubank, às vezes só quando a
fatura fecha. Para acompanhar os gastos no dia a dia, importe a fatura em arquivo:

1. No app do Nubank, abra a fatura do cartão (a aberta ou uma fechada) e exporte em
   **OFX**. O nome do arquivo é a data do vencimento (ex.: `Nubank_2027-01-08.ofx`).
2. Na tela **Validação**, clique em **Escolher arquivos OFX** (dá para mandar vários de
   uma vez). O cartão é reconhecido pelo arquivo; se não for, escolha-o na lista ao lado.
3. Enviar de novo a mesma fatura troca a anterior: a fatura aberta pode ser enviada
   todo dia.

O que acontece com cada lançamento do arquivo:

- **Conferida**: a Pluggy já trouxe, com o mesmo valor ou até 2 centavos de diferença
  (o IOF de compra internacional às vezes difere em 1 centavo).
- **Valor diferente**: a Pluggy trouxe com mais de 2 centavos de diferença.
- **Provisória**: a Pluggy ainda não trouxe. Vira uma transação que conta nos totais e
  aparece nas listas com o selo "provisória". Quando a Pluggy traz a de verdade, a
  provisória sai sozinha, e a categoria que você escolheu e a marcação de extraordinário
  passam para a transação da Pluggy.
- **Só no arquivo**: a Pluggy não trouxe, mas já trouxe compras de depois dessa data.
  Fica só como divergência, fora dos totais.
- **Só na Pluggy**: veio pela Pluggy nessa fatura, mas não está no arquivo.

A tabela da conferência tem a busca, a ordenação (Ctrl+clique para várias colunas) e os
filtros por data, descrição e valor das outras listas, além das abas por situação.

Os totais da conferência somam os gastos da fatura menos os estornos e créditos, sem o
pagamento da fatura anterior. Remover uma fatura importada (lixeira) tira também as
provisórias dela. Os arquivos ficam só no banco local; a pasta do projeto ignora `*.ofx`.

## Validação (extrato diário)

Na mesma tela, a aba **Extrato diário** confere se o que a Pluggy trouxe fecha: para
o mês escolhido, mostra dia a dia quanto entrou e saiu de cada conta, qual deveria ser
o saldo no fim do dia e o saldo que a Pluggy informou.

- A Pluggy só informa o saldo de agora. Por isso o app grava o saldo de cada conta e de
  cada investimento a cada sincronização: só dá para conferir a partir da data em que
  começou a gravar. Antes disso, o saldo é reconstruído pelas transações (estimado).
  A primeira gravação é a **referência**: o saldo calculado parte dela, então ela não
  confere nada; o "bate" aparece a partir da segunda.
- **Alertas**: *erro* quando o saldo informado não bate com as transações (falta ou sobra
  alguma) ou quando uma aplicação ou resgate não tem a transação na conta; *conferir*
  para diferenças que podem ter explicação: valor diferente entre o investimento e a
  conta, transferência entre suas contas sem a outra ponta, pagamento de fatura sem o
  lado do cartão, rendimento estranho. Clique num alerta para abrir o dia.
- **Contas no mês** e **Investimentos no mês**: o saldo inicial, as entradas e saídas
  (aplicações e resgates), o saldo calculado pelas movimentações, o último saldo
  informado e a diferença. Nos investimentos, a diferença é o rendimento; fica em
  vermelho quando foge do esperado (pode faltar um movimento).
- **Extrato dia a dia**: os dias com alerta já vêm abertos. Cada dia mostra para onde o
  dinheiro foi (entre contas, fatura, investimento), e, para cada conta e investimento, o
  saldo calculado, o informado e a diferença, com as transações e os movimentos. Quando o saldo informado já inclui lançamentos datados
  para o dia útil seguinte (fim de semana), isso aparece como explicação, não como erro.

## Demonstração

O perfil **Demonstração** mostra dados fictícios do banco de testes da Pluggy. É o
único perfil disponível no site publicado, e é somente leitura.
