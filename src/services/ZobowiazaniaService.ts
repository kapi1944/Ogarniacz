import { z } from 'zod'
import { baza } from '../data/BazaOgarniacza'
import { schematOsobyFinansowej, schematZobowiazania, type OperacjaZobowiazania, type OsobaFinansowa, type Zobowiazanie } from '../../server/wspolne/modelePulZobowiazan.ts'
import { stanFinansowy, walidujObrazFz } from '../../server/wspolne/WalidacjaPulZobowiazan.ts'
import { aktywneOperacjeZobowiazania, obliczZobowiazanie, sumaGroszy } from '../../server/wspolne/ObliczeniaPul.ts'
import { dzisiajIso } from '../domain/fabryki'
import { sprawdzKompletnoscFz } from './SynchronizacjaFz'
import { sprawdzKompletnoscFinansow } from './SyncEngine'
import { obrazPul } from './WspolneKasyService'
import { wymagajRekordu, wTransakcjiFinansowej, zapiszGrupeFinansowa, type PolecenieGrupyFinansowej, type PolecenieZapisuFinansowego } from './ZapisFinansowWspolnych'

/**
 * FZ-6: długi i należności (w kodzie „zobowiązania”). Kwota pozostała, status i nadpłata są projekcją
 * operacji; nie utrwalamy salda. Spłata długu ze sprzedaży jest jedynym faktem wpływu do Puli.
 */

const kwota = z.number().int().safe()
const data = z.iso.date('Podaj poprawną datę.')

const schematDanychOsoby = z.object({ nazwa: z.string().trim().min(1, 'Wpisz nazwę osoby.'), wyroznik: z.string().trim().optional(), kontaktId: z.uuid().optional() }).strict()
export type DaneOsobyFinansowej = z.infer<typeof schematDanychOsoby>

const schematNowejOsoby = z.object({ id: z.uuid(), dane: schematDanychOsoby }).strict()
const schematDanychDlugu = z.object({
  osobaId: z.uuid('Wybierz osobę.'), kierunek: z.enum(['do_mnie', 'ode_mnie']), nazwa: z.string().trim().min(1, 'Wpisz, czego dotyczy dług.'),
  kwotaPoczatkowaGrosze: kwota.positive('Kwota musi być większa od zera.'), waluta: schematZobowiazania.shape.waluta, dataPowstania: data, termin: data.optional(),
  opis: z.string(), rodzajZrodla: z.enum(['pozyczka', 'zakup_dla_osoby', 'reczne']), rewizjaOsoby: kwota.nonnegative(), nowaOsoba: schematNowejOsoby.optional(),
}).strict().refine((dane) => !dane.termin || dane.termin >= dane.dataPowstania, { message: 'Termin nie może być wcześniejszy niż data powstania.', path: ['termin'] })
export type DaneDlugu = z.infer<typeof schematDanychDlugu>

export const RODZAJE_OPERACJI = { splata: 'Spłata', zwrot_nadplaty: 'Zwrot nadpłaty', umorzenie: 'Umorzenie', korekta_kwoty: 'Korekta kwoty', storno: 'Storno' } as const
const schematDanychOperacji = z.object({ rodzaj: z.enum(['splata', 'zwrot_nadplaty', 'umorzenie', 'korekta_kwoty']), kwotaGrosze: kwota, dataOperacji: data, opis: z.string(), potwierdzonoNadplate: z.boolean() }).strict()
export type DaneOperacjiDlugu = z.infer<typeof schematDanychOperacji>

const schematZmianDlugu = z.object({ nazwa: z.string().trim().min(1, 'Wpisz, czego dotyczy dług.').optional(), termin: data.nullable().optional(), opis: z.string().optional(), przypomnieniaAktywne: z.boolean().optional(), archiwum: z.boolean().optional() }).strict()
export type ZmianyDlugu = z.infer<typeof schematZmianDlugu>

