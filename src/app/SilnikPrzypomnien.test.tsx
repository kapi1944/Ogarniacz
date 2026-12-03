import { act, cleanup as wyczysc, render, waitFor } from '@testing-library/react'
import { afterEach as poKazdym, beforeEach, describe, expect, it, vi } from 'vitest'
import { baza } from '../data/BazaOgarniacza'
import { pobierzRepozytorium } from '../data/Repozytorium'
import { ustawBiezacyDostep } from '../services/UprawnieniaService'
import { utworzMetadane } from '../domain/fabryki'
import type { Przypomnienie } from '../domain/typy'
import { odroczPrzypomnienie, zamknijPrzypomnienie } from '../services/PrzypomnieniaService'
import { DOMYSLNE_USTAWIENIA } from '../domain/ustawienia'
import type { DanePowiadomienia } from '../platform/typy'
import { SilnikPrzypomnien } from './SilnikPrzypomnien'

const stan = vi.hoisted(() => ({
  dane: [] as Przypomnienie[],
  natywna: true,
  zgoda: true,
  profil: new AbortController(),
  /** Systemowe wyświetlenie — ostatni krok adaptera po przygotowaniu service workera. */
  wyswietl: vi.fn(),
  /** Oczekiwanie adaptera na `navigator.serviceWorker.getRegistration()`. */
  czekajNaRejestracje: vi.fn(),
  pobierz: vi.fn(),
  uzgodnij: vi.fn(),
  oznaczPodsumowanie: vi.fn(),
  sprawdzDawke: vi.fn(),
  nasluchujCykluZycia: vi.fn(),
  synchronizuj: vi.fn(),
  ustawienia: {
    updatedAt: '2026-09-10T10:00:00.000Z',
    powiadomienia: true,
    ukrywajSzczegolyZdrowotneWPowiadomieniach: false,
  },
  zapisz: vi.fn(),
  zapiszWiele: vi.fn(),
}))

vi.mock('../hooks/useRepozytorium', () => ({
  useRepozytorium: () => ({
    dane: stan.dane,
    repozytorium: stan,
  }),
}))

vi.mock(import('../services/PrzypomnieniaLekow'), async (oryginal) => ({
  ...await oryginal(),
  uzgodnijPrzypomnieniaLekow: stan.uzgodnij,
  sprawdzAlarmDawki: stan.sprawdzDawke,
  sciezkaAlarmuDawki: vi.fn(),
}))

vi.mock(import('../services/PodsumowaniePoPracyService'), async (oryginal) => ({
  ...await oryginal(),
  oznaczStanPodsumowaniaPoPracy: stan.oznaczPodsumowanie,
}))

vi.mock(import('../data/ProfileLokalne'), async (oryginal) => ({
  ...await oryginal(),
  pobierzSygnalProfilu: () => stan.profil.signal,
}))

// Model adaptera web: zgoda jest sprawdzana przed oczekiwaniem na service workera,
// a samo wyświetlenie następuje dopiero po zakończeniu tego oczekiwania.
vi.mock('../platform/platforma', () => ({
  platforma: {
    get natywna() { return stan.natywna },
    cyklZycia: { nasluchuj: stan.nasluchujCykluZycia },
    powiadomienia: {
      synchronizuj: stan.synchronizuj,
      async pokaz(dane: DanePowiadomienia) {
        if (!stan.zgoda) return false
        await stan.czekajNaRejestracje()
        return stan.wyswietl(dane)
      },
      async przygotujWyswietlanie() {
        if (!stan.zgoda) return undefined
        await stan.czekajNaRejestracje()
        return { czyZgoda: () => stan.zgoda, wyswietl: (dane: DanePowiadomienia) => stan.wyswietl(dane) }
      },
    },
  },
}))

vi.mock('./KontekstAplikacji', () => ({
  useAplikacja: () => ({
    ustawienia: stan.ustawienia,
  }),
}))

