import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes, useLocation } from 'react-router-dom'
import { GranicaBledu } from './components/GranicaBledu'
import { DostawcaAplikacji } from './app/KontekstAplikacji'
import { DostawcaSesjiEcho } from './app/DostawcaSesjiEcho'
import { StraznikModulu, UkladAplikacji } from './app/UkladAplikacji'
import { WidokPulpitu } from './modules/pulpit/WidokPulpitu'
import { NawigacjaPlatformy } from './platform/NawigacjaPlatformy'
import type { NazwaModulu } from './domain/typy'
import { DostawcaKonta, KontaIUzytkownicy } from './app/DostawcaKonta'

const WidokPoczekalni = lazy(() => import('./modules/praca/WidokiPracy').then((modul) => ({ default: modul.WidokPoczekalni })))
const WidokZadan = lazy(() => import('./modules/praca/WidokiPracy').then((modul) => ({ default: modul.WidokZadan })))
const WidokProjektow = lazy(() => import('./modules/praca/WidokiPracy').then((modul) => ({ default: modul.WidokProjektow })))
const WidokPlanera = lazy(() => import('./modules/czas/WidokiCzasu').then((modul) => ({ default: modul.WidokPlanera })))
const WidokGrafiku = lazy(() => import('./modules/czas/WidokiCzasu').then((modul) => ({ default: modul.WidokGrafiku })))
const WidokZdrowia = lazy(() => import('./modules/zdrowie/WidokiZdrowia').then((modul) => ({ default: modul.WidokZdrowia })))
const BadaniaDokumenty = lazy(() => import('./modules/zdrowie/BadaniaDokumenty'))
const WidokSamopoczucia = lazy(() => import('./modules/zdrowie/WidokSamopoczucia'))
const WidokLekow = lazy(() => import('./modules/zdrowie/WidokiZdrowia').then((modul) => ({ default: modul.WidokLekow })))
const WidokWizyt = lazy(() => import('./modules/zdrowie/WidokiZdrowia').then((modul) => ({ default: modul.WidokWizyt })))
const WidokSkierowan = lazy(() => import('./modules/zdrowie/WidokiZdrowia').then((modul) => ({ default: modul.WidokSkierowan })))
const WidokDziennikaTerapii = lazy(() => import('./modules/zdrowie/WidokiZdrowia').then((modul) => ({ default: modul.WidokDziennikaTerapii })))
const WidokRecept = lazy(() => import('./modules/zdrowie/WidokiZdrowia').then((modul) => ({ default: modul.WidokRecept })))
const WidokHistoriiZdrowia = lazy(() => import('./modules/zdrowie/HistoriaZdrowia').then((modul) => ({ default: modul.OsCzasuZdrowia })))
const WazneInformacjeZdrowotne = lazy(() => import('./modules/zdrowie/HistoriaZdrowia').then((modul) => ({ default: modul.WazneInformacjeZdrowotne })))
const WidokiOrganizacji = () => import('./modules/organizacja/WidokiOrganizacji')
const WidokNawykow = lazy(() => WidokiOrganizacji().then((modul) => ({ default: modul.WidokNawykow })))
const WidokPrzypomnien = lazy(() => WidokiOrganizacji().then((modul) => ({ default: modul.WidokPrzypomnien })))
const WidokZakupow = lazy(() => WidokiOrganizacji().then((modul) => ({ default: modul.WidokZakupow })))
const WidokRachunkow = lazy(() => WidokiOrganizacji().then((modul) => ({ default: modul.WidokRachunkow })))
const WidokMiasta = lazy(() => WidokiOrganizacji().then((modul) => ({ default: modul.WidokMiasta })))
const WidokiWiedzy = () => import('./modules/wiedza/WidokiWiedzy')
const WidokMultimediow = lazy(() => import('./modules/multimedia/WidokMultimediow').then((modul) => ({ default: modul.WidokMultimediow })))
const WidokCelow = lazy(() => WidokiWiedzy().then((modul) => ({ default: modul.WidokCelow })))
const WidokNotatek = lazy(() => WidokiWiedzy().then((modul) => ({ default: modul.WidokNotatek })))
const WidokPomyslow = lazy(() => WidokiWiedzy().then((modul) => ({ default: modul.WidokPomyslow })))
const WidokNaPozniej = lazy(() => WidokiWiedzy().then((modul) => ({ default: modul.WidokNaPozniej })))
const WidokKontaktow = lazy(() => WidokiWiedzy().then((modul) => ({ default: modul.WidokKontaktow })))
const WidokDokumentow = lazy(() => WidokiWiedzy().then((modul) => ({ default: modul.WidokDokumentow })))
const WidokTerminow = lazy(() => WidokiWiedzy().then((modul) => ({ default: modul.WidokTerminow })))
const WidokFinansow = lazy(() => import('./modules/finanse/WidokFinansow').then((modul) => ({ default: modul.WidokFinansow })))
const WidokRozliczen = lazy(() => import('./modules/finanse/WidokRozliczen'))
const WidokPul = lazy(() => import('./modules/finanse/WidokPul'))
const WidokDlugow = lazy(() => import('./modules/finanse/WidokDlugow'))
const WidokSamochodu = lazy(() => import('./modules/samochod/WidokSamochodu').then((modul) => ({ default: modul.WidokSamochodu })))
const WidokDzisiaj = lazy(() => import('./modules/dzisiaj/WidokDzisiaj').then((modul) => ({ default: modul.WidokDzisiaj })))
const WidokEcho = lazy(() => import('./modules/echo/WidokEcho').then((modul) => ({ default: modul.WidokEcho })))
const WidokPanelu = lazy(() => import('./modules/panel/WidokPanelu').then((modul) => ({ default: modul.WidokPanelu })))
const WidokUstawien = lazy(() => import('./modules/ustawienia/WidokUstawien').then((modul) => ({ default: modul.WidokUstawien })))
const EdytorPersonalizacji = lazy(() => import('./modules/ustawienia/EdytorPersonalizacji').then((modul) => ({ default: modul.EdytorPersonalizacji })))

