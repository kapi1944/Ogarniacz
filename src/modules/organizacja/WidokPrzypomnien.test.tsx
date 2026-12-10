import Dexie from 'dexie'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { baza, inicjalizujBaze } from '../../data/BazaOgarniacza'
import { pobierzRepozytorium } from '../../data/Repozytorium'
import { utworzMetadane } from '../../domain/fabryki'
import type { Przypomnienie } from '../../domain/typy'
import { WidokPrzypomnien } from './WidokiOrganizacji'

beforeEach(async () => { baza.close(); await Dexie.delete('ogarniacz-v1'); await inicjalizujBaze() })
afterEach(() => { cleanup(); baza.close() })

const przypomnienie = (id: string, tytul: string, czas: Date, zrodlo?: Przypomnienie['zrodlo']): Przypomnienie => ({ ...utworzMetadane(id), tytul, typ: 'absolutne', czas: czas.toISOString(), priorytet: 'normalny', stan: 'nowe', eskalacja: false, zrodlo })

it('dzieli przypomnienia na zakładki i pokazuje nazwę modułu źródłowego zamiast identyfikatora', async () => {
  const godzine = 60 * 60 * 1000
  await pobierzRepozytorium('przypomnienia').zapiszWiele([
    przypomnienie('p1', 'Dawka leku: Witamina D', new Date(Date.now() - godzine), { typ: 'leki', id: '90e6eb7d-b0c4-48e5-b6c3-fde068854085' }),
    przypomnienie('p2', 'Zapłać czynsz', new Date(Date.now() + 24 * godzine)),
  ])
  render(<MemoryRouter initialEntries={['/przypomnienia']}><WidokPrzypomnien /></MemoryRouter>)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(await screen.findByText('Dawka leku: Witamina D')).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Do reakcji (1)' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('link', { name: 'Leki' })).toHaveAttribute('href', '/zdrowie/leki?element=90e6eb7d-b0c4-48e5-b6c3-fde068854085')
  expect(screen.queryByText(/90e6eb7d/)).not.toBeInTheDocument()
  expect(screen.queryByText('Zapłać czynsz')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'Nadchodzące (1)' }))
  expect(await screen.findByText('Zapłać czynsz')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: 'Wszystkie' }))
  expect(await screen.findByRole('heading', { level: 2, name: 'Wszystkie przypomnienia' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
})
