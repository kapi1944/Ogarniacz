import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { format, parseISO } from 'date-fns'
import { pl } from 'date-fns/locale'
import { Karta, PustyStan } from '../../components/Interfejs'
import { KalendarzMiesiaca } from '../../components/kalendarz/KalendarzMiesiaca'
import { baza } from '../../data/BazaOgarniacza'
import { dzisiajIso } from '../../domain/fabryki'
import { czyDostepFinansowWspolnych } from '../../services/UprawnieniaService'
import { ETYKIETY_ZRODEL_KALENDARZA, grupujWpisyWedlugDnia, zbudujWpisyKalendarza, type WpisKalendarzaFinansow, type ZrodlaKalendarzaFinansow, type ZrodloWpisuKalendarza } from '../../services/KalendarzFinansow'

const ZRODLA: ZrodloWpisuKalendarza[] = ['transakcje', 'zobowiazania', 'pule', 'rozliczenia', 'dlugi']

const formatujKwote = (kwota: number, waluta: string) => kwota.toLocaleString('pl-PL', { style: 'currency', currency: waluta })
const znakKwoty = (wpis: WpisKalendarzaFinansow) => wpis.kierunek === 'przychod' ? '+' : wpis.kierunek === 'wydatek' ? '−' : ''

/** Odczyt Pul i rozliczeń wyłącznie przy dostępie do finansów wspólnych. */
function useDaneWspolne(): ZrodlaKalendarzaFinansow['wspolne'] {
  const dostep = czyDostepFinansowWspolnych('odczyt')
  return useLiveQuery(async () => {
    if (!dostep) return undefined
    const [kasy, operacjeKas, zakupyPul, sprzedazePul, rozliczenia, wydatkiGrupowe, zwrotyRozliczen, osobyFinansowe, zobowiazaniaFz, operacjeZobowiazan] = await Promise.all([
      baza.tabela('wspolneKasy').toArray(), baza.tabela('operacjeKas').toArray(), baza.tabela('zakupyPul').toArray(), baza.tabela('sprzedazePul').toArray(),
      baza.tabela('rozliczenia').toArray(), baza.tabela('wydatkiGrupowe').toArray(), baza.tabela('zwrotyRozliczen').toArray(),
      baza.tabela('osobyFinansowe').toArray(), baza.tabela('zobowiazania').toArray(), baza.tabela('operacjeZobowiazan').toArray(),
    ])
    return { kasy, operacjeKas, zakupyPul, sprzedazePul, rozliczenia, wydatkiGrupowe, zwrotyRozliczen, osobyFinansowe, zobowiazaniaFz, operacjeZobowiazan } as NonNullable<ZrodlaKalendarzaFinansow['wspolne']>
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
  // Domyślnie dziś (gdy w oglądanym miesiącu) albo pierwszy dzień z wpisami.
  const aktywnyDzien = wybranyDzien?.startsWith(miesiac) ? wybranyDzien : dzisiaj.startsWith(miesiac) ? dzisiaj : [...dni.keys()][0]
  const wpisyDnia = aktywnyDzien ? dni.get(aktywnyDzien) ?? [] : []
  const przelaczZrodlo = (zrodlo: ZrodloWpisuKalendarza) => ustawWidoczneZrodla((obecne) => obecne.includes(zrodlo) ? obecne.filter((x) => x !== zrodlo) : [...obecne, zrodlo])
  const dostepneZrodla = ZRODLA.filter((zrodlo) => wspolne || (zrodlo !== 'pule' && zrodlo !== 'rozliczenia' && zrodlo !== 'dlugi'))

  return <div className="kalendarz-finansow">
    <Karta>
      <KalendarzMiesiaca miesiac={miesiac} zmienMiesiac={(nowy) => { ustawWybranyDzien(undefined); zmienMiesiac(nowy) }} wybranyDzien={aktywnyDzien} wybierzDzien={ustawWybranyDzien}
        opisDnia={(data) => { const liczba = dni.get(data)?.length ?? 0; return liczba ? `wpisy: ${liczba}` : 'brak wpisów' }}
        trescDnia={(data) => { const zrodlaDnia = ZRODLA.filter((zrodlo) => dni.get(data)?.some((wpis) => wpis.zrodlo === zrodlo)); return zrodlaDnia.length > 0 && <span className="kalendarz-finansow__kropki" aria-hidden="true">{zrodlaDnia.map((zrodlo) => <span key={zrodlo} className={`kalendarz-finansow__kropka kalendarz-finansow__kropka--${zrodlo}`} />)}</span> }}
        nadSiatka={<div className="kalendarz-finansow__legenda" role="group" aria-label="Pokazywane źródła">
          {dostepneZrodla.map((zrodlo) => <button key={zrodlo} type="button" aria-pressed={widoczneZrodla.includes(zrodlo)} className={`kalendarz-finansow__filtr ${widoczneZrodla.includes(zrodlo) ? 'aktywny' : ''}`} onClick={() => przelaczZrodlo(zrodlo)}>
            <span className={`kalendarz-finansow__kropka kalendarz-finansow__kropka--${zrodlo}`} aria-hidden="true" />{ETYKIETY_ZRODEL_KALENDARZA[zrodlo]}
            <small>{wpisy.filter((wpis) => wpis.zrodlo === zrodlo).length}</small>
          </button>)}
        </div>} />
    </Karta>
    <Karta>
      {!aktywnyDzien ? <PustyStan tytul="Brak wpisów w tym miesiącu" opis="Transakcje, płatności, Pule, rozliczenia oraz długi z tego miesiąca pojawią się w kalendarzu." /> : <>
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
