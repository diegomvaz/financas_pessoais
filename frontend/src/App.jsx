import { useEffect, useState } from 'react'
import { api, setProfile } from './api'
import Dashboard from './pages/Dashboard'
import Settings from './pages/Settings'
import ThemeToggle from './components/ThemeToggle'

const STORAGE_KEY = 'financas.profile'

export default function App() {
  const [profiles, setProfiles] = useState(null)
  const [profile, setActive] = useState(null)
  const [page, setPage] = useState('dashboard')
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/api/config')
      .then(({ profiles }) => {
        setProfiles(profiles)
        const saved = profiles.find((p) => p.id === localStorage.getItem(STORAGE_KEY))
        choose(saved ?? profiles[0] ?? null)
      })
      .catch((e) => setError(e.message))
  }, [])

  function choose(p) {
    setProfile(p?.id ?? null)
    setActive(p)
    if (p) localStorage.setItem(STORAGE_KEY, p.id)
  }

  if (error) return <p className="error" style={{ padding: '1.5rem' }}>{error}</p>
  if (!profiles) return <p className="muted" style={{ padding: '1.5rem' }}>Carregando…</p>
  if (!profile) {
    return (
      <main>
        <div className="card stack">
          <h1>Nenhum perfil configurado</h1>
          <p className="muted">Defina as variáveis <code>PLUGGY_*</code> (sua conta) e/ou <code>DEMO_*</code> (demonstração). Veja docs/configuracao.md.</p>
        </div>
      </main>
    )
  }

  return (
    <>
      <header className="topbar">
        <strong>Finanças pessoais</strong>
        <nav>
          <button className={page === 'dashboard' ? 'active' : ''} onClick={() => setPage('dashboard')}>Painel</button>
          <button className={page === 'settings' ? 'active' : ''} onClick={() => setPage('settings')}>Conexões</button>
        </nav>
        <span className="spacer" />
        {profiles.length > 1 && (
          <label className="row small" style={{ display: 'flex', width: 'auto' }}>
            Perfil
            <select value={profile.id} onChange={(e) => choose(profiles.find((p) => p.id === e.target.value))} style={{ width: 'auto' }}>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <ThemeToggle />
      </header>
      {profile.readOnly && (
        <div className="banner">
          Você está vendo uma <b>demonstração</b> com dados fictícios do ambiente de testes da Pluggy.
        </div>
      )}
      {/* key: remonta as páginas ao trocar de perfil, recarregando os dados */}
      <main key={profile.id}>
        {page === 'dashboard'
          ? <Dashboard profile={profile} goToSettings={() => setPage('settings')} />
          : <Settings profile={profile} />}
      </main>
    </>
  )
}
