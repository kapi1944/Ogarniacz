import { expect, it } from 'vitest'
import { pozycjaGodzinyNaOsi } from './logikaOsiCzasu'
import { grupujZnacznikiRytmuDnia, utworzZnacznikiRytmuDnia } from './logikaRytmuDnia'

it('wylicza znaczniki z bieżących ustawień, ze wspólną kompresją snu i tożsamością dnia', () => {
  const data = '2026-12-02'
  const zakres = { od: '22:40', do: '06:20', skala: 0.3 }
  const [sen, pobudka] = utworzZnacznikiRytmuDnia(data, zakres)
  expect(sen).toMatchObject({ rodzaj: 'sen', godzina: '22:40', pozycja: pozycjaGodzinyNaOsi('22:40', zakres) })
  expect(pobudka).toMatchObject({ rodzaj: 'pobudka', godzina: '06:20', pozycja: pozycjaGodzinyNaOsi('06:20', zakres) })
  const zmienionyZakres = { od: '23:59', do: '00:00', skala: 0.8 }
  const zmienione = utworzZnacznikiRytmuDnia(data, zmienionyZakres)
  expect(zmienione[0]).toMatchObject({ id: sen.id, godzina: '23:59', pozycja: pozycjaGodzinyNaOsi('23:59', zmienionyZakres) })
  expect(zmienione[1]).toMatchObject({ id: pobudka.id, godzina: '00:00', pozycja: 0 })
  expect(utworzZnacznikiRytmuDnia('2026-12-03', zakres).map(({ id }) => id)).not.toContain(sen.id)
  expect(grupujZnacznikiRytmuDnia(zmienione, 640, 44)).toEqual([[zmienione[1]], [zmienione[0]]])
})

it('grupuje kolizje także przy krawędzi i zachowuje wszystkie znaczniki przy zmianie szerokości', () => {
  const [sen, pobudka] = utworzZnacznikiRytmuDnia('2026-12-02', { od: '00:00', do: '01:48', skala: 1 })
  const kolejny = { ...sen, id: 'kolejny', pozycja: 13 }
  expect(grupujZnacznikiRytmuDnia([kolejny, pobudka, sen], 640, 44)).toEqual([[sen, pobudka, kolejny]])
  expect(grupujZnacznikiRytmuDnia([kolejny, pobudka, sen], 1000, 44)).toEqual([[sen], [pobudka], [kolejny]])
})
