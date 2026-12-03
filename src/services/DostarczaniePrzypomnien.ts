import { baza, type BazaOgarniacza } from '../data/BazaOgarniacza'
import { normalizujUstawienia } from '../domain/ustawienia'
import type { Przypomnienie, Ustawienia } from '../domain/typy'
import type { DanePowiadomienia, WyswietlaczPowiadomien } from '../platform/typy'
import { sciezkaDlaSourceRef } from '../platform/trasy'
import { czasUruchomienia } from './PrzypomnieniaService'
import { oznaczDostarczeniePrzypomnienia, sciezkaAlarmuDawki, sprawdzAlarmDawki } from './PrzypomnieniaLekow'
import { czyBiezacyDostep, zakresDanychZdrowotnych } from './UprawnieniaService'

/**
 * Dostarczenie zwykłego przypomnienia przez systemowe powiadomienie Web/PWA (również Windows WebView2).
 *
 * Kolejność w ramach blokady Web Locks (wspólnej dla kart tego samego originu):
 * przygotowanie adaptera → ostatnia walidacja rekordu, uprawnień i ustawień → wyświetlenie → zapis potwierdzenia.
 * Granica anulowania: zmiana zapisana przed odczytem w ostatniej walidacji blokuje wyświetlenie.
 * Zmiana zatwierdzona później, ale zanim system wyświetli powiadomienie, nie może go już cofnąć;
 * zapis potwierdzenia nie nadpisze wtedy nowszego rekordu.
 */

export type WynikDostarczenia = 'dostarczono' | 'nieaktualne' | 'zajete' | 'bez-koordynacji' | 'bez-wyswietlania' | 'niepotwierdzone'

export interface KontekstDostarczenia {
  /** Baza profilu, w którym rozpoczęto przebieg silnika. */
  baza: BazaOgarniacza
  /** Sygnał bieżącego profilu; przerwanie oznacza zmianę profilu lub sesji. */
  sygnal: AbortSignal
  przygotujWyswietlanie: () => Promise<WyswietlaczPowiadomien | undefined>
  blokady?: Pick<LockManager, 'request'>
  teraz?: () => Date
}

const STANY_DO_DOSTARCZENIA = new Set<Przypomnienie['stan']>(['nowe', 'odroczone'])
const TEMATY_ZDROWOTNE = ['leki', 'wizyty', 'skierowania', 'zdrowie']

/** Klucz blokady: izolacja profilu przez nazwę jego bazy oraz tożsamość rekordu. */
export function kluczBlokadyDostarczenia(nazwaBazy: string, przypomnienieId: string): string {
  return `ogarniacz-dostarczenie:${nazwaBazy}:${encodeURIComponent(przypomnienieId)}`
}

/** Tożsamość konkretnego dostarczenia: kolejne odroczenie ma nowy termin, więc i nowy identyfikator. */
export function identyfikatorDostarczenia(przypomnienie: Przypomnienie): string {
  const termin = czasUruchomienia(przypomnienie)
  return `przypomnienie:${przypomnienie.id}|${termin && !Number.isNaN(termin.getTime()) ? termin.toISOString() : ''}`
}

function zgodnaWersja(aktualne: Przypomnienie, oczekiwane: Przypomnienie): boolean {
  return aktualne.updatedAt === oczekiwane.updatedAt && aktualne.stan === oczekiwane.stan && aktualne.czas === oczekiwane.czas
    && aktualne.typ === oczekiwane.typ && aktualne.przesuniecieMin === oczekiwane.przesuniecieMin
    && aktualne.odroczoneDo === oczekiwane.odroczoneDo && aktualne.dawkaLeku?.wersjaStanu === oczekiwane.dawkaLeku?.wersjaStanu
}

function czyDostepDoTresci(przypomnienie: Przypomnienie): boolean {
  const zakres = zakresDanychZdrowotnych('przypomnienia', przypomnienie)
  if (zakres && !czyBiezacyDostep(zakres.modul, 'odczyt', zakres.sekcja)) return false
  return !przypomnienie.dawkaLeku || czyBiezacyDostep('leki', 'odczyt')
}

function czyKontekstAktywny(kontekst: KontekstDostarczenia): boolean {
  return !kontekst.sygnal.aborted && kontekst.baza === baza && kontekst.baza.isOpen()
}