/** Domyślne przypomnienia wg kontraktu §11.2 (3 dni przed, w dniu, co 7 dni po, 10:00); wysyłkę planuje FZ-9. */
export function domyslnePrzypomnienia(): Zobowiazanie['przypomnienia'] {
  let strefaCzasowa = 'Europe/Warsaw'
  try { strefaCzasowa = Intl.DateTimeFormat().resolvedOptions().timeZone || strefaCzasowa } catch { /* zostaje strefa domyślna */ }
  return { aktywne: true, przedTerminDni: [3], wDniuTerminu: true, poTerminieCoDni: 7, godzina: '10:00', strefaCzasowa }
}

/** Stan rekordu sprzed polecenia, gdy to samo polecenie jest ponawiane po utracie odpowiedzi. */
function stanPrzedPoleceniem<T extends { id: string; createdAt: string; updatedAt: string; rewizja: number; historiaWersji: { idZapisu: string; przed?: unknown }[] }>(rekord: T, polecenie: PolecenieZapisuFinansowego): T {
  const poprzednia = rekord.historiaWersji.find((wersja) => wersja.idZapisu === polecenie.idZapisu)
  if (!poprzednia?.przed) return rekord
  const { id, createdAt, updatedAt, rewizja, historiaWersji } = rekord
  return { ...(poprzednia.przed as T), id, createdAt, updatedAt, rewizja, historiaWersji }
}

/** Zapis nowej osoby jako członka grupy, gdy osoba powstaje w tym samym oknie co dług lub sprzedaż. */
export function zapisNowejOsoby(nowa: z.infer<typeof schematNowejOsoby>, idOperacjiZrodlowej: string): PolecenieGrupyFinansowej['zapisy'][number] {
  const dane = schematDanychOsoby.parse(nowa.dane)
  return { tabela: 'osobyFinansowe', id: nowa.id, operacja: 'utworzenie', dane: { nazwa: dane.nazwa, ...(dane.wyroznik ? { wyroznik: dane.wyroznik } : {}), ...(dane.kontaktId ? { kontaktId: dane.kontaktId } : {}), idOperacjiZrodlowej, rolaZapisu: 'osoba' } }
}

export async function dodajOsobeFinansowa(id: string, dane: DaneOsobyFinansowej, polecenie: PolecenieZapisuFinansowego): Promise<void> {
  const zapis = zapisNowejOsoby({ id, dane }, polecenie.idZapisu)
  await zapiszGrupeFinansowa({ idZapisu: polecenie.idZapisu, idOperacjiZrodlowej: polecenie.idZapisu, oczekiwaneRewizje: [{ tabela: 'osobyFinansowe', id, rewizja: 0 }], zapisy: [zapis] })
}

/** Zmiana danych osoby; pusty wyróżnik lub kontakt (`''`/`null`) usuwa pole. */
export async function zmienOsobeFinansowa(id: string, zmiany: { nazwa?: string; wyroznik?: string; kontaktId?: string | null; nieaktywna?: boolean }, polecenie: PolecenieZapisuFinansowego): Promise<void> {
  await wTransakcjiFinansowej('edycja', async () => {
    const { wyroznik, kontaktId, nieaktywna, ...osoba } = stanPrzedPoleceniem(wymagajRekordu(await baza.tabela('osobyFinansowe').get(id)), polecenie)
    const nowyWyroznik = zmiany.wyroznik === undefined ? wyroznik : zmiany.wyroznik.trim(), nowyKontakt = zmiany.kontaktId === undefined ? kontaktId : zmiany.kontaktId, czyNieaktywna = zmiany.nieaktywna ?? nieaktywna
    const po = schematOsobyFinansowej.parse({ ...osoba, ...(zmiany.nazwa !== undefined ? { nazwa: zmiany.nazwa.trim() } : {}), ...(nowyWyroznik ? { wyroznik: nowyWyroznik } : {}), ...(nowyKontakt ? { kontaktId: nowyKontakt } : {}), ...(czyNieaktywna ? { nieaktywna: true } : {}) })
    if (!po.nazwa.trim()) throw new Error('Wpisz nazwę osoby.')
    await zapiszGrupeFinansowa({ idZapisu: polecenie.idZapisu, idOperacjiZrodlowej: polecenie.idZapisu, oczekiwaneRewizje: [{ tabela: 'osobyFinansowe', id, rewizja: polecenie.oczekiwanaRewizja }], zapisy: [{ tabela: 'osobyFinansowe', id, operacja: 'aktualizacja', dane: stanFinansowy(po) }] })
  })
}

