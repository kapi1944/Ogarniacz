import { PoleKwoty } from '../../components/PoleKwoty'
import { PoleDaty } from '../../components/PoleDaty'
import { PoleLiczbowe } from '../../components/PoleLiczbowe'
import { PoleAutouzupelniania } from '../../components/PoleAutouzupelniania'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Edit3, Plus } from 'lucide-react'
import { Karta, Modal, NaglowekWidoku, PustyStan, Znacznik } from '../../components/Interfejs'
import { WidokRejestru } from '../../components/WidokRejestru'
import { RejestrSubskrypcji } from '../../components/RejestrSubskrypcji'
import { dzisiajIso, terazIso, utworzMetadane } from '../../domain/fabryki'
import type { Budzet, KontoFinansowe, PlanRat, PlatnoscStala, Rata, Wydatek } from '../../domain/typy'
import { useRepozytorium } from '../../hooks/useRepozytorium'
import { czyTransakcjaJestWydatkiem, czyTransakcjaWPLN, obliczWykorzystanieBudzetow, podsumujCashFlow, podsumujWaluty, przygotujKwoteTransakcji, przeliczRatyPoNadplacie, utworzRaty, zaplanowanePlatnosciStale } from '../../services/FinanseService'
import { zaksiegujPlatnoscStalaPrzezRejestr } from '../../services/RejestrPolSystemowychFinansow'
import { sumaKwot } from '../../domain/kwoty'
import { czyDostepFinansowWspolnych } from '../../services/UprawnieniaService'
import type { WykorzystanieBudzetu } from '../../services/FinanseService'
import { KalendarzFinansow } from './KalendarzFinansow'
import './finanse.css'

const formatujKwote = (kwota: number, waluta = 'PLN') => kwota.toLocaleString('pl-PL', { style: 'currency', currency: waluta })

const ZAKLADKI = [
  { id: 'przeglad', etykieta: 'Przegląd' }, { id: 'kalendarz', etykieta: 'Kalendarz' }, { id: 'transakcje', etykieta: 'Transakcje' },
  { id: 'zobowiazania', etykieta: 'Stałe i raty' }, { id: 'budzety', etykieta: 'Budżety' }, { id: 'konta', etykieta: 'Konta' },
] as const
type Zakladka = typeof ZAKLADKI[number]['id']

function KartaBudzetow({ wykorzystanie }: { wykorzystanie: WykorzystanieBudzetu[] }) {
  return <Karta><h2>Budżety miesiąca</h2><div className="lista-kompaktowa">{wykorzystanie.map(({ budzet, wydano, pozostalo, procent }) => <div key={budzet.id}><div><strong>{budzet.nazwa}</strong><small>{formatujKwote(wydano)} z {formatujKwote(budzet.limit)} · pozostało {formatujKwote(pozostalo)}</small></div><Znacznik wariant={procent >= 100 ? 'blad' : procent >= 90 ? 'ostrzezenie' : procent >= 80 ? 'informacja' : 'neutralny'}>{procent}%</Znacznik></div>)}</div></Karta>
}