/** Wspólny dla „kart” menedżer Web Locks o semantyce `ifAvailable` i zwalniania po callbacku. */
function utworzBlokady() {
  const zajete = new Set<string>()
  const kolejki = new Map<string, (() => void)[]>()
  const blokady = {
    nazwy: [] as string[],
    odrzucone: 0,
    async request<T>(nazwa: string, opcjeLubCallback: LockOptions | ((blokada: Lock | null) => Promise<T>), callback?: (blokada: Lock | null) => Promise<T>): Promise<T> {
      const opcje = typeof opcjeLubCallback === 'function' ? {} : opcjeLubCallback
      const wykonaj = typeof opcjeLubCallback === 'function' ? opcjeLubCallback : callback!
      blokady.nazwy.push(nazwa)
      if (zajete.has(nazwa)) {
        if (opcje.ifAvailable) {
          blokady.odrzucone += 1
          return wykonaj(null)
        }
        await new Promise<void>((rozwiaz) => kolejki.set(nazwa, [...kolejki.get(nazwa) ?? [], rozwiaz]))
      }
      zajete.add(nazwa)
      try {
        return await wykonaj({ name: nazwa, mode: 'exclusive' } as Lock)
      } finally {
        zajete.delete(nazwa)
        kolejki.get(nazwa)?.shift()?.()
      }
    },
  }
  return blokady
}

let blokady = utworzBlokady()

function odroczenie<T = void>() {
  let rozwiaz!: (wartosc: T) => void
  const obietnica = new Promise<T>((tak) => { rozwiaz = tak })
  return { obietnica, rozwiaz }
}

async function ustawUstawienia(zmiany: Partial<typeof stan.ustawienia>) {
  stan.ustawienia = { ...stan.ustawienia, ...zmiany }
  await baza.tabela('ustawienia').put({ ...DOMYSLNE_USTAWIENIA, ...stan.ustawienia })
}

poKazdym(() => {
  wyczysc()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'locks')
})

beforeEach(async () => {
  vi.resetAllMocks()
  await baza.tabela('przypomnienia').clear()
  await baza.tabela('kolejkaSynchronizacji').clear()
  await baza.tabela('ustawienia').clear()
  stan.uzgodnij.mockImplementation(async () => stan.natywna ? stan.dane : baza.tabela('przypomnienia').toArray())
  stan.pobierz.mockImplementation((id: string) => pobierzRepozytorium('przypomnienia').pobierz(id))
  stan.natywna = true
  stan.zgoda = true
  stan.profil = new AbortController()
  stan.wyswietl.mockResolvedValue(true)
  stan.czekajNaRejestracje.mockResolvedValue(undefined)
  blokady = utworzBlokady()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: blokady })
  stan.nasluchujCykluZycia.mockResolvedValue(vi.fn())
  stan.ustawienia = {
    updatedAt: '2026-09-10T10:00:00.000Z',
    powiadomienia: true,
    ukrywajSzczegolyZdrowotneWPowiadomieniach: false,
  }
  await ustawUstawienia({})
  stan.dane = [{
    ...utworzMetadane('przypomnienie-1'),
    tytul: 'Spotkanie',
    typ: 'absolutne',
    czas: '2026-09-10T20:00:00.000Z',
    priorytet: 'normalny',
    stan: 'nowe',
    eskalacja: false,
  }]
  stan.synchronizuj.mockResolvedValue({ zaplanowanePrzypomnieniaIds: ['przypomnienie-1'] })
})

describe('połączenie Reminder Engine z Androidem', () => {
  it('uzgadnia harmonogram bez zmiany stanu domenowego po samym zaplanowaniu', async () => {
    render(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.synchronizuj).toHaveBeenCalledWith(stan.dane, true, false))
    expect(stan.dane[0].stan).toBe('nowe')
    expect(stan.zapisz).not.toHaveBeenCalled()
    expect(stan.zapiszWiele).not.toHaveBeenCalled()
  })

  it('uzgadnia harmonogram po ponownym uruchomieniu aplikacji', async () => {
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.synchronizuj).toHaveBeenCalledTimes(1))
    const zmienStan = stan.nasluchujCykluZycia.mock.calls[0][0]

    zmienStan('aktywny')

    await waitFor(() => expect(stan.synchronizuj).toHaveBeenCalledTimes(2))
  })

  it('uzgadnia harmonogram po zapisaniu wyniku ponownego przyznania uprawnienia', async () => {
    const widok = render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.synchronizuj).toHaveBeenCalledTimes(1))
    stan.ustawienia = {
      ...stan.ustawienia,
      updatedAt: '2026-09-10T10:01:00.000Z',
    }

    widok.rerender(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.synchronizuj).toHaveBeenCalledTimes(2))
  })
})


