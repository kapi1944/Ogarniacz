import { KONFLIKT_UMORZENIA } from '../../services/SynchronizacjaFz'
import { baza } from '../../data/BazaOgarniacza'
import { useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAplikacja } from '../../app/KontekstAplikacji'
import { Karta, Komunikat, ModalPotwierdzenia, NaglowekWidoku, PustyStan, Znacznik } from '../../components/Interfejs'
import { MenuAkcji, type PozycjaMenuAkcji } from '../../components/MenuAkcji'
import { PanelZakladki, Zakladki } from '../../components/Zakladki'
import { useZakladkaZAdresu } from '../../hooks/useZakladkaZAdresu'
import type { OperacjaZobowiazania, OsobaFinansowa, Zobowiazanie } from '../../../server/wspolne/modelePulZobowiazan.ts'
import { czyDostepFinansowWspolnych } from '../../services/UprawnieniaService'
import { ETYKIETY_STATUSU, OPISY_STATUSU, pobierzDlugi, RODZAJE_OPERACJI, stornujOperacjeZobowiazania, zmienZobowiazanie, type DaneOperacjiDlugu, type StatusDlugu, type SumaWaluty, type WidokDlugu } from '../../services/ZobowiazaniaService'
import type { PolecenieZapisuFinansowego } from '../../services/ZapisFinansowWspolnych'
import { useObslugaWstecz } from '../../platform/obslugaWstecz'
import { FormularzDlugu, FormularzEdycjiDlugu, FormularzOperacjiDlugu, FormularzOsoby } from './FormularzeDlugow'
import { etykietaOsoby } from './pomocDlugow'
import { dataDoWyswietlenia, kwotaDoWyswietlenia, useZapisRozliczenia } from './pomocRozliczen'
import './pule.css'
import './dlugi.css'

type DaneDlugow = Awaited<ReturnType<typeof pobierzDlugi>>
type Zakladka = 'naleznosci' | 'moje' | 'osoby'
const ZAKLADKI = [{ id: 'naleznosci', etykieta: 'Należności' }, { id: 'moje', etykieta: 'Moje długi' }, { id: 'osoby', etykieta: 'Osoby' }] as const satisfies readonly { id: Zakladka; etykieta: string }[]
const WARIANT_STATUSU: Record<StatusDlugu, 'neutralny' | 'sukces' | 'ostrzezenie' | 'informacja'> = { otwarte: 'informacja', czesciowo_splacone: 'informacja', splacone: 'sukces', zamkniete_z_umorzeniem: 'neutralny', nadplata: 'ostrzezenie' }

export default function WidokDlugow() {
  const { gotowyDostep } = useAplikacja()
  const { dlugId } = useParams()
  if (!gotowyDostep) return <p role="status">Ładowanie dostępu…</p>
  if (!czyDostepFinansowWspolnych('odczyt')) return <Komunikat typ="blad">Brak dostępu. Długi i należności są dostępne wyłącznie dla właściciela aktywnego profilu lub w trybie lokalnym bez konta.</Komunikat>
  return dlugId ? <SzczegolyDlugu key={dlugId} id={dlugId} /> : <ListaDlugow />
}

function useDaneDlugow(proba: number) {
  return useLiveQuery(async () => {
    try { return { dane: await pobierzDlugi(), blad: '' } } catch (blad) { return { dane: undefined as DaneDlugow | undefined, blad: (blad as Error).message } }
  }, [proba])
}

function InformacjaLokalna() {
  const stan = useLiveQuery(() => baza.tabela('stanSynchronizacji').get('glowny'), [])
  return <p className="dlugi-podpowiedz">{stan?.ograniczenieFz || 'Długi są zapisywane lokalnie na tym urządzeniu. Po włączeniu synchronizacji wpisy czekają na potwierdzenie serwera.'} Rób <Link to="/ustawienia">backup w Ustawieniach</Link>.</p>
}

