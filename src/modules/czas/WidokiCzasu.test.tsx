import Dexie from 'dexie'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { baza, inicjalizujBaze } from '../../data/BazaOgarniacza'
import { pobierzRepozytorium } from '../../data/Repozytorium'
import { MemoryRouter } from 'react-router-dom'
import { WidokGrafiku } from './WidokiCzasu'

beforeEach(async () => { baza.close(); await Dexie.delete('ogarniacz-v1'); await inicjalizujBaze() })
afterEach(() => { cleanup(); baza.close() })

it('zapisuje offline urlop i wyjątek z ręcznie wpisanych dat i godzin', async () => {
  render(<MemoryRouter initialEntries={['/grafik?zakladka=urlopy']}><WidokGrafiku /></MemoryRouter>)
  expect(screen.getByRole('tab', { name: 'Urlopy' })).toHaveAttribute('aria-selected', 'true')
  const urlop = within(screen.getByRole('heading', { name: 'Dodaj urlop / dzień wolny' }).closest('section')!)
  fireEvent.change(urlop.getByRole('textbox', { name: /^Od/ }), { target: { value: '10.11.2026' } })
  fireEvent.change(urlop.getByRole('textbox', { name: /^Do/ }), { target: { value: '09.11.2026' } })
  expect(urlop.getByRole('textbox', { name: /^Do/ })).toBeInvalid()
  fireEvent.change(urlop.getByRole('textbox', { name: /^Do/ }), { target: { value: '12.11.2026' } })
  fireEvent.click(urlop.getByRole('button', { name: 'Dodaj urlop' }))
  await waitFor(async () => expect(await pobierzRepozytorium('urlopy').lista()).toEqual([expect.objectContaining({ dataOd: '2026-11-10', dataDo: '2026-11-12' })]))
  fireEvent.click(screen.getByRole('tab', { name: 'Tydzień i wyjątki' }))
  const wyjatek = within(screen.getByRole('heading', { name: 'Dodaj wyjątek' }).closest('section')!)
  fireEvent.change(wyjatek.getByRole('textbox', { name: /^Data/ }), { target: { value: '13.11.2026' } })
  fireEvent.change(wyjatek.getByLabelText('Od', { exact: true }), { target: { value: '09:30' } })
  fireEvent.change(wyjatek.getByLabelText('Do', { exact: true }), { target: { value: '14:15' } })
  fireEvent.click(wyjatek.getByRole('button', { name: 'Dodaj wyjątek' }))
  await waitFor(async () => expect(await pobierzRepozytorium('wyjatkiGrafiku').lista()).toEqual([expect.objectContaining({ data: '2026-11-13', od: '09:30', do: '14:15' })]))
})

it('pokazuje kalendarz miesiąca z urlopem i szczegóły wybranego dnia', async () => {
  const dzisiaj = new Date().toISOString().slice(0, 10)
  await pobierzRepozytorium('urlopy').zapisz({ id: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', dataOd: dzisiaj, dataDo: dzisiaj, typ: 'wypoczynkowy', status: 'potwierdzony', opis: 'Wyjazd' })
  render(<MemoryRouter><WidokGrafiku /></MemoryRouter>)
  expect(screen.getByRole('tab', { name: 'Kalendarz' })).toHaveAttribute('aria-selected', 'true')
  expect(await screen.findByText(/Wyjazd/)).toBeInTheDocument()
  expect(screen.getAllByRole('gridcell').filter((dzien) => !(dzien as HTMLButtonElement).disabled).length).toBeGreaterThanOrEqual(28)
})
