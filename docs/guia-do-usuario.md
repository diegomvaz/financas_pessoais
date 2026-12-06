# Guia de uso

O app junta as contas de todos os seus bancos num painel só. Ele não acessa seus
bancos diretamente: quem faz a conexão via Open Finance é a **Pluggy**, e o app lê
os dados da sua conta Pluggy.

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
  Para a Pluggy consultar o banco também, use **Atualizar dados** no painel.
- **remover**: apaga do app as contas e transações da conexão; nada é apagado na
  Pluggy. Se o ID estiver em `PLUGGY_ITEM_IDS`, ele volta na próxima sincronização.
  Para tirar de vez, apague-o do `.env` também.

Os IDs adicionados pela tela ficam salvos no banco local. Copie-os para
`PLUGGY_ITEM_IDS` se quiser que eles voltem num banco novo.

## Buscando transações novas

A Pluggy consulta seus bancos sozinha uma vez por dia. Para não esperar, clique em
**Atualizar dados** no topo do painel. O app:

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

## Entendendo o painel

| Item | O que mostra |
|---|---|
| Saldo em contas | soma do saldo atual das contas bancárias (sem cartão de crédito) |
| Receitas do mês | tudo que entrou no mês escolhido |
| Despesas do mês | tudo que saiu, **sem** o pagamento da fatura do cartão |
| Resultado do mês | receitas menos despesas |
| Receitas e despesas | os últimos 6 meses; clique num mês para abri-lo, ou use "Ver tabela" |
| Despesas por categoria | onde o dinheiro foi gasto no mês, conforme a categoria da Pluggy ou a das suas regras (por descrição ou pelo cartão usado) |

**Por que o pagamento da fatura não conta como despesa?** Cada compra no cartão já
aparece como despesa. Se o pagamento da fatura também contasse, o mesmo gasto
entraria duas vezes. Na lista de transações, esses pagamentos aparecem em cinza.

**E investimentos?** Aplicar, resgatar ou comprar cripto não é receita nem despesa:
o dinheiro só muda de lugar. Essas transações ficam fora dos totais, aparecem com o
selo "investimento" e o cartão **Resultado** mostra quanto você investiu (ou resgatou)
no mês. Rendimentos e dividendos contam como receita.

**Trocando a categoria de uma transação.** Na lista de transações, clique na
categoria e escolha outra, ou digite um nome novo e clique em **Criar**. A troca vale
só para aquela transação, vence as regras e a categoria da Pluggy, e é marcada com um
ponto ao lado do nome. Os totais mudam junto: escolher "Investimentos", por exemplo,
tira a transação das despesas. Para desfazer, clique de novo e escolha **Voltar à
automática**. Na demonstração, a categoria não pode ser trocada.

## Demonstração

O perfil **Demonstração** mostra dados fictícios do banco de testes da Pluggy. É o
único perfil disponível no site publicado, e é somente leitura.