function Sumy({ sumy }: { sumy: SumaWaluty[] }) {
  if (!sumy.length) return null
  return <section className="dlugi-sumy" aria-label="Podsumowanie długów">
    <div className="podsumowanie-finansowe">{sumy.flatMap((suma) => [
      <Karta key={`${suma.waluta}-plus`}><small>Do otrzymania{sumy.length > 1 ? ` · ${suma.waluta}` : ''}</small><strong className="dlugi-kwota--plus">{kwotaDoWyswietlenia(suma.doOtrzymaniaGrosze, suma.waluta)}</strong></Karta>,
      <Karta key={`${suma.waluta}-minus`}><small>Do oddania{sumy.length > 1 ? ` · ${suma.waluta}` : ''}</small><strong className="dlugi-kwota--minus">{kwotaDoWyswietlenia(suma.doOddaniaGrosze, suma.waluta)}</strong></Karta>,
    ])}</div>
    {sumy.length > 1 && <p className="dlugi-podpowiedz">Każda waluta osobno, bez przeliczania kursów.</p>}
  </section>
}

function KartaDlugu({ widok }: { widok: WidokDlugu }) {
  const { dlug, wynik, osoba } = widok
  const zaplacono = wynik ? Math.min(100, Math.max(0, Math.round((wynik.zaplaconoGrosze + wynik.umorzonoGrosze) / Math.max(1, dlug.kwotaPoczatkowaGrosze) * 100))) : 0
  return <article className={`dlugi-karta${dlug.zarchiwizowanoAt ? ' dlugi-karta--archiwum' : ''}`}>
    <div className="dlugi-karta__glowa">
      <h3><Link to={`/finanse/dlugi/${dlug.id}`}>{dlug.nazwa}</Link></h3>
      <div className="dlugi-znaczniki">
        {wynik && <Znacznik wariant={WARIANT_STATUSU[wynik.status]} opis={OPISY_STATUSU[wynik.status]}>{ETYKIETY_STATUSU[wynik.status]}</Znacznik>}
        {widok.przeterminowane && <Znacznik wariant="blad">Po terminie</Znacznik>}
        {dlug.zarchiwizowanoAt && <Znacznik>Archiwum</Znacznik>}
      </div>
    </div>
    <p className="dlugi-karta__osoba">{osoba ? etykietaOsoby(osoba) : 'Nieznana osoba'}{widok.pula && <> · ze sprzedaży w Puli „{widok.pula.nazwa}”</>}</p>
    {widok.blad ? <Komunikat typ="blad">{widok.blad}</Komunikat> : wynik ? <>
      <p className="dlugi-karta__kwota"><strong className={wynik.pozostaloGrosze < 0 ? 'dlugi-kwota--minus' : ''}>{kwotaDoWyswietlenia(Math.abs(wynik.pozostaloGrosze), dlug.waluta)}</strong> <span>{wynik.pozostaloGrosze < 0 ? 'nadpłaty do oddania' : wynik.pozostaloGrosze ? `pozostało z ${kwotaDoWyswietlenia(dlug.kwotaPoczatkowaGrosze, dlug.waluta)}` : 'rozliczone'}</span></p>
      <progress className="dlugi-karta__postep" max={100} value={zaplacono} aria-label={`Rozliczono ${zaplacono}%`} />
    </> : <p className="dlugi-podpowiedz">Kwota niedostępna przy niekompletnych danych.</p>}
    <p className="dlugi-karta__termin">{dlug.termin ? `Termin: ${dataDoWyswietlenia(dlug.termin)}` : 'Bez terminu'}</p>
  </article>
}