const chron = (modul: NazwaModulu, element: React.ReactNode) => <StraznikModulu modul={modul}>{element}</StraznikModulu>

function NieZnaleziono() {
  return <div className="brak-dostepu"><h1>Nie znaleziono strony</h1><p>Sprawdź adres albo wybierz moduł z menu.</p></div>
}

function LadowanieWidoku() {
  return <div className="pusty-stan" role="status"><span>Ładowanie widoku…</span></div>
}

function TrasyAplikacji() {
  const { pathname } = useLocation()
  const kokpit = pathname === '/panel'
  return <DostawcaKonta publicznyKokpit={kokpit}><DostawcaAplikacji prezentacja={kokpit}><DostawcaSesjiEcho><NawigacjaPlatformy /><UkladAplikacji><GranicaBleduTrasy><Suspense fallback={<LadowanieWidoku />}><Routes>
    <Route path="/" element={<WidokPulpitu />} />
    <Route path="/panel" element={<WidokPanelu />} />
    <Route path="/poczekalnia" element={chron('skrzynka', <WidokPoczekalni />)} />
    <Route path="/skrzynka" element={<Navigate to="/poczekalnia" replace />} />
    <Route path="/inbox" element={<Navigate to="/poczekalnia" replace />} />
    <Route path="/zadania" element={chron('zadania', <WidokZadan />)} />
    <Route path="/projekty" element={chron('projekty', <WidokProjektow />)} />
    <Route path="/planer" element={chron('planer', <WidokPlanera />)} />
    <Route path="/grafik" element={chron('grafik', <WidokGrafiku />)} />
    <Route path="/zdrowie" element={chron('zdrowie', <WidokZdrowia />)} />
    <Route path="/zdrowie/badania-dokumenty" element={chron('zdrowie', <BadaniaDokumenty />)} />
    <Route path="/zdrowie/samopoczucie" element={chron('zdrowie', <WidokSamopoczucia />)} />
    <Route path="/zdrowie/leki" element={chron('leki', <WidokLekow />)} />
    <Route path="/zdrowie/wizyty" element={chron('wizyty', <WidokWizyt />)} />
    <Route path="/zdrowie/skierowania" element={chron('skierowania', <WidokSkierowan />)} />
    <Route path="/zdrowie/dziennik-terapii" element={chron('zdrowie', <WidokDziennikaTerapii />)} />
    <Route path="/zdrowie/recepty" element={chron('zdrowie', <WidokRecept />)} />
    <Route path="/zdrowie/wazne-informacje" element={chron('zdrowie', <WazneInformacjeZdrowotne />)} />
    <Route path="/zdrowie/historia" element={chron('zdrowie', <WidokHistoriiZdrowia />)} />
    <Route path="/leki" element={chron('leki', <WidokLekow />)} />
    <Route path="/wizyty" element={chron('wizyty', <WidokWizyt />)} />
    <Route path="/nawyki" element={chron('nawyki', <WidokNawykow />)} />
    <Route path="/przypomnienia" element={chron('przypomnienia', <WidokPrzypomnien />)} />
    <Route path="/zakupy" element={chron('zakupy', <WidokZakupow />)} />
    <Route path="/rachunki" element={chron('rachunki', <WidokRachunkow />)} />
    <Route path="/miasto" element={chron('miasto', <WidokMiasta />)} />
    <Route path="/cele" element={chron('cele', <WidokCelow />)} />
    <Route path="/notatki" element={chron('notatki', <WidokNotatek />)} />
    <Route path="/pomysly" element={chron('pomysly', <WidokPomyslow />)} />
    <Route path="/na-pozniej" element={chron('na_pozniej', <WidokNaPozniej />)} />
    <Route path="/kontakty" element={chron('kontakty', <WidokKontaktow />)} />
    <Route path="/dokumenty" element={chron('dokumenty', <WidokDokumentow />)} />
    <Route path="/multimedia" element={<WidokMultimediow />} />
    <Route path="/terminy" element={chron('terminy', <WidokTerminow />)} />
    <Route path="/finanse" element={chron('finanse', <WidokFinansow />)} />
    <Route path="/finanse/rozliczenia" element={chron('finanse', <WidokRozliczen />)} />
    <Route path="/finanse/pule" element={chron('finanse', <WidokPul />)} />
    <Route path="/finanse/pule/:pulaId" element={chron('finanse', <WidokPul />)} />
    <Route path="/finanse/dlugi" element={chron('finanse', <WidokDlugow />)} />
    <Route path="/finanse/dlugi/:dlugId" element={chron('finanse', <WidokDlugow />)} />
    <Route path="/finanse/rozliczenia/:rozliczenieId" element={chron('finanse', <WidokRozliczen />)} />
    <Route path="/samochod" element={chron('samochod', <WidokSamochodu />)} />
    <Route path="/dzisiaj" element={<WidokDzisiaj />} />
    <Route path="/echo" element={chron('echo', <WidokEcho />)} />
    <Route path="/ustawienia" element={chron('ustawienia', <WidokUstawien />)} />
    <Route path="/ustawienia/konta" element={<KontaIUzytkownicy />} />
    <Route path="/ustawienia/personalizacja" element={chron('ustawienia', <EdytorPersonalizacji />)} />
    <Route path="*" element={<NieZnaleziono />} />
  </Routes></Suspense></GranicaBleduTrasy></UkladAplikacji></DostawcaSesjiEcho></DostawcaAplikacji></DostawcaKonta>
}

const router = createBrowserRouter([{ path: '*', Component: TrasyAplikacji }])

export default function App() {
  return <RouterProvider router={router} />
}

function GranicaBleduTrasy({ children }: { children: React.ReactNode }) {
  const lokalizacja = useLocation()
  return <GranicaBledu key={lokalizacja.pathname}>{children}</GranicaBledu>
}
