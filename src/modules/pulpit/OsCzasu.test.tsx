import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { DOMYSLNE_USTAWIENIA } from '../../domain/ustawienia'
import type { ElementOgarniacza } from '../../domain/elementyOgarniacza'
import { utworzHarmonogramDnia } from './logikaOsiCzasu'
import { OsCzasu } from './OsCzasu'

const DATA = '2026-12-02'
const ELEMENT: ElementOgarniacza = { id: 'zadanie', typ: 'zadanie', tytul: 'Zadanie testowe', godzina: '12:00', createdAt: '', updatedAt: '' }
const akcje = {
  edytujHarmonogram: vi.fn(),
  przelaczDostepnosc: vi.fn(),
  usunWyjatek: vi.fn(),
  otworzElement: vi.fn(),
}

function widok(data = DATA, zakresSnu = { od: '22:40', do: '06:20', skala: 0.3 }, dostepDoUstawien = true) {
  return <MemoryRouter><OsCzasu data={data} harmonogram={utworzHarmonogramDnia(data, DOMYSLNE_USTAWIENIA.harmonogram)}
    zakresSnu={zakresSnu} elementy={[ELEMENT]} zezwalajNaPelnaDostepnosc
    dostepDoUstawien={dostepDoUstawien} {...akcje} /></MemoryRouter>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('otwiera informacyjne szczegóły bez zapisu i przywraca fokus po Escape', () => {
  render(widok())
  const znacznik = screen.getByRole('button', { name: 'Pobudka' })
  expect(znacznik).toHaveTextContent('')
  znacznik.focus()
  fireEvent.click(znacznik)
  const szczegoly = screen.getByRole('region', { name: 'Pobudka' })
  const naglowek = within(szczegoly).getByRole('heading', { name: 'Pobudka' })
  expect(naglowek).toHaveFocus()
  expect(szczegoly).toHaveTextContent('Planowana godzina 06:20')
  expect(within(szczegoly).getByRole('link', { name: 'Otwórz ustawienia harmonogramu' })).toHaveAttribute('href', '/ustawienia?kategoria=pulpit')
  for (const nazwa of ['Pomiń', 'Odłóż', 'Wykonano']) {
    expect(within(szczegoly).getByRole('button', { name: nazwa })).toBeDisabled()
  }
  fireEvent.keyDown(naglowek, { key: 'Escape' })
  expect(szczegoly).not.toBeInTheDocument()
  expect(znacznik).toHaveFocus()
  for (const akcja of Object.values(akcje)) expect(akcja).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /12:00 Zadanie testowe/ }))
  expect(akcje.otworzElement).toHaveBeenCalledWith(ELEMENT)
})

it('udostępnia oba kolidujące znaczniki i odczytuje nowe godziny oraz wybraną datę', () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(640)
  const zakresSnu = { od: '00:00', do: '00:10', skala: 1 }
  const { rerender } = render(widok(DATA, zakresSnu, false))
  const grupa = screen.getByRole('button', { name: 'Znaczniki Rytmu dnia: 2' })
  expect(grupa).toHaveTextContent('2')
  fireEvent.click(grupa)
  const lista = screen.getByRole('region', { name: 'Znaczniki Rytmu dnia' })
  expect(within(lista).getAllByRole('button')).toHaveLength(3)
  expect(within(lista).getByRole('button', { name: 'Sen · 00:00' })).toBeInTheDocument()
  fireEvent.click(within(lista).getByRole('button', { name: 'Pobudka · 00:10' }))
  expect(screen.getByRole('region', { name: 'Pobudka' })).toHaveTextContent('Planowana godzina 00:10')
  expect(screen.queryByRole('link', { name: 'Otwórz ustawienia harmonogramu' })).not.toBeInTheDocument()

  rerender(widok(DATA, { od: '23:59', do: '07:25', skala: 0.5 }))
  expect(screen.getByRole('region', { name: 'Pobudka' })).toHaveTextContent('Planowana godzina 07:25')
  expect(screen.queryByRole('button', { name: 'Znaczniki Rytmu dnia: 2' })).not.toBeInTheDocument()
  rerender(widok('2026-12-03'))
  expect(screen.queryByRole('region', { name: 'Pobudka' })).not.toBeInTheDocument()
  rerender(widok())
  expect(screen.queryByRole('region', { name: 'Pobudka' })).not.toBeInTheDocument()
})
