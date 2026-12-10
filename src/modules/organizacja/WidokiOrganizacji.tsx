import { useState } from 'react'
import { Check, Clock3, CreditCard, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { WidokRejestru } from '../../components/WidokRejestru'
import { Karta, Komunikat, Modal, NaglowekWidoku, PustyStan, Znacznik } from '../../components/Interfejs'
import { MenuAkcji } from '../../components/MenuAkcji'
import { dzisiajIso, terazIso, utworzMetadane } from '../../domain/fabryki'
import type { DziennikNawyku, ListaZakupow, Miejsce, Nawyk, PlatnoscRachunku, PozycjaZakupow, Przypomnienie, Rachunek, Zadanie } from '../../domain/typy'
import { useRepozytorium } from '../../hooks/useRepozytorium'
import { podsumowanieRegularnosciNawyku, statystykaNawyku } from '../../services/NawykiService'
import { nastepnaData } from '../../services/PowtarzanieService'
import { aktywnePrzypomnienia, czasUruchomienia, nadchodzacePrzypomnienia, odroczPrzypomnienie, zakonczPrzypomnienie, zapiszPowiazanePrzypomnienie } from '../../services/PrzypomnieniaService'
import { ukonczZadanie, utworzZadanie } from '../../services/ZadaniaService'
import { przygotujWydatekZeZrodla } from '../../services/FinanseService'
import { pobierzSprawyWedlugMiejsca } from '../../services/MiejscaService'
import { PanelZakladki, Zakladki } from '../../components/Zakladki'
import { useZakladkaZAdresu } from '../../hooks/useZakladkaZAdresu'
import { NAZWY_MODULOW } from '../../domain/nazwyModulow'
import { sciezkaDlaSourceRef } from '../../platform/trasy'

function mnoznikIlosci(ilosc: string): number {
  const wartosc = ilosc.trim().replace(',', '.')
  return /^\d+(?:\.\d+)?$/.test(wartosc) ? Number(wartosc) : 1
}

const ZAKLADKI_PRZYPOMNIEN = [
  { id: 'reakcja', etykieta: 'Do reakcji' }, { id: 'nadchodzace', etykieta: 'Nadchodzące' }, { id: 'wszystkie', etykieta: 'Wszystkie' },
] as const

const formatCzasuPrzypomnienia = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Źródło przypomnienia jako nazwa modułu z odnośnikiem, zamiast technicznego identyfikatora. */
function ZrodloPrzypomnienia({ element }: { element: Przypomnienie }) {
  if (!element.zrodlo) return <span>samodzielne</span>
  return <Link to={sciezkaDlaSourceRef(element.zrodlo, element.id)}>{NAZWY_MODULOW[element.zrodlo.typ] ?? 'Źródło'}</Link>
}

export function WidokPrzypomnien() {
  const [parametryAdresu] = useSearchParams()
  const { dane, repozytorium } = useRepozytorium('przypomnienia')
  const aktywne = aktywnePrzypomnienia(dane)
  const nadchodzace = nadchodzacePrzypomnienia(dane)
  const [zakladka, wybierzZakladke] = useZakladkaZAdresu(ZAKLADKI_PRZYPOMNIEN, parametryAdresu.has('element') ? 'wszystkie' : 'reakcja')
  const zakladki = ZAKLADKI_PRZYPOMNIEN.map((pozycja) => ({ ...pozycja, etykieta: pozycja.id === 'reakcja' && aktywne.length ? `${pozycja.etykieta} (${aktywne.length})` : pozycja.id === 'nadchodzace' && nadchodzace.length ? `${pozycja.etykieta} (${nadchodzace.length})` : pozycja.etykieta }))
  const zakoncz = async (element: Przypomnienie) => {
    const wynik = zakonczPrzypomnienie(element)
    if (wynik.nastepne) await repozytorium.zapiszWiele([wynik.wykonane, wynik.nastepne])
    else await repozytorium.zapisz(wynik.wykonane)
  }
  const czas = (element: Przypomnienie) => { const data = czasUruchomienia(element); return data ? formatCzasuPrzypomnienia.format(data) : 'bez czasu' }
  return <div className="widok">
    <NaglowekWidoku tytul="Przypomnienia" opis="Wspólne przypomnienia wszystkich modułów: co wymaga reakcji teraz i co nadchodzi w ciągu tygodnia." />
    <Zakladki zakladki={zakladki} aktywna={zakladka} wybierz={wybierzZakladke} etykieta="Sekcje przypomnień" idPanelu="przypomnienia-panel" />
    <PanelZakladki idPanelu="przypomnienia-panel" aktywna={zakladka}>
    {zakladka === 'reakcja' && (aktywne.length === 0
      ? <PustyStan tytul="Nic nie wymaga reakcji" opis={nadchodzace.length ? `W ciągu tygodnia czeka ${nadchodzace.length} przypomnień.` : 'Nie masz zaplanowanych przypomnień na najbliższy tydzień.'} akcja={nadchodzace.length ? <button type="button" className="przycisk" onClick={() => wybierzZakladke('nadchodzace')}>Pokaż nadchodzące</button> : undefined} />
      : <div className="lista-rekordow">{aktywne.map((element) => <article className="rekord" key={element.id}><div className="rekord__tresc"><h3>{element.tytul}</h3><div className="rekord__szczegoly"><Znacznik wariant={element.priorytet === 'krytyczny' ? 'blad' : element.priorytet === 'wysoki' ? 'ostrzezenie' : 'neutralny'}>{element.priorytet}</Znacznik><span>{czas(element)}</span><ZrodloPrzypomnienia element={element} /></div></div><div className="rekord__akcje"><button type="button" className="przycisk przycisk--maly" onClick={() => repozytorium.zapisz(odroczPrzypomnienie(element, 15))}><Clock3 aria-hidden="true" />15 min</button><button type="button" className="przycisk przycisk--maly" onClick={() => repozytorium.zapisz(odroczPrzypomnienie(element, 60))}>1 godz.</button><button type="button" className="przycisk-ikona przycisk-ikona--sukces" title="Zrobione" onClick={() => zakoncz(element)}><Check aria-hidden="true" /></button></div></article>)}</div>)}
    {zakladka === 'nadchodzace' && (nadchodzace.length === 0
      ? <PustyStan tytul="Brak przypomnień w tym tygodniu" opis="Przypomnienia na najbliższe 7 dni pojawią się tutaj." />
      : <Karta><div className="lista-kompaktowa">{nadchodzace.map((element) => <div key={element.id}><div><strong>{element.tytul}</strong><small>{czas(element)} · <ZrodloPrzypomnienia element={element} /></small></div></div>)}</div></Karta>)}
    {zakladka === 'wszystkie' && <WidokRejestru
      poziomNaglowka={2}
      tytul="Wszystkie przypomnienia"
      opis="Absolutne, względne i cykliczne. Powiadomienia systemowe nie są gwarantowane po całkowitym zamknięciu aplikacji."
      etykietaDodawania="Nowe przypomnienie"
      dane={dane}
      repozytorium={repozytorium}
      wybranyElementId={parametryAdresu.get('element') ?? undefined}
      pola={[
        { klucz: 'tytul', etykieta: 'Treść', wymagane: true },
        { klucz: 'typ', etykieta: 'Typ', typ: 'select', wymagane: true, opcje: [{ wartosc: 'absolutne', etykieta: 'Absolutne' }, { wartosc: 'wzgledne', etykieta: 'Względne do czasu źródła' }, { wartosc: 'cykliczne', etykieta: 'Cykliczne' }] },
        { klucz: 'czas', etykieta: 'Czas / czas źródła', typ: 'text', wymagane: true, podpowiedz: 'YYYY-MM-DDTHH:mm:ss' },
        { klucz: 'przesuniecieMin', etykieta: 'Minut wcześniej (względne)', typ: 'number', min: 0 },
        { klucz: 'priorytet', etykieta: 'Priorytet', typ: 'select', wymagane: true, opcje: [{ wartosc: 'niski', etykieta: 'Niski' }, { wartosc: 'normalny', etykieta: 'Normalny' }, { wartosc: 'wysoki', etykieta: 'Wysoki' }, { wartosc: 'krytyczny', etykieta: 'Krytyczny' }] },
        { klucz: 'stan', etykieta: 'Stan', typ: 'select', wymagane: true, opcje: [{ wartosc: 'nowe', etykieta: 'Nowe' }, { wartosc: 'dostarczone', etykieta: 'Dostarczone' }, { wartosc: 'odroczone', etykieta: 'Odroczone' }, { wartosc: 'wykonane', etykieta: 'Wykonane' }, { wartosc: 'pominiete', etykieta: 'Pominięte' }, { wartosc: 'eskalowane', etykieta: 'Eskalowane' }] },
        { klucz: 'eskalacja', etykieta: 'Eskalacja', typ: 'select', wymagane: true, opcje: [{ wartosc: 'false', etykieta: 'Nie' }, { wartosc: 'true', etykieta: 'Tak' }] },
        { klucz: 'powtarzanieTyp', etykieta: 'Reguła cykliczna', typ: 'select', opcje: [{ wartosc: 'brak', etykieta: 'Brak' }, { wartosc: 'codziennie', etykieta: 'Codziennie' }, { wartosc: 'tygodniowo', etykieta: 'Tygodniowo' }, { wartosc: 'miesiecznie', etykieta: 'Miesięcznie' }, { wartosc: 'rocznie', etykieta: 'Rocznie' }] },
      ]}
      zbuduj={(formularz, istniejacy) => ({ ...(istniejacy ?? utworzMetadane()), tytul: formularz.tytul.trim(), typ: (formularz.typ || 'absolutne') as Przypomnienie['typ'], czas: formularz.czas || undefined, przesuniecieMin: formularz.przesuniecieMin ? Number(formularz.przesuniecieMin) : undefined, priorytet: (formularz.priorytet || 'normalny') as Przypomnienie['priorytet'], stan: (formularz.stan || 'nowe') as Przypomnienie['stan'], eskalacja: formularz.eskalacja === 'true', powtarzanie: formularz.powtarzanieTyp && formularz.powtarzanieTyp !== 'brak' ? { typ: formularz.powtarzanieTyp as NonNullable<Przypomnienie['powtarzanie']>['typ'], coIle: 1, dataStartu: formularz.czas?.slice(0, 10) } : undefined, odroczoneDo: istniejacy?.odroczoneDo, updatedAt: terazIso() })}
      etykieta={(element) => element.tytul}
      szczegoly={(element) => <><Znacznik wariant={element.stan === 'wykonane' ? 'sukces' : element.priorytet === 'krytyczny' ? 'blad' : 'neutralny'}>{element.stan}</Znacznik><span>{czas(element)}</span><span>Priorytet: {element.priorytet}</span><ZrodloPrzypomnienia element={element} />{element.eskalacja && <Znacznik wariant="ostrzezenie">eskalacja</Znacznik>}</>}
    />}
    </PanelZakladki>
  </div>
}

export function WidokNawykow() {
  const { dane: nawyki, repozytorium } = useRepozytorium('nawyki')
  const { dane: wpisy, repozytorium: repoWpisow } = useRepozytorium('dziennikNawykow')
  const { dane: cele } = useRepozytorium('cele')
  const dzisiaj = dzisiajIso()
  const zapiszWpis = async (nawyk: Nawyk, status: DziennikNawyku['status']) => {
    const istniejacy = wpisy.find((wpis) => wpis.nawykId === nawyk.id && wpis.data === dzisiaj)
    const powodPominiecia = status === 'pominieta' ? window.prompt('Powód pominięcia (opcjonalnie)') || undefined : undefined
    await repoWpisow.zapisz({ ...(istniejacy ?? utworzMetadane(`${nawyk.id}:${dzisiaj}`)), nawykId: nawyk.id, data: dzisiaj, status, powodPominiecia, updatedAt: terazIso() })
  }
  return <div className="widok">
    <NaglowekWidoku tytul="Nawyki" opis="Regularność bez karania za pojedynczą przerwę. Możesz zapisać pełną albo minimalną wersję." />
    <div className="siatka-kart-modulow">{nawyki.filter((x) => x.aktywny).map((nawyk) => {
      const wpis = wpisy.find((x) => x.nawykId === nawyk.id && x.data === dzisiaj)
      const tydzien = statystykaNawyku(nawyk, wpisy, dzisiaj, 7)
      const miesiac = statystykaNawyku(nawyk, wpisy, dzisiaj, 30)
      const regularnosc = podsumowanieRegularnosciNawyku(nawyk, wpisy, dzisiaj)
      return <Karta key={nawyk.id}><div className="naglowek-karty"><div><h3>{nawyk.nazwa}</h3><p>{nawyk.oknoOd && nawyk.oknoDo ? `Okno ${nawyk.oknoOd}–${nawyk.oknoDo}` : 'Elastyczne okno'}</p></div><Znacznik wariant={wpis ? 'sukces' : 'neutralny'}>{wpis?.status ?? 'czeka'}</Znacznik></div>{nawyk.celId && <p>Cel: {cele.find((x) => x.id === nawyk.celId)?.nazwa ?? 'nieznany'}</p>}<div className="statystyki-mini"><span><strong>{tydzien.regularnosc}%</strong>7 dni</span><span><strong>{miesiac.regularnosc}%</strong>30 dni</span><span><strong>{regularnosc.aktualnaSeria}/{regularnosc.najlepszaSeria}</strong>seria</span></div><div aria-label="Heatmapa ostatnich 30 dni" className="heatmapa-nawyku">{regularnosc.daty.slice(-30).map((data) => <span key={data} title={data} className={regularnosc.wykonane.has(data) ? 'heatmapa-nawyku__dzien heatmapa-nawyku__dzien--wykonany' : 'heatmapa-nawyku__dzien'} />)}</div><p className="tekst-pomocniczy">Trend: {regularnosc.trend.replace('_', ' ')}</p>{wpis?.powodPominiecia && <p>Powód pominięcia: {wpis.powodPominiecia}</p>}{nawyk.minimalnaWersja && <p>Minimum: {nawyk.minimalnaWersja}</p>}<div className="akcje-karty"><button type="button" className="przycisk przycisk--maly" onClick={() => zapiszWpis(nawyk, 'pelna')}>Pełna</button><button type="button" className="przycisk przycisk--maly" onClick={() => zapiszWpis(nawyk, 'minimalna')}>Minimalna</button><button type="button" className="przycisk przycisk--tekstowy" onClick={() => zapiszWpis(nawyk, 'pominieta')}>Pomiń</button></div></Karta>
    })}</div>
    <WidokRejestru
      poziomNaglowka={2}
      tytul="Definicje nawyków"
      opis="Częstotliwość, okna czasowe i minimalna wersja na słabszy dzień."
      etykietaDodawania="Nowy nawyk"
      dane={nawyki}
      repozytorium={repozytorium}
      pola={[
        { klucz: 'nazwa', etykieta: 'Nazwa', wymagane: true },
        { klucz: 'czestotliwosc', etykieta: 'Częstotliwość', typ: 'select', wymagane: true, opcje: [{ wartosc: 'codziennie', etykieta: 'Codziennie' }, { wartosc: 'dni_robocze', etykieta: 'Dni robocze' }, { wartosc: 'wybrane_dni', etykieta: 'Wybrane dni' }, { wartosc: 'x_tygodniowo', etykieta: 'X razy w tygodniu' }, { wartosc: 'interwal', etykieta: 'Interwał' }] },
        { klucz: 'dniTygodnia', etykieta: 'Dni tygodnia (0–6)', podpowiedz: 'np. 1, 3, 5' },
        { klucz: 'razyWTygodniu', etykieta: 'Razy w tygodniu', typ: 'number', min: 1 },
        { klucz: 'interwalDni', etykieta: 'Interwał dni', typ: 'number', min: 1 },
        { klucz: 'oknoOd', etykieta: 'Okno od', typ: 'time' },
        { klucz: 'oknoDo', etykieta: 'Okno do', typ: 'time' },
        { klucz: 'preferowanyCzas', etykieta: 'Preferowana godzina', typ: 'time' },
        { klucz: 'minimalnaWersja', etykieta: 'Minimalna wersja' },
        { klucz: 'celId', etykieta: 'Powiązany cel', typ: 'select', opcje: cele.map((x) => ({ wartosc: x.id, etykieta: x.nazwa })) },
        { klucz: 'aktywny', etykieta: 'Stan', typ: 'select', wymagane: true, opcje: [{ wartosc: 'true', etykieta: 'Aktywny' }, { wartosc: 'false', etykieta: 'Nieaktywny' }] },
      ]}
      zbuduj={(formularz, istniejacy) => ({ ...(istniejacy ?? utworzMetadane()), nazwa: formularz.nazwa.trim(), czestotliwosc: (formularz.czestotliwosc || 'codziennie') as Nawyk['czestotliwosc'], dniTygodnia: formularz.dniTygodnia.split(',').map(Number).filter((x) => x >= 0 && x <= 6), razyWTygodniu: formularz.razyWTygodniu ? Number(formularz.razyWTygodniu) : undefined, interwalDni: formularz.interwalDni ? Number(formularz.interwalDni) : undefined, oknoOd: formularz.oknoOd || undefined, oknoDo: formularz.oknoDo || undefined, preferowanyCzas: formularz.preferowanyCzas || undefined, minimalnaWersja: formularz.minimalnaWersja || undefined, celId: formularz.celId || undefined, aktywny: formularz.aktywny !== 'false', updatedAt: terazIso() })}
      etykieta={(nawyk) => nawyk.nazwa}
      szczegoly={(nawyk) => <><Znacznik wariant={nawyk.aktywny ? 'sukces' : 'neutralny'}>{nawyk.aktywny ? 'aktywny' : 'nieaktywny'}</Znacznik><span>{nawyk.czestotliwosc.replaceAll('_', ' ')}</span>{nawyk.razyWTygodniu && <span>Cel tygodniowy: {nawyk.razyWTygodniu} razy</span>}{nawyk.celId && <span>Cel: {cele.find((x) => x.id === nawyk.celId)?.nazwa ?? 'nieznany'}</span>}{nawyk.oknoOd && <span>{nawyk.oknoOd}–{nawyk.oknoDo}</span>}{nawyk.minimalnaWersja && <span>Minimum: {nawyk.minimalnaWersja}</span>}</>}
    />
  </div>
}

export function WidokZakupow() {
  const [parametry] = useSearchParams()
  const { dane: listy, repozytorium: repoList } = useRepozytorium('listyZakupow')
  const { dane: pozycje, repozytorium: repoPozycji } = useRepozytorium('pozycjeZakupow')
  const { dane: wydatki, repozytorium: repoWydatkow } = useRepozytorium('wydatki')
  const [aktywnaId, ustawAktywnaId] = useState<string>()
  const [listaModal, ustawListaModal] = useState<ListaZakupow | null>()
  const [komunikatZakupow, ustawKomunikatZakupow] = useState('')
  const [edytowanaPozycja, ustawEdytowanaPozycja] = useState<{ pozycja: PozycjaZakupow; ilosc: string; cena: string }>()
  const aktywna = listy.find((lista) => lista.id === aktywnaId)
    ?? listy.find((lista) => lista.id === parametry.get('element'))
    ?? listy.find((lista) => lista.aktywna)
    ?? listy[0]
  const elementy = pozycje.filter((pozycja) => pozycja.listaId === aktywna?.id).sort((a, b) => Number(a.kupione) - Number(b.kupione))
  const sumaPlanowana = elementy.reduce((suma, pozycja) => suma + (pozycja.cenaPlanowana ?? 0) * mnoznikIlosci(pozycja.ilosc), 0)
  const sumaRzeczywista = elementy.reduce((suma, pozycja) => suma + (pozycja.cenaRzeczywista ?? 0) * mnoznikIlosci(pozycja.ilosc), 0)
  const zapiszJakoWydatek = async () => {
    if (!aktywna || sumaRzeczywista <= 0) return
    const wydatek = przygotujWydatekZeZrodla(wydatki, { kwota: sumaRzeczywista, data: dzisiajIso(), kategoria: 'Zakupy', opis: aktywna.nazwa, powiazanie: { typ: 'zakupy', id: aktywna.id } })
    if (!wydatek) return ustawKomunikatZakupow('Ta lista została już zaksięgowana.')
    await repoWydatkow.zapisz(wydatek)
    ustawKomunikatZakupow('Lista została zaksięgowana w Finansach. Powiązanie ze źródłem zapisano.')
  }

  const skopiujListe = async () => {
    if (!aktywna) return
    const nowa: ListaZakupow = { ...aktywna, ...utworzMetadane(), nazwa: `${aktywna.nazwa} — kopia`, aktywna: true }
    await repoList.zapisz(nowa)
    await repoPozycji.zapiszWiele(elementy.map((x) => ({ ...x, ...utworzMetadane(), listaId: nowa.id, kupione: false, cenaRzeczywista: undefined })))
    ustawAktywnaId(nowa.id)
  }

  return <div className="widok">
    <NaglowekWidoku tytul="Zakupy" opis="Wiele list, ilości, kategorie, sklep i opcjonalny budżet." akcje={<button type="button" className="przycisk przycisk--glowny" onClick={() => ustawListaModal({ ...utworzMetadane(), nazwa: '', aktywna: true })}><Plus aria-hidden="true" />Nowa lista</button>} />
    {komunikatZakupow && <Komunikat typ="sukces">{komunikatZakupow}</Komunikat>}
    {listy.length === 0 ? <PustyStan tytul="Brak list zakupów" opis="Utwórz pierwszą listę, aby szybko dodawać pozycje." akcja={<button type="button" className="przycisk przycisk--glowny" onClick={() => ustawListaModal({ ...utworzMetadane(), nazwa: '', aktywna: true })}>Utwórz listę</button>} /> : <>
      <div className="zakladki-list">{listy.map((lista) => <button type="button" className={lista.id === aktywna?.id ? 'aktywna' : ''} onClick={() => ustawAktywnaId(lista.id)} key={lista.id}>{lista.nazwa}<small>{pozycje.filter((x) => x.listaId === lista.id && !x.kupione).length}</small></button>)}</div>
      {aktywna && <Karta klasa="lista-zakupow-karta">
        <div className="naglowek-karty"><div><h2>{aktywna.nazwa}</h2><p>{[aktywna.sklep, aktywna.lokalizacja, aktywna.budzet ? `budżet ${aktywna.budzet.toFixed(2)} zł` : ''].filter(Boolean).join(' · ') || 'Bez dodatkowych ustawień'}</p><p>Plan: {sumaPlanowana.toFixed(2)} zł · wydano: {sumaRzeczywista.toFixed(2)} zł{aktywna.budzet ? ` · pozostało ${(aktywna.budzet - sumaRzeczywista).toFixed(2)} zł (${Math.round((sumaRzeczywista / aktywna.budzet) * 100)}%)` : ''}</p></div>
          <MenuAkcji etykieta={`Akcje listy ${aktywna.nazwa}`} pozycje={[
            { etykieta: 'Edytuj listę', akcja: () => ustawListaModal(aktywna) },
            { etykieta: 'Utwórz na podstawie tej listy', akcja: () => void skopiujListe() },
            { etykieta: 'Zapisz jako wydatek', akcja: () => void zapiszJakoWydatek(), niedostepna: sumaRzeczywista <= 0 || wydatki.some((wydatek) => wydatek.powiazanie?.typ === 'zakupy' && wydatek.powiazanie.id === aktywna.id) },
            { etykieta: 'Usuń listę', akcja: () => void repoList.usun(aktywna.id), niebezpieczna: true },
          ]} /></div>
        <form className="szybki-wpis szybki-wpis--zakupy" onSubmit={async (e) => { e.preventDefault(); const formularz = e.currentTarget; const daneForm = new FormData(formularz); const nazwa = String(daneForm.get('nazwa')).trim(); if (!nazwa) return; const pozycja: PozycjaZakupow = { ...utworzMetadane(), listaId: aktywna.id, nazwa, ilosc: String(daneForm.get('ilosc') || '1'), jednostka: String(daneForm.get('jednostka') || '') || undefined, cenaPlanowana: daneForm.get('cenaPlanowana') ? Number(daneForm.get('cenaPlanowana')) : undefined, kategoria: String(daneForm.get('kategoria') || '') || undefined, kupione: false }; await repoPozycji.zapisz(pozycja); formularz.reset() }}>
          <input name="nazwa" placeholder="Dodaj pozycję…" aria-label="Nazwa pozycji" /><input name="ilosc" placeholder="Ilość" defaultValue="1" aria-label="Ilość" /><button type="submit" className="przycisk przycisk--glowny">Dodaj</button>
          <details className="szybki-wpis__wiecej"><summary>Jednostka, cena i kategoria</summary><div><input name="jednostka" placeholder="Jednostka" aria-label="Jednostka" /><input name="cenaPlanowana" type="number" step="0.01" min="0" placeholder="Plan zł" aria-label="Cena planowana" /><input name="kategoria" placeholder="Kategoria" aria-label="Kategoria" /></div></details>
        </form>
        {elementy.length === 0 ? <PustyStan tytul="Lista jest pusta" opis="Dodaj pierwszą pozycję." /> : <div className="lista-zakupow">{elementy.map((pozycja) => <div className={pozycja.kupione ? 'kupione' : ''} key={pozycja.id}>
          <button type="button" className="przycisk-check" aria-label={`${pozycja.kupione ? 'Odznacz' : 'Kupione'}: ${pozycja.nazwa}`} aria-pressed={pozycja.kupione} onClick={() => repoPozycji.zapisz({ ...pozycja, kupione: !pozycja.kupione })}><Check aria-hidden="true" /></button>
          <div><strong>{pozycja.nazwa}</strong><small>{[`${pozycja.ilosc}${pozycja.jednostka ? ` ${pozycja.jednostka}` : ''}`, pozycja.kategoria].filter(Boolean).join(' · ')}</small></div>
          <span className="lista-zakupow__cena">{pozycja.cenaRzeczywista !== undefined ? `${pozycja.cenaRzeczywista.toFixed(2)} zł` : pozycja.cenaPlanowana !== undefined ? <small>plan {pozycja.cenaPlanowana.toFixed(2)} zł</small> : ''}</span>
          <button type="button" className="przycisk-ikona" title="Ilość i cena" aria-label={`Ilość i cena: ${pozycja.nazwa}`} onClick={() => ustawEdytowanaPozycja({ pozycja, ilosc: pozycja.ilosc, cena: pozycja.cenaRzeczywista === undefined ? '' : String(pozycja.cenaRzeczywista) })}><Pencil aria-hidden="true" /></button>
        </div>)}</div>}
      </Karta>}
    </>}
    {edytowanaPozycja && <Modal tytul={edytowanaPozycja.pozycja.nazwa} zamknij={() => ustawEdytowanaPozycja(undefined)}>
      <form className="formularz" onSubmit={async (e) => { e.preventDefault(); const { pozycja, ilosc, cena } = edytowanaPozycja; await repoPozycji.zapisz({ ...pozycja, ilosc: ilosc.trim() || '1', cenaRzeczywista: cena ? Number(cena.replace(',', '.')) : undefined }); ustawEdytowanaPozycja(undefined) }}>
        <label className="pole"><span>Ilość</span><input value={edytowanaPozycja.ilosc} onChange={(e) => ustawEdytowanaPozycja({ ...edytowanaPozycja, ilosc: e.target.value })} /></label>
        <label className="pole"><span>Cena rzeczywista (zł)</span><input inputMode="decimal" value={edytowanaPozycja.cena} onChange={(e) => ustawEdytowanaPozycja({ ...edytowanaPozycja, cena: e.target.value })} placeholder={edytowanaPozycja.pozycja.cenaPlanowana !== undefined ? `plan ${edytowanaPozycja.pozycja.cenaPlanowana.toFixed(2)}` : ''} /></label>
        <div className="akcje-formularza pole--pelne"><button type="button" className="przycisk przycisk--niebezpieczny" onClick={async () => { await repoPozycji.usun(edytowanaPozycja.pozycja.id); ustawEdytowanaPozycja(undefined) }}><Trash2 aria-hidden="true" />Usuń pozycję</button><button type="submit" className="przycisk przycisk--glowny">Zapisz</button></div>
      </form>
    </Modal>}
    {listaModal && <FormularzListy lista={listaModal} zamknij={() => ustawListaModal(null)} zapisz={async (lista) => { await repoList.zapisz(lista); ustawAktywnaId(lista.id); ustawListaModal(null) }} />}
  </div>
}

function FormularzListy({ lista, zamknij, zapisz }: { lista: ListaZakupow; zamknij: () => void; zapisz: (lista: ListaZakupow) => Promise<void> }) {
  const [dane, ustawDane] = useState(lista)
  return <Modal tytul={lista.nazwa ? 'Edytuj listę' : 'Nowa lista zakupów'} zamknij={zamknij}>
    <form className="formularz" onSubmit={(e) => {
      e.preventDefault()
      if (dane.nazwa.trim()) zapisz({
        ...dane,
        nazwa: dane.nazwa.trim(),
        planowanaGodzina: dane.planowanaData ? dane.planowanaGodzina : undefined,
        updatedAt: terazIso(),
      })
    }}>
      <label className="pole pole--pelne"><span>Nazwa *</span><input required value={dane.nazwa} onChange={(e) => ustawDane({ ...dane, nazwa: e.target.value })} /></label>
      <label className="pole"><span>Sklep</span><input value={dane.sklep ?? ''} onChange={(e) => ustawDane({ ...dane, sklep: e.target.value || undefined })} /></label>
      <label className="pole"><span>Lokalizacja</span><input value={dane.lokalizacja ?? ''} onChange={(e) => ustawDane({ ...dane, lokalizacja: e.target.value || undefined })} /></label>
      <label className="pole"><span>Budżet</span><input type="number" min="0" step="0.01" value={dane.budzet ?? ''} onChange={(e) => ustawDane({ ...dane, budzet: e.target.value ? Number(e.target.value) : undefined })} /></label>
      <label className="pole"><span>Planowana data</span><input type="date" value={dane.planowanaData ?? ''} onChange={(e) => ustawDane({ ...dane, planowanaData: e.target.value || undefined })} /></label>
      <label className="pole"><span>Planowana godzina</span><input type="time" value={dane.planowanaGodzina ?? ''} disabled={!dane.planowanaData} onChange={(e) => ustawDane({ ...dane, planowanaGodzina: e.target.value || undefined })} /></label>
      <label className="pole"><span>Priorytet</span><select value={dane.priorytet ?? 'normalny'} onChange={(e) => ustawDane({ ...dane, priorytet: e.target.value as ListaZakupow['priorytet'] })}><option value="normalny">Normalny</option><option value="pilny">Pilny</option><option value="asap">ASAP</option></select></label>
      <label className="pole pole-checkbox"><input type="checkbox" checked={dane.aktywna} onChange={(e) => ustawDane({ ...dane, aktywna: e.target.checked })} /><span>Lista aktywna</span></label>
      <div className="akcje-formularza pole--pelne"><button type="button" className="przycisk przycisk--drugorzedny" onClick={zamknij}>Anuluj</button><button className="przycisk przycisk--glowny" type="submit">Zapisz</button></div>
    </form>
  </Modal>
}

export function WidokRachunkow() {
  const [parametry] = useSearchParams()
  const { dane: rachunki, repozytorium } = useRepozytorium('rachunki')
  const { dane: platnosci, repozytorium: repoPlatnosci } = useRepozytorium('platnosciRachunkow')
  const { dane: kontakty } = useRepozytorium('kontakty')
  const { dane: dokumenty } = useRepozytorium('dokumenty')
  const { dane: wydatki, repozytorium: repoWydatkow } = useRepozytorium('wydatki')
  const { dane: przypomnienia, repozytorium: repoPrzypomnien } = useRepozytorium('przypomnienia')
  const [pokazHistorie, ustawPokazHistorie] = useState(false)
  const oplac = async (rachunek: Rachunek) => {
    const platnosc: PlatnoscRachunku = { ...utworzMetadane(), rachunekId: rachunek.id, kwota: rachunek.kwota, zaplaconoAt: terazIso() }
    if (window.confirm('Czy zapisać tę płatność także jako wydatek w Finansach?')) {
      const transakcja = przygotujWydatekZeZrodla(wydatki, { opis: rachunek.nazwa, kwota: rachunek.kwota, data: dzisiajIso(), kategoria: rachunek.kategoria ?? 'Rachunki', powiazanie: { typ: 'rachunki', id: rachunek.id } })
      if (transakcja) { await repoWydatkow.zapisz(transakcja); platnosc.transakcjaId = transakcja.id }
    }
    await repoPlatnosci.zapisz(platnosc)
    const kolejnyTermin = nastepnaData(rachunek.termin, rachunek.powtarzanie)
    await repozytorium.zapisz({ ...rachunek, status: 'zaplacony' })
    if (kolejnyTermin) await repozytorium.zapisz({ ...rachunek, ...utworzMetadane(), termin: kolejnyTermin, status: 'niezaplacony' })
  }
  return <div className="widok">
    <div className="podsumowanie-finansowe"><Karta><small>Niezapłacone</small><strong>{rachunki.filter((x) => x.status === 'niezaplacony').reduce((s, x) => s + x.kwota, 0).toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}</strong></Karta><Karta><small>Zaległe</small><strong>{rachunki.filter((x) => x.status === 'niezaplacony' && x.termin < dzisiajIso()).length}</strong></Karta><Karta><small>Zapłacone wpisy</small><strong>{platnosci.length}</strong></Karta></div>
    <button type="button" className="przycisk przycisk--tekstowy" onClick={() => ustawPokazHistorie(!pokazHistorie)}>{pokazHistorie ? 'Ukryj historię' : 'Pokaż historię płatności'}</button>
    {pokazHistorie && <Karta><h2>Historia płatności</h2>{platnosci.map((x) => <div className="wiersz-reakcji" key={x.id}><span>{rachunki.find((r) => r.id === x.rachunekId)?.nazwa ?? 'Rachunek cykliczny'}</span><strong>{x.kwota.toFixed(2)} zł · {new Date(x.zaplaconoAt).toLocaleDateString('pl-PL')}</strong></div>)}</Karta>}
    <WidokRejestru
      tytul="Rachunki i płatności"
      opis="Terminy, status oraz wspólna reguła cykliczności. Opłacenie rachunku cyklicznego tworzy kolejne wystąpienie."
      etykietaDodawania="Nowy rachunek"
      dane={rachunki}
      repozytorium={repozytorium}
      wybranyElementId={parametry.get('element') ?? undefined}
      pola={[
        { klucz: 'nazwa', etykieta: 'Nazwa', wymagane: true }, { klucz: 'kwota', etykieta: 'Kwota', typ: 'number', wymagane: true, min: 0.01, krok: 0.01 }, { klucz: 'termin', etykieta: 'Termin', typ: 'date', wymagane: true }, { klucz: 'kategoria', etykieta: 'Kategoria' }, { klucz: 'metodaPlatnosci', etykieta: 'Metoda płatności', typ: 'select', opcje: [{ wartosc: 'przelew', etykieta: 'Przelew' }, { wartosc: 'karta', etykieta: 'Karta' }, { wartosc: 'gotowka', etykieta: 'Gotówka' }, { wartosc: 'automatyczna', etykieta: 'Automatyczna' }] }, { klucz: 'automatycznaPlatnosc', etykieta: 'Płatność automatyczna', typ: 'select', opcje: [{ wartosc: 'tak', etykieta: 'Tak' }, { wartosc: 'nie', etykieta: 'Nie' }] }, { klucz: 'kontaktId', etykieta: 'Dostawca / kontakt', typ: 'select', opcje: kontakty.map((kontakt) => ({ wartosc: kontakt.id, etykieta: kontakt.nazwa })) }, { klucz: 'dokumentId', etykieta: 'Dokument / faktura', typ: 'select', opcje: dokumenty.map((dokument) => ({ wartosc: dokument.id, etykieta: dokument.nazwa })) }, { klucz: 'progiPrzypomnienia', etykieta: 'Progi przypomnienia w dniach', podpowiedz: 'np. 30, 7, 1' }, { klucz: 'status', etykieta: 'Status', typ: 'select', wymagane: true, opcje: [{ wartosc: 'niezaplacony', etykieta: 'Niezapłacony' }, { wartosc: 'zaplacony', etykieta: 'Zapłacony' }] }, { klucz: 'powtarzanieTyp', etykieta: 'Cykliczność', typ: 'select', opcje: [{ wartosc: 'brak', etykieta: 'Brak' }, { wartosc: 'miesiecznie', etykieta: 'Miesięcznie' }, { wartosc: 'rocznie', etykieta: 'Rocznie' }, { wartosc: 'tygodniowo', etykieta: 'Tygodniowo' }] },
      ]}
      zbuduj={(formularz, istniejacy) => ({ ...(istniejacy ?? utworzMetadane()), nazwa: formularz.nazwa.trim(), kwota: Number(formularz.kwota), termin: formularz.termin, kategoria: formularz.kategoria || undefined, metodaPlatnosci: formularz.metodaPlatnosci as Rachunek['metodaPlatnosci'] || undefined, automatycznaPlatnosc: formularz.automatycznaPlatnosc === 'tak', kontaktId: formularz.kontaktId || undefined, dokumentId: formularz.dokumentId || undefined, progiPrzypomnieniaMin: formularz.progiPrzypomnienia.split(',').map((dzien) => Number(dzien.trim())).filter((dzien) => Number.isFinite(dzien) && dzien >= 0).map((dzien) => dzien * 24 * 60), status: (formularz.status || 'niezaplacony') as Rachunek['status'], powtarzanie: formularz.powtarzanieTyp && formularz.powtarzanieTyp !== 'brak' ? { typ: formularz.powtarzanieTyp as NonNullable<Rachunek['powtarzanie']>['typ'], coIle: 1, dataStartu: formularz.termin } : undefined, updatedAt: terazIso() })}
      poZapisie={async (rachunek) => {
        const klucze = new Set((rachunek.progiPrzypomnieniaMin ?? []).map((minuty) => `rachunek:${rachunek.id}:${minuty}`))
        await Promise.all(przypomnienia.filter((x) => x.zrodlo?.typ === 'rachunki' && x.zrodlo.id === rachunek.id && x.kluczDeduplikacji?.startsWith(`rachunek:${rachunek.id}:`) && !klucze.has(x.kluczDeduplikacji)).map((x) => repoPrzypomnien.zapisz({ ...x, stan: 'wykonane', updatedAt: terazIso() })))
        await Promise.all((rachunek.progiPrzypomnieniaMin ?? []).map((minuty) => { const nowe: Przypomnienie = { ...utworzMetadane(), tytul: `Rachunek: ${rachunek.nazwa}`, zrodlo: { typ: 'rachunki', id: rachunek.id }, kluczDeduplikacji: `rachunek:${rachunek.id}:${minuty}`, typ: 'wzgledne', czas: `${rachunek.termin}T09:00:00`, przesuniecieMin: minuty, priorytet: 'wysoki', stan: 'nowe', eskalacja: true }; return repoPrzypomnien.zapisz(zapiszPowiazanePrzypomnienie(przypomnienia, nowe)) }))
      }}
      etykieta={(rachunek) => rachunek.nazwa}
      szczegoly={(rachunek) => <><Znacznik wariant={rachunek.status === 'zaplacony' ? 'sukces' : rachunek.termin < dzisiajIso() ? 'blad' : 'ostrzezenie'}>{rachunek.status === 'zaplacony' ? 'zapłacony' : rachunek.termin < dzisiajIso() ? 'zaległy' : 'niezapłacony'}</Znacznik><strong>{rachunek.kwota.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}</strong><span>Termin: {rachunek.termin}</span>{rachunek.kategoria && <Znacznik>{rachunek.kategoria}</Znacznik>}{rachunek.automatycznaPlatnosc && <span>Płatność automatyczna</span>}{rachunek.powtarzanie && <span>Cykliczność: {rachunek.powtarzanie.typ}</span>}</>}
      akcje={(rachunek) => rachunek.status === 'niezaplacony' ? <button type="button" className="przycisk przycisk--maly" onClick={() => oplac(rachunek)}><CreditCard aria-hidden="true" />Opłać</button> : <button type="button" className="przycisk-ikona" title="Przywróć jako niezapłacony" onClick={() => repozytorium.zapisz({ ...rachunek, status: 'niezaplacony' })}><RotateCcw aria-hidden="true" /></button>}
    />
  </div>
}

const ZAKLADKI_MIASTA = [{ id: 'sprawy', etykieta: 'Sprawy' }, { id: 'miejsca', etykieta: 'Miejsca' }] as const

export function WidokMiasta() {
  const [parametryMiasta] = useSearchParams()
  const [zakladka, wybierzZakladke] = useZakladkaZAdresu(ZAKLADKI_MIASTA, parametryMiasta.has('element') ? 'miejsca' : 'sprawy')
  const { dane: zadania, repozytorium } = useRepozytorium('zadania')
  const { dane: miejsca, repozytorium: repoMiejsc } = useRepozytorium('miejsca')
  const kontekstowe = pobierzSprawyWedlugMiejsca(zadania, miejsca, {}).filter((zadanie) => zadanie.miejsceId || zadanie.kontekst)
  const grupy = kontekstowe.reduce((mapa, zadanie) => {
    const miejsce = miejsca.find((x) => x.id === zadanie.miejsceId)
    const klucz = miejsce?.id ?? `legacy:${zadanie.kontekst ?? 'Inne'}`
    mapa.set(klucz, [...(mapa.get(klucz) ?? []), zadanie])
    return mapa
  }, new Map<string, Zadanie[]>())
  return <div className="widok"><NaglowekWidoku tytul="Sprawy na mieście" opis="Zadania grupowane według zapisanych miejsc, z zachowaniem starszych kontekstów tekstowych." />
    <Zakladki zakladki={ZAKLADKI_MIASTA} aktywna={zakladka} wybierz={wybierzZakladke} etykieta="Sekcje spraw na mieście" idPanelu="miasto-panel" />
    <PanelZakladki idPanelu="miasto-panel" aktywna={zakladka}>
    {zakladka === 'sprawy' && <><Karta><form className="szybki-wpis" onSubmit={async (e) => { e.preventDefault(); const form = new FormData(e.currentTarget); const tytul = String(form.get('tytul')).trim(); const miejsceId = String(form.get('miejsceId')); const kontekst = String(form.get('kontekst')).trim(); if (!tytul || (!miejsceId && !kontekst)) return; await repozytorium.zapisz({ ...utworzZadanie({ tytul, opis: '', priorytet: 'normalny', kontekst: kontekst || miejsca.find((x) => x.id === miejsceId)?.nazwa }), miejsceId: miejsceId || undefined }); e.currentTarget.reset() }}><input name="tytul" placeholder="Co trzeba załatwić?" /><select name="miejsceId" aria-label="Zapisane miejsce"><option value="">Miejsce zapisane…</option>{miejsca.map((x) => <option value={x.id} key={x.id}>{x.nazwa}</option>)}</select><input name="kontekst" placeholder="albo stary kontekst tekstowy" /><button className="przycisk przycisk--glowny" type="submit"><Plus aria-hidden="true" />Dodaj zadanie</button></form></Karta>{kontekstowe.length === 0 ? <PustyStan tytul="Brak spraw terenowych" opis="Dodaj zadaniu miejsce lub kontekst, a pojawi się tutaj." /> : <div className="siatka-kart-modulow">{Array.from(grupy.entries()).map(([klucz, elementy]) => { const miejsce = miejsca.find((x) => x.id === klucz); const nazwa = miejsce?.nazwa ?? klucz.replace('legacy:', ''); return <Karta key={klucz}><div className="naglowek-karty"><div><h2>{nazwa}</h2>{miejsce?.adres && <p>{miejsce.adres}</p>}</div><Znacznik>{elementy.length}</Znacznik></div>{miejsce && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(miejsce.adres)}`} target="_blank" rel="noreferrer">Nawiguj</a>}<div className="lista-kompaktowa">{elementy.map((zadanie) => <div key={zadanie.id}><button type="button" className="przycisk-check" onClick={async () => { const wynik = ukonczZadanie(zadanie); await repozytorium.zapisz(wynik.wykonane) }}><Check aria-hidden="true" /></button><div><Link to={`/zadania?element=${zadanie.id}`}><strong>{zadanie.tytul}</strong></Link><small>{zadanie.termin ?? 'bez terminu'}</small></div></div>)}</div></Karta> })}</div>}</>}
    {zakladka === 'miejsca' && <WidokRejestru poziomNaglowka={2} tytul="Miejsca" opis="Lokalny rejestr miejsc używany przez zadania, kontakty i Echo." etykietaDodawania="Dodaj miejsce" dane={miejsca} repozytorium={repoMiejsc} pola={[{ klucz: 'nazwa', etykieta: 'Nazwa', wymagane: true }, { klucz: 'adres', etykieta: 'Adres', wymagane: true }, { klucz: 'typ', etykieta: 'Typ', podpowiedz: 'np. apteka, sklep, urząd' }, { klucz: 'szerokosc', etykieta: 'Szerokość geograficzna', typ: 'number' }, { klucz: 'dlugosc', etykieta: 'Długość geograficzna', typ: 'number' }, { klucz: 'notatka', etykieta: 'Notatka', typ: 'textarea' }]} zbuduj={(f, e) => ({ ...(e ?? utworzMetadane()), nazwa: f.nazwa.trim(), adres: f.adres.trim(), typ: f.typ || undefined, szerokosc: f.szerokosc ? Number(f.szerokosc) : undefined, dlugosc: f.dlugosc ? Number(f.dlugosc) : undefined, notatka: f.notatka || undefined, updatedAt: terazIso() } as Miejsce)} etykieta={(x) => x.nazwa} szczegoly={(x) => <><span>{x.adres}</span>{x.typ && <Znacznik>{x.typ}</Znacznik>}<a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(x.szerokosc !== undefined && x.dlugosc !== undefined ? `${x.szerokosc},${x.dlugosc}` : x.adres)}`} target="_blank" rel="noreferrer">Nawiguj</a>{x.notatka && <p>{x.notatka}</p>}</>} />}
    </PanelZakladki>
  </div>
}
