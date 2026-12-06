// Funções puras do modal de detalhes da transação: traduzem os códigos que a Pluggy
// manda no JSON bruto (`raw`). Código desconhecido aparece como veio, legível.
import { weekday } from './format'

const humanize = (code) => {
  const s = String(code).replaceAll('_', ' ').toLowerCase()
  return s[0].toUpperCase() + s.slice(1)
}
const lookup = (map) => (code) => (code == null || code === '' ? null : map[code] ?? humanize(code))

// Tipo de operação (Open Finance)
export const operationLabel = lookup({
  PAGAMENTO: 'Pagamento',
  PIX: 'PIX',
  TED: 'TED',
  DOC: 'DOC',
  TEF: 'Transferência no mesmo banco (TEF)',
  BOLETO: 'Boleto',
  CARTAO: 'Cartão',
  DEPOSITO: 'Depósito',
  SAQUE: 'Saque',
  TARIFA: 'Tarifa',
  OUTROS: 'Outros',
  PAGAMENTO_FATURA: 'Pagamento de fatura',
  FOLHA_PAGAMENTO: 'Folha de pagamento',
  CONVENIO_ARRECADACAO: 'Convênio de arrecadação',
  OPERACAO_CREDITO: 'Operação de crédito',
  OPERACOES_CREDITO_CONTRATADAS_CARTAO: 'Crédito contratado no cartão',
  RESGATE_APLIC_FINANCEIRA: 'Resgate de aplicação',
  APLICACAO_FINANCEIRA: 'Aplicação financeira',
  RENDIMENTO_APLIC_FINANCEIRA: 'Rendimento de aplicação',
  ESTORNO: 'Estorno',
  CASHBACK: 'Cashback',
  ENCARGO: 'Encargo',
})

export const paymentMethodLabel = lookup({
  PIX: 'PIX', TED: 'TED', TEF: 'TEF (mesmo banco)', DOC: 'DOC', BOLETO: 'Boleto', DEBIT: 'Débito', OTHER: 'Outro',
})

export const cardPaymentTypeLabel = lookup({ SINGLE: 'À vista', INSTALLMENT: 'Parcelado' })

export const feeLabel = lookup({ IOF_COMPRA_INTERNACIONAL: 'IOF de compra internacional' })

export const statusLabel = lookup({ POSTED: 'Efetivada', PENDING: 'Pendente' })

// Bancos mais comuns pelo código COMPE (o resto aparece como "banco 123")
const BANKS = {
  '001': 'Banco do Brasil', '033': 'Santander', '041': 'Banrisul', '070': 'BRB', '077': 'Inter',
  '102': 'XP', '104': 'Caixa', '197': 'Stone', '208': 'BTG Pactual', '212': 'Banco Original',
  '237': 'Bradesco', '260': 'Nubank', '290': 'PagBank', '323': 'Mercado Pago', '336': 'C6 Bank',
  '341': 'Itaú', '380': 'PicPay', '403': 'Cora', '422': 'Safra', '536': 'Neon', '655': 'Votorantim',
  '748': 'Sicredi', '756': 'Sicoob',
}
export const bankLabel = (code) => {
  if (code == null || code === '') return null
  const c = String(code).padStart(3, '0')
  return BANKS[c] ? `${BANKS[c]} (${c})` : `banco ${c}`
}

