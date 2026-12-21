import type { PlatnoscStala, Rachunek, Rata, PlanRat, Wydatek } from '../domain/typy'
import type { OperacjaKasy, Rozliczenie, WspolnaKasa, WydatekGrupowy, ZwrotRozliczenia } from '../domain/modeleFinansowWspolnych'
import type { OperacjaZobowiazania, OsobaFinansowa, SprzedazPuli, ZakupPuli, Zobowiazanie } from '../../server/wspolne/modelePulZobowiazan.ts'
import { aktywneOperacjeZobowiazania, obliczZobowiazanie } from '../../server/wspolne/ObliczeniaPul.ts'
import { zaplanowanePlatnosciStale } from './FinanseService'

/** Grupa źródła wpisu — decyduje o kolorze znacznika i filtrze w kalendarzu. */
export type ZrodloWpisuKalendarza = 'transakcje' | 'zobowiazania' | 'pule' | 'rozliczenia' | 'dlugi'

export interface WpisKalendarzaFinansow {
  id: string
  data: string
  zrodlo: ZrodloWpisuKalendarza
  tytul: string
  opis: string
  /** Kwota w jednostkach waluty (np. złotych), zawsze dodatnia. */
  kwota: number
  waluta: string
  kierunek: 'przychod' | 'wydatek' | 'neutralny'
  /** Wpis przyszły lub nieopłacony (płatność stała, rata, rachunek). */
  planowany: boolean
  /** Adres w aplikacji, pod którym można otworzyć pozycję źródłową. */
  adres: string
}

export interface ZrodlaKalendarzaFinansow {
  transakcje: readonly Wydatek[]
  platnosciStale: readonly PlatnoscStala[]
  planyRat: readonly PlanRat[]
  raty: readonly Rata[]
  rachunki: readonly Rachunek[]
  /** Dane Pul i rozliczeń są opcjonalne — brak dostępu oznacza pominięcie tych źródeł. */
  wspolne?: {
    kasy: readonly WspolnaKasa[]
    operacjeKas: readonly OperacjaKasy[]
    zakupyPul: readonly ZakupPuli[]
    sprzedazePul: readonly SprzedazPuli[]
    rozliczenia: readonly Rozliczenie[]
    wydatkiGrupowe: readonly WydatekGrupowy[]
    zwrotyRozliczen: readonly ZwrotRozliczenia[]
    /** FZ-6: długi i należności (opcjonalne dla starszych wywołań). */
    osobyFinansowe?: readonly OsobaFinansowa[]
    zobowiazaniaFz?: readonly Zobowiazanie[]
    operacjeZobowiazan?: readonly OperacjaZobowiazania[]
  }
}

export const ETYKIETY_ZRODEL_KALENDARZA: Record<ZrodloWpisuKalendarza, string> = {
  transakcje: 'Transakcje', zobowiazania: 'Stałe, raty i rachunki', pule: 'Pule', rozliczenia: 'Wspólne rozliczenia', dlugi: 'Długi i należności',
}

const ETYKIETY_OPERACJI_PULI: Record<string, string> = {
  wplata: 'wpłata', koszt: 'wydatek', zaplataSprzedazy: 'zapłata za sprzedaż', zwrotKlientowi: 'zwrot klientowi', zwrotDostawcy: 'zwrot od dostawcy', korekta: 'korekta',
}

const naJednostki = (grosze: number) => grosze / 100
const sumaGroszy = (wartosci: readonly number[]) => wartosci.reduce((suma, wartosc) => suma + wartosc, 0)
const aktywne = <T extends { usunietoAt?: string }>(rekordy: readonly T[]) => rekordy.filter((rekord) => !rekord.usunietoAt)

/** Dzień miesiąca płatności stałej przycięty do długości miesiąca (np. 31 → 28 lutego). */
export function dataPlatnosciWMiesiacu(dzienMiesiaca: number, miesiac: string): string {
  const ostatni = new Date(Number(miesiac.slice(0, 4)), Number(miesiac.slice(5, 7)), 0).getDate()
  return `${miesiac}-${String(Math.min(Math.max(1, dzienMiesiaca), ostatni)).padStart(2, '0')}`
}

