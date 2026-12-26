import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Modal, Komunikat } from '../../components/Interfejs'
import { PoleKwoty } from '../../components/PoleKwoty'
import { PoleDaty } from '../../components/PoleDaty'
import { baza } from '../../data/BazaOgarniacza'
import { dzisiajIso } from '../../domain/fabryki'
import type { OsobaFinansowa, Zobowiazanie } from '../../../server/wspolne/modelePulZobowiazan.ts'
import { groszeNaKwote, kwotaNaGrosze } from '../../services/ObliczeniaFinansowWspolnych'
import { dodajOsobeFinansowa, RODZAJE_OPERACJI, utworzZobowiazanie, zarejestrujOperacjeZobowiazania, zmienOsobeFinansowa, zmienZobowiazanie, type DaneOperacjiDlugu } from '../../services/ZobowiazaniaService'
import { WyborWaluty } from './FormularzeRozliczen'
import { kwotaDoWyswietlenia, useZapisRozliczenia } from './pomocRozliczen'
import { daneWyboruOsoby, etykietaOsoby, NOWA_OSOBA, pustyWyborOsoby, useOsobyFinansowe, type WyborOsoby } from './pomocDlugow'

export function PoleOsobyFinansowej({ etykieta, osoby, wartosc, zmien, wymagane = true }: { etykieta: string; osoby: readonly OsobaFinansowa[]; wartosc: WyborOsoby; zmien: (wybor: WyborOsoby) => void; wymagane?: boolean }) {
  const widoczne = osoby.filter((osoba) => !osoba.nieaktywna || osoba.id === wartosc.osobaId)
  return <>
    <label className="pole"><span>{etykieta}</span><select required={wymagane} value={wartosc.osobaId} onChange={(zdarzenie) => zmien({ ...wartosc, osobaId: zdarzenie.target.value })}>
      <option value="">Wybierz osobę</option>
      {widoczne.map((osoba) => <option key={osoba.id} value={osoba.id}>{etykietaOsoby(osoba)}</option>)}
      <option value={NOWA_OSOBA}>+ Dodaj nową osobę</option>
    </select></label>
    {wartosc.osobaId === NOWA_OSOBA && <div className="dlugi-nowa-osoba">
      <label className="pole"><span>Nazwa nowej osoby</span><input required autoFocus value={wartosc.nowaNazwa} onChange={(zdarzenie) => zmien({ ...wartosc, nowaNazwa: zdarzenie.target.value })} /></label>
      <label className="pole"><span>Wyróżnik (opcjonalny, np. „sąsiad”)</span><input value={wartosc.nowyWyroznik} onChange={(zdarzenie) => zmien({ ...wartosc, nowyWyroznik: zdarzenie.target.value })} /></label>
      <p className="dlugi-podpowiedz">Osoby o tej samej nazwie nie są scalane — wyróżnik pomaga je odróżnić.</p>
    </div>}
  </>
}

const RODZAJE_ZRODLA = { pozyczka: 'Pożyczka', zakup_dla_osoby: 'Zakup za kogoś / dla kogoś', reczne: 'Inny dług' } as const

