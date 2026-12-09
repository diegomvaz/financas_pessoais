import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { cn } from '@/lib/utils'

// Indicador do topo das páginas: faixa e ícone na cor do indicador, rótulo, valor e uma nota.
// accent: cor CSS da faixa e do ícone (padrão: a primária, marinho no claro e volt no escuro)
export default function Stat({ icon: Icon, accent = 'var(--primary)', label, value, valueClass, note }) {
  return (
    <Card className="relative gap-2 border-t-4 py-4 sm:py-5" style={{ borderTopColor: accent }}>
      <CardHeader className="px-4 sm:px-5">
        <CardDescription className="flex items-center justify-between gap-2 text-[0.7rem] font-semibold tracking-wider uppercase">
          {label}
          <span className="grid size-6 shrink-0 -skew-x-12 place-items-center"
            style={{ background: `color-mix(in oklch, ${accent} 18%, transparent)`, color: accent }}>
            <Icon className="size-3.5 skew-x-12" aria-hidden="true" />
          </span>
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 sm:px-5">
        <p className={cn('tabular font-heading text-xl font-semibold sm:text-3xl', valueClass)}>{value}</p>
        {note && <div className="mt-1 text-xs text-muted-foreground">{note}</div>}
      </CardContent>
    </Card>
  )
}
