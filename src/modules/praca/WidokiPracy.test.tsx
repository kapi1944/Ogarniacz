import { cleanup as wyczysc, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach as poKazdym, beforeEach, describe, expect, it, vi } from 'vitest'
import { utworzMetadane } from '../../domain/fabryki'
import type { ElementPoczekalni, Projekt, Zadanie } from '../../domain/typy'
import { cofnijPrzeksztalceniePoczekalni, przeksztalcElementPoczekalni } from '../../services/PoczekalniaService'
import { WidokProjektow, WidokPoczekalni, WidokZadan } from './WidokiPracy'

const stan = vi.hoisted(() => ({
  zadania: [] as Zadanie[],
  projekty: [] as Projekt[],
  skrzynka: [] as ElementPoczekalni[],
  zapiszZadanie: vi.fn(),
  usunZadanie: vi.fn(),
  usunInbox: vi.fn(),
}))

vi.mock('../../hooks/usePodswietlenie', () => ({ usePodswietlenie: vi.fn() }))
vi.mock('../../app/KontekstAplikacji', () => ({ useAplikacja: () => ({ moze: () => true }) }))
vi.mock('../../hooks/useRepozytorium', () => ({
  useRepozytorium: (tabela: string) => {
    if (tabela === 'zadania') return { dane: stan.zadania, repozytorium: { zapisz: stan.zapiszZadanie, usun: stan.usunZadanie } }
    if (tabela === 'projekty') return { dane: stan.projekty, repozytorium: { zapisz: vi.fn(), usun: vi.fn() } }
    if (tabela === 'skrzynka') return { dane: stan.skrzynka, repozytorium: { zapisz: vi.fn(), usun: stan.usunInbox } }
    return { dane: [], repozytorium: { zapisz: vi.fn(), usun: vi.fn() } }
  },
}))
vi.mock('../../platform/platforma', () => ({ platforma: { haptyka: { sukces: vi.fn().mockResolvedValue(undefined) }, udostepnianie: { dostepne: () => false } } }))
vi.mock('../../services/PoczekalniaService', async (importujOryginal) => ({
  ...await importujOryginal<typeof import('../../services/PoczekalniaService')>(),
  przeksztalcElementPoczekalni: vi.fn(),
  cofnijPrzeksztalceniePoczekalni: vi.fn(),
  zapiszDoPoczekalni: vi.fn(),
}))

poKazdym(wyczysc)

beforeEach(() => {
  vi.clearAllMocks()
  stan.zadania = []
  stan.projekty = []
  stan.skrzynka = []
  stan.zapiszZadanie.mockResolvedValue(undefined)
  stan.usunZadanie.mockResolvedValue(undefined)
})

describe('codzienny przepływ pracy', () => {
  it('przekształca wpis Poczekalni jednym kliknięciem, pokazuje wynik i pozwala cofnąć', async () => {
    const element: ElementPoczekalni = { ...utworzMetadane('inbox-1'), tresc: 'Oddzwonić do administracji', zrodlo: 'tekst', status: 'do_sklasyfikowania' }
    stan.skrzynka = [element]
    vi.mocked(przeksztalcElementPoczekalni).mockResolvedValue({ typ: 'zadania', id: 'zadanie-1' })
    vi.mocked(cofnijPrzeksztalceniePoczekalni).mockResolvedValue(undefined)

    render(<MemoryRouter><WidokPoczekalni /></MemoryRouter>)
    fireEvent.click(screen.getAllByRole('button', { name: 'Zadanie' })[0])

    await screen.findByText(/Utworzono zadanie/)
    expect(screen.getByRole('link', { name: /Otwórz utworzony element/ })).toHaveAttribute('href', '/zadania?element=zadanie-1')
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij' }))
    await waitFor(() => expect(cofnijPrzeksztalceniePoczekalni).toHaveBeenCalledWith(element, { typ: 'zadania', id: 'zadanie-1' }))
    expect(screen.getByText('Wpis znowu czeka w Poczekalni.')).toBeInTheDocument()
  })

  it('zmienia priorytet, termin i projekt zadania w oknie szybkiej zmiany jednym zapisem', async () => {
    const zadanie: Zadanie = { ...utworzMetadane('zadanie-1'), tytul: 'Przygotować ofertę', opis: '', status: 'otwarte', priorytet: 'normalny', tagi: [], podzadania: [], powiazania: [] }
    const projekt: Projekt = { ...utworzMetadane('projekt-1'), nazwa: 'Nowa strona', opis: '', status: 'aktywne', blokady: '', nastepneDzialanie: 'Ustalić zakres' }
    stan.zadania = [zadanie]
    stan.projekty = [projekt]

    render(<MemoryRouter><WidokZadan /></MemoryRouter>)
    expect(screen.queryByLabelText('Priorytet')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Zmień priorytet, termin lub projekt: Przygotować ofertę' }))
    const okno = within(screen.getByRole('dialog'))
    fireEvent.change(okno.getByLabelText('Priorytet'), { target: { value: 'wysoki' } })
    fireEvent.change(okno.getByRole('textbox', { name: /Termin/ }), { target: { value: '12.09.2026' } })
    fireEvent.change(okno.getByLabelText('Projekt'), { target: { value: projekt.id } })
    fireEvent.click(okno.getByRole('button', { name: 'Zapisz' }))

    await waitFor(() => expect(stan.zapiszZadanie).toHaveBeenCalledTimes(1))
    expect(stan.zapiszZadanie).toHaveBeenCalledWith(expect.objectContaining({ priorytet: 'wysoki', termin: '2026-09-12', dataElementu: '2026-09-12', projektId: projekt.id }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('wyjaśnia zniknięcie wykonanego zadania i oferuje Cofnij', async () => {
    const zadanie: Zadanie = { ...utworzMetadane('zadanie-1'), tytul: 'Wysłać ofertę', opis: '', status: 'otwarte', priorytet: 'wysoki', tagi: [], podzadania: [], powiazania: [] }
    stan.zadania = [zadanie]
    render(<MemoryRouter><WidokZadan /></MemoryRouter>)

    fireEvent.click(screen.getByTitle('Oznacz jako wykonane'))

    await screen.findByText(/Oznaczono „Wysłać ofertę” jako wykonane/)
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij' }))
    await waitFor(() => expect(stan.zapiszZadanie).toHaveBeenLastCalledWith(zadanie))
    expect(screen.getByText('Cofnięto ostatnią zmianę zadania.')).toBeInTheDocument()
  })

  it('pokazuje następne działanie projektu i wyraźnie oznacza zaległe zadanie', () => {
    stan.projekty = [{ ...utworzMetadane('projekt-1'), nazwa: 'Nowa strona', opis: '', status: 'aktywne', blokady: '', nastepneDzialanie: 'Zebrać wymagania' }]
    stan.zadania = [{ ...utworzMetadane('zadanie-1'), tytul: 'Rozmowa z klientem', opis: '', status: 'otwarte', priorytet: 'wysoki', termin: '2020-01-01', projektId: 'projekt-1', tagi: [], podzadania: [], powiazania: [] }]

    render(<MemoryRouter><WidokProjektow /></MemoryRouter>)

    expect(screen.getByText((_, element) => element?.classList.contains('komunikat') === true && element.textContent?.includes('Następne działanie: Zebrać wymagania') === true)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Rozmowa z klientem · zaległe od 2020-01-01/ })).toHaveClass('tekst-bledu')
  })
})
