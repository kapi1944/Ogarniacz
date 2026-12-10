import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { pl } from 'date-fns/locale'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Karta, PustyStan } from '../../components/Interfejs'
import { baza } from '../../data/BazaOgarniacza'
import { dzisiajIso } from '../../domain/fabryki'
import { czyDostepFinansowWspolnych } from '../../services/UprawnieniaService'
import { ETYKIETY_ZRODEL_KALENDARZA, grupujWpisyWedlugDnia, zbudujWpisyKalendarza, type WpisKalendarzaFinansow, type ZrodlaKalendarzaFinansow, type ZrodloWpisuKalendarza } from '../../services/KalendarzFinansow'

const ZRODLA: ZrodloWpisuKalendarza[] = ['transakcje', 'zobowiazania', 'pule', 'rozliczenia']
const DNI_TYGODNIA = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']

const formatujKwote = (kwota: number, waluta: string) => kwota.toLocaleString('pl-PL', { style: 'currency', currency: waluta })
const znakKwoty = (wpis: WpisKalendarzaFinansow) => wpis.kierunek === 'przychod' ? '+' : wpis.kierunek === 'wydatek' ? '−' : ''

/** Odczyt Pul i rozliczeń wyłącznie przy dostępie do finansów wspólnych. */
function useDaneWspolne(): ZrodlaKalendarzaFinansow['wspolne'] {
  const dostep = czyDostepFinansowWspolnych('odczyt')
  return useLiveQuery(async () => {
    if (!dostep) return undefined
    const [kasy, operacjeKas, zakupyPul, sprzedazePul, rozliczenia, wydatkiGrupowe, zwrotyRozliczen] = await Promise.all([
      baza.tabela('wspolneKasy').toArray(), baza.tabela('operacjeKas').toArray(), baza.tabela('zakupyPul').toArray(), baza.tabela('sprzedazePul').toArray(),
      baza.tabela('rozliczenia').toArray(), baza.tabela('wydatkiGrupowe').toArray(), baza.tabela('zwrotyRozliczen').toArray(),
    ])
    return { kasy, operacjeKas, zakupyPul, sprzedazePul, rozliczenia, wydatkiGrupowe, zwrotyRozliczen } as NonNullable<ZrodlaKalendarzaFinansow['wspolne']>
  }, [dostep])
}

