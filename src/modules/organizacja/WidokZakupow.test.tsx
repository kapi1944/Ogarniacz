import Dexie from 'dexie'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { baza, inicjalizujBaze } from '../../data/BazaOgarniacza'
import { pobierzRepozytorium } from '../../data/Repozytorium'
import { utworzMetadane } from '../../domain/fabryki'
import { WidokZakupow } from './WidokiOrganizacji'

beforeEach(async () => { baza.close(); await Dexie.delete('ogarniacz-v1'); await inicjalizujBaze() })
afterEach(() => { cleanup(); baza.close() })

it('dodaje pozycję, zmienia ilość i cenę w oknie oraz trzyma akcje listy w menu', async () => {
  await pobierzRepozytorium('listyZakupow').zapisz({ ...utworzMetadane('l1'), nazwa: 'Spożywcze', aktywna: true })
  render(<MemoryRouter><WidokZakupow /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Spożywcze', level: 2 })
  expect(screen.queryByRole('button', { name: 'Zapisz jako wydatek' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Nazwa pozycji'), { target: { value: 'Mleko' } })
  fireEvent.change(screen.getByLabelText('Ilość'), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Dodaj' }))
  expect(await screen.findByText('Mleko')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Ilość i cena: Mleko' }))
  const okno = within(screen.getByRole('dialog'))
  fireEvent.change(okno.getByLabelText('Cena rzeczywista (zł)'), { target: { value: '3,49' } })
  fireEvent.click(okno.getByRole('button', { name: 'Zapisz' }))
  await waitFor(async () => expect((await pobierzRepozytorium('pozycjeZakupow').lista())[0]).toMatchObject({ nazwa: 'Mleko', ilosc: '2', cenaRzeczywista: 3.49 }))
  fireEvent.click(screen.getByRole('button', { name: 'Akcje listy Spożywcze' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Zapisz jako wydatek' }))
  await waitFor(async () => expect((await pobierzRepozytorium('wydatki').lista())[0]).toMatchObject({ kwota: 6.98, kategoria: 'Zakupy' }))
  fireEvent.click(screen.getByRole('button', { name: 'Akcje listy Spożywcze' }))
  expect(screen.getByRole('menuitem', { name: 'Zapisz jako wydatek' })).toBeDisabled()
})
