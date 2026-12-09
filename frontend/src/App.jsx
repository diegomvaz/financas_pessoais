import { useEffect, useState } from 'react'
import { Check, Menu, Moon, Sun, Wallet } from 'lucide-react'
import { api, setProfile } from './api'
import Dashboard from './pages/Dashboard'
import Period from './pages/Period'
import Settings from './pages/Settings'
import Wealth from './pages/Wealth'
import { useTheme } from './theme'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

const STORAGE_KEY = 'financas.profile'
const PAGES = [
  { id: 'dashboard', label: 'Mensal' },
  { id: 'period', label: 'Acumulado' },
  { id: 'wealth', label: 'Patrimônio' },
  { id: 'settings', label: 'Conexões' },
]

export default function App() {
  const [profiles, setProfiles] = useState(null)
  const [profile, setActive] = useState(null)
  const [page, setPage] = useState('dashboard')
  const [error, setError] = useState('')
  const [theme, toggleTheme] = useTheme()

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

  if (error) return <p className="p-6 text-negative">{error}</p>
  if (!profiles) return <p className="p-6 text-muted-foreground">Carregando…</p>
  if (!profile) {
    return (
      <main className="mx-auto max-w-xl p-6">
        <h1 className="text-xl font-semibold">Nenhum perfil configurado</h1>
        <p className="mt-2 text-muted-foreground">
          Defina as variáveis <code>PLUGGY_*</code> (sua conta) e/ou <code>DEMO_*</code> (demonstração).
          Veja docs/configuracao.md.
        </p>
      </main>
    )
  }

  const ThemeIcon = theme === 'dark' ? Sun : Moon
  const themeLabel = theme === 'dark' ? 'Modo claro' : 'Modo escuro'

  return (
    <div className="min-h-svh">
      {/* Cabeçalho escuro nos dois temas, com o volt de destaque e uma faixa colorida embaixo */}
      <header className="sticky top-0 z-30 bg-header text-header-foreground">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 -skew-x-12 place-items-center bg-brand text-brand-foreground">
              <Wallet className="size-4 skew-x-12" />
            </span>
            <span className="display -skew-x-6 text-xl tracking-wider">Finanças</span>
          </div>

          {/* Telas maiores: abas, perfil e tema visíveis */}
          <nav className="hidden h-full items-stretch md:flex">
            {PAGES.map((p) => (
              <button key={p.id} type="button" onClick={() => setPage(p.id)} aria-current={page === p.id ? 'page' : undefined}
                className={cn('display relative px-4 text-sm tracking-wider transition-colors',
                  'after:absolute after:inset-x-2 after:bottom-0 after:h-1 after:-skew-x-12 after:bg-brand after:transition-transform',
                  'focus-visible:bg-white/10 focus-visible:outline-none',
                  page === p.id ? 'text-brand after:scale-x-100' : 'text-header-foreground/70 after:scale-x-0 hover:text-header-foreground')}>
                {p.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto hidden items-center gap-2 md:flex">
            {profiles.length > 1 && (
              <Select value={profile.id} onValueChange={(id) => choose(profiles.find((p) => p.id === id))}>
                <SelectTrigger size="sm" className="w-40 border-white/20 bg-white/5 text-header-foreground hover:bg-white/10 dark:bg-white/5 dark:hover:bg-white/10" aria-label="Perfil"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {profiles.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Button variant="ghost" size="icon-sm" className="text-header-foreground hover:bg-white/10 hover:text-brand dark:hover:bg-white/10" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
              <ThemeIcon />
            </Button>
          </div>

          {/* Celular: tudo num menu */}
          <div className="ml-auto flex items-center gap-2 md:hidden">
            <span className="display text-sm tracking-wider text-brand">{PAGES.find((p) => p.id === page).label}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="border border-white/20 text-header-foreground hover:bg-white/10 hover:text-brand dark:hover:bg-white/10" aria-label="Menu"><Menu /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {PAGES.map((p) => (
                  <DropdownMenuItem key={p.id} onSelect={() => setPage(p.id)}>
                    {p.label}
                    {page === p.id && <Check className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
                {profiles.length > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Perfil</DropdownMenuLabel>
                    {profiles.map((p) => (
                      <DropdownMenuItem key={p.id} onSelect={() => choose(p)}>
                        {p.name}
                        {profile.id === p.id && <Check className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={toggleTheme}>
                  <ThemeIcon /> {themeLabel}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-linear-to-r from-brand via-income to-expense" aria-hidden="true" />
      </header>

      {profile.readOnly && (
        <div className="border-b bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="mx-auto max-w-6xl px-4 py-2 text-sm sm:px-6">
            Você está vendo uma <b>demonstração</b> com dados fictícios do ambiente de testes da Pluggy.
          </p>
        </div>
      )}

      {/* key: remonta as páginas ao trocar de perfil, recarregando os dados */}
      <main key={profile.id} className={cn('mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8')}>
        {page === 'dashboard' && <Dashboard profile={profile} goToSettings={() => setPage('settings')} />}
        {page === 'period' && <Period profile={profile} />}
        {page === 'wealth' && <Wealth profile={profile} />}
        {page === 'settings' && <Settings profile={profile} />}
      </main>
    </div>
  )
}