export function KalendarzFinansow({ miesiac, zmienMiesiac, zrodla }: {
  miesiac: string
  zmienMiesiac: (miesiac: string) => void
  zrodla: Omit<ZrodlaKalendarzaFinansow, 'wspolne'>
}) {
  const wspolne = useDaneWspolne()
  const dzisiaj = dzisiajIso()
  const [widoczneZrodla, ustawWidoczneZrodla] = useState<ZrodloWpisuKalendarza[]>(ZRODLA)
  const [wybranyDzien, ustawWybranyDzien] = useState<string>()
  const wpisy = useMemo(() => zbudujWpisyKalendarza({ ...zrodla, wspolne }, miesiac), [zrodla, wspolne, miesiac])
  const widoczneWpisy = useMemo(() => wpisy.filter((wpis) => widoczneZrodla.includes(wpis.zrodlo)), [wpisy, widoczneZrodla])
  const dni = useMemo(() => grupujWpisyWedlugDnia(widoczneWpisy), [widoczneWpisy])
  const poczatek = parseISO(`${miesiac}-01`)
  const siatka = eachDayOfInterval({ start: startOfWeek(startOfMonth(poczatek), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(poczatek), { weekStartsOn: 1 }) }).map((dzien) => format(dzien, 'yyyy-MM-dd'))
  // Domyślnie dziś (gdy w oglądanym miesiącu) albo pierwszy dzień z wpisami.
  const aktywnyDzien = wybranyDzien?.startsWith(miesiac) ? wybranyDzien : dzisiaj.startsWith(miesiac) ? dzisiaj : [...dni.keys()][0]
  const wpisyDnia = aktywnyDzien ? dni.get(aktywnyDzien) ?? [] : []
  const przesun = (oIle: number) => { ustawWybranyDzien(undefined); zmienMiesiac(format(addMonths(poczatek, oIle), 'yyyy-MM')) }
  const przelaczZrodlo = (zrodlo: ZrodloWpisuKalendarza) => ustawWidoczneZrodla((obecne) => obecne.includes(zrodlo) ? obecne.filter((x) => x !== zrodlo) : [...obecne, zrodlo])
  const dostepneZrodla = ZRODLA.filter((zrodlo) => wspolne || (zrodlo !== 'pule' && zrodlo !== 'rozliczenia'))

  return <div className="kalendarz-finansow">
    <Karta>
      <div className="kalendarz-finansow__naglowek">
        <button type="button" className="przycisk-ikona" title="Poprzedni miesiąc" aria-label="Poprzedni miesiąc" onClick={() => przesun(-1)}><ChevronLeft aria-hidden="true" /></button>
        <h2>{format(poczatek, 'LLLL yyyy', { locale: pl })}</h2>
        <button type="button" className="przycisk-ikona" title="Następny miesiąc" aria-label="Następny miesiąc" onClick={() => przesun(1)}><ChevronRight aria-hidden="true" /></button>
      </div>
      <div className="kalendarz-finansow__legenda" role="group" aria-label="Pokazywane źródła">
        {dostepneZrodla.map((zrodlo) => <button key={zrodlo} type="button" aria-pressed={widoczneZrodla.includes(zrodlo)} className={`kalendarz-finansow__filtr ${widoczneZrodla.includes(zrodlo) ? 'aktywny' : ''}`} onClick={() => przelaczZrodlo(zrodlo)}>
          <span className={`kalendarz-finansow__kropka kalendarz-finansow__kropka--${zrodlo}`} aria-hidden="true" />{ETYKIETY_ZRODEL_KALENDARZA[zrodlo]}
          <small>{wpisy.filter((wpis) => wpis.zrodlo === zrodlo).length}</small>
        </button>)}
      </div>
      <div className="kalendarz-finansow__siatka" role="grid" aria-label={`Kalendarz finansów: ${format(poczatek, 'LLLL yyyy', { locale: pl })}`}>
        {DNI_TYGODNIA.map((dzien) => <span key={dzien} className="kalendarz-finansow__dzien-tygodnia" role="columnheader">{dzien}</span>)}
        {siatka.map((data) => {
          const wpisyWDniu = dni.get(data) ?? []
          const zrodlaDnia = ZRODLA.filter((zrodlo) => wpisyWDniu.some((wpis) => wpis.zrodlo === zrodlo))
          const pozaMiesiacem = !data.startsWith(miesiac)
          return <button key={data} type="button" role="gridcell" disabled={pozaMiesiacem}
            className={['kalendarz-finansow__dzien', pozaMiesiacem && 'kalendarz-finansow__dzien--poza', data === dzisiaj && 'kalendarz-finansow__dzien--dzisiaj', data === aktywnyDzien && 'kalendarz-finansow__dzien--wybrany'].filter(Boolean).join(' ')}
            aria-current={data === dzisiaj ? 'date' : undefined} aria-pressed={pozaMiesiacem ? undefined : data === aktywnyDzien}
            aria-label={`${format(parseISO(data), 'EEEE, d MMMM', { locale: pl })}${wpisyWDniu.length ? `, wpisy: ${wpisyWDniu.length}` : ', brak wpisów'}`}
            onClick={() => ustawWybranyDzien(data)}>
            <span className="kalendarz-finansow__numer">{Number(data.slice(8))}</span>
            {zrodlaDnia.length > 0 && <span className="kalendarz-finansow__kropki" aria-hidden="true">{zrodlaDnia.map((zrodlo) => <span key={zrodlo} className={`kalendarz-finansow__kropka kalendarz-finansow__kropka--${zrodlo}`} />)}</span>}
          </button>
        })}
      </div>
    </Karta>
    <Karta>
      {!aktywnyDzien ? <PustyStan tytul="Brak wpisów w tym miesiącu" opis="Transakcje, płatności, Pule i rozliczenia z tego miesiąca pojawią się w kalendarzu." /> : <>
        <h2 className="kalendarz-finansow__tytul-dnia">{format(parseISO(aktywnyDzien), 'EEEE, d MMMM', { locale: pl })}<small>{wpisyDnia.length ? `${wpisyDnia.length} ${wpisyDnia.length === 1 ? 'wpis' : wpisyDnia.length < 5 ? 'wpisy' : 'wpisów'}` : 'brak wpisów'}</small></h2>
        {wpisyDnia.length === 0 ? <p className="kalendarz-finansow__pusto">Tego dnia nic nie zapisano.</p> : <ul className="kalendarz-finansow__lista">
          {wpisyDnia.map((wpis) => <li key={wpis.id}>
            <Link to={wpis.adres} className="kalendarz-finansow__wpis">
              <span className={`kalendarz-finansow__kropka kalendarz-finansow__kropka--${wpis.zrodlo}`} aria-hidden="true" />
              <span className="kalendarz-finansow__opis"><strong>{wpis.tytul}</strong><small>{wpis.opis}{wpis.planowany ? ' · zaplanowane' : ''}</small></span>
              <span className={`kalendarz-finansow__kwota kalendarz-finansow__kwota--${wpis.kierunek}`}>{znakKwoty(wpis)}{formatujKwote(wpis.kwota, wpis.waluta)}</span>
            </Link>
          </li>)}
        </ul>}
      </>}
    </Karta>
  </div>
}