function ListaDlugow() {
  const nawiguj = useNavigate()
  useObslugaWstecz(true, () => nawiguj('/finanse'), 20)
  const [zakladka, wybierzZakladke] = useZakladkaZAdresu<Zakladka>(ZAKLADKI, 'naleznosci')
  const [proba, ustawProbe] = useState(0)
  const [szukaj, ustawSzukaj] = useState(''), [status, ustawStatus] = useState('otwarte'), [osobaId, ustawOsobaId] = useState('')
  const [formularz, ustawFormularz] = useState<{ rodzaj: 'dlug'; kierunek: Zobowiazanie['kierunek']; osobaId?: string } | { rodzaj: 'osoba'; osoba?: OsobaFinansowa }>()
  const [komunikat, ustawKomunikat] = useState('')
  const wynik = useDaneDlugow(proba)
  const edycja = czyDostepFinansowWspolnych('edycja') && !wynik?.dane?.ograniczenie
  const kierunek: Zobowiazanie['kierunek'] = zakladka === 'moje' ? 'ode_mnie' : 'do_mnie'
  const fraza = szukaj.trim().toLocaleLowerCase('pl')
  const widoczne = wynik?.dane?.dlugi.filter(({ dlug, osoba, wynik: stan }) => dlug.kierunek === kierunek && (!osobaId || dlug.osobaId === osobaId)
    && (!fraza || dlug.nazwa.toLocaleLowerCase('pl').includes(fraza) || (osoba && etykietaOsoby(osoba).toLocaleLowerCase('pl').includes(fraza)))
    && (status === 'wszystkie' || (status === 'archiwum' ? !!dlug.zarchiwizowanoAt : !dlug.zarchiwizowanoAt && (status === 'otwarte' ? !stan || stan.pozostaloGrosze !== 0 : !!stan && stan.pozostaloGrosze === 0))))
  const akcja = zakladka === 'osoby'
    ? <button className="przycisk przycisk--glowny" disabled={!edycja} onClick={() => ustawFormularz({ rodzaj: 'osoba' })}>Dodaj osobę</button>
    : <button className="przycisk przycisk--glowny" disabled={!edycja} onClick={() => ustawFormularz({ rodzaj: 'dlug', kierunek, osobaId })}>{zakladka === 'moje' ? 'Nowy mój dług' : 'Nowa należność'}</button>
  return <div className="widok pule dlugi">
    <Link to="/finanse">← Finanse</Link>
    <NaglowekWidoku tytul="Długi i należności" opis="Kto jest Ci winien i komu Ty jesteś winien — każdy dług osobno, ze spłatami i terminem." akcje={akcja} />
    {komunikat && <Komunikat typ="sukces">{komunikat}</Komunikat>}
    {!wynik ? <p role="status">Ładowanie długów…</p> : !wynik.dane ? <><Komunikat typ="blad">Błąd odczytu: {wynik.blad}</Komunikat><button className="przycisk" onClick={() => ustawProbe(proba + 1)}>Ponów odczyt</button></> : <>
      {wynik.dane.ograniczenie && <Komunikat typ="blad">Niekompletne dane — kwoty i sumy są niedostępne: {wynik.dane.ograniczenie}</Komunikat>}
      <Sumy sumy={wynik.dane.sumy} />
      <Zakladki zakladki={ZAKLADKI} aktywna={zakladka} wybierz={wybierzZakladke} etykieta="Sekcje długów" idPanelu="dlugi-panel" />
      <PanelZakladki idPanelu="dlugi-panel" aktywna={zakladka}>
        {zakladka === 'osoby' ? <ListaOsob dane={wynik.dane} edycja={edycja} edytuj={(osoba) => ustawFormularz({ rodzaj: 'osoba', osoba })} pokaz={(id) => { ustawOsobaId(id); ustawStatus('wszystkie'); wybierzZakladke('naleznosci') }} /> : <>
          <div className="pule-filtry">
            <label className="pole"><span>Szukaj po nazwie lub osobie</span><input type="search" value={szukaj} onChange={(zdarzenie) => ustawSzukaj(zdarzenie.target.value)} /></label>
            <label className="pole"><span>Osoba</span><select value={osobaId} onChange={(zdarzenie) => ustawOsobaId(zdarzenie.target.value)}><option value="">Wszystkie osoby</option>{wynik.dane.osoby.map((osoba) => <option key={osoba.id} value={osoba.id}>{etykietaOsoby(osoba)}</option>)}</select></label>
            <label className="pole"><span>Pokaż</span><select value={status} onChange={(zdarzenie) => ustawStatus(zdarzenie.target.value)}><option value="otwarte">Do rozliczenia</option><option value="zamkniete">Rozliczone</option><option value="archiwum">Archiwum</option><option value="wszystkie">Wszystkie</option></select></label>
          </div>
          {!widoczne?.length ? (wynik.dane.dlugi.some((pozycja) => pozycja.dlug.kierunek === kierunek)
            ? <PustyStan tytul="Brak pasujących pozycji" opis="Zmień wyszukiwanie, osobę lub filtr." />
            : <PustyStan tytul={zakladka === 'moje' ? 'Nie masz zapisanych długów' : 'Nikt nie jest Ci winien'} opis={zakladka === 'moje' ? 'Zapisz pożyczkę lub zakup, za który ktoś zapłacił za Ciebie.' : 'Zapisz pożyczkę albo sprzedaż z odroczoną płatnością w Puli.'} akcja={edycja ? <button className="przycisk" onClick={() => ustawFormularz({ rodzaj: 'dlug', kierunek })}>{zakladka === 'moje' ? 'Zapisz mój dług' : 'Zapisz należność'}</button> : undefined} />)
            : <div className="dlugi-lista">{widoczne.map((widok) => <KartaDlugu key={widok.dlug.id} widok={widok} />)}</div>}
        </>}
      </PanelZakladki>
      <InformacjaLokalna />
    </>}
    {formularz?.rodzaj === 'dlug' && <FormularzDlugu kierunekPoczatkowy={formularz.kierunek} osobaPoczatkowa={formularz.osobaId} zamknij={() => ustawFormularz(undefined)} zapisano={(id) => nawiguj(`/finanse/dlugi/${id}`, { state: { zapisano: true } })} />}
    {formularz?.rodzaj === 'osoba' && <FormularzOsoby osoba={formularz.osoba} zamknij={() => ustawFormularz(undefined)} zapisano={() => { ustawFormularz(undefined); ustawKomunikat('Osoba została zapisana lokalnie.') }} />}
  </div>
}

