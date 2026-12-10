import type { CSSProperties, ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import './zakladki.css'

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

/** Pasek zakładek sekcji widoku; na wąskim ekranie układa się w siatkę zamiast przewijać w bok. */
export function Zakladki<T extends string>({ zakladki, aktywna, wybierz, etykieta, idPanelu }: {
  zakladki: readonly DefinicjaZakladki<T>[]
  aktywna: T
  wybierz: (zakladka: T) => void
  etykieta: string
  idPanelu: string
}) {
  return <div className="segmenty zakladki-widoku" role="tablist" aria-label={etykieta} style={{ '--kolumny-zakladek': Math.min(3, zakladki.length) } as CSSProperties}>
    {zakladki.map((zakladka) => <button key={zakladka.id} type="button" role="tab" id={`${idPanelu}-zakladka-${zakladka.id}`} aria-controls={idPanelu}
      aria-selected={aktywna === zakladka.id} className={aktywna === zakladka.id ? 'aktywny' : ''} onClick={() => wybierz(zakladka.id)}>{zakladka.etykieta}</button>)}
  </div>
}

/** Panel treści aktywnej zakładki, powiązany z paskiem zakładek dla czytników ekranu. */
export function PanelZakladki({ idPanelu, aktywna, children }: { idPanelu: string; aktywna: string; children: ReactNode }) {
  return <div className="widok" id={idPanelu} role="tabpanel" aria-labelledby={`${idPanelu}-zakladka-${aktywna}`}>{children}</div>
}