/**
 * Zbiera wpisy wszystkich modułów finansowych z dat należących do miesiąca `RRRR-MM`.
 * Pozycje, które mają już odpowiednik w transakcjach (zaksięgowana płatność stała, opłacona rata),
 * nie są dublowane jako planowane.
 */
export function zbudujWpisyKalendarza(zrodla: ZrodlaKalendarzaFinansow, miesiac: string): WpisKalendarzaFinansow[] {
  const wMiesiacu = (data: string) => data.startsWith(miesiac)
  const wpisy: WpisKalendarzaFinansow[] = []

  for (const transakcja of zrodla.transakcje) {
    if (!wMiesiacu(transakcja.data)) continue
    const rodzaj = transakcja.rodzaj ?? 'wydatek'
    wpisy.push({
      id: `transakcja:${transakcja.id}`, data: transakcja.data, zrodlo: 'transakcje', tytul: transakcja.opis,
      opis: [rodzaj === 'przychod' ? 'Przychód' : rodzaj === 'transfer' ? 'Transfer własny' : 'Wydatek', transakcja.kategoria].filter(Boolean).join(' · '),
      kwota: transakcja.kwota, waluta: transakcja.waluta ?? 'PLN', kierunek: rodzaj === 'przychod' ? 'przychod' : rodzaj === 'transfer' ? 'neutralny' : 'wydatek',
      planowany: false, adres: '/finanse?zakladka=transakcje',
    })
  }

  const zaksiegowaneStale = new Set(zrodla.transakcje.filter((transakcja) => wMiesiacu(transakcja.data) && transakcja.platnoscStalaId).map((transakcja) => transakcja.platnoscStalaId))
  for (const platnosc of zaplanowanePlatnosciStale(zrodla.platnosciStale, miesiac)) {
    if (zaksiegowaneStale.has(platnosc.id)) continue
    wpisy.push({
      id: `stala:${platnosc.id}:${miesiac}`, data: dataPlatnosciWMiesiacu(platnosc.dzienMiesiaca, miesiac), zrodlo: 'zobowiazania', tytul: platnosc.nazwa,
      opis: `${platnosc.rodzaj === 'subskrypcja' ? 'Subskrypcja' : 'Płatność stała'} · do zaksięgowania`,
      kwota: platnosc.kwota, waluta: 'PLN', kierunek: 'wydatek', planowany: true, adres: '/finanse?zakladka=zobowiazania',
    })
  }

  for (const rata of zrodla.raty) {
    if (rata.status !== 'planowana' || !wMiesiacu(rata.data)) continue
    const plan = zrodla.planyRat.find((pozycja) => pozycja.id === rata.planRatId)
    wpisy.push({
      id: `rata:${rata.id}`, data: rata.data, zrodlo: 'zobowiazania', tytul: plan ? `${plan.nazwa} — rata ${rata.numer}` : `Rata ${rata.numer}`,
      opis: 'Zakup na raty · do opłacenia', kwota: rata.kwota + rata.nadplata, waluta: 'PLN', kierunek: 'wydatek', planowany: true, adres: '/finanse?zakladka=zobowiazania',
    })
  }

  for (const rachunek of zrodla.rachunki) {
    if (rachunek.status !== 'niezaplacony' || !wMiesiacu(rachunek.termin)) continue
    wpisy.push({
      id: `rachunek:${rachunek.id}`, data: rachunek.termin.slice(0, 10), zrodlo: 'zobowiazania', tytul: rachunek.nazwa,
      opis: 'Rachunek · termin płatności', kwota: rachunek.kwota, waluta: 'PLN', kierunek: 'wydatek', planowany: true, adres: '/rachunki',
    })
  }

  const wspolne = zrodla.wspolne
  if (wspolne) {
    const pule = new Map(aktywne(wspolne.kasy).filter((kasa) => kasa.pula).map((kasa) => [kasa.id, kasa]))
    for (const operacja of aktywne(wspolne.operacjeKas)) {
      const pula = pule.get(operacja.kasaId)
      // Operacje „zakup” są gotówkowym odbiciem zakupu, który pokazujemy osobno.
      if (!pula || !wMiesiacu(operacja.dataOperacji) || operacja.powiazaniePuli?.rodzaj === 'zakup') continue
      const rodzaj = operacja.powiazaniePuli?.rodzaj
      wpisy.push({
        id: `operacjaPuli:${operacja.id}`, data: operacja.dataOperacji, zrodlo: 'pule', tytul: operacja.opis.trim() || pula.nazwa,
        opis: `Pula „${pula.nazwa}” · ${(rodzaj && ETYKIETY_OPERACJI_PULI[rodzaj]) ?? (operacja.typ === 'wplyw' ? 'wpłata' : 'wydatek')}`,
        kwota: naJednostki(Math.abs(operacja.kwotaGrosze)), waluta: operacja.waluta, kierunek: operacja.typ === 'wplyw' ? 'przychod' : operacja.typ === 'wydatek' ? 'wydatek' : 'neutralny',
        planowany: false, adres: `/finanse/pule/${pula.id}`,
      })
    }
    for (const zakup of aktywne(wspolne.zakupyPul)) {
      const pula = pule.get(zakup.pulaId)
      if (!pula || !wMiesiacu(zakup.dataZakupu)) continue
      const grosze = sumaGroszy([...zakup.partie.map((partia) => partia.kosztTowaruGrosze), ...zakup.kosztyDodatkowe.map((koszt) => koszt.kwotaGrosze)])
      wpisy.push({
        id: `zakupPuli:${zakup.id}`, data: zakup.dataZakupu, zrodlo: 'pule', tytul: zakup.nazwa, opis: `Pula „${pula.nazwa}” · zakup`,
        kwota: naJednostki(grosze), waluta: zakup.waluta, kierunek: 'wydatek', planowany: false, adres: `/finanse/pule/${pula.id}`,
      })
    }
    for (const sprzedaz of aktywne(wspolne.sprzedazePul)) {
      const pula = pule.get(sprzedaz.pulaId)
      if (!pula || !wMiesiacu(sprzedaz.dataSprzedazy)) continue
      wpisy.push({
        id: `sprzedazPuli:${sprzedaz.id}`, data: sprzedaz.dataSprzedazy, zrodlo: 'pule', tytul: sprzedaz.opis.trim() || 'Sprzedaż', opis: `Pula „${pula.nazwa}” · sprzedaż`,
        kwota: naJednostki(sumaGroszy(sprzedaz.pozycje.map((pozycja) => pozycja.cenaCalkowitaGrosze))), waluta: sprzedaz.waluta, kierunek: 'przychod', planowany: false, adres: `/finanse/pule/${pula.id}`,
      })
    }

    const rozliczenia = new Map(aktywne(wspolne.rozliczenia).map((rozliczenie) => [rozliczenie.id, rozliczenie]))
    for (const wydatek of aktywne(wspolne.wydatkiGrupowe)) {
      const rozliczenie = rozliczenia.get(wydatek.rozliczenieId)
      if (!rozliczenie || !wMiesiacu(wydatek.dataOperacji)) continue
      wpisy.push({
        id: `wydatekGrupowy:${wydatek.id}`, data: wydatek.dataOperacji, zrodlo: 'rozliczenia', tytul: wydatek.nazwa, opis: `Rozliczenie „${rozliczenie.nazwa}” · wspólny wydatek`,
        kwota: naJednostki(wydatek.kwotaGrosze), waluta: wydatek.waluta, kierunek: 'neutralny', planowany: false, adres: `/finanse/rozliczenia/${rozliczenie.id}`,
      })
    }
    for (const zwrot of aktywne(wspolne.zwrotyRozliczen)) {
      const rozliczenie = rozliczenia.get(zwrot.rozliczenieId)
      if (!rozliczenie || !wMiesiacu(zwrot.dataOperacji)) continue
      const osoba = (id: string) => rozliczenie.uczestnicy.find((uczestnik) => uczestnik.id === id)?.nazwa ?? 'nieznana osoba'
      wpisy.push({
        id: `zwrotRozliczenia:${zwrot.id}`, data: zwrot.dataOperacji, zrodlo: 'rozliczenia', tytul: `Zwrot: ${osoba(zwrot.odUczestnikaId)} → ${osoba(zwrot.doUczestnikaId)}`,
        opis: `Rozliczenie „${rozliczenie.nazwa}” · zwrot`, kwota: naJednostki(zwrot.kwotaGrosze), waluta: zwrot.waluta, kierunek: 'neutralny', planowany: false, adres: `/finanse/rozliczenia/${rozliczenie.id}`,
      })
    }

    const osoby = new Map((wspolne.osobyFinansowe ?? []).map((osoba) => [osoba.id, osoba.nazwa]))
    for (const dlug of aktywne(wspolne.zobowiazaniaFz ?? [])) {
      const doMnie = dlug.kierunek === 'do_mnie', osoba = osoby.get(dlug.osobaId) ?? 'nieznana osoba', adres = `/finanse/dlugi/${dlug.id}`
      const operacje = (wspolne.operacjeZobowiazan ?? []).filter((operacja) => operacja.zobowiazanieId === dlug.id)
      // Dług ze sprzedaży widać już jako sprzedaż Puli; ręczny dług pokazujemy w dniu powstania.
      if (dlug.zrodlo?.rodzaj !== 'sprzedaz_puli' && wMiesiacu(dlug.dataPowstania)) wpisy.push({
        id: `dlug:${dlug.id}`, data: dlug.dataPowstania, zrodlo: 'dlugi', tytul: dlug.nazwa, opis: `${doMnie ? 'Należność od' : 'Mój dług wobec'}: ${osoba} · powstanie`,
        kwota: naJednostki(dlug.kwotaPoczatkowaGrosze), waluta: dlug.waluta, kierunek: 'neutralny', planowany: false, adres,
      })
      let pozostalo: number | undefined
      try { pozostalo = obliczZobowiazanie(dlug, operacje, '9999-12-31').pozostaloGrosze } catch { /* niespójny dług nie dostaje terminu z kwotą */ }
      if (dlug.termin && wMiesiacu(dlug.termin) && pozostalo !== undefined && pozostalo > 0 && !dlug.zarchiwizowanoAt) wpisy.push({
        id: `terminDlugu:${dlug.id}`, data: dlug.termin, zrodlo: 'dlugi', tytul: dlug.nazwa, opis: `${doMnie ? 'Termin zwrotu dla' : 'Termin mojej spłaty dla'}: ${osoba}`,
        kwota: naJednostki(pozostalo), waluta: dlug.waluta, kierunek: doMnie ? 'przychod' : 'wydatek', planowany: true, adres,
      })
      let aktywneOperacje: OperacjaZobowiazania[] = []
      try { aktywneOperacje = aktywneOperacjeZobowiazania(dlug, operacje) } catch { /* jak wyżej */ }
      for (const operacja of aktywneOperacje) {
        if (!wMiesiacu(operacja.dataOperacji) || !['splata', 'zwrot_nadplaty', 'umorzenie'].includes(operacja.rodzaj)) continue
        const wplyw = operacja.rodzaj === 'splata' ? doMnie : !doMnie
        wpisy.push({
          id: `operacjaDlugu:${operacja.id}`, data: operacja.dataOperacji, zrodlo: 'dlugi', tytul: dlug.nazwa,
          opis: `${osoba} · ${operacja.rodzaj === 'splata' ? 'spłata' : operacja.rodzaj === 'umorzenie' ? 'umorzenie' : 'zwrot nadpłaty'}`,
          kwota: naJednostki(operacja.kwotaGrosze), waluta: operacja.waluta, kierunek: operacja.rodzaj === 'umorzenie' ? 'neutralny' : wplyw ? 'przychod' : 'wydatek', planowany: false, adres,
        })
      }
    }
  }

  const kolejnosc: ZrodloWpisuKalendarza[] = ['transakcje', 'zobowiazania', 'pule', 'rozliczenia', 'dlugi']
  return wpisy.sort((a, b) => a.data.localeCompare(b.data) || kolejnosc.indexOf(a.zrodlo) - kolejnosc.indexOf(b.zrodlo) || a.tytul.localeCompare(b.tytul, 'pl'))
}

/** Grupuje wpisy według dnia `RRRR-MM-DD`. */
export function grupujWpisyWedlugDnia(wpisy: readonly WpisKalendarzaFinansow[]): Map<string, WpisKalendarzaFinansow[]> {
  const dni = new Map<string, WpisKalendarzaFinansow[]>()
  for (const wpis of wpisy) dni.set(wpis.data, [...(dni.get(wpis.data) ?? []), wpis])
  return dni
}
