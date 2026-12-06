# Guia do usuário

Este app junta as contas de todos os seus bancos num painel só. Ele não acessa seus
bancos diretamente: quem faz a conexão via Open Finance é a **Pluggy**, e o app lê
os dados da sua conta Pluggy usando as credenciais que você cadastrar.

## Só quero ver como funciona

Na tela de login, clique em **Ver demonstração**. Os dados são fictícios, vindos do
banco de testes da Pluggy, e não é possível alterar nada.

## Usando com os seus bancos

### 1. Crie sua conta no app

Na tela inicial, abra **Criar conta** e informe um email e uma senha de pelo menos
8 caracteres.

### 2. Conecte seus bancos no Meu Pluggy

1. Crie uma conta gratuita no [Meu Pluggy](https://meu.pluggy.ai).
2. Conecte por lá os bancos que quiser acompanhar.

### 3. Copie suas credenciais da Pluggy

No [dashboard da Pluggy](https://dashboard.pluggy.ai), copie o **Client ID** e o
**Client Secret** da sua aplicação.

### 4. Cadastre as credenciais no app

Em **Configurações → Credenciais da Pluggy**, cole os dois valores e clique em
**Salvar**. O app confere na Pluggy se as credenciais funcionam antes de guardá-las,
e elas ficam criptografadas.

### 5. Adicione suas conexões

Em **Configurações → Conexões bancárias**:

- **Pelo Item ID**: cole o ID da conexão (formato `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`)
  e clique em **Adicionar**; ou
- **Pelo widget**: clique em **Conectar um banco pelo widget da Pluggy** e siga os passos.

Ao adicionar, o app já baixa contas e transações. Depois, elas são atualizadas
automaticamente algumas vezes por dia. Para atualizar na hora, use **Sincronizar agora**.

## Entendendo o painel

| Item | O que mostra |
|---|---|
| Saldo em contas | soma do saldo atual das contas bancárias (sem cartão de crédito) |
| Receitas do mês | tudo que entrou no mês escolhido |
| Despesas do mês | tudo que saiu, **sem** o pagamento da fatura do cartão |
| Resultado do mês | receitas menos despesas |
| Receitas e despesas | os últimos 6 meses; clique num mês para abri-lo, ou use "Ver tabela" |
| Despesas por categoria | onde o dinheiro foi gasto no mês, conforme a categoria da Pluggy |

**Por que o pagamento da fatura não conta como despesa?** Cada compra no cartão já
aparece como despesa. Se o pagamento da fatura também contasse, o mesmo gasto
entraria duas vezes. Na lista de transações, esses pagamentos aparecem em cinza.

## Seus dados

- **Remover uma conexão**: em Configurações → Conexões bancárias → **remover**. Isso
  apaga do app as contas e transações dessa conexão, mas nada é apagado na Pluggy.
- **Remover as credenciais**: em Configurações → Credenciais da Pluggy → **Remover**.
- **Excluir sua conta**: em Configurações → **Excluir minha conta**. Apaga sua conta,
  as credenciais e todos os dados sincronizados. Não pode ser desfeito.