export function FormularzDlugu({ kierunekPoczatkowy, osobaPoczatkowa = '', zamknij, zapisano }: { kierunekPoczatkowy: Zobowiazanie['kierunek']; osobaPoczatkowa?: string; zamknij: () => void; zapisano: (id: string) => void }) {
  const osoby = useOsobyFinansowe()
  const [id] = useState(() => crypto.randomUUID())
  const [kierunek, ustawKierunek] = useState(kierunekPoczatkowy)
  const [osoba, ustawOsobe] = useState(() => pustyWyborOsoby(osobaPoczatkowa))
  const [nazwa, ustawNazwe] = useState(''), [kwota, ustawKwote] = useState(''), [waluta, ustawWalute] = useState('PLN')
  const [dataPowstania, ustawDatePowstania] = useState(dzisiajIso), [termin, ustawTermin] = useState(''), [opis, ustawOpis] = useState('')
  const [rodzaj, ustawRodzaj] = useState<keyof typeof RODZAJE_ZRODLA>('pozyczka')
  const zapis = useZapisRozliczenia()
  const zamknijBezZapisu = () => { if (!zapis.zajety) zamknij() }
  function wyslij(zdarzenie: FormEvent) {
    zdarzenie.preventDefault()
    try {
      const wybrana = daneWyboruOsoby(osoba, osoby ?? [])
      const dane = { osobaId: wybrana.id, kierunek, nazwa: nazwa.trim(), kwotaPoczatkowaGrosze: kwotaNaGrosze(kwota, waluta), waluta, dataPowstania, ...(termin ? { termin } : {}), opis: opis.trim(), rodzajZrodla: rodzaj, rewizjaOsoby: wybrana.rewizja, ...(wybrana.nowy ? { nowaOsoba: { id: wybrana.id, dane: wybrana.nowy } } : {}) }
      void zapis.wykonaj(dane, (polecenie) => utworzZobowiazanie(id, dane, polecenie), () => zapisano(id))
    } catch (blad) { zapis.ustawBlad((blad as Error).message) }
  }
  return <div className="pule-dialog"><Modal tytul={kierunek === 'do_mnie' ? 'Nowa należność' : 'Nowy mój dług'} zamknij={zamknijBezZapisu}><form className="pule-formularz" onSubmit={wyslij}><fieldset disabled={zapis.zajety || !osoby}>
    <div className="segmenty dlugi-kierunek" role="radiogroup" aria-label="Kierunek długu">
      <button type="button" role="radio" aria-checked={kierunek === 'do_mnie'} className={kierunek === 'do_mnie' ? 'aktywny' : ''} onClick={() => ustawKierunek('do_mnie')}>Ktoś jest mi winien</button>
      <button type="button" role="radio" aria-checked={kierunek === 'ode_mnie'} className={kierunek === 'ode_mnie' ? 'aktywny' : ''} onClick={() => ustawKierunek('ode_mnie')}>Ja jestem winien</button>
    </div>
    <PoleOsobyFinansowej etykieta={kierunek === 'do_mnie' ? 'Kto jest winien' : 'Komu jestem winien'} osoby={osoby ?? []} wartosc={osoba} zmien={ustawOsobe} />
    <label className="pole"><span>Czego dotyczy</span><input required value={nazwa} onChange={(zdarzenie) => ustawNazwe(zdarzenie.target.value)} placeholder="np. Pożyczka na bilet" /></label>
    <label className="pole"><span>Rodzaj</span><select value={rodzaj} onChange={(zdarzenie) => ustawRodzaj(zdarzenie.target.value as typeof rodzaj)}>{Object.entries(RODZAJE_ZRODLA).map(([klucz, etykieta]) => <option key={klucz} value={klucz}>{etykieta}</option>)}</select></label>
    <PoleKwoty etykieta="Kwota" wymagane min="0.01" wartosc={kwota} zmien={ustawKwote} waluta={waluta} />
    <WyborWaluty wartosc={waluta} zmien={ustawWalute} />
    <PoleDaty etykieta="Data powstania" wymagane wartosc={dataPowstania} zmien={ustawDatePowstania} />
    <PoleDaty etykieta="Termin zwrotu (opcjonalny)" wartosc={termin} zmien={ustawTermin} min={dataPowstania} />
    <label className="pole"><span>Notatka (opcjonalna)</span><textarea value={opis} onChange={(zdarzenie) => ustawOpis(zdarzenie.target.value)} /></label>
    <p className="dlugi-podpowiedz">Zapis długu nie dodaje transakcji osobistej — rejestruje tylko, kto komu ile jest winien. Przypomnienia: 3 dni przed terminem, w dniu terminu i co tydzień po nim; dług bez terminu trafi do sobotniego podsumowania (wysyłka przypomnień pojawi się w kolejnym etapie).</p>
    <div className="akcje-formularza"><button className="przycisk" type="button" onClick={zamknijBezZapisu}>Anuluj</button><button className="przycisk przycisk--glowny" type="submit">{zapis.zajety ? 'Zapisywanie…' : 'Zapisz dług'}</button></div>
  </fieldset>{zapis.blad && <Komunikat typ="blad">{zapis.blad}</Komunikat>}</form></Modal></div>
}