/** Ręczny dług lub należność (pożyczka, zakup dla osoby). Osoba może powstać w tym samym poleceniu. */
export async function utworzZobowiazanie(id: string, dane: DaneDlugu, polecenie: PolecenieZapisuFinansowego): Promise<void> {
  const poprawne = schematDanychDlugu.parse(dane)
  if (poprawne.nowaOsoba && (poprawne.nowaOsoba.id !== poprawne.osobaId || poprawne.rewizjaOsoby !== 0)) throw new Error('Nowa osoba musi być tą samą osobą długu.')
  const { rewizjaOsoby, nowaOsoba, rodzajZrodla, termin, ...tresc } = poprawne
  await zapiszGrupeFinansowa({
    idZapisu: polecenie.idZapisu, idOperacjiZrodlowej: polecenie.idZapisu,
    oczekiwaneRewizje: [{ tabela: 'osobyFinansowe', id: poprawne.osobaId, rewizja: rewizjaOsoby }, { tabela: 'zobowiazania', id, rewizja: 0 }],
    zapisy: [
      ...(nowaOsoba ? [zapisNowejOsoby(nowaOsoba, polecenie.idZapisu)] : []),
      { tabela: 'zobowiazania', id, operacja: 'utworzenie', dane: { ...tresc, ...(termin ? { termin } : {}), zrodlo: { rodzaj: rodzajZrodla }, przypomnienia: domyslnePrzypomnienia(), idOperacjiZrodlowej: polecenie.idZapisu, rolaZapisu: 'dlug' } },
    ],
  })
}

/** Zmiana nazwy, terminu, opisu, przypomnień lub archiwum. Kwota, kierunek i data powstania są niezmienne. */
export async function zmienZobowiazanie(id: string, zmiany: ZmianyDlugu, polecenie: PolecenieZapisuFinansowego): Promise<void> {
  const poprawne = schematZmianDlugu.parse(zmiany)
  await wTransakcjiFinansowej('edycja', async () => {
    const dlug = stanPrzedPoleceniem(wymagajRekordu(await baza.tabela('zobowiazania').get(id)), polecenie)
    const { termin: _termin, zarchiwizowanoAt: _archiwum, ...bez } = dlug
    const termin = poprawne.termin === undefined ? dlug.termin : poprawne.termin ?? undefined
    if (termin && termin < dlug.dataPowstania) throw new Error('Termin nie może być wcześniejszy niż data powstania.')
    const archiwum = poprawne.archiwum === undefined ? dlug.zarchiwizowanoAt : poprawne.archiwum ? dlug.zarchiwizowanoAt ?? new Date().toISOString() : undefined
    const po = schematZobowiazania.parse({
      ...bez, ...(poprawne.nazwa !== undefined ? { nazwa: poprawne.nazwa } : {}), ...(poprawne.opis !== undefined ? { opis: poprawne.opis } : {}),
      ...(termin ? { termin } : {}), ...(archiwum ? { zarchiwizowanoAt: archiwum } : {}),
      przypomnienia: { ...dlug.przypomnienia, ...(poprawne.przypomnieniaAktywne !== undefined ? { aktywne: poprawne.przypomnieniaAktywne } : {}) },
    })
    const osoba = wymagajRekordu(await baza.tabela('osobyFinansowe').get(dlug.osobaId))
    await zapiszGrupeFinansowa({ idZapisu: polecenie.idZapisu, idOperacjiZrodlowej: polecenie.idZapisu, oczekiwaneRewizje: [{ tabela: 'zobowiazania', id, rewizja: polecenie.oczekiwanaRewizja }, { tabela: 'osobyFinansowe', id: osoba.id, rewizja: osoba.rewizja }], zapisy: [{ tabela: 'zobowiazania', id, operacja: 'aktualizacja', dane: stanFinansowy(po) }] })
  })
}

