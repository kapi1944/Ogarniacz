import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { BedDouble, Check, Clock3, Sun, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useObslugaWstecz } from '../../platform/obslugaWstecz'
import type { ZakresSnuDnia } from './logikaOsiCzasu'
import { grupujZnacznikiRytmuDnia, utworzZnacznikiRytmuDnia, type RodzajZnacznikaRytmu } from './logikaRytmuDnia'

const IKONY_RYTMU = { sen: BedDouble, pobudka: Sun }
const SZEROKOSC_PRZYCISKU = 44

function IkonaRytmu({ rodzaj }: { rodzaj: RodzajZnacznikaRytmu }) {
  const Ikona = IKONY_RYTMU[rodzaj]
  return <Ikona className={`ikona-rytmu ikona-rytmu--${rodzaj}`} aria-hidden="true" />
}

export function RytmDnia({ data, zakresSnu, dostepDoUstawien, children }: {
  data: string
  zakresSnu: ZakresSnuDnia
  dostepDoUstawien: boolean
  children: ReactNode
}) {
  const [szerokoscOsi, ustawSzerokoscOsi] = useState(0)
  const [wybor, ustawWybor] = useState<{ data: string; identyfikatory: string[] }>()
  if (wybor && wybor.data !== data) ustawWybor(undefined)

  const pas = useRef<HTMLDivElement>(null)
  const naglowek = useRef<HTMLHeadingElement>(null)
  const przyciskZrodlowy = useRef<HTMLButtonElement>(null)
  const identyfikatorPanelu = useId()
  const znaczniki = utworzZnacznikiRytmuDnia(data, zakresSnu)
  const grupy = grupujZnacznikiRytmuDnia(znaczniki, szerokoscOsi, SZEROKOSC_PRZYCISKU)
  const wybrane = wybor?.data === data ? znaczniki.filter((znacznik) => wybor.identyfikatory.includes(znacznik.id)) : []
  const szczegoly = wybrane.length === 1 ? wybrane[0] : undefined
  const otwarty = wybrane.length > 0

  useLayoutEffect(() => {
    const element = pas.current!
    const zmierz = () => ustawSzerokoscOsi(element.clientWidth)
    zmierz()
    if (typeof ResizeObserver === 'undefined') return
    const obserwator = new ResizeObserver(zmierz)
    obserwator.observe(element)
    return () => obserwator.disconnect()
  }, [])

  useLayoutEffect(() => {
    naglowek.current?.focus()
  }, [wybor])

  const zamknij = () => {
    ustawWybor(undefined)
    const przycisk = przyciskZrodlowy.current
    if (przycisk?.isConnected) przycisk.focus()
    else pas.current?.querySelector('button')?.focus()
  }
  useObslugaWstecz(otwarty, zamknij, 90)

  return <>
    <div className="os-czasu-przewijana" role="region" aria-label="Oś czasu doby z harmonogramem i wydarzeniami" tabIndex={0}>
      <div className="os-czasu" aria-label={`Oś czasu dla ${data}`}>
        <div ref={pas} className="pas-rytmu-dnia" role="group" aria-label="Rytm dnia"
          style={{ '--szerokosc-znacznika-rytmu': `${SZEROKOSC_PRZYCISKU}px` } as CSSProperties}>
          {znaczniki.map((znacznik) => <span key={znacznik.id} className={`pas-rytmu-dnia__punkt ikona-rytmu--${znacznik.rodzaj}`}
            style={{ left: `${znacznik.pozycja}%` }} aria-hidden="true" />)}
          {grupy.map((grupa) => {
            const pierwszy = grupa[0]
            const maGrupe = grupa.length > 1
            const aktywny = grupa.some((znacznik) => wybrane.includes(znacznik))
            return <button key={pierwszy.id} type="button" className={`pas-rytmu-dnia__przycisk${maGrupe ? ' pas-rytmu-dnia__przycisk--grupa' : ''}`}
              style={{ left: `clamp(${SZEROKOSC_PRZYCISKU / 2}px, ${pierwszy.pozycja}%, calc(100% - ${SZEROKOSC_PRZYCISKU / 2}px))` }}
              aria-label={maGrupe ? `Znaczniki Rytmu dnia: ${grupa.length}` : pierwszy.nazwa}
              aria-expanded={aktywny} aria-controls={aktywny ? identyfikatorPanelu : undefined}
              onClick={(zdarzenie) => {
                przyciskZrodlowy.current = zdarzenie.currentTarget
                ustawWybor({ data, identyfikatory: grupa.map((znacznik) => znacznik.id) })
              }}>
              {grupa.slice(0, 2).map((znacznik) => <IkonaRytmu key={znacznik.id} rodzaj={znacznik.rodzaj} />)}
              {maGrupe && <span className="pas-rytmu-dnia__licznik" aria-hidden="true">{grupa.length}</span>}
            </button>
          })}
        </div>
        {children}
      </div>
    </div>
    {otwarty && <section id={identyfikatorPanelu} className="os-czasu__szczegoly szczegoly-rytmu-dnia" aria-labelledby={`${identyfikatorPanelu}-tytul`}
      onKeyDown={(zdarzenie) => {
        if (zdarzenie.key !== 'Escape') return
        zdarzenie.preventDefault()
        zdarzenie.stopPropagation()
        zamknij()
      }}>
      <header className="naglowek-karty">
        <h3 ref={naglowek} id={`${identyfikatorPanelu}-tytul`} tabIndex={-1}>
          {szczegoly && <IkonaRytmu rodzaj={szczegoly.rodzaj} />} {szczegoly?.nazwa ?? 'Znaczniki Rytmu dnia'}
        </h3>
        <button type="button" className="przycisk-ikona" aria-label="Zamknij szczegóły Rytmu dnia" onClick={zamknij}><X aria-hidden="true" /></button>
      </header>
      {szczegoly ? <>
        <p>Planowana godzina <strong><time>{szczegoly.godzina}</time></strong></p>
        <p>{szczegoly.opis}</p>
        <p>Źródło: Harmonogram · {szczegoly.zrodlo}</p>
        {dostepDoUstawien && <Link className="przycisk przycisk--drugorzedny" to="/ustawienia?kategoria=pulpit">Otwórz ustawienia harmonogramu</Link>}
        <div className="szczegoly-rytmu-dnia__akcje" role="group" aria-label="Planowane akcje Rytmu dnia">
          <button type="button" className="przycisk przycisk--drugorzedny" disabled><X aria-hidden="true" /> Pomiń</button>
          <button type="button" className="przycisk przycisk--drugorzedny" disabled><Clock3 aria-hidden="true" /> Odłóż</button>
          <button type="button" className="przycisk przycisk--drugorzedny" disabled><Check aria-hidden="true" /> Wykonano</button>
        </div>
      </> : [...wybrane].sort((a, b) => a.pozycja - b.pozycja).map((znacznik) => (
        <button key={znacznik.id} type="button" className="przycisk przycisk--drugorzedny"
          onClick={() => ustawWybor({ data, identyfikatory: [znacznik.id] })}>
          <IkonaRytmu rodzaj={znacznik.rodzaj} /> {znacznik.nazwa} · {znacznik.godzina}
        </button>
      ))}
    </section>}
  </>
}