const TYTULY_OPERACJI: Record<DaneOperacjiDlugu['rodzaj'], { do_mnie: string; ode_mnie: string }> = {
  splata: { do_mnie: 'Otrzymana spłata', ode_mnie: 'Moja spłata' },
  zwrot_nadplaty: { do_mnie: 'Oddanie nadpłaty', ode_mnie: 'Otrzymany zwrot nadpłaty' },
  umorzenie: { do_mnie: 'Umorzenie (darowanie reszty)', ode_mnie: 'Umorzenie mojego długu' },
  korekta_kwoty: { do_mnie: 'Korekta kwoty długu', ode_mnie: 'Korekta kwoty długu' },
}

export function FormularzOperacjiDlugu({ dlug, rodzaj, pozostaloGrosze, zamknij, zapisano }: { dlug: Zobowiazanie; rodzaj: DaneOperacjiDlugu['rodzaj']; pozostaloGrosze: number; zamknij: () => void; zapisano: () => void }) {
  const [poczatkowy] = useState({ dlug, pozostaloGrosze })
  const [id] = useState(() => crypto.randomUUID())
  const domyslna = rodzaj === 'splata' || rodzaj === 'umorzenie' ? Math.max(0, pozostaloGrosze) : rodzaj === 'zwrot_nadplaty' ? Math.max(0, -pozostaloGrosze) : 0
  const [kwota, ustawKwote] = useState(domyslna ? groszeNaKwote(domyslna, dlug.waluta) : '')
  const [znak, ustawZnak] = useState<1 | -1>(1)
  const [data, ustawDate] = useState(() => dzisiajIso() < dlug.dataPowstania ? dlug.dataPowstania : dzisiajIso())
  const [opis, ustawOpis] = useState(''), [potwierdzonoNadplate, ustawPotwierdzenie] = useState(false)
  const zapis = useZapisRozliczenia(poczatkowy.dlug.rewizja)
  const zamknijBezZapisu = () => { if (!zapis.zajety) zamknij() }
  let grosze: number | undefined
  try { if (kwota) grosze = kwotaNaGrosze(kwota, dlug.waluta) } catch { /* szkic waliduje pole kwoty */ }
  const nadplata = rodzaj === 'splata' && grosze !== undefined && grosze > poczatkowy.pozostaloGrosze
  const poOperacji = grosze === undefined ? undefined : poczatkowy.pozostaloGrosze - (rodzaj === 'zwrot_nadplaty' ? -grosze : rodzaj === 'korekta_kwoty' ? -znak * grosze : grosze)
  function wyslij(zdarzenie: FormEvent) {
    zdarzenie.preventDefault()
    try {
      const dane = { rodzaj, kwotaGrosze: kwotaNaGrosze(kwota, dlug.waluta) * (rodzaj === 'korekta_kwoty' ? znak : 1), dataOperacji: data, opis: opis.trim(), potwierdzonoNadplate: nadplata && potwierdzonoNadplate }
      void zapis.wykonaj(dane, (polecenie) => zarejestrujOperacjeZobowiazania(poczatkowy.dlug.id, id, dane, polecenie), zapisano)
    } catch (blad) { zapis.ustawBlad((blad as Error).message) }
  }
  return <div className="pule-dialog"><Modal tytul={TYTULY_OPERACJI[rodzaj][dlug.kierunek]} opis={`Pozostało: ${kwotaDoWyswietlenia(poczatkowy.pozostaloGrosze, dlug.waluta)}`} zamknij={zamknijBezZapisu}><form className="pule-formularz" onSubmit={wyslij}><fieldset disabled={zapis.zajety}>
    {rodzaj === 'korekta_kwoty' && <label className="pole"><span>Kierunek korekty</span><select value={znak} onChange={(zdarzenie) => ustawZnak(Number(zdarzenie.target.value) as 1 | -1)}><option value={1}>Zwiększ kwotę długu</option><option value={-1}>Zmniejsz kwotę długu</option></select></label>}
    <PoleKwoty etykieta="Kwota" wymagane min="0.01" wartosc={kwota} zmien={ustawKwote} waluta={dlug.waluta} />
    <PoleDaty etykieta="Data" wymagane wartosc={data} zmien={ustawDate} min={dlug.dataPowstania} />
    <label className="pole"><span>Notatka (opcjonalna)</span><textarea value={opis} onChange={(zdarzenie) => ustawOpis(zdarzenie.target.value)} /></label>
    {poOperacji !== undefined && <p>{poOperacji < 0 ? <>Po zapisie: nadpłata <strong className="tekst-bledu">{kwotaDoWyswietlenia(-poOperacji, dlug.waluta)}</strong> do oddania</> : <>Po zapisie pozostanie: <strong>{kwotaDoWyswietlenia(poOperacji, dlug.waluta)}</strong></>}</p>}
    {nadplata && <label className="pole pole-checkbox"><input type="checkbox" checked={potwierdzonoNadplate} onChange={(zdarzenie) => ustawPotwierdzenie(zdarzenie.target.checked)} /><span>Potwierdzam, że wpłynęło więcej niż wynosi dług — powstanie nadpłata {kwotaDoWyswietlenia(grosze! - poczatkowy.pozostaloGrosze, dlug.waluta)} do oddania.</span></label>}
    {rodzaj === 'umorzenie' && <p className="dlugi-podpowiedz">Umorzenie zamyka dług bez przepływu pieniędzy. Wcześniejsze spłaty zostają w historii.</p>}
    {dlug.zrodlo?.pulaId && rodzaj !== 'umorzenie' && <p className="dlugi-podpowiedz">Dług pochodzi ze sprzedaży w Puli — ta operacja od razu zmieni jej bilans gotówki.</p>}
    <div className="akcje-formularza"><button className="przycisk" type="button" onClick={zamknijBezZapisu}>Anuluj</button><button className="przycisk przycisk--glowny" type="submit">{zapis.zajety ? 'Zapisywanie…' : `Zapisz: ${RODZAJE_OPERACJI[rodzaj].toLowerCase()}`}</button></div>
  </fieldset>{zapis.blad && <Komunikat typ="blad">{zapis.blad}</Komunikat>}</form></Modal></div>
}

