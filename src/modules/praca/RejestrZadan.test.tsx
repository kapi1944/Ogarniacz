import Dexie from 'dexie'
import { afterEach as poKazdym, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup as wyczysc, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { baza, inicjalizujBaze } from '../../data/BazaOgarniacza'
import { pobierzRepozytorium } from '../../data/Repozytorium'
import { utworzMetadane } from '../../domain/fabryki'
import type { Zadanie } from '../../domain/typy'
import { WidokZadan } from './WidokiPracy'

vi.mock('../../app/KontekstAplikacji', () => ({ useAplikacja: () => ({ moze: () => true }) }))

describe.sequential('Rejestr Zadania', () => {
  beforeEach(async () => { baza.close(); await Dexie.delete('ogarniacz-v1'); await inicjalizujBaze() })
  poKazdym(() => { wyczysc(); baza.close() })

  it('zachowuje stare zadanie, edytuje zwykłe pole i własną właściwość', async () => {
    const zadanie: Zadanie = { ...utworzMetadane('zadanie-rejestr-1'), tytul: 'Stare zadanie', opis: 'Opis', status: 'otwarte', priorytet: 'normalny', tagi: [], podzadania: [], powiazania: [] }
    await pobierzRepozytorium('zadania').zapisz(zadanie)
    render(<MemoryRouter><WidokZadan /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj właściwość' }))
    fireEvent.change(screen.getByLabelText('Nazwa'), { target: { value: 'Klient' } })
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dodaj właściwość' })).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Stare zadanie')).toBeInTheDocument())
    fireEvent.click(screen.getByTitle('Edytuj'))
    fireEvent.change(screen.getByLabelText('Tytuł'), { target: { value: 'Zmienione zadanie' } })
    fireEvent.change(await screen.findByLabelText('Klient'), { target: { value: 'Ogarniacz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
    await waitFor(async () => { const zapisane = await pobierzRepozytorium('zadania').pobierz(zadanie.id); expect(zapisane?.tytul).toBe('Zmienione zadanie'); expect(Object.values(zapisane?.polaWlasne ?? {}) as unknown[]).toContain('Ogarniacz') })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zapisz' })).not.toBeInTheDocument())
    expect(await screen.findByText('Zmienione zadanie')).toBeInTheDocument()
  })

  it('zmienia priorytet przez istniejącą akcję domenową Zadania', async () => {
    const zadanie: Zadanie = { ...utworzMetadane('zadanie-rejestr-2'), tytul: 'Priorytet', opis: '', status: 'otwarte', priorytet: 'normalny', tagi: [], podzadania: [], powiazania: [] }
    await pobierzRepozytorium('zadania').zapisz(zadanie)
    render(<MemoryRouter><WidokZadan /></MemoryRouter>)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Zmień priorytet, termin lub projekt: Priorytet' }))[0])
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Priorytet'), { target: { value: 'wysoki' } })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zapisz' }))
    await waitFor(async () => expect(await pobierzRepozytorium('zadania').pobierz(zadanie.id)).toMatchObject({ priorytet: 'wysoki' }))
    expect(await screen.findByText('Zapisano zmiany „Priorytet”.')).toBeInTheDocument()
  })
})