/** Rewizje rodziców, które walidator grupy wymaga przy nowej operacji długu (dług i ewentualnie Pula). */
async function rewizjeRodzicow(dlug: Zobowiazanie, rewizjaDlugu: number): Promise<PolecenieGrupyFinansowej['oczekiwaneRewizje']> {
  const pula = dlug.zrodlo?.pulaId ? await baza.tabela('wspolneKasy').get(dlug.zrodlo.pulaId) : undefined
  return [{ tabela: 'zobowiazania', id: dlug.id, rewizja: rewizjaDlugu }, ...(pula ? [{ tabela: 'wspolneKasy' as const, id: pula.id, rewizja: pula.rewizja ?? 0 }] : [])]
}
const powiazaniaZrodla = (dlug: Zobowiazanie) => ({ ...(dlug.zrodlo?.pulaId ? { pulaId: dlug.zrodlo.pulaId } : {}), ...(dlug.zrodlo?.rodzaj === 'sprzedaz_puli' && dlug.zrodlo.id ? { sprzedazId: dlug.zrodlo.id } : {}) })

/**
 * Spłata, zwrot nadpłaty, umorzenie albo korekta kwoty. `polecenie.oczekiwanaRewizja` to rewizja długu
 * widziana w formularzu; operacja jest nowym rekordem.
 */
export async function zarejestrujOperacjeZobowiazania(zobowiazanieId: string, id: string, dane: DaneOperacjiDlugu, polecenie: PolecenieZapisuFinansowego): Promise<void> {
  const poprawne = schematDanychOperacji.parse(dane)
  if (poprawne.rodzaj === 'korekta_kwoty' ? poprawne.kwotaGrosze === 0 : poprawne.kwotaGrosze <= 0) throw new Error(poprawne.rodzaj === 'korekta_kwoty' ? 'Korekta musi zmieniać kwotę.' : 'Kwota musi być większa od zera.')
  await wTransakcjiFinansowej('edycja', async () => {
    await sprawdzKompletnoscFinansow()
    const dlug = wymagajRekordu(await baza.tabela('zobowiazania').get(zobowiazanieId))
    const ponowienie = !!(await baza.tabela('operacjeZobowiazan').get(id))?.historiaWersji.some((wersja) => wersja.idZapisu === polecenie.idZapisu)
    if (!ponowienie) {
      if (dlug.zarchiwizowanoAt) throw new Error('Dług jest w archiwum. Najpierw go przywróć.')
      if (poprawne.dataOperacji < dlug.dataPowstania) throw new Error('Operacja nie może poprzedzać powstania długu.')
      if (poprawne.rodzaj === 'korekta_kwoty' && dlug.zrodlo?.rodzaj === 'sprzedaz_puli') throw new Error('Kwotę długu ze sprzedaży zmienia korekta tej sprzedaży w Puli.')
      const { pozostaloGrosze } = obliczZobowiazanie(dlug, await baza.tabela('operacjeZobowiazan').where('zobowiazanieId').equals(zobowiazanieId).toArray(), '9999-12-31')
      if (poprawne.rodzaj === 'splata' && poprawne.kwotaGrosze > pozostaloGrosze && !poprawne.potwierdzonoNadplate) throw new Error('Kwota przekracza pozostały dług. Potwierdź nadpłatę, jeśli tyle naprawdę wpłynęło.')
      if (poprawne.rodzaj === 'zwrot_nadplaty' && poprawne.kwotaGrosze > -pozostaloGrosze) throw new Error('Zwrot nadpłaty nie może przekroczyć kwoty do oddania.')
      if (poprawne.rodzaj === 'umorzenie' && poprawne.kwotaGrosze > pozostaloGrosze) throw new Error('Umorzenie nie może przekroczyć pozostałej kwoty.')
    }
    const { potwierdzonoNadplate: _potwierdzenie, ...tresc } = poprawne
    await zapiszGrupeFinansowa({
      idZapisu: polecenie.idZapisu, idOperacjiZrodlowej: polecenie.idZapisu,
      oczekiwaneRewizje: [...await rewizjeRodzicow(dlug, polecenie.oczekiwanaRewizja), { tabela: 'operacjeZobowiazan', id, rewizja: 0 }],
      zapisy: [{ tabela: 'operacjeZobowiazan', id, operacja: 'utworzenie', dane: { ...tresc, zobowiazanieId, waluta: dlug.waluta, ...powiazaniaZrodla(dlug), idOperacjiZrodlowej: polecenie.idZapisu, rolaZapisu: poprawne.rodzaj } }],
    })
  })
}