describe('dostarczanie zwykłych przypomnień poza Androidem', () => {
  const tabela = () => baza.tabela('przypomnienia')

  beforeEach(() => {
    stan.natywna = false
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-10T23:55:00'))
  })

  async function wrocDoAplikacji() {
    await act(async () => stan.nasluchujCykluZycia.mock.calls[0][0]('aktywny'))
  }

  async function poczekajNaDostarczenie(przypomnienie: Przypomnienie) {
    await waitFor(async () => {
      const zapisane = await tabela().get(przypomnienie.id)
      expect(zapisane?.stan).toBe('dostarczone')
      expect(zapisane?.odroczoneDo).toBe(przypomnienie.odroczoneDo)
    })
  }

  it('dostarcza zwykłe przypomnienie po upływie odroczenia poza Androidem', async () => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 15, new Date(Date.now() - 16 * 60_000))
    await tabela().put(odroczone)
    render(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledWith(expect.objectContaining({ tresc: 'Spotkanie' })))
    await poczekajNaDostarczenie(odroczone)
    expect(await baza.tabela('kolejkaSynchronizacji').toArray()).toMatchObject([{
      tabela: 'przypomnienia', rekordId: odroczone.id, operacja: 'aktualizacja',
      rekord: { stan: 'dostarczone', odroczoneDo: odroczone.odroczoneDo },
    }])
  })

  it('dostarcza nowe przypomnienie, czeka przez północ i respektuje ponowne odroczenie', async () => {
    const nowe = { ...stan.dane[0], czas: new Date().toISOString() }
    await tabela().put(nowe)
    render(<SilnikPrzypomnien />)
    await poczekajNaDostarczenie(nowe)

    const odroczone = odroczPrzypomnienie((await tabela().get(nowe.id))!, 15)
    await tabela().put(odroczone)
    await wrocDoAplikacji()
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(2))
    expect(stan.wyswietl).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date('2026-09-11T00:10:00'))
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(odroczone)

    const ponownie = odroczPrzypomnienie((await tabela().get(nowe.id))!, 15)
    await tabela().put(ponownie)
    await wrocDoAplikacji()
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(4))
    expect(stan.wyswietl).toHaveBeenCalledTimes(2)

    vi.setSystemTime(new Date('2026-09-11T00:25:00'))
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(ponownie)
    await wrocDoAplikacji()
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(6))
    expect(stan.wyswietl).toHaveBeenCalledTimes(3)
  })

  it.each(['wykonane', 'pominiete'] as const)('pomija nieaktualny odczyt po zmianie stanu na %s', async (stanKoncowy) => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put({ ...odroczone, stan: stanKoncowy })
    stan.uzgodnij.mockResolvedValueOnce([odroczone])
    render(<SilnikPrzypomnien />)

    await wrocDoAplikacji()
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(2))
    expect(stan.wyswietl).not.toHaveBeenCalled()
  })

  it.each([false, true])('kończy dostarczenie przy wznowieniu w trakcie wyświetlania (nowszy stan: %s)', async (zmienRekord) => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put(odroczone)
    let zakonczPokaz!: (pokazano: boolean) => void
    stan.wyswietl.mockReturnValueOnce(new Promise<boolean>((rozwiaz) => { zakonczPokaz = rozwiaz }))
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledTimes(1))

    const nowsze = odroczPrzypomnienie(odroczone, 15)
    if (zmienRekord) await tabela().put(nowsze)
    await wrocDoAplikacji()
    await act(async () => zakonczPokaz(true))

    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(2))
    if (zmienRekord) expect(await tabela().get(odroczone.id)).toEqual(nowsze)
    else await poczekajNaDostarczenie(odroczone)
    expect(stan.wyswietl).toHaveBeenCalledTimes(1)
  })

  it('zachowuje ścieżkę odroczonej dawki i pomija odroczone podsumowanie', async () => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    const podsumowanie: Przypomnienie = {
      ...odroczone, id: 'podsumowanie', echoPoPracy: { profilId: 'test', data: '2026-09-10' },
    }
    const dawka: Przypomnienie = {
      ...odroczone, id: 'dawka', dawkaLeku: {
        lekId: 'lek', dawkaId: 'rano', idWystapienia: 'test', data: '2026-09-10',
        planowanyCzas: odroczone.czas!, wersjaDawkowaniaId: '1', status: 'odroczone', wersjaStanu: '2',
      },
    }
    await tabela().bulkPut([podsumowanie, dawka])
    render(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledTimes(1))
    expect(stan.sprawdzDawke).toHaveBeenCalledExactlyOnceWith(dawka.id, '2')
    expect(stan.pobierz).not.toHaveBeenCalled()
    expect(stan.oznaczPodsumowanie).not.toHaveBeenCalled()
  })

  it('respektuje wyłączone powiadomienia i pozostawia odroczony rekord', async () => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put(odroczone)
    await ustawUstawienia({ powiadomienia: false })
    const widok = render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(1))
    expect(await tabela().get(odroczone.id)).toEqual(odroczone)
    expect(stan.wyswietl).not.toHaveBeenCalled()

    await ustawUstawienia({ powiadomienia: true })
    widok.rerender(<SilnikPrzypomnien />)
    await poczekajNaDostarczenie(odroczone)
  })

  it('ponownie sprawdza uprawnienia do źródła i ukrywa treść zdrowotną', async () => {
    const odroczone = { ...odroczPrzypomnienie(stan.dane[0], 0), zrodlo: { typ: 'wizyty' as const, id: 'wizyta-1' } }
    await tabela().put(odroczone)
    ustawBiezacyDostep((modul) => modul !== 'wizyty')
    await ustawUstawienia({ ukrywajSzczegolyZdrowotneWPowiadomieniach: true })
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(1))
    expect(await tabela().get(odroczone.id)).toEqual(odroczone)
    expect(stan.wyswietl).not.toHaveBeenCalled()

    ustawBiezacyDostep(() => true)
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(odroczone)
    expect(stan.wyswietl).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tresc: 'Przypomnienie dotyczące zdrowia' }))
  })

  it.each([false, new Error('Błąd adaptera')])('ponawia wyświetlenie po odmowie lub błędzie adaptera (%s)', async (wynik) => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put(odroczone)
    if (wynik === false) stan.wyswietl.mockResolvedValueOnce(false)
    else stan.wyswietl.mockRejectedValueOnce(wynik)
    render(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledTimes(1))
    expect(await tabela().get(odroczone.id)).toEqual(odroczone)
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(odroczone)
    expect(stan.wyswietl).toHaveBeenCalledTimes(2)
  })
})