export function FormularzEdycjiDlugu({ dlug, zamknij, zapisano }: { dlug: Zobowiazanie; zamknij: () => void; zapisano: () => void }) {
  const [poczatkowy] = useState(dlug)
  const [nazwa, ustawNazwe] = useState(dlug.nazwa), [termin, ustawTermin] = useState(dlug.termin ?? ''), [opis, ustawOpis] = useState(dlug.opis)
  const [przypomnienia, ustawPrzypomnienia] = useState(dlug.przypomnienia.aktywne)
  const zapis = useZapisRozliczenia(poczatkowy.rewizja)
  const zamknijBezZapisu = () => { if (!zapis.zajety) zamknij() }
  function wyslij(zdarzenie: FormEvent) {
    zdarzenie.preventDefault()
    const dane = { nazwa: nazwa.trim(), termin: termin || null, opis: opis.trim(), przypomnieniaAktywne: przypomnienia }
    void zapis.wykonaj(dane, (polecenie) => zmienZobowiazanie(poczatkowy.id, dane, polecenie), zapisano)
  }
  return <div className="pule-dialog"><Modal tytul="Edytuj dług" opis="Kwotę, kierunek i datę powstania zmienia się operacją korekty, nie edycją." zamknij={zamknijBezZapisu}><form className="pule-formularz" onSubmit={wyslij}><fieldset disabled={zapis.zajety}>
    <label className="pole"><span>Czego dotyczy</span><input required value={nazwa} onChange={(zdarzenie) => ustawNazwe(zdarzenie.target.value)} /></label>
    <PoleDaty etykieta="Termin zwrotu (opcjonalny)" wartosc={termin} zmien={ustawTermin} min={dlug.dataPowstania} />
    <label className="pole"><span>Notatka</span><textarea value={opis} onChange={(zdarzenie) => ustawOpis(zdarzenie.target.value)} /></label>
    <label className="pole pole-checkbox"><input type="checkbox" checked={przypomnienia} onChange={(zdarzenie) => ustawPrzypomnienia(zdarzenie.target.checked)} /><span>Przypominaj o tym długu</span></label>
    <div className="akcje-formularza"><button className="przycisk" type="button" onClick={zamknijBezZapisu}>Anuluj</button><button className="przycisk przycisk--glowny" type="submit">{zapis.zajety ? 'Zapisywanie…' : 'Zapisz zmiany'}</button></div>
  </fieldset>{zapis.blad && <Komunikat typ="blad">{zapis.blad}</Komunikat>}</form></Modal></div>
}

