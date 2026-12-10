import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'

/** Dni siatki miesiąca `RRRR-MM` od poniedziałku do niedzieli, z dniami sąsiednich miesięcy. */
export function dniSiatkiMiesiaca(miesiac: string): string[] {
  const poczatek = parseISO(`${miesiac}-01`)
  return eachDayOfInterval({ start: startOfWeek(startOfMonth(poczatek), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(poczatek), { weekStartsOn: 1 }) }).map((dzien) => format(dzien, 'yyyy-MM-dd'))
}

export const przesunMiesiac = (miesiac: string, oIle: number) => format(addMonths(parseISO(`${miesiac}-01`), oIle), 'yyyy-MM')
