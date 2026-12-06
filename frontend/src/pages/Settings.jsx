import { PluggyConnect } from 'react-pluggy-connect'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { dateTime } from '../format'

function useAction() {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  async function run(fn, success) {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      if (success) setMsg({ ok: true, text: success })
    } catch (e) {
      setMsg({ ok: false, text: e.message })
    } finally {
      setBusy(false)
    }
  }
  const view = msg && <p className={`small ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</p>
  return { busy, run, view }
}

function Credentials({ user, onChange }) {
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const { busy, run, view } = useAction()

  return (
    <section className="card stack">
      <h2>Credenciais da Pluggy</h2>
      <ol className="steps small muted">
        <li>Crie sua conta gratuita no <a href="https://meu.pluggy.ai" target="_blank" rel="noreferrer">Meu Pluggy</a> e conecte seus bancos por lá.</li>
        <li>No <a href="https://dashboard.pluggy.ai" target="_blank" rel="noreferrer">dashboard da Pluggy</a>, copie o <b>Client ID</b> e o <b>Client Secret</b> da sua aplicação.</li>
        <li>Cole abaixo. Elas são validadas na Pluggy e guardadas criptografadas.</li>
      </ol>
      {user.isDemo ? (
        <p className="muted">Na demonstração são usadas credenciais de teste do servidor.</p>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            run(async () => {
              await api.put('/api/settings/pluggy', { clientId, clientSecret })
              setClientId('')
              setClientSecret('')
              await onChange()
            }, 'Credenciais salvas.')
          }}
        >
          <p className="small">
            Status: {user.hasPluggyCredentials ? <span className="ok">cadastradas ✓</span> : <span className="muted">não cadastradas</span>}
          </p>
          <label>Client ID
            <input required autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </label>
          <label>Client Secret
            <input required type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
          </label>
          {view}
          <div className="row">
            <button className="primary" disabled={busy}>{user.hasPluggyCredentials ? 'Substituir' : 'Salvar'}</button>
            {user.hasPluggyCredentials && (
              <button type="button" className="danger" disabled={busy}
                onClick={() => run(async () => { await api.del('/api/settings/pluggy'); await onChange() }, 'Credenciais removidas.')}>
                Remover
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

function Items({ user }) {
  const [items, setItems] = useState([])
  const [itemId, setItemId] = useState('')
  const [connectToken, setConnectToken] = useState('')
  const { busy, run, view } = useAction()
  const canEdit = !user.isDemo && user.hasPluggyCredentials

  const load = () => api.get('/api/items').then((d) => setItems(d.items))
  useEffect(() => { load() }, [])

  const addItem = (id) => run(async () => {
    const r = await api.post('/api/items', { itemId: id })
    setItemId('')
    await load()
    return r
  }, 'Conexão adicionada e sincronizada.')

  return (
    <section className="card stack">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <h2>Conexões bancárias</h2>
        {canEdit && items.length > 0 && (
          <button disabled={busy} onClick={() => run(async () => { await api.post('/api/sync'); await load() }, 'Sincronizado.')}>
            Sincronizar agora
          </button>
        )}
      </div>

      {items.length ? (
        <table>
          <thead><tr><th>Banco</th><th>Status</th><th>Contas</th><th>Último sync</th><th /></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td>{i.connector_name ?? '—'}<br /><code className="muted">{i.id}</code></td>
                <td>{i.status ?? '—'}{i.sync_error && <div className="error small">{i.sync_error}</div>}</td>
                <td>{i.accounts}</td>
                <td className="small">{dateTime(i.synced_at)}</td>
                <td>
                  {canEdit && (
                    <button className="link danger small" disabled={busy}
                      onClick={() => confirm('Remover esta conexão e seus dados deste app? (Nada é apagado na Pluggy.)') &&
                        run(async () => { await api.del(`/api/items/${i.id}`); await load() }, 'Conexão removida.')}>
                      remover
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">Nenhuma conexão ainda.</p>
      )}

      {canEdit && (
        <>
          <form className="row" onSubmit={(e) => { e.preventDefault(); addItem(itemId.trim()) }}>
            <label style={{ flex: 1, minWidth: 260 }}>Adicionar pelo Item ID (do Meu Pluggy)
              <input required placeholder="00000000-0000-0000-0000-000000000000" value={itemId} onChange={(e) => setItemId(e.target.value)} />
            </label>
            <button className="primary" disabled={busy} style={{ alignSelf: 'end' }}>Adicionar</button>
          </form>
          <div className="row">
            <span className="muted small">ou</span>
            <button disabled={busy} onClick={() => run(async () => setConnectToken((await api.post('/api/connect-token')).accessToken))}>
              Conectar um banco pelo widget da Pluggy
            </button>
          </div>
        </>
      )}
      {!user.isDemo && !user.hasPluggyCredentials && <p className="muted small">Cadastre suas credenciais acima para adicionar conexões.</p>}
      {view}

      {connectToken && (
        <PluggyConnect
          connectToken={connectToken}
          includeSandbox={true}
          onSuccess={({ item }) => { setConnectToken(''); addItem(item.id) }}
          onError={(err) => console.error('Falha na conexão', err)}
          onClose={() => setConnectToken('')}
        />
      )}
    </section>
  )
}

function DangerZone({ onDeleted }) {
  const [password, setPassword] = useState('')
  const { busy, run, view } = useAction()
  return (
    <section className="card stack">
      <h2>Excluir minha conta</h2>
      <p className="muted small">Apaga sua conta, suas credenciais e todos os dados sincronizados deste app. Não pode ser desfeito. Nada é apagado na Pluggy.</p>
      <form className="row" onSubmit={(e) => {
        e.preventDefault()
        if (!confirm('Excluir sua conta e todos os dados?')) return
        run(async () => { await api.del('/api/me', { password }); onDeleted() })
      }}>
        <label style={{ flex: 1, minWidth: 220 }}>Confirme sua senha
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="danger" disabled={busy} style={{ alignSelf: 'end' }}>Excluir conta</button>
      </form>
      {view}
    </section>
  )
}

export default function Settings({ user, refreshUser, onLogout }) {
  return (
    <>
      <h1>Configurações</h1>
      <Credentials user={user} onChange={refreshUser} />
      <Items user={user} />
      {!user.isDemo && <DangerZone onDeleted={onLogout} />}
    </>
  )
}
