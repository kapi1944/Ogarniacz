import { useLiveQuery } from 'dexie-react-hooks'
import { baza } from '../../data/BazaOgarniacza'
import type { OsobaFinansowa } from '../../../server/wspolne/modelePulZobowiazan.ts'

export const NOWA_OSOBA = '__nowa__'
export const etykietaOsoby = (osoba: Pick<OsobaFinansowa, 'nazwa' | 'wyroznik'>) => osoba.wyroznik ? `${osoba.nazwa} (${osoba.wyroznik})` : osoba.nazwa

/** Stan pola wyboru osoby: istniejąca osoba albo nowa, tworzona w tym samym zapisie co dług lub sprzedaż. */
export interface WyborOsoby { osobaId: string; nowaNazwa: string; nowyWyroznik: string; noweId: string }
export const pustyWyborOsoby = (osobaId = ''): WyborOsoby => ({ osobaId, nowaNazwa: '', nowyWyroznik: '', noweId: crypto.randomUUID() })

/** Aktywne osoby finansowe posortowane po nazwie — do list wyboru. */
export function useOsobyFinansowe(): OsobaFinansowa[] | undefined {
  return useLiveQuery(async () => (await baza.tabela('osobyFinansowe').toArray()).filter((osoba) => !osoba.usunietoAt).sort((a, b) => a.nazwa.localeCompare(b.nazwa, 'pl')))
}

/** Zamienia wybór na dane polecenia: rewizja osoby i ewentualna nowa osoba. */
export function daneWyboruOsoby(wybor: WyborOsoby, osoby: readonly OsobaFinansowa[]) {
  if (wybor.osobaId === NOWA_OSOBA) {
    if (!wybor.nowaNazwa.trim()) throw new Error('Wpisz nazwę nowej osoby.')
    return { id: wybor.noweId, rewizja: 0, nowy: { nazwa: wybor.nowaNazwa.trim(), ...(wybor.nowyWyroznik.trim() ? { wyroznik: wybor.nowyWyroznik.trim() } : {}) } }
  }
  const osoba = osoby.find((element) => element.id === wybor.osobaId)
  if (!osoba) throw new Error('Wybierz osobę albo dodaj nową.')
  return { id: osoba.id, rewizja: osoba.rewizja }
}
