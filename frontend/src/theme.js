import { useEffect, useState } from 'react'

// Tema claro/escuro. Sem escolha salva, segue o sistema (e acompanha mudanças dele);
// ao clicar no botão, a escolha fica salva neste navegador.
// O script em index.html aplica o tema inicial antes da renderização.
const STORAGE_KEY = 'financas.theme'
// Cor da barra de status no app instalado: o --background de cada tema (index.css)
const THEME_COLORS = { light: '#f8fafc', dark: '#0a0a0a' }
const media = window.matchMedia('(prefers-color-scheme: dark)')

function saved() {
  try {
    const t = localStorage.getItem(STORAGE_KEY)
    return t === 'light' || t === 'dark' ? t : null
  } catch {
    return null
  }
}

const systemTheme = () => (media.matches ? 'dark' : 'light')

export function useTheme() {
  const [theme, setTheme] = useState(() => saved() ?? systemTheme())

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', THEME_COLORS[theme])
  }, [theme])

  useEffect(() => {
    const follow = () => { if (!saved()) setTheme(systemTheme()) }
    media.addEventListener('change', follow)
    return () => media.removeEventListener('change', follow)
  }, [])

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* modo privado: vale só nesta sessão */ }
    setTheme(next)
  }

  return [theme, toggle]
}
