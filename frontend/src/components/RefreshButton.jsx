import { useState } from 'react'
import { api } from '../api'

const POLL_MS = 4000
const MAX_WAIT_MS = 4 * 60 * 1000

// Situações em que a Pluggy terminou, mas sem conseguir tudo do banco
const PROBLEM = {
  LOGIN_ERROR: 'o banco recusou o acesso; reconecte em Conexões',
  WAITING_USER_INPUT: 'o banco pediu uma confirmação; reconecte em Conexões',
  OUTDATED: 'o banco não respondeu por completo; tente de novo mais tarde',
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const hhmm = (d) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * Busca transações novas: pede à Pluggy para consultar o banco agora, espera
 * ela terminar e baixa o resultado para o app. Chama onDone() ao final.
 */
export default function RefreshButton({ onDone }) {
  const [phase, setPhase] = useState('')
  const [msg, setMsg] = useState(null)

  async function refresh() {
    setMsg(null)
    const notes = []
    let bad = false // avisos (ex.: consultado há pouco) não deixam a mensagem vermelha
    const problem = (text) => { bad = true; notes.push(text) }
    try {
      setPhase('Pedindo ao banco…')
      const started = await api.post('/api/bank-update')
      for (const r of started.results) {
        if (r.status === 'TOO_SOON') {
          // Limite da Pluggy: uma consulta manual ao banco por hora, por conexão
          const next = new Date(new Date(r.lastUpdatedAt).getTime() + r.minHours * 3600e3)
          notes.push(`${r.connector ?? 'O banco'} foi consultado há pouco; nova consulta liberada às ${hhmm(next)}`)
        } else if (r.error) {
          problem(`não foi possível pedir a atualização (${r.error.slice(0, 80)})`)
        }
      }

      // Espera a Pluggy terminar de consultar o banco
      setPhase('Consultando o banco…')
      const deadline = Date.now() + MAX_WAIT_MS
      let status = started.results
      while (status.some((r) => r.status === 'UPDATING')) {
        if (Date.now() > deadline) {
          problem('o banco ainda está respondendo; o que chegar depois entra na próxima atualização')
          break
        }
        await sleep(POLL_MS)
        status = (await api.get('/api/bank-update')).results
      }
      for (const r of status) {
        if (PROBLEM[r.status]) problem(`${r.connector ?? 'conexão'}: ${PROBLEM[r.status]}`)
      }

      setPhase('Baixando transações…')
      const synced = await api.post('/api/sync')
      const fresh = synced.results.reduce((n, r) => n + (r.new ?? 0), 0)
      for (const r of synced.results) if (r.error) problem(`erro ao baixar: ${r.error.slice(0, 80)}`)

      const head = fresh === 0 ? 'Nenhuma transação nova.' : fresh === 1 ? '1 transação nova.' : `${fresh} transações novas.`
      setMsg({ ok: !bad, text: [head, ...notes].join(' · ') })
      onDone()
    } catch (e) {
      setMsg({ ok: false, text: e.message })
    } finally {
      setPhase('')
    }
  }

  return (
    <div className="refresh">
      <button type="button" className="refresh-button" onClick={refresh} disabled={!!phase}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          aria-hidden="true" className={phase ? 'spin' : ''}>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </svg>
        {phase || 'Atualizar dados'}
      </button>
      {msg && <span role="status" className={`small ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</span>}
    </div>
  )
}