// Tipo de estabelecimento no cartão (MCC). Os mais comuns; o resto mostra só o código.
const MCC = {
  742: 'Veterinário', 4111: 'Transporte público', 4121: 'Táxi e apps de transporte', 4131: 'Ônibus',
  4511: 'Companhia aérea', 4722: 'Agência de viagens', 4784: 'Pedágio', 4814: 'Telecomunicações',
  4816: 'Serviços de internet', 4899: 'TV por assinatura e streaming', 4900: 'Luz, água e gás',
  5045: 'Informática', 5047: 'Artigos médicos', 5200: 'Material de construção', 5251: 'Ferragens',
  5300: 'Atacado', 5310: 'Loja de descontos', 5311: 'Loja de departamentos', 5399: 'Mercadorias em geral',
  5411: 'Supermercado', 5441: 'Doceria', 5462: 'Padaria', 5499: 'Mercearia e conveniência',
  5533: 'Autopeças', 5541: 'Posto de combustível', 5542: 'Posto de combustível (autoatendimento)',
  5611: 'Roupas masculinas', 5621: 'Roupas femininas', 5641: 'Roupas infantis', 5651: 'Roupas',
  5661: 'Calçados', 5691: 'Roupas', 5712: 'Móveis', 5722: 'Eletrodomésticos', 5732: 'Eletrônicos',
  5734: 'Software', 5812: 'Restaurante', 5813: 'Bar', 5814: 'Lanchonete e fast food',
  5815: 'Mídia digital (livros, filmes, música)', 5816: 'Jogos digitais', 5817: 'Aplicativos digitais',
  5818: 'Produtos digitais', 5912: 'Farmácia', 5921: 'Bebidas', 5941: 'Artigos esportivos',
  5942: 'Livraria', 5943: 'Papelaria', 5944: 'Joalheria', 5945: 'Brinquedos', 5964: 'Venda por catálogo',
  5968: 'Assinatura', 5969: 'Venda direta', 5977: 'Cosméticos', 5995: 'Pet shop', 5999: 'Varejo diverso',
  6011: 'Saque', 6012: 'Instituição financeira', 6051: 'Câmbio e cripto', 6300: 'Seguros',
  7011: 'Hotel', 7230: 'Salão de beleza', 7299: 'Serviços pessoais', 7372: 'Serviços de informática',
  7399: 'Serviços empresariais', 7512: 'Aluguel de carros', 7523: 'Estacionamento', 7538: 'Oficina mecânica',
  7832: 'Cinema', 7922: 'Teatro e shows', 7941: 'Esportes', 7997: 'Clube e academia', 8011: 'Médico',
  8021: 'Dentista', 8062: 'Hospital', 8099: 'Serviços de saúde', 8220: 'Faculdade', 8299: 'Escola e cursos',
  8398: 'Organização beneficente', 8999: 'Serviços profissionais', 9311: 'Impostos', 9399: 'Serviços do governo',
}
export const mccLabel = (code) => {
  if (code == null || code === '') return null
  const name = MCC[Number(code)]
  const c = String(code).padStart(4, '0')
  return name ? `${name} (MCC ${c})` : `MCC ${c}`
}

// 12345678000190 -> 12.345.678/0001-90 (já formatado ou outro tamanho: como veio)
export const formatCnpj = (v) => {
  const d = String(v ?? '').replace(/\D/g, '')
  if (d.length !== 14) return v || null
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
}

const TZ = 'America/Sao_Paulo'
const dateTimeFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})
const timeFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit' })

/**
 * Horário da transação, se a fonte informar um. Sem horário, os bancos mandam a meia-noite
 * ou o fim do dia de Brasília (03:00:00 ou 02:59:59 em UTC): aí não há horário a mostrar.
 * No cartão, `creditCardMetadata.transactionDateTime` é o momento da compra.
 */
export function transactionMoment(raw, fallbackDate) {
  const iso = raw?.creditCardMetadata?.transactionDateTime || raw?.date || fallbackDate
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const t = timeFmt.format(d)
  if (t === '00:00:00' || t === '23:59:59') return null
  return `${weekday(d, TZ)}, ${dateTimeFmt.format(d).replace(',', ' às')}`
}

const dateFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' })
// Data e hora de Brasília ("segunda, 05/10/2026 às 19:10"); sem horário (meia-noite), só a data
export const dateWithTime = (iso) => {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return transactionMoment({ date: iso }) ?? `${weekday(d, TZ)}, ${dateFmt.format(d)}`
}

// "2027-05" -> "maio de 2027"
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const billMonth = (ym) => {
  const m = /^(\d{4})-(\d{2})/.exec(ym ?? '')
  return m ? `${MONTHS_LONG[Number(m[2]) - 1]} de ${m[1]}` : null
}