function ListaOsob({ dane, edycja, edytuj, pokaz }: { dane: DaneDlugow; edycja: boolean; edytuj: (osoba: OsobaFinansowa) => void; pokaz: (id: string) => void }) {
  if (!dane.osoby.length) return <PustyStan tytul="Brak osób" opis="Osoby dodasz tutaj albo bezpośrednio w oknie nowego długu lub sprzedaży." />
  return <div className="dlugi-lista">{dane.osoby.map((osoba) => {
    const dlugi = dane.dlugi.filter((widok) => widok.dlug.osobaId === osoba.id && !widok.dlug.zarchiwizowanoAt)
    const waluty = [...new Set(dlugi.filter((widok) => widok.wynik).map((widok) => widok.dlug.waluta))].sort()
    return <Karta key={osoba.id} klasa="dlugi-osoba">
      <div className="dlugi-karta__glowa"><h3>{etykietaOsoby(osoba)}</h3>{osoba.nieaktywna && <Znacznik>Ukryta</Znacznik>}</div>
      <p className="dlugi-karta__osoba">{dlugi.length ? `Pozycje: ${dlugi.length}` : 'Brak aktywnych długów'}</p>
      {waluty.map((waluta) => {
        const kwoty = dlugi.filter((widok) => widok.wynik && widok.dlug.waluta === waluta).map((widok) => widok.wynik!.pozostaloGrosze * (widok.dlug.kierunek === 'do_mnie' ? 1 : -1))
        const plus = kwoty.filter((kwota) => kwota > 0).reduce((a, b) => a + b, 0), minus = kwoty.filter((kwota) => kwota < 0).reduce((a, b) => a - b, 0)
        return <dl key={waluta} className="dlugi-sumy__waluta">
          {plus > 0 && <><dt>Do otrzymania</dt><dd className="dlugi-kwota--plus">{kwotaDoWyswietlenia(plus, waluta)}</dd></>}
          {minus > 0 && <><dt>Do oddania</dt><dd className="dlugi-kwota--minus">{kwotaDoWyswietlenia(minus, waluta)}</dd></>}
          {!plus && !minus && <><dt>Rozliczone</dt><dd>{kwotaDoWyswietlenia(0, waluta)}</dd></>}
        </dl>
      })}
      <div className="akcje-formularza"><button className="przycisk" onClick={() => pokaz(osoba.id)}>Pokaż długi</button>{edycja && <button className="przycisk" onClick={() => edytuj(osoba)}>Edytuj osobę</button>}</div>
    </Karta>
  })}</div>
}

const ETYKIETY_HISTORII = { utworzenie: 'Utworzenie', aktualizacja: 'Zmiana', usuniecie: 'Usunięcie', przywrocenie: 'Przywrócenie', rozstrzygniecie: 'Rozstrzygnięcie konfliktu' } as const