export function WidokFinansow() {
  const [parametry, ustawParametry] = useSearchParams()
  const zakladka: Zakladka = ZAKLADKI.some((pozycja) => pozycja.id === parametry.get('zakladka')) ? parametry.get('zakladka') as Zakladka : 'przeglad'
  const wybierzZakladke = (nowa: Zakladka) => ustawParametry((obecne) => { const kolejne = new URLSearchParams(obecne); if (nowa === 'przeglad') kolejne.delete('zakladka'); else kolejne.set('zakladka', nowa); return kolejne }, { replace: true })
  const [miesiac, ustawMiesiac] = useState(dzisiajIso().slice(0, 7))
  const [formularzPlanuOtwarty, ustawFormularzPlanuOtwarty] = useState(false)
  const [formularzPlanu, ustawFormularzPlanu] = useState({ nazwa: '', kwotaCalkowita: '', liczbaRat: '', dataPierwszejRaty: dzisiajIso(), kategoria: '' })
  const [wybranyPlanId, ustawWybranyPlanId] = useState<string>()
  const [edytowanaRata, ustawEdytowanaRate] = useState<Rata>()
  const [formularzRaty, ustawFormularzRaty] = useState({ kwota: '', nadplata: '', zaplacona: false })
  const { dane: wydatki, repozytorium: repoWydatkow } = useRepozytorium('wydatki')
  const { dane: platnosciStale, repozytorium: repoPlatnosciStalych } = useRepozytorium('platnosciStale')
  const { dane: planyRat, repozytorium: repoPlanowRat } = useRepozytorium('planyRat')
  const { dane: raty, repozytorium: repoRat } = useRepozytorium('raty')
  const { dane: budzety, repozytorium: repoBudzetow } = useRepozytorium('budzety')
  const { dane: konta, repozytorium: repoKont } = useRepozytorium('kontaFinansowe')
  const { dane: rachunki } = useRepozytorium('rachunki')
  const propozycjeKategorii = [...wydatki, ...platnosciStale, ...planyRat, ...budzety].map((wpis) => wpis.kategoria ?? '').filter(Boolean)
  const transakcjePLN = wydatki.filter(czyTransakcjaWPLN)
  const miesieczne = transakcjePLN.filter((wydatek) => wydatek.data.startsWith(miesiac))
  const staleWMiesiacu = zaplanowanePlatnosciStale(platnosciStale, miesiac).filter((platnosc) => !wydatki.some((wydatek) => wydatek.data.startsWith(miesiac) && wydatek.platnoscStalaId === platnosc.id))
  const ratyWMiesiacu = raty.filter((rata) => rata.data.startsWith(miesiac) && rata.status === 'planowana')
  const suma = sumaKwot(miesieczne.filter(czyTransakcjaJestWydatkiem).map((wydatek) => wydatek.kwota))
  const planowane = staleWMiesiacu.reduce((wynik, platnosc) => wynik + platnosc.kwota, 0) + ratyWMiesiacu.reduce((wynik, rata) => wynik + rata.kwota, 0)
  const limit = budzety.filter((budzet) => budzet.okres === miesiac).reduce((wynik, budzet) => wynik + budzet.limit, 0)
  const kategorie = Object.entries(miesieczne.filter(czyTransakcjaJestWydatkiem).reduce<Record<string, number>>((wynik, wydatek) => ({ ...wynik, [wydatek.kategoria]: sumaKwot([wynik[wydatek.kategoria] ?? 0, wydatek.kwota]) }), {})).sort((a, b) => b[1] - a[1])
  const wybranyPlan = planyRat.find((plan) => plan.id === wybranyPlanId)
  const ratyWybranegoPlanu = raty.filter((rata) => rata.planRatId === wybranyPlanId).sort((a, b) => a.numer - b.numer)
  const zrodlaKalendarza = useMemo(() => ({ transakcje: wydatki, platnosciStale, planyRat, raty, rachunki }), [wydatki, platnosciStale, planyRat, raty, rachunki])
  const cashFlow = podsumujCashFlow(miesiac, wydatki, rachunki, platnosciStale, raty)
  const wykorzystanieBudzetow = obliczWykorzystanieBudzetow(budzety, wydatki, miesiac)
  const poprzedniMiesiac = (() => { const data = new Date(`${miesiac}-01T00:00:00`); data.setMonth(data.getMonth() - 1); return data.toISOString().slice(0, 7) })()
  const wydatkiPoprzednie = sumaKwot(transakcjePLN.filter((x) => x.data.startsWith(poprzedniMiesiac) && czyTransakcjaJestWydatkiem(x)).map((x) => x.kwota))
  const stale = sumaKwot(miesieczne.filter((x) => czyTransakcjaJestWydatkiem(x) && (x.platnoscStalaId || x.rataId)).map((x) => x.kwota))
  const pelneMiesiace = [...new Set(transakcjePLN.filter(czyTransakcjaJestWydatkiem).map((x) => x.data.slice(0, 7)))].filter((x) => x < dzisiajIso().slice(0, 7))
  const sredniaMiesieczna = pelneMiesiace.length ? sumaKwot(transakcjePLN.filter((x) => czyTransakcjaJestWydatkiem(x) && pelneMiesiace.includes(x.data.slice(0, 7))).map((x) => x.kwota)) / pelneMiesiace.length : 0

  const zapiszPlanRat = async (zdarzenie: FormEvent) => {
    zdarzenie.preventDefault()
    const kwotaCalkowita = Number(formularzPlanu.kwotaCalkowita), liczbaRat = Number(formularzPlanu.liczbaRat)
    if (!formularzPlanu.nazwa.trim() || !formularzPlanu.kategoria.trim() || kwotaCalkowita <= 0 || !Number.isInteger(liczbaRat) || liczbaRat < 1) return
    const plan: PlanRat = { ...utworzMetadane(), nazwa: formularzPlanu.nazwa.trim(), kwotaCalkowita, liczbaRat, dataPierwszejRaty: formularzPlanu.dataPierwszejRaty, kategoria: formularzPlanu.kategoria.trim(), status: 'aktywny' }
    await repoPlanowRat.zapisz(plan); await repoRat.zapiszWiele(utworzRaty(plan)); ustawFormularzPlanuOtwarty(false)
  }
  const zapiszRate = async (zdarzenie: FormEvent) => {
    zdarzenie.preventDefault()
    if (!edytowanaRata) return
    const kwota = Number(formularzRaty.kwota), nadplata = Number(formularzRaty.nadplata)
    if (kwota < 0 || nadplata < 0) return
    const rata: Rata = { ...edytowanaRata, kwota, nadplata, status: formularzRaty.zaplacona ? 'zaplacona' : 'planowana', updatedAt: terazIso() }
    const ratyPoZapisie = rata.status === 'zaplacona'
      ? przeliczRatyPoNadplacie(ratyWybranegoPlanu, rata)
      : ratyWybranegoPlanu.map((pozycja) => pozycja.id === rata.id ? rata : pozycja)
    await repoRat.zapiszWiele(ratyPoZapisie)
    const plan = planyRat.find((pozycja) => pozycja.id === rata.planRatId)
    if (rata.status === 'zaplacona' && edytowanaRata.status !== 'zaplacona' && plan) await repoWydatkow.zapisz({ ...utworzMetadane(), opis: `${plan.nazwa} — rata ${rata.numer}`, kwota: rata.kwota + rata.nadplata, data: rata.data, kategoria: plan.kategoria, rataId: rata.id })
    if (plan && ratyPoZapisie.every((pozycja) => pozycja.status === 'zaplacona')) await repoPlanowRat.zapisz({ ...plan, status: 'splacony' })
    ustawEdytowanaRate(undefined)
  }
  const polaWydatku = [{ klucz: 'opis', etykieta: 'Opis', wymagane: true }, { klucz: 'rodzaj', etykieta: 'Rodzaj', typ: 'select' as const, wymagane: true, domyslnaWartosc: 'wydatek', opcje: [{ wartosc: 'wydatek', etykieta: 'Wydatek' }, { wartosc: 'przychod', etykieta: 'Przychód' }, { wartosc: 'transfer', etykieta: 'Transfer własny' }] }, { klucz: 'kwota', etykieta: 'Kwota', typ: 'kwota' as const, kluczWaluty: 'waluta', wymagane: true, min: 0.01, krok: 0.01 }, { klucz: 'data', etykieta: 'Data', typ: 'date' as const, wymagane: true }, { klucz: 'kategoria', etykieta: 'Kategoria', wymagane: true, podpowiedzi: propozycjeKategorii }, { klucz: 'kontoId', etykieta: 'Z konta / źródło', typ: 'select' as const, opcje: konta.filter((x) => x.aktywne).map((x) => ({ wartosc: x.id, etykieta: x.nazwa })) }, { klucz: 'kontoDoceloweId', etykieta: 'Na konto', typ: 'select' as const, opcje: konta.filter((x) => x.aktywne).map((x) => ({ wartosc: x.id, etykieta: x.nazwa })), widoczne: (f: Record<string, string>) => f.rodzaj === 'transfer' }]
  const zbudujPlatnoscStala = (f: Record<string, string>, e?: PlatnoscStala) => { const kwota = Number(f.kwota); return { ...(e ?? utworzMetadane()), nazwa: f.nazwa.trim(), rodzaj: (f.rodzaj || 'inna') as PlatnoscStala['rodzaj'], kwota, dzienMiesiaca: Math.min(31, Math.max(1, Number(f.dzienMiesiaca))), dataStartu: f.dataStartu || dzisiajIso(), kategoria: f.kategoria.trim(), aktywna: f.aktywna !== 'false' && f.aktywna !== 'nie', historiaKwot: e && e.kwota !== kwota ? [...(e.historiaKwot ?? []), { data: dzisiajIso(), kwota: e.kwota }] : e?.historiaKwot, updatedAt: terazIso() } as PlatnoscStala }

  return <div className="widok finanse">
    <NaglowekWidoku tytul="Finanse" opis="Cash flow, zobowiązania, budżety, Pule i wspólne rozliczenia." akcje={zakladka === 'kalendarz' ? undefined : <label className="pole-inline"><span>Miesiąc</span><input type="month" value={miesiac} onChange={(e) => e.target.value && ustawMiesiac(e.target.value)} /></label>} />
    <div className="segmenty finanse-zakladki" role="tablist" aria-label="Sekcje finansów">
      {ZAKLADKI.map((pozycja) => <button key={pozycja.id} type="button" role="tab" id={`finanse-zakladka-${pozycja.id}`} aria-controls="finanse-panel" aria-selected={zakladka === pozycja.id} className={zakladka === pozycja.id ? 'aktywny' : ''} onClick={() => wybierzZakladke(pozycja.id)}>{pozycja.etykieta}</button>)}
    </div>
    <div className="widok" id="finanse-panel" role="tabpanel" aria-labelledby={`finanse-zakladka-${zakladka}`}>
    {zakladka === 'przeglad' && <>
      <div className="podsumowanie-finansowe"><Karta><small>Bilans okresu</small><strong className={cashFlow.bilansBiezacy < 0 ? 'tekst-bledu' : ''}>{formatujKwote(cashFlow.bilansBiezacy)}</strong></Karta><Karta><small>Przychody</small><strong>{formatujKwote(cashFlow.przychody)}</strong></Karta><Karta><small>Zobowiązania</small><strong>{formatujKwote(cashFlow.zobowiazania)}</strong></Karta><Karta><small>Prognoza końca miesiąca</small><strong className={cashFlow.prognozowanyBilans < 0 ? 'tekst-bledu' : ''}>{formatujKwote(cashFlow.prognozowanyBilans)}</strong></Karta></div>
      <div className="podsumowanie-finansowe"><Karta><small>Wydano</small><strong>{formatujKwote(suma)}</strong></Karta><Karta><small>Zaplanowane</small><strong>{formatujKwote(planowane)}</strong></Karta><Karta><small>Limit</small><strong>{limit ? formatujKwote(limit) : 'brak'}</strong></Karta><Karta><small>Pozostało po planie</small><strong className={limit && sumaKwot([limit, -suma, -planowane]) < 0 ? 'tekst-bledu' : ''}>{limit ? formatujKwote(sumaKwot([limit, -suma, -planowane])) : '—'}</strong></Karta></div>
      <p className="finanse-uwaga">Bilans, prognoza, budżety i analizy dotyczą PLN. Pozostałe waluty są podsumowane oddzielnie, bez przeliczania kursów.</p>
      {podsumujWaluty(miesiac, wydatki).filter((podsumowanie) => podsumowanie.waluta !== 'PLN').map((podsumowanie) => <Karta key={podsumowanie.waluta}><h2>Transakcje {podsumowanie.waluta}</h2><p>Przychody: {formatujKwote(podsumowanie.przychody, podsumowanie.waluta)} · Wydatki: {formatujKwote(podsumowanie.wydatki, podsumowanie.waluta)} · Bilans: {formatujKwote(podsumowanie.bilans, podsumowanie.waluta)}</p></Karta>)}
      {czyDostepFinansowWspolnych('odczyt') && <div className="finanse-skroty">
        <Karta><h2>Pule</h2><p>Gromadź środki na cel i zapisuj wpłaty oraz wydatki lokalnie, bez uczestników.</p><Link className="przycisk" to="/finanse/pule">Otwórz Pule</Link></Karta>
        <Karta><h2>Wspólne rozliczenia</h2><p>Wspólne zakupy, wyjazdy i podział kosztów między osobami.</p><Link className="przycisk" to="/finanse/rozliczenia">Otwórz wspólne rozliczenia</Link></Karta>
      </div>}
      <Karta><h2>Lekkie analizy</h2><div className="statystyki-mini"><span><strong>{formatujKwote(sumaKwot([suma, -wydatkiPoprzednie]))}</strong>zmiana vs poprzedni miesiąc</span><span><strong>{formatujKwote(stale)} / {formatujKwote(Math.max(0, sumaKwot([suma, -stale])))}</strong>stałe / zmienne</span><span><strong>{formatujKwote(sredniaMiesieczna)}</strong>średnia pełnych miesięcy</span></div></Karta>
      {wykorzystanieBudzetow.length > 0 && <KartaBudzetow wykorzystanie={wykorzystanieBudzetow} />}
      {kategorie.length > 0 && <Karta><h2>Wydatki według kategorii</h2><div className="wykres-kategorii">{kategorie.map(([nazwa, kwota]) => <div key={nazwa}><div><span>{nazwa}</span><strong>{kwota.toFixed(2)} zł</strong></div><span className="wykres-kategorii__tor"><span style={{ width: `${Math.max(3, (kwota / suma) * 100)}%` }} /></span></div>)}</div></Karta>}
    </>}
    {zakladka === 'kalendarz' && <KalendarzFinansow miesiac={miesiac} zmienMiesiac={ustawMiesiac} zrodla={zrodlaKalendarza} />}
    {zakladka === 'transakcje' && <>
      <WidokRejestru tytul="Transakcje" opis="Przychody, wydatki i transfery w jednym rejestrze." etykietaDodawania="Dodaj transakcję" dane={wydatki} repozytorium={repoWydatkow} pola={polaWydatku} zbuduj={(f, e) => ({ ...(e ?? utworzMetadane()), opis: f.opis.trim(), ...przygotujKwoteTransakcji(f.kwota, f.waluta || 'PLN', e), data: f.data || dzisiajIso(), kategoria: f.kategoria.trim(), rodzaj: (f.rodzaj || 'wydatek') as Wydatek['rodzaj'], kontoId: f.kontoId || undefined, kontoDoceloweId: f.rodzaj === 'transfer' ? f.kontoDoceloweId || undefined : undefined, updatedAt: terazIso() } as Wydatek)} etykieta={(x) => x.opis} szczegoly={(x) => <><strong>{formatujKwote(x.kwota, x.waluta ?? 'PLN')}</strong><Znacznik>{x.rodzaj ?? 'wydatek'}</Znacznik><Znacznik>{x.kategoria}</Znacznik><span>{x.data}</span>{x.kontoId && <span>{konta.find((k) => k.id === x.kontoId)?.nazwa}{x.kontoDoceloweId ? ` → ${konta.find((k) => k.id === x.kontoDoceloweId)?.nazwa}` : ''}</span>}</>} />
    </>}
    {zakladka === 'zobowiazania' && <>
      <WidokRejestru tytul="Płatności stałe i subskrypcje" opis="Czynsz, subskrypcje i inne miesięczne zobowiązania." etykietaDodawania="Dodaj płatność stałą" dane={platnosciStale} repozytorium={repoPlatnosciStalych} pola={[{ klucz: 'nazwa', etykieta: 'Nazwa', wymagane: true }, { klucz: 'rodzaj', etykieta: 'Rodzaj', typ: 'select', domyslnaWartosc: 'inna', opcje: [{ wartosc: 'subskrypcja', etykieta: 'Subskrypcja' }, { wartosc: 'inna', etykieta: 'Inne zobowiązanie' }] }, { klucz: 'kwota', etykieta: 'Kwota', typ: 'kwota', wymagane: true, min: 0.01, krok: 0.01 }, { klucz: 'dzienMiesiaca', etykieta: 'Dzień miesiąca', typ: 'number', wymagane: true, min: 1, krok: 1 }, { klucz: 'dataStartu', etykieta: 'Od kiedy', typ: 'date', wymagane: true }, { klucz: 'kategoria', etykieta: 'Kategoria', wymagane: true, podpowiedzi: propozycjeKategorii }, { klucz: 'aktywna', etykieta: 'Status', typ: 'select', wymagane: true, domyslnaWartosc: 'tak', opcje: [{ wartosc: 'tak', etykieta: 'Aktywna' }, { wartosc: 'nie', etykieta: 'Wstrzymana' }] }]} zbuduj={zbudujPlatnoscStala} etykieta={(x) => x.nazwa} szczegoly={(x) => <><strong>{formatujKwote(x.kwota)}</strong><Znacznik>{x.rodzaj ?? 'inne zobowiązanie'}</Znacznik><Znacznik>{x.kategoria}</Znacznik><span>{x.dzienMiesiaca}. dzień miesiąca · {formatujKwote(x.kwota * 12)} rocznie</span>{x.historiaKwot?.at(-1) && x.historiaKwot.at(-1)!.kwota < x.kwota && <Znacznik wariant="ostrzezenie">Wzrost z {formatujKwote(x.historiaKwot.at(-1)!.kwota)}</Znacznik>}<Znacznik>{x.aktywna ? 'aktywna' : 'wstrzymana'}</Znacznik></>} akcje={(x) => x.aktywna && !wydatki.some((wydatek) => wydatek.data.startsWith(miesiac) && wydatek.platnoscStalaId === x.id) ? <button type="button" className="przycisk przycisk--drugorzedny" onClick={() => void zaksiegujPlatnoscStalaPrzezRejestr(x, miesiac, repoWydatkow)}>Zaksięguj</button> : undefined} />
      <RejestrSubskrypcji dane={platnosciStale.filter((platnosc) => platnosc.rodzaj === 'subskrypcja')} repozytorium={repoPlatnosciStalych} zbuduj={zbudujPlatnoscStala} />
      <section className="widok"><NaglowekWidoku tytul="Zakupy na raty" opis="Raty są wyliczane automatycznie; każdą możesz później zmienić." akcje={<button className="przycisk przycisk--glowny" type="button" onClick={() => ustawFormularzPlanuOtwarty(true)}><Plus aria-hidden="true" />Dodaj zakup na raty</button>} />
      {planyRat.length === 0 ? <PustyStan tytul="Nie masz jeszcze zakupów na raty" opis="Dodaj zakup, aby śledzić kolejne raty i płatności." akcja={<button className="przycisk przycisk--glowny" type="button" onClick={() => ustawFormularzPlanuOtwarty(true)}><Plus aria-hidden="true" />Dodaj zakup na raty</button>} /> : <div className="lista-rekordow">{planyRat.map((plan) => { const ratyPlanu = raty.filter((rata) => rata.planRatId === plan.id).sort((a, b) => a.numer - b.numer), planowaneRaty = ratyPlanu.filter((rata) => rata.status === 'planowana'), pozostalo = planowaneRaty.reduce((wynik, rata) => wynik + rata.kwota + rata.nadplata, 0), nastepna = planowaneRaty[0], koniec = planowaneRaty.at(-1); return <article className="rekord" key={plan.id}><div className="rekord__tresc"><h3>{plan.nazwa}</h3><div className="rekord__szczegoly"><strong>Pozostało: {formatujKwote(pozostalo)}</strong><Znacznik>{plan.kategoria}</Znacznik><span>{ratyPlanu.filter((rata) => rata.status === 'zaplacona').length}/{plan.liczbaRat} rat spłaconych</span>{nastepna && <span>Następna: {formatujKwote(nastepna.kwota + nastepna.nadplata)} · {nastepna.data}</span>}{koniec && <span>Planowany koniec: {koniec.data}</span>}</div></div><div className="rekord__akcje"><button className="przycisk przycisk--drugorzedny" type="button" onClick={() => ustawWybranyPlanId(plan.id)}><Edit3 aria-hidden="true" />Raty</button></div></article> })}</div>}
      </section>
    </>}
    {zakladka === 'budzety' && <>
      {wykorzystanieBudzetow.length > 0 && <KartaBudzetow wykorzystanie={wykorzystanieBudzetow} />}
      <WidokRejestru tytul="Budżety" opis="Limity kategorii lub całego okresu." etykietaDodawania="Dodaj budżet" dane={budzety} repozytorium={repoBudzetow} pola={[{ klucz: 'nazwa', etykieta: 'Nazwa', wymagane: true }, { klucz: 'kategoria', etykieta: 'Kategoria (opcjonalna)', podpowiedzi: propozycjeKategorii }, { klucz: 'okres', etykieta: 'Miesiąc', wymagane: true, podpowiedz: 'YYYY-MM' }, { klucz: 'limit', etykieta: 'Limit', typ: 'kwota', wymagane: true, min: 0.01, krok: 0.01 }]} zbuduj={(f, e) => ({ ...(e ?? utworzMetadane()), nazwa: f.nazwa.trim(), kategoria: f.kategoria || undefined, okres: f.okres, limit: Number(f.limit), updatedAt: terazIso() } as Budzet)} etykieta={(x) => x.nazwa} szczegoly={(x) => <><strong>{formatujKwote(x.limit)}</strong><span>{x.okres}</span>{x.kategoria && <Znacznik>{x.kategoria}</Znacznik>}</>} />
    </>}
    {zakladka === 'konta' && <>
      <WidokRejestru tytul="Konta i portfele" opis="Źródła środków używane przez transakcje i transfery." etykietaDodawania="Dodaj konto" dane={konta} repozytorium={repoKont} pola={[{ klucz: 'nazwa', etykieta: 'Nazwa', wymagane: true }, { klucz: 'typ', etykieta: 'Typ', typ: 'select', wymagane: true, opcje: [{ wartosc: 'gotowka', etykieta: 'Gotówka' }, { wartosc: 'konto', etykieta: 'Konto' }, { wartosc: 'karta_portfel', etykieta: 'Karta / portfel' }] }, { klucz: 'aktywne', etykieta: 'Stan', typ: 'select', wymagane: true, opcje: [{ wartosc: 'true', etykieta: 'Aktywne' }, { wartosc: 'false', etykieta: 'Nieaktywne' }] }]} zbuduj={(f, e) => ({ ...(e ?? utworzMetadane()), nazwa: f.nazwa.trim(), typ: (f.typ || 'konto') as KontoFinansowe['typ'], aktywne: f.aktywne !== 'false', updatedAt: terazIso() })} etykieta={(x) => x.nazwa} szczegoly={(x) => <><Znacznik>{x.typ.replace('_', ' / ')}</Znacznik><span>{x.aktywne ? 'aktywne' : 'nieaktywne'}</span></>} />
    </>}
    </div>
    {formularzPlanuOtwarty && <Modal tytul="Dodaj zakup na raty" zamknij={() => ustawFormularzPlanuOtwarty(false)}><form className="formularz" onSubmit={zapiszPlanRat}><label className="pole pole--pelne"><span>Opis zakupu *</span><input required value={formularzPlanu.nazwa} onChange={(e) => ustawFormularzPlanu({ ...formularzPlanu, nazwa: e.target.value })} /></label><PoleKwoty etykieta="Kwota końcowa" wymagane min={0.01} krok={0.01} modelLiczbowy wartosc={formularzPlanu.kwotaCalkowita} zmien={(wartosc) => ustawFormularzPlanu({ ...formularzPlanu, kwotaCalkowita: wartosc })} /><PoleLiczbowe etykieta="Liczba rat" wymagane min={1} krok={1} wartosc={formularzPlanu.liczbaRat} zmien={(wartosc) => ustawFormularzPlanu({ ...formularzPlanu, liczbaRat: wartosc })} /><PoleDaty etykieta="Pierwsza rata" wymagane  wartosc={formularzPlanu.dataPierwszejRaty} zmien={(wartosc) => ustawFormularzPlanu({ ...formularzPlanu, dataPierwszejRaty: wartosc })} /><PoleAutouzupelniania etykieta="Kategoria" wymagane propozycje={propozycjeKategorii} wartosc={formularzPlanu.kategoria} zmien={(wartosc) => ustawFormularzPlanu({ ...formularzPlanu, kategoria: wartosc })} /><div className="akcje-formularza pole--pelne"><button className="przycisk przycisk--drugorzedny" type="button" onClick={() => ustawFormularzPlanuOtwarty(false)}>Anuluj</button><button className="przycisk przycisk--glowny" type="submit">Utwórz raty</button></div></form></Modal>}
    {wybranyPlan && <Modal tytul={`Raty: ${wybranyPlan.nazwa}`} zamknij={() => ustawWybranyPlanId(undefined)}><div className="lista-rekordow">{ratyWybranegoPlanu.map((rata) => <article className="rekord" key={rata.id}><div className="rekord__tresc"><h3>Rata {rata.numer}</h3><div className="rekord__szczegoly"><strong>{formatujKwote(rata.kwota)}</strong><span>{rata.data}</span>{rata.nadplata > 0 && <Znacznik>Nadpłata: {formatujKwote(rata.nadplata)}</Znacznik>}<Znacznik>{rata.status === 'zaplacona' ? 'opłacona' : 'planowana'}</Znacznik></div></div><button className="przycisk-ikona" type="button" title="Edytuj ratę" onClick={() => { ustawEdytowanaRate(rata); ustawFormularzRaty({ kwota: String(rata.kwota), nadplata: String(rata.nadplata), zaplacona: rata.status === 'zaplacona' }) }}><Edit3 aria-hidden="true" /></button></article>)}</div></Modal>}
    {edytowanaRata && <Modal tytul={`Edytuj ratę ${edytowanaRata.numer}`} zamknij={() => ustawEdytowanaRate(undefined)}><form className="formularz" onSubmit={zapiszRate}><div><PoleKwoty etykieta="Wysokość raty" wymagane min={0} krok={0.01} modelLiczbowy wartosc={formularzRaty.kwota} zmien={(wartosc) => ustawFormularzRaty({ ...formularzRaty, kwota: wartosc })} /></div><div><PoleKwoty etykieta="Nadpłata" wymagane min={0} krok={0.01} modelLiczbowy wartosc={formularzRaty.nadplata} zmien={(wartosc) => ustawFormularzRaty({ ...formularzRaty, nadplata: wartosc })} /><small>Nadpłata obniży równo kolejne nieopłacone raty.</small></div><label className="pole pole-checkbox pole--pelne"><input type="checkbox" checked={formularzRaty.zaplacona} onChange={(e) => ustawFormularzRaty({ ...formularzRaty, zaplacona: e.target.checked })} /><span>Rata opłacona</span></label><div className="akcje-formularza pole--pelne"><button className="przycisk przycisk--drugorzedny" type="button" onClick={() => ustawEdytowanaRate(undefined)}>Anuluj</button><button className="przycisk przycisk--glowny" type="submit">Zapisz ratę</button></div></form></Modal>}
  </div>
}