describe('współbieżne dostarczanie przypomnień w Web/PWA (RD-2A)', () => {
  const tabela = () => baza.tabela('przypomnienia')
  const nalezne = () => odroczPrzypomnienie(stan.dane[0], 0)

  beforeEach(() => {
    stan.natywna = false
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-09-10T23:55:00'))
  })

  /** Zatrzymuje adapter na oczekiwaniu na service workera i zwraca zwolnienie bariery. */
  async function zatrzymajNaServiceWorkerze() {
    const bariera = odroczenie()
    stan.czekajNaRejestracje.mockImplementationOnce(() => bariera.obietnica)
    return bariera
  }

  /** Kończy bieżący przebieg: kolejny przebieg tej samej instancji czeka na poprzedni. */
  async function zakonczPrzebieg(instancja = 0, oczekiwaneUzgodnienia = 2) {
    await act(async () => stan.nasluchujCykluZycia.mock.calls[instancja][0]('aktywny'))
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(oczekiwaneUzgodnienia))
  }

  async function bezZapisuPotwierdzenia(rekord: Przypomnienie) {
    expect(await tabela().get(rekord.id)).toEqual(rekord)
    expect(await baza.tabela('kolejkaSynchronizacji').toArray()).toEqual([])
  }

  it.each([
    ['A: wykonanie', (rekord: Przypomnienie) => zamknijPrzypomnienie(rekord)],
    ['B: ponowne odroczenie', (rekord: Przypomnienie) => odroczPrzypomnienie(rekord, 15)],
    ['C: usunięcie', (rekord: Przypomnienie) => ({ ...rekord, usunietoAt: new Date().toISOString(), updatedAt: new Date(Date.now() + 1).toISOString() })],
    ['C: pominięcie', (rekord: Przypomnienie) => ({ ...rekord, stan: 'pominiete' as const, updatedAt: new Date(Date.now() + 1).toISOString() })],
  ])('%s podczas oczekiwania na service workera blokuje wyświetlenie', async (_opis, zmien) => {
    const rekord = nalezne()
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.czekajNaRejestracje).toHaveBeenCalledTimes(1))

    const nowsze = zmien(rekord)
    await tabela().put(nowsze)
    await act(async () => bariera.rozwiaz())
    await zakonczPrzebieg()

    expect(stan.wyswietl).not.toHaveBeenCalled()
    expect(await tabela().get(rekord.id)).toEqual(nowsze)
    expect(await baza.tabela('kolejkaSynchronizacji').toArray()).toEqual([])
  })

  it('D: dwie instancje aplikacji dostarczają ten sam rekord tylko raz', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    render(<SilnikPrzypomnien />)
    // Obie instancje doszły do punktu dostarczenia: oczekują na adapter albo nie uzyskały blokady.
    await waitFor(() => expect(stan.czekajNaRejestracje.mock.calls.length + blokady.odrzucone).toBe(2))

    await act(async () => bariera.rozwiaz())
    await waitFor(async () => expect((await tabela().get(rekord.id))?.stan).toBe('dostarczone'))
    await act(async () => stan.nasluchujCykluZycia.mock.calls[0][0]('aktywny'))
    await act(async () => stan.nasluchujCykluZycia.mock.calls[1][0]('aktywny'))
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(4))

    expect(stan.wyswietl).toHaveBeenCalledTimes(1)
    expect(await baza.tabela('kolejkaSynchronizacji').toArray()).toHaveLength(1)
  })

  it('E: zmiana profilu podczas oczekiwania nie wyświetla i nie zapisuje potwierdzenia', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.czekajNaRejestracje).toHaveBeenCalledTimes(1))

    stan.profil.abort()
    await act(async () => bariera.rozwiaz())
    await zakonczPrzebieg()

    expect(stan.wyswietl).not.toHaveBeenCalled()
    await bezZapisuPotwierdzenia(rekord)
  })

  it('E: zmiana profilu w trakcie wyświetlania nie zapisuje potwierdzenia w innym kontekście', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    const wyswietlenie = odroczenie<boolean>()
    stan.wyswietl.mockReturnValueOnce(wyswietlenie.obietnica)
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledTimes(1))

    stan.profil.abort()
    await act(async () => wyswietlenie.rozwiaz(true))
    await zakonczPrzebieg()

    await bezZapisuPotwierdzenia(rekord)
  })

  it('F: odebranie dostępu do danych podczas oczekiwania blokuje wyświetlenie', async () => {
    const rekord = { ...nalezne(), zrodlo: { typ: 'wizyty' as const, id: 'wizyta-1' } }
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.czekajNaRejestracje).toHaveBeenCalledTimes(1))

    ustawBiezacyDostep((modul) => modul !== 'wizyty')
    await act(async () => bariera.rozwiaz())
    await zakonczPrzebieg()

    expect(stan.wyswietl).not.toHaveBeenCalled()
    await bezZapisuPotwierdzenia(rekord)
  })

  it('F: cofnięcie zgody na powiadomienia podczas oczekiwania blokuje wyświetlenie', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.czekajNaRejestracje).toHaveBeenCalledTimes(1))

    stan.zgoda = false
    await act(async () => bariera.rozwiaz())
    await zakonczPrzebieg()

    expect(stan.wyswietl).not.toHaveBeenCalled()
    await bezZapisuPotwierdzenia(rekord)
  })

  it('F: wyłączenie powiadomień i ukrycie treści podczas oczekiwania działa bez starego snapshotu', async () => {
    const rekord = { ...nalezne(), zrodlo: { typ: 'wizyty' as const, id: 'wizyta-1' } }
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.czekajNaRejestracje).toHaveBeenCalledTimes(1))

    await baza.tabela('ustawienia').put({ ...DOMYSLNE_USTAWIENIA, ...stan.ustawienia, ukrywajSzczegolyZdrowotneWPowiadomieniach: true })
    await act(async () => bariera.rozwiaz())
    await waitFor(async () => expect((await tabela().get(rekord.id))?.stan).toBe('dostarczone'))
    expect(stan.wyswietl).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tresc: 'Przypomnienie dotyczące zdrowia' }))
  })

  it('F: wyłączenie powiadomień podczas oczekiwania blokuje wyświetlenie', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.czekajNaRejestracje).toHaveBeenCalledTimes(1))

    await baza.tabela('ustawienia').put({ ...DOMYSLNE_USTAWIENIA, ...stan.ustawienia, powiadomienia: false })
    await act(async () => bariera.rozwiaz())
    await zakonczPrzebieg()

    expect(stan.wyswietl).not.toHaveBeenCalled()
    await bezZapisuPotwierdzenia(rekord)
  })

  it('G: wznowienie aplikacji podczas oczekiwania kończy się jednym dostarczeniem', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    const bariera = await zatrzymajNaServiceWorkerze()
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.czekajNaRejestracje).toHaveBeenCalledTimes(1))

    await act(async () => stan.nasluchujCykluZycia.mock.calls[0][0]('aktywny'))
    await act(async () => bariera.rozwiaz())
    await waitFor(async () => expect((await tabela().get(rekord.id))?.stan).toBe('dostarczone'))
    await zakonczPrzebieg(0, 3)

    expect(stan.wyswietl).toHaveBeenCalledTimes(1)
    expect(await baza.tabela('kolejkaSynchronizacji').toArray()).toHaveLength(1)
  })

  it('dwa niezależne przypomnienia z tą samą ścieżką mają odrębne identyfikatory dostarczenia', async () => {
    const zrodlo = { typ: 'zadania' as const, id: 'zadanie-1' }
    const pierwsze = { ...nalezne(), zrodlo }
    const drugie = { ...pierwsze, id: 'przypomnienie-2' }
    await tabela().bulkPut([pierwsze, drugie])
    render(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledTimes(2))
    const [a, b] = stan.wyswietl.mock.calls.map(([dane]) => dane as DanePowiadomienia)
    expect(a.sciezka).toBe(b.sciezka)
    expect(a.identyfikator).toBeTruthy()
    expect(b.identyfikator).toBeTruthy()
    expect(a.identyfikator).not.toBe(b.identyfikator)
  })

  it('kolejne odroczenie tego samego przypomnienia ma nowy identyfikator dostarczenia', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    render(<SilnikPrzypomnien />)
    await waitFor(async () => expect((await tabela().get(rekord.id))?.stan).toBe('dostarczone'))

    await tabela().put(odroczPrzypomnienie((await tabela().get(rekord.id))!, 15))
    vi.setSystemTime(new Date('2026-09-11T00:15:00'))
    await act(async () => stan.nasluchujCykluZycia.mock.calls[0][0]('aktywny'))
    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledTimes(2))
    const [pierwsze, drugie] = stan.wyswietl.mock.calls.map(([dane]) => (dane as DanePowiadomienia).identyfikator)
    expect(pierwsze).toBeTruthy()
    expect(drugie).not.toBe(pierwsze)
  })

  it('blokada koordynacji jest rozdzielona per baza profilu i rekord', async () => {
    const rekord = nalezne()
    await tabela().put(rekord)
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.wyswietl).toHaveBeenCalledTimes(1))
    expect(blokady.nazwy).toEqual([`ogarniacz-dostarczenie:${baza.name}:${encodeURIComponent(rekord.id)}`])
  })

  it('bez Web Locks nie wyświetla systemowo i nie oznacza dostarczenia', async () => {
    Reflect.deleteProperty(navigator, 'locks')
    const rekord = nalezne()
    await tabela().put(rekord)
    render(<SilnikPrzypomnien />)
    await zakonczPrzebieg()

    expect(stan.wyswietl).not.toHaveBeenCalled()
    await bezZapisuPotwierdzenia(rekord)
  })
})
