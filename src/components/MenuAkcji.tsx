import { useEffect, useId, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import './menuAkcji.css'

export interface PozycjaMenuAkcji {
  etykieta: string
  akcja: () => void
  /** Pozycja widoczna, ale nieaktywna (np. lista już zaksięgowana). */
  niedostepna?: boolean
  niebezpieczna?: boolean
}

/** Menu „⋯” z rzadziej używanymi akcjami, żeby nie zajmowały miejsca w nagłówku karty. */
export function MenuAkcji({ etykieta, pozycje }: { etykieta: string; pozycje: PozycjaMenuAkcji[] }) {
  const [otwarte, ustawOtwarte] = useState(false)
  const id = useId()
  const obszar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!otwarte) return
    const zamknijPozaMenu = (zdarzenie: PointerEvent) => { if (!obszar.current?.contains(zdarzenie.target as Node)) ustawOtwarte(false) }
    const zamknijKlawiszem = (zdarzenie: KeyboardEvent) => { if (zdarzenie.key === 'Escape') { zdarzenie.stopPropagation(); ustawOtwarte(false); obszar.current?.querySelector<HTMLButtonElement>('button')?.focus() } }
    document.addEventListener('pointerdown', zamknijPozaMenu)
    document.addEventListener('keydown', zamknijKlawiszem)
    obszar.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus()
    return () => { document.removeEventListener('pointerdown', zamknijPozaMenu); document.removeEventListener('keydown', zamknijKlawiszem) }
  }, [otwarte])

  return <div className="menu-akcji" ref={obszar}>
    <button type="button" className="przycisk-ikona" aria-label={etykieta} title={etykieta} aria-haspopup="menu" aria-expanded={otwarte} aria-controls={id} onClick={() => ustawOtwarte(!otwarte)}><MoreHorizontal aria-hidden="true" /></button>
    {otwarte && <div className="menu-akcji__lista" role="menu" id={id} aria-label={etykieta}>
      {pozycje.map((pozycja) => <button key={pozycja.etykieta} type="button" role="menuitem" disabled={pozycja.niedostepna}
        className={pozycja.niebezpieczna ? 'menu-akcji__pozycja--niebezpieczna' : undefined}
        onClick={() => { ustawOtwarte(false); pozycja.akcja() }}>{pozycja.etykieta}</button>)}
    </div>}
  </div>
}