/** Ostatnia walidacja przed przekazaniem powiadomienia systemowi. */
async function odczytajDoDostarczenia(oczekiwane: Przypomnienie, kontekst: KontekstDostarczenia): Promise<{ przypomnienie: Przypomnienie; ustawienia: Ustawienia } | undefined> {
  if (!czyKontekstAktywny(kontekst)) return undefined
  if (oczekiwane.dawkaLeku) {
    try { await sprawdzAlarmDawki(oczekiwane.id, oczekiwane.dawkaLeku.wersjaStanu) } catch { return undefined }
  }
  const [aktualne, zapisaneUstawienia] = await kontekst.baza.transaction('r', [kontekst.baza.tabela('przypomnienia'), kontekst.baza.tabela('ustawienia')], () =>
    Promise.all([kontekst.baza.tabela('przypomnienia').get(oczekiwane.id), kontekst.baza.tabela('ustawienia').get('glowne')]))
  if (!czyKontekstAktywny(kontekst) || !aktualne || aktualne.usunietoAt || aktualne.echoPoPracy || aktualne.dawkaLeku?.nieaktualne) return undefined
  if (!STANY_DO_DOSTARCZENIA.has(aktualne.stan) || !zgodnaWersja(aktualne, oczekiwane)) return undefined
  const termin = czasUruchomienia(aktualne)
  if (!termin || Number.isNaN(termin.getTime()) || termin.getTime() > (kontekst.teraz?.() ?? new Date()).getTime()) return undefined
  const ustawienia = normalizujUstawienia(zapisaneUstawienia)
  if (!ustawienia.powiadomienia || !czyDostepDoTresci(aktualne)) return undefined
  return { przypomnienie: aktualne, ustawienia }
}

function danePowiadomienia(przypomnienie: Przypomnienie, ustawienia: Ustawienia): DanePowiadomienia & { identyfikator: string } {
  const zdrowotne = Boolean(przypomnienie.dawkaLeku) || TEMATY_ZDROWOTNE.includes(przypomnienie.zrodlo?.typ ?? '')
  return {
    tytul: 'Ogarniacz',
    tresc: ustawienia.ukrywajSzczegolyZdrowotneWPowiadomieniach && zdrowotne ? 'Przypomnienie dotyczące zdrowia' : przypomnienie.tytul,
    sciezka: przypomnienie.dawkaLeku ? sciezkaAlarmuDawki(przypomnienie) : sciezkaDlaSourceRef(przypomnienie.zrodlo, przypomnienie.id),
    identyfikator: identyfikatorDostarczenia(przypomnienie),
  }
}

/**
 * Dostarcza jedno przypomnienie. Bez Web Locks nie wyświetla systemowo — przypomnienie pozostaje
 * w centrum przypomnień w aplikacji, a stan rekordu się nie zmienia.
 */
export async function dostarczPrzypomnienieSystemowo(oczekiwane: Przypomnienie, kontekst: KontekstDostarczenia): Promise<WynikDostarczenia> {
  const blokady = kontekst.blokady ?? (typeof navigator === 'undefined' ? undefined : navigator.locks)
  if (!blokady) return 'bez-koordynacji'
  if (!czyKontekstAktywny(kontekst)) return 'nieaktualne'
  // ifAvailable: inna karta dostarcza ten rekord; nie czekamy, kolejny przebieg sprawdzi wynik.
  return blokady.request(kluczBlokadyDostarczenia(kontekst.baza.name, oczekiwane.id), { ifAvailable: true }, async (blokada): Promise<WynikDostarczenia> => {
    if (!blokada) return 'zajete'
    const wyswietlacz = await kontekst.przygotujWyswietlanie()
    if (!wyswietlacz) return 'bez-wyswietlania'
    const gotowe = await odczytajDoDostarczenia(oczekiwane, kontekst)
    // Od tej chwili do przekazania systemowi nie ma oczekiwania na inne operacje.
    if (!gotowe || !wyswietlacz.czyZgoda()) return 'nieaktualne'
    if (!await wyswietlacz.wyswietl(danePowiadomienia(gotowe.przypomnienie, gotowe.ustawienia))) return 'bez-wyswietlania'
    const zapisano = await oznaczDostarczeniePrzypomnienia(gotowe.przypomnienie, { baza: kontekst.baza, sygnal: kontekst.sygnal })
    return zapisano ? 'dostarczono' : 'niepotwierdzone'
  })
}
