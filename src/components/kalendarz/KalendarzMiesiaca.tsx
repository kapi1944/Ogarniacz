import type { ReactNode } from 'react'
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { pl } from 'date-fns/locale'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { dzisiajIso } from '../../domain/fabryki'
import './kalendarzMiesiaca.css'

const DNI_TYGODNIA = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']

/** Dni siatki miesiąca `RRRR-MM` od poniedziałku do niedzieli, z dniami sąsiednich miesięcy. */
export function dniSiatkiMiesiaca(miesiac: string): string[] {
  const poczatek = parseISO(`${miesiac}-01`)
  return eachDayOfInterval({ start: startOfWeek(startOfMonth(poczatek), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(poczatek), { weekStartsOn: 1 }) }).map((dzien) => format(dzien, 'yyyy-MM-dd'))
}

export const przesunMiesiac = (miesiac: string, oIle: number) => format(addMonths(parseISO(`${miesiac}-01`), oIle), 'yyyy-MM')

/**
 * Kompaktowa siatka miesiąca (7 kolumn mieszczących się na telefonie i ekranie RPi).
 * Zawartość dnia i jego klasy dostarcza moduł; szczegóły wybranego dnia moduł pokazuje pod kalendarzem.
 */
export function KalendarzMiesiaca({ miesiac, zmienMiesiac, wybranyDzien, wybierzDzien, trescDnia, klasaDnia, opisDnia, nadSiatka, akcje }: {
  miesiac: string
  zmienMiesiac: (miesiac: string) => void
  wybranyDzien?: string
  wybierzDzien: (data: string) => void
  /** Zawartość pod numerem dnia, np. kropki źródeł albo godziny. */
  trescDnia?: (data: string) => ReactNode
  klasaDnia?: (data: string) => string | undefined
  /** Dopisek do etykiety dostępności dnia, np. „wpisy: 2”. */
  opisDnia?: (data: string) => string
  nadSiatka?: ReactNode
  akcje?: ReactNode
}) {
  const dzisiaj = dzisiajIso()
  const nazwaMiesiaca = format(parseISO(`${miesiac}-01`), 'LLLL yyyy', { locale: pl })
  return <div className="kalendarz-miesiaca">
    <div className="kalendarz-miesiaca__naglowek">
      <button type="button" className="przycisk-ikona" title="Poprzedni miesiąc" aria-label="Poprzedni miesiąc" onClick={() => zmienMiesiac(przesunMiesiac(miesiac, -1))}><ChevronLeft aria-hidden="true" /></button>
      <h2>{nazwaMiesiaca}</h2>
      <button type="button" className="przycisk-ikona" title="Następny miesiąc" aria-label="Następny miesiąc" onClick={() => zmienMiesiac(przesunMiesiac(miesiac, 1))}><ChevronRight aria-hidden="true" /></button>
    </div>
    {(akcje || !dzisiaj.startsWith(miesiac)) && <div className="kalendarz-miesiaca__akcje">
      {!dzisiaj.startsWith(miesiac) && <button type="button" className="przycisk przycisk--drugorzedny przycisk--maly" onClick={() => { zmienMiesiac(dzisiaj.slice(0, 7)); wybierzDzien(dzisiaj) }}>Dzisiaj</button>}
      {akcje}
    </div>}
    {nadSiatka}
    <div className="kalendarz-miesiaca__siatka" role="grid" aria-label={`Kalendarz: ${nazwaMiesiaca}`}>
      {DNI_TYGODNIA.map((dzien) => <span key={dzien} className="kalendarz-miesiaca__dzien-tygodnia" role="columnheader">{dzien}</span>)}
      {dniSiatkiMiesiaca(miesiac).map((data) => {
        const pozaMiesiacem = !data.startsWith(miesiac)
        const opis = opisDnia?.(data)
        return <button key={data} type="button" role="gridcell" disabled={pozaMiesiacem}
          className={['kalendarz-miesiaca__dzien', pozaMiesiacem && 'kalendarz-miesiaca__dzien--poza', data === dzisiaj && 'kalendarz-miesiaca__dzien--dzisiaj', data === wybranyDzien && 'kalendarz-miesiaca__dzien--wybrany', !pozaMiesiacem && klasaDnia?.(data)].filter(Boolean).join(' ')}
          aria-current={data === dzisiaj ? 'date' : undefined} aria-pressed={pozaMiesiacem ? undefined : data === wybranyDzien}
          aria-label={`${format(parseISO(data), 'EEEE, d MMMM', { locale: pl })}${opis ? `, ${opis}` : ''}`}
          onClick={() => wybierzDzien(data)}>
          <span className="kalendarz-miesiaca__numer">{Number(data.slice(8))}</span>
          {!pozaMiesiacem && trescDnia?.(data)}
        </button>
      })}
    </div>
  </div>
}
