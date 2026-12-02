import { pozycjaGodzinyNaOsi, type ZakresSnuDnia } from './logikaOsiCzasu'

const OPISY_RYTMU_DNIA = {
  sen: { nazwa: 'Sen', opis: 'Planowana pora rozpoczęcia snu.', zrodlo: 'Sen — od' },
  pobudka: { nazwa: 'Pobudka', opis: 'Planowana pora zakończenia snu.', zrodlo: 'Sen — do' },
} as const

export type RodzajZnacznikaRytmu = keyof typeof OPISY_RYTMU_DNIA

export interface ZnacznikRytmuDnia {
  id: string
  rodzaj: RodzajZnacznikaRytmu
  nazwa: string
  opis: string
  godzina: string
  zrodlo: string
  pozycja: number
}

export function utworzZnacznikiRytmuDnia(data: string, zakresSnu: ZakresSnuDnia): ZnacznikRytmuDnia[] {
  const godziny = { sen: zakresSnu.od, pobudka: zakresSnu.do }
  const rodzaje: RodzajZnacznikaRytmu[] = ['sen', 'pobudka']
  return rodzaje.map((rodzaj) => ({
    id: `${data}:${rodzaj}`,
    rodzaj,
    godzina: godziny[rodzaj],
    pozycja: pozycjaGodzinyNaOsi(godziny[rodzaj], zakresSnu),
    ...OPISY_RYTMU_DNIA[rodzaj],
  }))
}

export function grupujZnacznikiRytmuDnia(
  znaczniki: readonly ZnacznikRytmuDnia[],
  szerokoscOsi: number,
  szerokoscPrzycisku: number,
) {
  const grupy: ZnacznikRytmuDnia[][] = []
  const polowa = szerokoscPrzycisku / 2
  let poprzedniSrodek = -Infinity
  for (const znacznik of [...znaczniki].sort((a, b) => a.pozycja - b.pozycja)) {
    const srodek = Math.max(polowa, Math.min(szerokoscOsi - polowa, znacznik.pozycja * szerokoscOsi / 100))
    const ostatnia = grupy.at(-1)
    if (ostatnia && szerokoscOsi > 0 && srodek - poprzedniSrodek < szerokoscPrzycisku) ostatnia.push(znacznik)
    else grupy.push([znacznik])
    poprzedniSrodek = srodek
  }
  return grupy
}
