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
export const dateTime = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—')

// Categorias da Pluggy (vêm em inglês). Desconhecidas aparecem como vieram.
const CATEGORY_PT = {
  'Salary': 'Salário',
  'Housing': 'Moradia',
  'Rent': 'Aluguel',
  'Electricity': 'Energia elétrica',
  'Water': 'Água',
  'Telecommunications': 'Telecomunicações',
  'Internet': 'Internet',
  'Mobile': 'Celular',
  'Groceries': 'Supermercado',
  'Eating out': 'Restaurantes',
  'Food delivery': 'Delivery',
  'Transport': 'Transporte',
  'Taxi and ride-hailing': 'Táxi e apps',
  'Gas stations': 'Combustível',
  'Parking': 'Estacionamento',
  'Health': 'Saúde',
  'Pharmacy': 'Farmácia',
  'Gyms and fitness centers': 'Academia',
  'Education': 'Educação',
  'Shopping': 'Compras',
  'Online shopping': 'Compras online',
  'Entertainment': 'Lazer',
  'Video streaming': 'Streaming de vídeo',
  'Music streaming': 'Streaming de música',
  'Travel': 'Viagem',
  'Insurance': 'Seguros',
  'Taxes': 'Impostos',
  'Investments': 'Investimentos',
  'Transfers': 'Transferências',
  'Transfer - PIX': 'Transferência PIX',
  'Transfer - Bank Slip': 'Boleto',
  'Transfer - TED': 'Transferência TED',
  'Credit card payment': 'Pagamento de fatura',
  'Bank fees': 'Tarifas bancárias',
  'Interests charged': 'Juros',
  'Income': 'Receitas',
}
export const categoryPt = (c) => (c ? CATEGORY_PT[c] ?? c : 'Sem categoria')