/** Storno pomyłkowej operacji: osobny fakt odwracający skutki, oryginał zostaje w historii. */
export async function stornujOperacjeZobowiazania(operacjaId: string, id: string, opis: string, polecenie: PolecenieZapisuFinansowego): Promise<void> {
  await wTransakcjiFinansowej('edycja', async () => {
    await sprawdzKompletnoscFinansow()
    const cel = wymagajRekordu(await baza.tabela('operacjeZobowiazan').get(operacjaId))
    if (cel.rodzaj === 'storno') throw new Error('Storna nie można stornować.')
    if (cel.rolaZapisu === 'korekta_sprzedazy') throw new Error('Tę zmianę kwoty wycofuje kolejna korekta sprzedaży w Puli.')
    const dlug = wymagajRekordu(await baza.tabela('zobowiazania').get(cel.zobowiazanieId))
    const stary = await baza.tabela('operacjeZobowiazan').get(id)
    const dzisiaj = dzisiajIso()
    await zapiszGrupeFinansowa({
      idZapisu: polecenie.idZapisu, idOperacjiZrodlowej: polecenie.idZapisu,
      oczekiwaneRewizje: [...await rewizjeRodzicow(dlug, polecenie.oczekiwanaRewizja), { tabela: 'operacjeZobowiazan', id, rewizja: 0 }],
      zapisy: [{ tabela: 'operacjeZobowiazan', id, operacja: 'utworzenie', dane: { zobowiazanieId: dlug.id, rodzaj: 'storno', kwotaGrosze: 0, waluta: dlug.waluta, dataOperacji: stary?.dataOperacji ?? (cel.dataOperacji > dzisiaj ? cel.dataOperacji : dzisiaj), opis: opis.trim() || `Storno: ${RODZAJE_OPERACJI[cel.rodzaj].toLowerCase()}`, operacjaKorygowanaId: cel.id, ...powiazaniaZrodla(dlug), idOperacjiZrodlowej: polecenie.idZapisu, rolaZapisu: 'storno' } }],
    })
  })
}

export type StatusDlugu = ReturnType<typeof obliczZobowiazanie>['status']
/** Krótkie etykiety znaczników statusu (mieszczą się w górnym pasku karty na telefonie). */
export const ETYKIETY_STATUSU: Record<StatusDlugu, string> = { otwarte: 'Otwarty', czesciowo_splacone: 'W spłacie', splacone: 'Spłacony', zamkniete_z_umorzeniem: 'Umorzony', nadplata: 'Nadpłata' }
/** Pełny opis statusu dla czytników ekranu i podpowiedzi. */
export const OPISY_STATUSU: Record<StatusDlugu, string> = { otwarte: 'Otwarty, bez spłat', czesciowo_splacone: 'Częściowo spłacony', splacone: 'Spłacony w całości', zamkniete_z_umorzeniem: 'Zamknięty z umorzeniem', nadplata: 'Nadpłata do zwrotu' }

