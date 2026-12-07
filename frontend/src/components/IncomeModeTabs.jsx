import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

// Alternante das receitas: média de 12 meses ou a do mês (ver incomeMode.js)
export default function IncomeModeTabs({ value, onChange, className }) {
  return (
    <Tabs value={value} onValueChange={onChange} className={cn('col-span-full mt-1', className)}>
      <TabsList aria-label="Como mostrar as receitas">
        <TabsTrigger value="avg" title="Média mensal das receitas em 12 meses: o mês e os 11 anteriores (ou os seguintes, se não houver histórico)">
          Média 12 meses
        </TabsTrigger>
        <TabsTrigger value="month" title="Receitas que entraram em cada mês">Do mês</TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
