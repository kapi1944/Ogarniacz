import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { baza, BazaOgarniacza, ustawBazePrzedUruchomieniem } from '../../data/BazaOgarniacza'
import { ustawBiezacyDostep } from '../../services/UprawnieniaService'
import { dodajOsobeFinansowa, utworzZobowiazanie, zarejestrujOperacjeZobowiazania } from '../../services/ZobowiazaniaService'
import { parsujDeepLink } from '../../platform/trasy'
import WidokDlugow from './WidokDlugow'

vi.mock('../../app/KontekstAplikacji', () => ({ useAplikacja: () => ({ gotowyDostep: true }) }))
const polecenie = (oczekiwanaRewizja = 0) => ({ idZapisu: crypto.randomUUID(), oczekiwanaRewizja })
const wpisz = (etykieta: string, wartosc: string) => fireEvent.change(screen.getByRole('textbox', { name: new RegExp('^' + etykieta) }), { target: { value: wartosc } })
function pokaz(trasa = '/finanse/dlugi') {
  return render(<MemoryRouter initialEntries={[trasa]}><Routes><Route path="/finanse" element={<h1>Finanse osobiste</h1>} /><Route path="/finanse/dlugi" element={<WidokDlugow />} /><Route path="/finanse/dlugi/:dlugId" element={<WidokDlugow />} /></Routes></MemoryRouter>)
}
beforeEach(async () => {
  localStorage.clear(); ustawBiezacyDostep(() => true)
  ustawBazePrzedUruchomieniem(new BazaOgarniacza('test-ui-dlugi-' + crypto.randomUUID())); await baza.open()
})
afterEach(async () => { cleanup(); vi.restoreAllMocks(); ustawBiezacyDostep(); localStorage.clear(); await baza.delete() })

it('dodaje należność z nową osobą w jednym oknie i pokazuje ją w sumach', async () => {
  pokaz()
  fireEvent.click(await screen.findByRole('button', { name: 'Zapisz należność' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Zapisz dług' })).toBeEnabled())
  fireEvent.change(screen.getByRole('combobox', { name: 'Kto jest winien' }), { target: { value: '__nowa__' } })
  wpisz('Nazwa nowej osoby', 'Ola'); wpisz('Czego dotyczy', 'Bilet na koncert'); wpisz('Kwota', '150,00')
  fireEvent.click(screen.getByRole('button', { name: 'Zapisz dług' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Bilet na koncert' })).toBeInTheDocument()
  expect(screen.getByText('Należność od: Ola')).toBeInTheDocument()
  expect(await baza.tabela('osobyFinansowe').count()).toBe(1)
})

it('zapisuje spłatę, wymaga potwierdzenia nadpłaty i pozwala cofnąć zapis', async () => {
  const osobaId = crypto.randomUUID(), id = crypto.randomUUID()
  await dodajOsobeFinansowa(osobaId, { nazwa: 'Marek' }, polecenie())
  await utworzZobowiazanie(id, { osobaId, kierunek: 'do_mnie', nazwa: 'Pożyczka', kwotaPoczatkowaGrosze: 10000, waluta: 'PLN', dataPowstania: '2026-12-01', opis: '', rodzajZrodla: 'pozyczka', rewizjaOsoby: 1 }, polecenie())
  pokaz(`/finanse/dlugi/${id}`)
  fireEvent.click(await screen.findByRole('button', { name: 'Zapisz otrzymaną spłatę' }))
  wpisz('Kwota', '120,00')
  fireEvent.click(screen.getByRole('button', { name: 'Zapisz: spłata' }))
  expect(await screen.findByText(/Potwierdź nadpłatę/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: /Potwierdzam, że wpłynęło więcej/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Zapisz: spłata' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(await screen.findByText('Nadpłata do oddania')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Oddaj nadpłatę' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cofnij zapis' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Potwierdź' }))
  expect(await screen.findByText(/· cofnięta/)).toBeInTheDocument()
  expect(screen.getByText('Pozostało')).toBeInTheDocument()
})

it('rozdziela należności i moje długi, filtruje osobę i odrzuca obcy adres', async () => {
  const osobaId = crypto.randomUUID()
  await dodajOsobeFinansowa(osobaId, { nazwa: 'Marek' }, polecenie())
  const dane = (nazwa: string, kierunek: 'do_mnie' | 'ode_mnie', rewizjaOsoby: number) => ({ osobaId, kierunek, nazwa, kwotaPoczatkowaGrosze: 5000, waluta: 'PLN', dataPowstania: '2026-12-01', opis: '', rodzajZrodla: 'pozyczka' as const, rewizjaOsoby })
  const splacony = crypto.randomUUID()
  await utworzZobowiazanie(crypto.randomUUID(), dane('Za pizzę', 'do_mnie', 1), polecenie())
  await utworzZobowiazanie(splacony, dane('Za kino', 'do_mnie', 1), polecenie())
  await utworzZobowiazanie(crypto.randomUUID(), dane('Pożyczka od Marka', 'ode_mnie', 1), polecenie())
  await zarejestrujOperacjeZobowiazania(splacony, crypto.randomUUID(), { rodzaj: 'splata', kwotaGrosze: 5000, dataOperacji: '2026-12-02', opis: '', potwierdzonoNadplate: false }, polecenie(1))
  pokaz()
  expect(await screen.findByRole('link', { name: 'Za pizzę' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Za kino' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Pożyczka od Marka' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox', { name: 'Pokaż' }), { target: { value: 'zamkniete' } })
  expect(await screen.findByRole('link', { name: 'Za kino' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'Moje długi' }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Pokaż' }), { target: { value: 'otwarte' } })
  expect(await screen.findByRole('link', { name: 'Pożyczka od Marka' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'Osoby' }))
  expect(await screen.findByRole('heading', { name: 'Marek' })).toBeInTheDocument()
  expect(parsujDeepLink(`ogarniacz://finanse/dlugi/${osobaId}`)).toBe(`/finanse/dlugi/${osobaId}`)
  expect(parsujDeepLink('ogarniacz://finanse/dlugi/nie-uuid')).toBeNull()
})

it('odmawia bez dostępu Właściciela', async () => {
  ustawBiezacyDostep(() => false)
  pokaz()
  expect(await screen.findByText(/Brak dostępu/)).toBeInTheDocument()
})
