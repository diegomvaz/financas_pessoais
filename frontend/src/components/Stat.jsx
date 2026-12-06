import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { cn } from '@/lib/utils'

// Indicador do topo das páginas: ícone, rótulo, valor e uma nota
export default function Stat({ icon: Icon, iconClass, label, value, valueClass, note }) {
  return (
    <Card className="gap-2 py-4 sm:py-5">
      <CardHeader className="px-4 sm:px-5">
        <CardDescription className="flex items-center gap-1.5">
          <Icon className={cn('size-4', iconClass)} aria-hidden="true" />
          {label}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 sm:px-5">
        <p className={cn('tabular text-lg font-semibold tracking-tight sm:text-2xl', valueClass)}>{value}</p>
        {note && <div className="mt-1 text-xs text-muted-foreground">{note}</div>}
      </CardContent>
    </Card>
  )
}
