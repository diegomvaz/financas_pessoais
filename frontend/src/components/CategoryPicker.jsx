import { useMemo, useState } from 'react'
import { Command } from 'cmdk'
import { Check, Pencil, Plus, RotateCcw } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { api } from '../api'
import { categoryPt } from '../format'

// Opções: as categorias com transação no perfil (GET /api/categories) no mesmo sentido
// da transação (entrada ou saída), uma por rótulo em português (ex.: Automotive e Gas
// stations = Carro). Outra categoria pode ser criada digitando o nome.
const NONE = []
const usedFor = (t, categories) => (t.flow > 0 ? categories?.income : categories?.expense) ?? NONE

function buildOptions(used) {
  const byLabel = new Map()
  for (const value of used) {
    const label = categoryPt(value)
    if (!byLabel.has(label)) byLabel.set(label, value)
  }
  return [...byLabel].map(([label, value]) => ({ label, value }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
}

// Busca por trecho, sem diferenciar maiúsculas e acentos, no rótulo ou no nome em inglês
const fold = (v) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const filter = (value, search, keywords = []) => {
  if (value.startsWith('__')) return 1  // "Criar" e "Voltar à automática" decidem sozinhos se aparecem
  const q = fold(search.trim())
  return [value, ...keywords].some((v) => fold(v).includes(q)) ? 1 : 0
}

const itemClass = 'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[selected=true]:bg-muted'

// Toque (celular): a busca não recebe foco ao abrir, para o teclado só subir se você
// tocar nela. Com mouse, o foco vai direto para a busca.
const isTouch = () => window.matchMedia('(pointer: coarse)').matches

/**
 * Categoria de uma transação, clicável para trocar. `categories`: a resposta de
 * GET /api/categories (as já usadas no perfil, por sentido).
 * `onChanged` recarrega o painel (a categoria pode mudar os totais).
 */
export default function CategoryPicker({ t, categories, onChanged, editable, className, hint }) {
  // Cada linha da lista tem um; o menu (Popover + busca) só é criado ao abrir,
  // para a lista de centenas de transações renderizar rápido ao trocar de mês.
  const [active, setActive] = useState(false)
  const label = categoryPt(t.category)
  if (!editable) return <span className={className} title={hint}>{label}</span>
  const trigger = (
    <TriggerButton t={t} label={label} hint={hint} className={className}
      onClick={active ? undefined : () => setActive(true)} />
  )
  if (!active) return trigger
  return <CategoryMenu t={t} categories={categories} onChanged={onChanged} trigger={trigger} />
}

function TriggerButton({ t, label, hint, className, ...props }) {
  return (
    <button type="button" title={hint ? `${hint} · clique para trocar` : 'Clique para trocar a categoria'}
      className={cn('group/cat -mx-1 inline-flex max-w-full items-center gap-1 rounded px-1 text-left hover:text-foreground',
        'focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none', className)} {...props}>
      <span className="truncate">{label}</span>
      {t.category_source === 'manual' && <span className="size-1.5 shrink-0 rounded-full bg-income" aria-label="(escolhida por você)" />}
      <Pencil className="size-3 shrink-0 opacity-0 group-hover/cat:opacity-60 max-md:hidden" aria-hidden="true" />
    </button>
  )
}

function CategoryMenu({ t, categories, onChanged, trigger }) {
  const [open, setOpen] = useState(true)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const options = useMemo(() => buildOptions(usedFor(t, categories)), [t, categories])

  const save = async (category) => {
    setSaving(true)
    setError('')
    try {
      await api.put(`/api/transactions/${encodeURIComponent(t.id)}/category`, { category })
      setOpen(false)
      setSearch('')
      onChanged?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const typed = search.trim()
  const exists = options.some((o) => o.label.toLowerCase() === typed.toLowerCase())

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setSearch(''); setError('') } }}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0" onOpenAutoFocus={(e) => isTouch() && e.preventDefault()}>
        <Command loop filter={filter} className={cn(saving && 'pointer-events-none opacity-60')}>
          <Command.Input value={search} onValueChange={setSearch} placeholder="Procurar ou criar categoria…"
            className="w-full border-b bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground" />
          <Command.List className="max-h-72 overflow-auto p-1">
            {t.category_source === 'manual' && !typed && (
              <Command.Item value="__auto" onSelect={() => save(null)} className={itemClass}>
                <RotateCcw className="size-3.5 text-muted-foreground" />
                Voltar à automática
              </Command.Item>
            )}
            {options.map((o) => (
              <Command.Item key={o.value} value={o.label} keywords={[o.value]} onSelect={() => save(o.value)} className={itemClass}>
                <Check className={cn('size-3.5', o.value === t.category ? 'opacity-100' : 'opacity-0')} />
                {o.label}
              </Command.Item>
            ))}
            {typed && !exists && (
              <Command.Item value={`__new ${typed}`} onSelect={() => save(typed)} className={itemClass} forceMount>
                <Plus className="size-3.5 text-muted-foreground" />
                Criar “{typed}”
              </Command.Item>
            )}
          </Command.List>
        </Command>
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          {error ? <span className="text-negative">{error}</span>
            : `Vale só para esta transação. Original da Pluggy: ${categoryPt(t.pluggy_category)}.`}
        </p>
      </PopoverContent>
    </Popover>
  )
}
