const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const brlCompact = new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1,
})

export const money = (v) => brl.format(v ?? 0)
const brlInt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
// Ticks de eixo: um formato só por eixo — compacto se o eixo chega a 10 mil, inteiro senão
export const axisMoney = (v, axisMax) => (axisMax >= 10000 ? brlCompact : brlInt).format(v)

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

export const monthShort = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return `${MONTHS[m - 1]}/${String(y).slice(2)}`
}
export const monthLong = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return `${MONTHS_LONG[m - 1]} de ${y}`
}
export const dateShort = (iso) => {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}
// Dia da semana sem "-feira": "segunda", "sábado"
export const weekday = (date, timeZone = 'UTC') =>
  date.toLocaleDateString('pt-BR', { weekday: 'long', timeZone }).replace('-feira', '')
// "segunda, 05/10/2026": o dia da semana da data do ISO (a mesma de `dateShort`)
export const dateWithWeekday = (iso) => `${weekday(new Date(`${iso.slice(0, 10)}T12:00:00Z`))}, ${dateShort(iso)}`
export const dateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—')
// "Abril de 2027"
export const monthTitle = (ym) => {
  const s = monthLong(ym)
  return s[0].toUpperCase() + s.slice(1)
}
// "qua., 23 de abr." — cabeçalho dos grupos de transações no celular
const dayFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayYearFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const dayHeader = (iso, withYear = false) =>
  (withYear ? dayYearFmt : dayFmt).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`))
// "há 5 min", "há 2 h", "há 3 dias"
export const timeAgo = (iso) => {
  if (!iso) return 'nunca'
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `há ${h} h`
  const d = Math.round(h / 24)
  return d === 1 ? 'há 1 dia' : `há ${d} dias`
}

// Categorias da Pluggy (vêm em inglês). Desconhecidas aparecem como vieram.
// Valores com o mesmo rótulo são a mesma categoria na tela (ex.: Houseware, Bicycle e
// Shopping = Compras): o painel soma, os filtros e a escolha de categoria juntam.
const CATEGORY_PT = {
  'Automotive': 'Carro',
  'Bicycle': 'Compras',
  'Bookstore': 'Livraria',
  'Car rental': 'Aluguel de carro',
  'Cashback': 'Cashback',
  'Cinema, theater and concerts': 'Cinema, teatro e shows',
  'Clothing': 'Roupas',
  'Digital services': 'Assinaturas',
  'Donations': 'Doações',
  'Electronics': 'Compras',
  'Healthcare': 'Saúde',
  'Houseware': 'Compras',
  'Kids and toys': 'Crianças e brinquedos',
  'Leisure': 'Lazer',
  'Loans and financing': 'Empréstimos e financiamentos',
  'Office supplies': 'Gastos gerais',
  'Pet supplies and vet': 'Pet e veterinário',
  'Public transportation': 'Transporte público',
  'Same person transfer': 'Transferência entre suas contas',
  'School': 'Escola',
  'Services': 'Gastos gerais',
  'Sports goods': 'Artigos esportivos',
  'Sports practice': 'Prática de esportes',
  'Tax on financial operations': 'Serviços financeiros',
  'Tickets': 'Ingressos',
  'Tolls and in vehicle payment': 'Carro',
  'Transfer - Internal': 'Transferência interna',
  'Transportation': 'Transporte',
  'University': 'Educação',
  'Variable income': 'Renda variável',
  'Vehicle maintenance': 'Carro',
  'Wellness and fitness': 'Bem-estar e academia',
  'Salary': 'Salário',
  'Housing': 'Moradia',
  'Real estate financing': 'Moradia',
  'Rent': 'Aluguel',
  'Electricity': 'Moradia',
  'Water': 'Água',
  'Telecommunications': 'Telecomunicações',
  'Internet': 'Internet',
  'Mobile': 'Celular',
  'Groceries': 'Comida em casa',
  'Eating out': 'Comida fora de casa',
  'Food delivery': 'Comida em casa',
  'Transport': 'Transporte',
  'Taxi and ride-hailing': 'Táxi e apps',
  'Gas stations': 'Carro',
  'Parking': 'Carro',
  'Health': 'Saúde',
  'Pharmacy': 'Farmácia',
  'Gyms and fitness centers': 'Academia',
  'Education': 'Educação',
  'Shopping': 'Compras',
  'Online shopping': 'Compras',
  'Entertainment': 'Lazer',
  'Video streaming': 'Streaming de vídeo',
  'Music streaming': 'Streaming de música',
  'Travel': 'Viagem',
  'Insurance': 'Serviços financeiros',
  'Taxes': 'Impostos',
  'Investments': 'Investimentos',
  'Transfers': 'Transferências',
  'Transfer - PIX': 'Transferências',
  'Transfer - Bank Slip': 'Boleto',
  'Transfer - TED': 'Transferência TED',
  'Credit card payment': 'Pagamento de fatura',
  'Bank fees': 'Serviços financeiros',
  'Interests charged': 'Serviços financeiros',
  'Income': 'Receitas',
  'Fixed income': 'Renda fixa',
  'Income taxes': 'Imposto de renda',
  'Vehicle financing': 'Financiamento de veículo',
  'Automatic investment': 'Aplicação automática',
  'Mutual funds': 'Fundos de investimento',
  'Margin': 'Margem',
  'Pension': 'Previdência',
  'Taxes on investments': 'Impostos sobre investimentos',
  'Proceeds interests and dividends': 'Rendimentos e dividendos',
}
export const categoryPt = (c) => (c ? CATEGORY_PT[c] ?? c : 'Sem categoria')

// Subtipos da Pluggy (investimentos e contas), para as linhas de detalhe
const SUBTYPE = {
  TREASURY: 'Tesouro Direto', CDB: 'CDB', LCI: 'LCI', LCA: 'LCA', LC: 'LC', CRI: 'CRI', CRA: 'CRA',
  DEBENTURE: 'Debênture', REAL_ESTATE_FUND: 'Fundo imobiliário', INFRASTRUCTURE_FUND: 'Fundo de infraestrutura', STOCK: 'Ações', BDR: 'BDR', ETF: 'ETF',
  INVESTMENT_FUND: 'Fundo de investimento', RETIREMENT: 'Previdência', PGBL: 'PGBL', VGBL: 'VGBL',
  CHECKING_ACCOUNT: 'Conta corrente', SAVINGS_ACCOUNT: 'Poupança',
}
export const investmentSubtype = (subtype) => (subtype ? SUBTYPE[subtype] ?? subtype : null)