function opisOperacji(operacja: OperacjaZobowiazania, dlug: Zobowiazanie) {
  if (operacja.rodzaj === 'storno') return 'Cofnięcie wcześniejszej operacji'
  if (operacja.rodzaj === 'korekta_kwoty') return operacja.rolaZapisu === 'korekta_sprzedazy' ? 'Zmiana ceny sprzedaży w Puli' : 'Korekta kwoty'
  if (operacja.rodzaj === 'splata') return dlug.kierunek === 'do_mnie' ? 'Otrzymana spłata' : 'Moja spłata'
  if (operacja.rodzaj === 'zwrot_nadplaty') return dlug.kierunek === 'do_mnie' ? 'Oddana nadpłata' : 'Otrzymany zwrot nadpłaty'
  return 'Umorzenie'
}
function znakOperacji(operacja: OperacjaZobowiazania) {
  // Znak względem pozostałej kwoty długu: spłata i umorzenie ją zmniejszają.
  if (operacja.rodzaj === 'korekta_kwoty') return operacja.kwotaGrosze > 0 ? '+' : '−'
  return operacja.rodzaj === 'zwrot_nadplaty' ? '+' : operacja.rodzaj === 'storno' ? '' : '−'
}

function SzczegolyDlugu({ id }: { id: string }) {
  const polozenie = useLocation()
  const nawiguj = useNavigate()
  const [proba, ustawProbe] = useState(0)
  const wynik = useDaneDlugow(proba)
  const widok = wynik?.dane?.dlugi.find((pozycja) => pozycja.dlug.id === id)
  const powrot = `/finanse/dlugi${widok?.dlug.kierunek === 'ode_mnie' ? '?zakladka=moje' : ''}`
  useObslugaWstecz(true, () => nawiguj(powrot), 20)
  const [formularz, ustawFormularz] = useState<DaneOperacjiDlugu['rodzaj'] | 'edycja'>()
  const [komunikat, ustawKomunikat] = useState(polozenie.state?.zapisano ? 'Dług został zapisany lokalnie.' : '')
  const [potwierdzenie, ustawPotwierdzenie] = useState<{ klucz: string; tytul: string; opis: string; wykonaj: (polecenie: PolecenieZapisuFinansowego) => Promise<void> }>()
  const zapis = useZapisRozliczenia()
  if (!wynik) return <p role="status">Ładowanie długu…</p>
  if (!wynik.dane || !widok) return <div className="widok pule dlugi"><Link to="/finanse/dlugi">← Długi i należności</Link><Komunikat typ="blad">{wynik.blad || 'Nie znaleziono tego długu na tym urządzeniu.'}</Komunikat><button className="przycisk" onClick={() => ustawProbe(proba + 1)}>Ponów odczyt</button></div>
  const { dlug, osoba, wynik: stan, operacje } = widok
  const edycja = !dlug.zarchiwizowanoAt && !wynik.dane.ograniczenie && !!stan && czyDostepFinansowWspolnych('edycja')
  const zeSprzedazy = dlug.zrodlo?.rodzaj === 'sprzedaz_puli'
  const doMnie = dlug.kierunek === 'do_mnie'
  const zapisano = () => { ustawFormularz(undefined); ustawKomunikat('Zapisano lokalnie. Kwota i historia zostały odświeżone.') }
  const potwierdzArchiwum = () => ustawPotwierdzenie({
    klucz: `${id}:archiwum`, tytul: dlug.zarchiwizowanoAt ? 'Przywróć dług' : 'Przenieś do archiwum',
    opis: dlug.zarchiwizowanoAt ? 'Dług wróci na listę i będzie można zapisywać spłaty.' : `Archiwum nie oznacza spłaty${stan?.pozostaloGrosze ? ` — pozostaje ${kwotaDoWyswietlenia(Math.abs(stan.pozostaloGrosze), dlug.waluta)}` : ''}. Blokuje nowe operacje do przywrócenia; historia zostaje.`,
    wykonaj: (polecenie) => zmienZobowiazanie(id, { archiwum: !dlug.zarchiwizowanoAt }, { ...polecenie, oczekiwanaRewizja: dlug.rewizja }),
  })
  const menu: PozycjaMenuAkcji[] = [
    ...(edycja ? [{ etykieta: 'Edytuj nazwę, termin i notatkę', akcja: () => ustawFormularz('edycja') }] : []),
    ...(edycja && !zeSprzedazy ? [{ etykieta: 'Korekta kwoty', akcja: () => ustawFormularz('korekta_kwoty') }] : []),
    ...(edycja && stan && stan.pozostaloGrosze > 0 ? [{ etykieta: 'Umorzenie reszty', akcja: () => ustawFormularz('umorzenie') }] : []),
    ...(!wynik.dane.ograniczenie && czyDostepFinansowWspolnych('edycja') ? [{ etykieta: dlug.zarchiwizowanoAt ? 'Przywróć z archiwum' : 'Przenieś do archiwum', akcja: potwierdzArchiwum }] : []),
  ]
  return <div className="widok pule dlugi">
    <Link to={powrot}>← Długi i należności</Link>
    <NaglowekWidoku tytul={dlug.nazwa} opis={`${doMnie ? 'Należność od' : 'Mój dług wobec'}: ${osoba ? etykietaOsoby(osoba) : 'nieznana osoba'}`} />
    {komunikat && <Komunikat typ="sukces">{komunikat}</Komunikat>}
    {wynik.dane.ograniczenie && <Komunikat typ="blad">Niekompletne dane — kwota jest niedostępna: {wynik.dane.ograniczenie}</Komunikat>}
    {widok.blad && <Komunikat typ="blad">{widok.blad}</Komunikat>}
    {dlug.zarchiwizowanoAt && <Komunikat>Dług jest w archiwum. Przywróć go, aby zapisać spłatę lub inną operację.</Komunikat>}
    <Karta klasa="dlugi-przeglad">
      <div className="dlugi-przeglad__pasek">
        <div className="dlugi-przeglad__status">{stan && <Znacznik wariant={WARIANT_STATUSU[stan.status]} opis={OPISY_STATUSU[stan.status]}>{ETYKIETY_STATUSU[stan.status]}</Znacznik>}</div>
        <Znacznik wariant={widok.przeterminowane ? 'blad' : 'neutralny'} opis={dlug.termin ? `${widok.przeterminowane ? 'Po terminie' : 'Termin'}: ${dataDoWyswietlenia(dlug.termin)}` : undefined}>{dlug.termin ? <>{widok.przeterminowane ? 'Po terminie ' : 'Termin '}{dataDoWyswietlenia(dlug.termin)}</> : 'Bez terminu'}</Znacznik>
        <div className="dlugi-przeglad__menu">{menu.length > 0 && <MenuAkcji etykieta="Więcej akcji długu" pozycje={menu} />}</div>
      </div>
      {stan && <div className="dlugi-przeglad__glowna">
        <span>{stan.pozostaloGrosze < 0 ? 'Nadpłata do oddania' : 'Pozostało'}</span>
        <strong className={stan.pozostaloGrosze < 0 ? 'dlugi-kwota--minus' : ''}>{kwotaDoWyswietlenia(Math.abs(stan.pozostaloGrosze), dlug.waluta)}</strong>
      </div>}
      <dl className="pule-podsumowanie">
        <dt>Kwota początkowa</dt><dd>{kwotaDoWyswietlenia(dlug.kwotaPoczatkowaGrosze, dlug.waluta)}</dd>
        {stan && <><dt>{doMnie ? 'Otrzymano' : 'Spłacono'}</dt><dd>{kwotaDoWyswietlenia(stan.zaplaconoGrosze, dlug.waluta)}</dd></>}
        {!!stan?.umorzonoGrosze && <><dt>Umorzono</dt><dd>{kwotaDoWyswietlenia(stan.umorzonoGrosze, dlug.waluta)}</dd></>}
      </dl>
      <p className="dlugi-przeglad__meta"><CalendarPlus size={14} aria-hidden="true" />Powstał {dataDoWyswietlenia(dlug.dataPowstania)}</p>
      {widok.pula && <p>Źródło: sprzedaż w Puli <Link to={`/finanse/pule/${widok.pula.id}`}>„{widok.pula.nazwa}”</Link>. Spłaty od razu zmieniają bilans tej Puli.</p>}
      {dlug.opis && <p className="dlugi-notatka">{dlug.opis}</p>}
      <p className="dlugi-podpowiedz">Przypomnienia: {dlug.przypomnienia.aktywne ? (dlug.termin ? '3 dni przed, w dniu i co tydzień po terminie' : 'w sobotnim podsumowaniu') : 'wyłączone'}</p>
      {edycja && <div className="akcje-formularza">
        <button className="przycisk przycisk--glowny" onClick={() => ustawFormularz('splata')}>Wprowadź spłatę</button>
        {stan && stan.pozostaloGrosze < 0 && <button className="przycisk" onClick={() => ustawFormularz('zwrot_nadplaty')}>{doMnie ? 'Oddaj nadpłatę' : 'Zapisz zwrot nadpłaty'}</button>}
      </div>}
    </Karta>
    <Karta><h2>Historia spłat i zmian kwoty</h2>
      {!operacje.length ? <p>Brak operacji. {edycja ? 'Zapisz pierwszą spłatę, gdy pieniądze wpłyną.' : ''}</p> : <ol className="dlugi-historia">{operacje.map((operacja) => {
        const cofnieta = widok.nieaktywneIds.includes(operacja.id)
        const cel = operacja.operacjaKorygowanaId ? operacje.find((element) => element.id === operacja.operacjaKorygowanaId) : undefined
        const moznaCofnac = (edycja || wynik.dane?.ograniczenie === KONFLIKT_UMORZENIA && operacja.rodzaj === 'umorzenie' && czyDostepFinansowWspolnych('edycja')) && !cofnieta && operacja.rodzaj !== 'storno' && operacja.rolaZapisu !== 'korekta_sprzedazy'
        return <li key={operacja.id} className={cofnieta ? 'dlugi-historia__cofnieta' : ''}>
          <div className="dlugi-historia__wiersz">
            <span><strong>{opisOperacji(operacja, dlug)}</strong><small>{dataDoWyswietlenia(operacja.dataOperacji)}{cofnieta ? ' · cofnięta' : ''}{cel ? ` · dotyczy: ${RODZAJE_OPERACJI[cel.rodzaj].toLowerCase()} ${kwotaDoWyswietlenia(Math.abs(cel.kwotaGrosze), cel.waluta)} z ${dataDoWyswietlenia(cel.dataOperacji)}` : ''}</small></span>
            {operacja.rodzaj !== 'storno' && <span className="dlugi-historia__kwota">{znakOperacji(operacja)}{kwotaDoWyswietlenia(Math.abs(operacja.kwotaGrosze), operacja.waluta)}</span>}
          </div>
          {operacja.opis && <p>{operacja.opis}</p>}
          {moznaCofnac && <button className="przycisk przycisk--maly" onClick={() => ustawPotwierdzenie({ klucz: operacja.id, tytul: 'Cofnij błędny zapis', opis: `${opisOperacji(operacja, dlug)} ${kwotaDoWyswietlenia(Math.abs(operacja.kwotaGrosze), operacja.waluta)} z ${dataDoWyswietlenia(operacja.dataOperacji)} przestanie liczyć się do kwoty. Zapis zostanie w historii. Jeśli pieniądze naprawdę wróciły, użyj zwrotu nadpłaty zamiast cofania.`, wykonaj: (polecenie) => stornujOperacjeZobowiazania(operacja.id, crypto.randomUUID(), '', { ...polecenie, oczekiwanaRewizja: dlug.rewizja }) })}>Cofnij zapis</button>}
        </li>
      })}</ol>}
    </Karta>
    <Karta><details><summary>Historia zmian długu ({dlug.historiaWersji.length})</summary><ol>{dlug.historiaWersji.map((wersja) => <li key={wersja.rewizja}><strong>{ETYKIETY_HISTORII[wersja.operacja]} · rewizja {wersja.rewizja}</strong> <small>{new Date(wersja.znacznikCzasu).toLocaleString('pl-PL')}</small></li>)}</ol></details></Karta>
    {formularz === 'edycja' && <FormularzEdycjiDlugu dlug={dlug} zamknij={() => ustawFormularz(undefined)} zapisano={zapisano} />}
    {formularz && formularz !== 'edycja' && stan && <FormularzOperacjiDlugu dlug={dlug} rodzaj={formularz} pozostaloGrosze={stan.pozostaloGrosze} zamknij={() => ustawFormularz(undefined)} zapisano={zapisano} />}
    {potwierdzenie && <div className="pule-dialog"><ModalPotwierdzenia tytul={potwierdzenie.tytul} opis={[potwierdzenie.opis, zapis.blad].filter(Boolean).join(' ')} etykietaAkcji="Potwierdź" anuluj={() => { if (!zapis.zajety) ustawPotwierdzenie(undefined) }} potwierdz={() => zapis.wykonaj({ klucz: potwierdzenie.klucz }, potwierdzenie.wykonaj, () => { ustawPotwierdzenie(undefined); ustawKomunikat('Zmiana została zapisana lokalnie.') })} /></div>}
  </div>
}
