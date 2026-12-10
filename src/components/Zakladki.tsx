import type { CSSProperties, ReactNode } from 'react'
import './zakladki.css'

import type { DefinicjaZakladki } from '../hooks/useZakladkaZAdresu'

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
