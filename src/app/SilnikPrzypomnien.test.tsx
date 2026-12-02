import { act, cleanup as wyczysc, render, waitFor } from '@testing-library/react'
import { afterEach as poKazdym, beforeEach, describe, expect, it, vi } from 'vitest'
import { baza } from '../data/BazaOgarniacza'
import { pobierzRepozytorium } from '../data/Repozytorium'
import { ustawBiezacyDostep } from '../services/UprawnieniaService'
import { utworzMetadane } from '../domain/fabryki'
import type { Przypomnienie } from '../domain/typy'
import { odroczPrzypomnienie } from '../services/PrzypomnieniaService'
import { SilnikPrzypomnien } from './SilnikPrzypomnien'

const stan = vi.hoisted(() => ({
  dane: [] as Przypomnienie[],
  natywna: true,
  pokaz: vi.fn(),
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

vi.mock('../platform/platforma', () => ({
  platforma: {
    get natywna() { return stan.natywna },
    cyklZycia: { nasluchuj: stan.nasluchujCykluZycia },
    powiadomienia: { synchronizuj: stan.synchronizuj, pokaz: stan.pokaz },
  },
}))

vi.mock('./KontekstAplikacji', () => ({
  useAplikacja: () => ({
    ustawienia: stan.ustawienia,
  }),
}))

poKazdym(() => {
  wyczysc()
  vi.useRealTimers()
})

beforeEach(async () => {
  vi.resetAllMocks()
  await baza.tabela('przypomnienia').clear()
  await baza.tabela('kolejkaSynchronizacji').clear()
  stan.uzgodnij.mockImplementation(async () => stan.natywna ? stan.dane : baza.tabela('przypomnienia').toArray())
  stan.pobierz.mockImplementation((id: string) => pobierzRepozytorium('przypomnienia').pobierz(id))
  stan.natywna = true
  stan.pokaz.mockResolvedValue(true)
  stan.nasluchujCykluZycia.mockResolvedValue(vi.fn())
  stan.ustawienia = {
    updatedAt: '2026-09-10T10:00:00.000Z',
    powiadomienia: true,
    ukrywajSzczegolyZdrowotneWPowiadomieniach: false,
  }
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

    await waitFor(() => expect(stan.pokaz).toHaveBeenCalledWith(expect.objectContaining({ tresc: 'Spotkanie' })))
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
    expect(stan.pokaz).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date('2026-09-11T00:10:00'))
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(odroczone)

    const ponownie = odroczPrzypomnienie((await tabela().get(nowe.id))!, 15)
    await tabela().put(ponownie)
    await wrocDoAplikacji()
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(4))
    expect(stan.pokaz).toHaveBeenCalledTimes(2)

    vi.setSystemTime(new Date('2026-09-11T00:25:00'))
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(ponownie)
    await wrocDoAplikacji()
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(6))
    expect(stan.pokaz).toHaveBeenCalledTimes(3)
  })

  it.each(['wykonane', 'pominiete'] as const)('pomija nieaktualny odczyt po zmianie stanu na %s', async (stanKoncowy) => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put({ ...odroczone, stan: stanKoncowy })
    stan.uzgodnij.mockResolvedValueOnce([odroczone])
    render(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.pobierz).toHaveBeenCalledWith(odroczone.id))
    await wrocDoAplikacji()
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(2))
    expect(stan.pokaz).not.toHaveBeenCalled()
  })

  it.each([false, true])('kończy dostarczenie przy wznowieniu w trakcie wyświetlania (nowszy stan: %s)', async (zmienRekord) => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put(odroczone)
    let zakonczPokaz!: (pokazano: boolean) => void
    stan.pokaz.mockReturnValueOnce(new Promise<boolean>((rozwiaz) => { zakonczPokaz = rozwiaz }))
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.pokaz).toHaveBeenCalledTimes(1))

    const nowsze = odroczPrzypomnienie(odroczone, 15)
    if (zmienRekord) await tabela().put(nowsze)
    await wrocDoAplikacji()
    await act(async () => zakonczPokaz(true))

    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(2))
    if (zmienRekord) expect(await tabela().get(odroczone.id)).toEqual(nowsze)
    else await poczekajNaDostarczenie(odroczone)
    expect(stan.pokaz).toHaveBeenCalledTimes(1)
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

    await waitFor(() => expect(stan.pokaz).toHaveBeenCalledTimes(1))
    expect(stan.sprawdzDawke).toHaveBeenCalledExactlyOnceWith(dawka.id, '2')
    expect(stan.pobierz).not.toHaveBeenCalled()
    expect(stan.oznaczPodsumowanie).not.toHaveBeenCalled()
  })

  it('respektuje wyłączone powiadomienia i pozostawia odroczony rekord', async () => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put(odroczone)
    stan.ustawienia.powiadomienia = false
    const widok = render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(1))
    expect(await tabela().get(odroczone.id)).toEqual(odroczone)
    expect(stan.pokaz).not.toHaveBeenCalled()

    stan.ustawienia.powiadomienia = true
    widok.rerender(<SilnikPrzypomnien />)
    await poczekajNaDostarczenie(odroczone)
  })

  it('ponownie sprawdza uprawnienia do źródła i ukrywa treść zdrowotną', async () => {
    const odroczone = { ...odroczPrzypomnienie(stan.dane[0], 0), zrodlo: { typ: 'wizyty' as const, id: 'wizyta-1' } }
    await tabela().put(odroczone)
    ustawBiezacyDostep((modul) => modul !== 'wizyty')
    stan.ustawienia.ukrywajSzczegolyZdrowotneWPowiadomieniach = true
    render(<SilnikPrzypomnien />)
    await waitFor(() => expect(stan.uzgodnij).toHaveBeenCalledTimes(1))
    expect(await tabela().get(odroczone.id)).toEqual(odroczone)
    expect(stan.pokaz).not.toHaveBeenCalled()

    ustawBiezacyDostep(() => true)
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(odroczone)
    expect(stan.pokaz).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tresc: 'Przypomnienie dotyczące zdrowia' }))
  })

  it.each([false, new Error('Błąd adaptera')])('ponawia wyświetlenie po odmowie lub błędzie adaptera (%s)', async (wynik) => {
    const odroczone = odroczPrzypomnienie(stan.dane[0], 0)
    await tabela().put(odroczone)
    if (wynik === false) stan.pokaz.mockResolvedValueOnce(false)
    else stan.pokaz.mockRejectedValueOnce(wynik)
    render(<SilnikPrzypomnien />)

    await waitFor(() => expect(stan.pokaz).toHaveBeenCalledTimes(1))
    expect(await tabela().get(odroczone.id)).toEqual(odroczone)
    await wrocDoAplikacji()
    await poczekajNaDostarczenie(odroczone)
    expect(stan.pokaz).toHaveBeenCalledTimes(2)
  })
})
