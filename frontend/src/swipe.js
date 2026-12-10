import { useEffect, useRef } from 'react'

// Arraste mínimo e quanto mais horizontal que vertical ele precisa ser (senão é rolagem)
const MIN_DISTANCE = 70
const RATIO = 2
const MAX_TIME = 800   // ms: arraste lento é outra coisa (selecionar, mexer num gráfico)
const EDGE = 24        // px: a borda da tela é do gesto de voltar do sistema

// Onde o arraste não troca de aba: campos, controles e o que tem gesto próprio
const IGNORE = 'input, textarea, select, [contenteditable], [role="slider"], [data-no-swipe]'

function scrollsSideways(el, stop) {
  for (let node = el; node && node !== stop; node = node.parentElement) {
    const { overflowX } = getComputedStyle(node)
    if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth) return true
  }
  return false
}

/**
 * Arrastar para a esquerda ou para a direita no elemento (`ref`) chama `onNext` ou
 * `onPrevious`. Escuta direto no DOM: os toques em diálogos e menus (portais) não contam.
 * `target`: muda quando o elemento é recriado (ex.: a `key` dele), para religar o gesto.
 */
export function useSwipe(ref, { onNext, onPrevious, enabled = true, target }) {
  const handlers = useRef({ onNext, onPrevious })
  useEffect(() => { handlers.current = { onNext, onPrevious } })

  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return undefined
    let start = null
    const onStart = (e) => {
      const t = e.touches[0]
      const skip = e.touches.length > 1 || t.clientX < EDGE || t.clientX > window.innerWidth - EDGE
        || e.target.closest(IGNORE) || scrollsSideways(e.target, el)
      start = skip ? null : { x: t.clientX, y: t.clientY, time: Date.now() }
    }
    const onEnd = (e) => {
      if (!start) return
      const t = e.changedTouches[0]
      const dx = t.clientX - start.x
      const dy = t.clientY - start.y
      const quick = Date.now() - start.time <= MAX_TIME
      start = null
      if (!quick || Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < RATIO * Math.abs(dy)) return
      if (window.getSelection()?.toString()) return
      if (dx < 0) handlers.current.onNext?.()
      else handlers.current.onPrevious?.()
    }
    const onCancel = () => { start = null }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onCancel)
    }
  }, [ref, enabled, target])
}
