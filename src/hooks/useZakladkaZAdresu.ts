import { useSearchParams } from 'react-router-dom'

export interface DefinicjaZakladki<T extends string> {
  id: T
  etykieta: string
}

/**
 * Aktywna zakładka zapisana w parametrze adresu (domyślnie `?zakladka=`),
 * dzięki czemu powrót z innego ekranu otwiera tę samą sekcję.
 * Domyślna zakładka nie zostawia parametru w adresie.
 */
export function useZakladkaZAdresu<T extends string>(zakladki: readonly DefinicjaZakladki<T>[], domyslna: T, parametr = 'zakladka'): [T, (zakladka: T) => void] {
  const [parametry, ustawParametry] = useSearchParams()
  const zAdresu = parametry.get(parametr)
  const aktywna = zakladki.some((zakladka) => zakladka.id === zAdresu) ? zAdresu as T : domyslna
  const wybierz = (zakladka: T) => ustawParametry((obecne) => {
    const kolejne = new URLSearchParams(obecne)
    if (zakladka === domyslna) kolejne.delete(parametr)
    else kolejne.set(parametr, zakladka)
    return kolejne
  }, { replace: true })
  return [aktywna, wybierz]
}