export interface WidokDlugu {
  dlug: Zobowiazanie
  osoba?: OsobaFinansowa
  operacje: OperacjaZobowiazania[]
  /** Operacje odwrócone stornem lub usunięte — pokazywane w historii, bez wpływu na kwotę. */
  nieaktywneIds: string[]
  wynik?: ReturnType<typeof obliczZobowiazanie>
  przeterminowane: boolean
  pula?: { id: string; nazwa: string }
  blad?: string
}

export interface SumaWaluty { waluta: string; doOtrzymaniaGrosze: number; doOddaniaGrosze: number }

/** Spójny odczyt długów: bez wiarygodnego obrazu nie podajemy kwot (brak fałszywego „0,00”). */
export async function pobierzDlugi(dzisiaj = dzisiajIso()) {
  return wTransakcjiFinansowej('odczyt', async () => {
    let ograniczenie = ''
    try { await sprawdzKompletnoscFinansow(); await sprawdzKompletnoscFz() } catch (blad) { ograniczenie = (blad as Error).message }
    const obraz = await obrazPul()
    try { walidujObrazFz(obraz) } catch (blad) { ograniczenie ||= (blad as Error).message }
    const osoby = obraz.osobyFinansowe.filter((osoba) => !osoba.usunietoAt).sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl') || a.id.localeCompare(b.id))
    const dlugi: WidokDlugu[] = obraz.zobowiazania.filter((dlug) => !dlug.usunietoAt).map((dlug) => {
      const operacje = obraz.operacjeZobowiazan.filter((operacja) => operacja.zobowiazanieId === dlug.id).sort((a, b) => b.dataOperacji.localeCompare(a.dataOperacji) || b.createdAt.localeCompare(a.createdAt))
      const pula = dlug.zrodlo?.pulaId ? obraz.wspolneKasy.find((kasa) => kasa.id === dlug.zrodlo?.pulaId) : undefined
      const widok: WidokDlugu = { dlug, osoba: obraz.osobyFinansowe.find((osoba) => osoba.id === dlug.osobaId), operacje, nieaktywneIds: [], przeterminowane: false, ...(pula ? { pula: { id: pula.id, nazwa: pula.nazwa } } : {}) }
      try {
        const aktywne = new Set(aktywneOperacjeZobowiazania(dlug, operacje).map((operacja) => operacja.id))
        widok.nieaktywneIds = operacje.filter((operacja) => operacja.rodzaj !== 'storno' && !aktywne.has(operacja.id)).map((operacja) => operacja.id)
        if (!ograniczenie) {
          widok.wynik = obliczZobowiazanie(dlug, operacje, '9999-12-31')
          widok.przeterminowane = !!dlug.termin && dlug.termin < dzisiaj && widok.wynik.pozostaloGrosze > 0
        }
      } catch (blad) { widok.blad = (blad as Error).message }
      return widok
    }).sort((a, b) => Number(!!a.dlug.zarchiwizowanoAt) - Number(!!b.dlug.zarchiwizowanoAt) || (a.dlug.termin ?? '9999').localeCompare(b.dlug.termin ?? '9999') || b.dlug.dataPowstania.localeCompare(a.dlug.dataPowstania))
    const sumy: SumaWaluty[] = [...new Set(dlugi.filter((widok) => widok.wynik).map((widok) => widok.dlug.waluta))].sort().map((waluta) => {
      const kwoty = dlugi.filter((widok) => widok.wynik && widok.dlug.waluta === waluta).map((widok) => widok.wynik!.pozostaloGrosze * (widok.dlug.kierunek === 'do_mnie' ? 1 : -1))
      return { waluta, doOtrzymaniaGrosze: sumaGroszy(kwoty.filter((wartosc) => wartosc > 0)), doOddaniaGrosze: sumaGroszy(kwoty.filter((wartosc) => wartosc < 0).map((wartosc) => -wartosc)) }
    })
    return { osoby, dlugi, sumy, ograniczenie }
  })
}