export function FormularzOsoby({ osoba, zamknij, zapisano }: { osoba?: OsobaFinansowa; zamknij: () => void; zapisano: () => void }) {
  const [poczatkowa] = useState(osoba)
  const [id] = useState(() => osoba?.id ?? crypto.randomUUID())
  const [nazwa, ustawNazwe] = useState(osoba?.nazwa ?? ''), [wyroznik, ustawWyroznik] = useState(osoba?.wyroznik ?? '')
  const [kontaktId, ustawKontakt] = useState(osoba?.kontaktId ?? ''), [nieaktywna, ustawNieaktywna] = useState(!!osoba?.nieaktywna)
  const kontakty = useLiveQuery(async () => (await baza.tabela('kontakty').toArray()).filter((kontakt) => !kontakt.usunietoAt).sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl')))
  const zapis = useZapisRozliczenia(poczatkowa?.rewizja ?? 0)
  const zamknijBezZapisu = () => { if (!zapis.zajety) zamknij() }
  function wyslij(zdarzenie: FormEvent) {
    zdarzenie.preventDefault()
    const dane = { nazwa: nazwa.trim(), ...(wyroznik.trim() ? { wyroznik: wyroznik.trim() } : {}), ...(kontaktId ? { kontaktId } : {}) }
    void zapis.wykonaj({ ...dane, nieaktywna }, (polecenie) => poczatkowa ? zmienOsobeFinansowa(id, { nazwa: dane.nazwa, wyroznik, kontaktId: kontaktId || null, nieaktywna }, polecenie) : dodajOsobeFinansowa(id, dane, polecenie), zapisano)
  }
  return <div className="pule-dialog"><Modal tytul={poczatkowa ? 'Edytuj osobę' : 'Nowa osoba'} zamknij={zamknijBezZapisu}><form className="pule-formularz" onSubmit={wyslij}><fieldset disabled={zapis.zajety}>
    <label className="pole"><span>Nazwa</span><input required autoFocus value={nazwa} onChange={(zdarzenie) => ustawNazwe(zdarzenie.target.value)} /></label>
    <label className="pole"><span>Wyróżnik (opcjonalny)</span><input value={wyroznik} onChange={(zdarzenie) => ustawWyroznik(zdarzenie.target.value)} placeholder="np. sąsiad, z pracy" /></label>
    <label className="pole"><span>Powiązany kontakt (opcjonalny)</span><select value={kontaktId} onChange={(zdarzenie) => ustawKontakt(zdarzenie.target.value)}><option value="">Bez kontaktu</option>{kontakty?.map((kontakt) => <option key={kontakt.id} value={kontakt.id}>{kontakt.nazwa}</option>)}</select></label>
    {poczatkowa && <label className="pole pole-checkbox"><input type="checkbox" checked={nieaktywna} onChange={(zdarzenie) => ustawNieaktywna(zdarzenie.target.checked)} /><span>Ukryj na listach wyboru (istniejące długi zostają)</span></label>}
    <div className="akcje-formularza"><button className="przycisk" type="button" onClick={zamknijBezZapisu}>Anuluj</button><button className="przycisk przycisk--glowny" type="submit">{zapis.zajety ? 'Zapisywanie…' : 'Zapisz osobę'}</button></div>
  </fieldset>{zapis.blad && <Komunikat typ="blad">{zapis.blad}</Komunikat>}</form></Modal></div>
}
