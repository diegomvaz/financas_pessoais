import { useEffect, useRef, useState } from 'react'
import { Check, Menu, Wallet } from 'lucide-react'
import { api, setProfile } from './api'
import { useMediaQuery } from './media'
import { useSwipe } from './swipe'
import Dashboard from './pages/Dashboard'
import Period from './pages/Period'
import Settings from './pages/Settings'
import Validation from './pages/Validation'
import Wealth from './pages/Wealth'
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
  { id: 'validation', label: 'Validação' },
  { id: 'settings', label: 'Conexões' },
]

export default function App() {
  const [profiles, setProfiles] = useState(null)
  const [profile, setActive] = useState(null)
  const [page, setPage] = useState('dashboard')
  const [error, setError] = useState('')
  // Celular: arrastar para os lados troca de aba (a seguinte entra pela direita)
  const mobile = useMediaQuery('(max-width: 767px)')
  const mainRef = useRef(null)
  const [direction, setDirection] = useState(null)
  const step = (n) => {
    const i = PAGES.findIndex((p) => p.id === page) + n
    if (i < 0 || i >= PAGES.length) return
    setDirection(n > 0 ? 'next' : 'previous')
    setPage(PAGES[i].id)
    window.scrollTo({ top: 0 })
  }
  useSwipe(mainRef, { onNext: () => step(1), onPrevious: () => step(-1), enabled: mobile && !!profile, target: profile?.id })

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

  return (
    <div className="min-h-svh">
      {/* Cabeçalho escuro, com a cor de destaque */}
      <header className="sticky top-0 z-30 bg-header text-header-foreground">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 -skew-x-12 place-items-center bg-brand text-brand-foreground">
              <Wallet className="size-4 skew-x-12" />
            </span>
            <span className="display -skew-x-6 text-xl tracking-wider uppercase">Finanças</span>
          </div>

          {/* Telas maiores: abas, perfil e tema visíveis */}
          <nav className="hidden h-full items-stretch md:flex">
            {PAGES.map((p) => (
              <button key={p.id} type="button" onClick={() => setPage(p.id)} aria-current={page === p.id ? 'page' : undefined}
                className={cn('relative px-4 font-menu text-base transition-colors',
                  'after:absolute after:inset-x-2 after:bottom-0 after:h-1 after:-skew-x-12 after:bg-brand after:transition-transform',
                  'focus-visible:bg-white/10 focus-visible:outline-none',
                  page === p.id ? 'text-brand after:scale-x-100' : 'text-header-foreground after:scale-x-0 hover:text-brand')}>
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
          </div>

          {/* Celular: tudo num menu */}
          <div className="ml-auto flex items-center gap-2 md:hidden">
            <span className="font-menu text-base text-brand">{PAGES.find((p) => p.id === page).label}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="border border-white/20 text-header-foreground hover:bg-white/10 hover:text-brand dark:hover:bg-white/10" aria-label="Menu"><Menu /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {PAGES.map((p) => (
                  <DropdownMenuItem key={p.id} onSelect={() => { setDirection(null); setPage(p.id) }}>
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
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {profile.readOnly && (
        <div className="border-b bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="mx-auto max-w-6xl px-4 py-2 text-sm sm:px-6">
            Você está vendo uma <b>demonstração</b> com dados fictícios do ambiente de testes da Pluggy.
          </p>
        </div>
      )}

      {/* key: remonta as páginas ao trocar de perfil, recarregando os dados */}
      <main key={profile.id} ref={mainRef} className="mx-auto max-w-6xl overflow-x-clip px-4 py-6 sm:px-6 sm:py-8">
        {/* key: a animação de entrada roda a cada troca de aba */}
        <div key={page} className={cn('space-y-6', direction && 'animate-in fade-in duration-200',
          direction === 'next' && 'slide-in-from-right-8', direction === 'previous' && 'slide-in-from-left-8')}>
        {page === 'dashboard' && <Dashboard profile={profile} goToSettings={() => setPage('settings')} />}
        {page === 'period' && <Period profile={profile} />}
        {page === 'wealth' && <Wealth profile={profile} />}
        {page === 'validation' && <Validation profile={profile} />}
        {page === 'settings' && <Settings profile={profile} />}
        </div>
      </main>
    </div>
  )
}
