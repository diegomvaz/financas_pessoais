import { useEffect, useState } from 'react'
import { api } from './api'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import Settings from './pages/Settings'

export default function App() {
  const [config, setConfig] = useState(null)
  const [user, setUser] = useState(undefined) // undefined = carregando, null = deslogado
  const [page, setPage] = useState('dashboard')

  const refreshUser = () => api.get('/api/me').then(setUser).catch(() => setUser(null))

  useEffect(() => {
    api.get('/api/config').then(async (cfg) => {
      setConfig(cfg)
      const current = await api.get('/api/me').catch(() => null)
      // Link direto para a demonstração (https://seu-dominio/#demo), só para quem não está logado
      if (!current && window.location.hash === '#demo' && cfg.demoEnabled) {
        history.replaceState(null, '', window.location.pathname)
        setUser(await api.post('/api/auth/demo').catch(() => null))
        return
      }
      setUser(current)
    }).catch(() => setUser(null))
  }, [])

  async function logout() {
    await api.post('/api/auth/logout').catch(() => {})
    setUser(null)
    setPage('dashboard')
  }

  if (user === undefined || !config) return <p className="muted" style={{ padding: '1.5rem' }}>Carregando…</p>
  if (!user) return <Login config={config} onLogin={(u) => { setUser(u); setPage('dashboard') }} />

  return (
    <>
      <header className="topbar">
        <strong>Finanças pessoais</strong>
        <nav>
          <button className={page === 'dashboard' ? 'active' : ''} onClick={() => setPage('dashboard')}>Painel</button>
          <button className={page === 'settings' ? 'active' : ''} onClick={() => setPage('settings')}>Configurações</button>
        </nav>
        <span className="spacer" />
        <span className="muted small">{user.isDemo ? 'Demonstração' : user.email}</span>
        <button onClick={logout}>{user.isDemo ? 'Sair da demonstração' : 'Sair'}</button>
      </header>
      {user.isDemo && (
        <div className="banner">
          Você está vendo uma <b>demonstração</b> com dados fictícios do ambiente de testes da Pluggy.
          {config.signupEnabled && ' Crie uma conta para conectar seus próprios bancos.'}
        </div>
      )}
      <main>
        {page === 'dashboard'
          ? <Dashboard user={user} goToSettings={() => setPage('settings')} />
          : <Settings user={user} refreshUser={refreshUser} onLogout={() => { setUser(null); setPage('dashboard') }} />}
      </main>
    </>
  )
}
