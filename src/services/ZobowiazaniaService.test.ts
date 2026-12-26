import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { baza, BazaOgarniacza, ustawBazePrzedUruchomieniem } from '../data/BazaOgarniacza'
import { ustawBiezacyDostep } from './UprawnieniaService'
import { przygotujBackupDoPrzywracania, przywrocBackup, utworzBackup } from './BackupService'
import { pobierzKolejkeSynchronizacji } from '../data/KolejkaSynchronizacji'
import { dodajOsobeFinansowa, pobierzDlugi, stornujOperacjeZobowiazania, utworzZobowiazanie, zarejestrujOperacjeZobowiazania, zmienOsobeFinansowa, zmienZobowiazanie, type DaneDlugu, type DaneOperacjiDlugu } from './ZobowiazaniaService'

const noweId = () => crypto.randomUUID(), polecenie = (oczekiwanaRewizja = 0) => ({ idZapisu: noweId(), oczekiwanaRewizja })
let osobaId: string
beforeEach(async () => {
  localStorage.clear(); ustawBiezacyDostep(() => true); ustawBazePrzedUruchomieniem(new BazaOgarniacza('test-fz6-' + noweId())); await baza.open()
  osobaId = noweId(); await dodajOsobeFinansowa(osobaId, { nazwa: 'Marek' }, polecenie())
})
afterEach(async () => { vi.restoreAllMocks(); ustawBiezacyDostep(); localStorage.clear(); await baza.delete() })

const dlug = (zmiany: Partial<DaneDlugu> = {}): DaneDlugu => ({ osobaId, kierunek: 'do_mnie', nazwa: 'Pożyczka', kwotaPoczatkowaGrosze: 10000, waluta: 'PLN', dataPowstania: '2026-12-01', opis: '', rodzajZrodla: 'pozyczka', rewizjaOsoby: 1, ...zmiany })
const operacja = (rodzaj: DaneOperacjiDlugu['rodzaj'], kwotaGrosze: number, zmiany: Partial<DaneOperacjiDlugu> = {}): DaneOperacjiDlugu => ({ rodzaj, kwotaGrosze, dataOperacji: '2026-12-05', opis: '', potwierdzonoNadplate: false, ...zmiany })
async function nowyDlug(zmiany: Partial<DaneDlugu> = {}) { const id = noweId(); await utworzZobowiazanie(id, dlug(zmiany), polecenie()); return id }
async function rewizja(id: string) { return (await baza.tabela('zobowiazania').get(id))!.rewizja }
async function zapisz(id: string, dane: DaneOperacjiDlugu) { await zarejestrujOperacjeZobowiazania(id, noweId(), dane, polecenie(await rewizja(id))) }
async function stan(id: string) { return (await pobierzDlugi('2026-12-21')).dlugi.find((widok) => widok.dlug.id === id)! }

it('100 → spłata 60 → 40 → spłata 40 → zero; nadpłata wymaga potwierdzenia', async () => {
  const id = await nowyDlug()
  await zapisz(id, operacja('splata', 6000)); expect((await stan(id)).wynik).toMatchObject({ pozostaloGrosze: 4000, status: 'czesciowo_splacone' })
  await expect(zapisz(id, operacja('splata', 5000))).rejects.toThrow('Potwierdź nadpłatę')
  await zapisz(id, operacja('splata', 4000)); expect((await stan(id)).wynik).toMatchObject({ pozostaloGrosze: 0, zaplaconoGrosze: 10000, status: 'splacone' })
  expect(await baza.tabela('operacjeKas').count()).toBe(0)
})

it('nadpłata 120 → −20, zwrot ponad nadpłatę odrzucony, zwrot 20 → zero', async () => {
  const id = await nowyDlug()
  await zapisz(id, operacja('splata', 12000, { potwierdzonoNadplate: true }))
  expect((await stan(id)).wynik).toMatchObject({ pozostaloGrosze: -2000, status: 'nadplata' })
  expect((await pobierzDlugi()).sumy).toEqual([{ waluta: 'PLN', doOtrzymaniaGrosze: 0, doOddaniaGrosze: 2000 }])
  await expect(zapisz(id, operacja('zwrot_nadplaty', 3000))).rejects.toThrow('Zwrot nadpłaty')
  await zapisz(id, operacja('zwrot_nadplaty', 2000)); expect((await stan(id)).wynik).toMatchObject({ pozostaloGrosze: 0, status: 'splacone' })
})

it('umorzenie 40 po wpłacie 60 zamyka dług, a umorzenie ponad resztę jest odrzucone', async () => {
  const id = await nowyDlug()
  await zapisz(id, operacja('splata', 6000))
  await expect(zapisz(id, operacja('umorzenie', 5000))).rejects.toThrow('Umorzenie')
  await zapisz(id, operacja('umorzenie', 4000))
  expect((await stan(id)).wynik).toMatchObject({ pozostaloGrosze: 0, zaplaconoGrosze: 6000, umorzonoGrosze: 4000, status: 'zamkniete_z_umorzeniem' })
})

it('jedna osoba ma niezależne długi w obu kierunkach, a osoby o tej samej nazwie się nie scalają', async () => {
  const pierwszy = await nowyDlug(), drugi = await nowyDlug({ kwotaPoczatkowaGrosze: 2500, termin: '2026-12-10' })
  const moj = await nowyDlug({ kierunek: 'ode_mnie', kwotaPoczatkowaGrosze: 3000, rewizjaOsoby: 1 })
  const imiennik = noweId(); await nowyDlug({ osobaId: imiennik, rewizjaOsoby: 0, nowaOsoba: { id: imiennik, dane: { nazwa: 'Marek', wyroznik: 'sąsiad' } } })
  await zapisz(pierwszy, operacja('splata', 1000))
  const widok = await pobierzDlugi('2026-12-21')
  expect(widok.osoby).toHaveLength(2)
  expect(widok.dlugi.filter((pozycja) => pozycja.dlug.osobaId === osobaId)).toHaveLength(3)
  expect((await stan(pierwszy)).wynik?.pozostaloGrosze).toBe(9000); expect((await stan(drugi)).przeterminowane).toBe(true)
  expect((await stan(moj)).wynik?.pozostaloGrosze).toBe(3000)
  expect(widok.sumy).toEqual([{ waluta: 'PLN', doOtrzymaniaGrosze: 21500, doOddaniaGrosze: 3000 }])
})

it('storno cofa skutek raz, ponowienie tego samego polecenia nie dubluje operacji', async () => {
  const id = await nowyDlug(), splataId = noweId(), zapis = polecenie(await rewizja(id))
  await zarejestrujOperacjeZobowiazania(id, splataId, operacja('splata', 6000), zapis)
  await zarejestrujOperacjeZobowiazania(id, splataId, operacja('splata', 6000), zapis)
  expect(await baza.tabela('operacjeZobowiazan').count()).toBe(1)
  const stornoId = noweId(), zapisStorna = polecenie(await rewizja(id))
  await stornujOperacjeZobowiazania(splataId, stornoId, '', zapisStorna); await stornujOperacjeZobowiazania(splataId, stornoId, '', zapisStorna)
  const po = await stan(id)
  expect(po.wynik?.pozostaloGrosze).toBe(10000); expect(po.nieaktywneIds).toEqual([splataId])
  await expect(stornujOperacjeZobowiazania(stornoId, noweId(), '', polecenie(await rewizja(id)))).rejects.toThrow('Storna')
  await expect(stornujOperacjeZobowiazania(splataId, noweId(), '', polecenie(await rewizja(id)))).rejects.toThrow()
})

it('nowa osoba i dług powstają razem albo wcale', async () => {
  const historia = baza.tabela('historiaZmian'), dodaj = historia.add.bind(historia); let licznik = 0
  vi.spyOn(historia, 'add').mockImplementation((...argumenty) => { if (++licznik === 2) throw new Error('Awaria zapisu'); return dodaj(...argumenty) })
  const nowa = noweId()
  await expect(nowyDlug({ osobaId: nowa, rewizjaOsoby: 0, nowaOsoba: { id: nowa, dane: { nazwa: 'Ola' } } })).rejects.toThrow('Awaria zapisu')
  expect(await baza.tabela('osobyFinansowe').get(nowa)).toBeUndefined(); expect(await baza.tabela('zobowiazania').count()).toBe(0)
  vi.restoreAllMocks()
  await nowyDlug({ osobaId: nowa, rewizjaOsoby: 0, nowaOsoba: { id: nowa, dane: { nazwa: 'Ola' } } })
  expect(await baza.tabela('osobyFinansowe').get(nowa)).toMatchObject({ nazwa: 'Ola' })
})

it('archiwum blokuje nowe operacje do przywrócenia; edycja zachowuje kwotę i sprawdza termin', async () => {
  const id = await nowyDlug()
  await expect(nowyDlug({ termin: '2026-11-30' })).rejects.toThrow('Termin')
  await zmienZobowiazanie(id, { nazwa: 'Pożyczka na rower', termin: '2026-12-31', archiwum: true }, polecenie(await rewizja(id)))
  await expect(zapisz(id, operacja('splata', 1000))).rejects.toThrow('archiwum')
  await zmienZobowiazanie(id, { archiwum: false, termin: null }, polecenie(await rewizja(id)))
  await zapisz(id, operacja('splata', 1000))
  const rekord = await baza.tabela('zobowiazania').get(id)
  expect(rekord).toMatchObject({ nazwa: 'Pożyczka na rower', kwotaPoczatkowaGrosze: 10000 }); expect(rekord?.termin).toBeUndefined(); expect(rekord?.zarchiwizowanoAt).toBeUndefined()
  await expect(zmienZobowiazanie(id, { termin: '2026-11-01' }, polecenie(await rewizja(id)))).rejects.toThrow('Termin')
  await zmienOsobeFinansowa(osobaId, { nazwa: 'Marek K.' }, polecenie(1)); expect((await stan(id)).osoba?.nazwa).toBe('Marek K.')
})

it('nieaktualna rewizja i brak uprawnień Właściciela odrzucają zapis', async () => {
  const id = await nowyDlug()
  await expect(zarejestrujOperacjeZobowiazania(id, noweId(), operacja('splata', 1000), polecenie(0))).rejects.toThrow()
  ustawBiezacyDostep((modul) => modul !== 'ustawienia')
  await expect(nowyDlug()).rejects.toThrow(); await expect(pobierzDlugi()).rejects.toThrow()
  expect(await baza.tabela('zobowiazania').count()).toBe(1)
})

it('backup odtwarza osoby, długi i operacje, a transport FZ pozostaje wstrzymany', async () => {
  const id = await nowyDlug({ termin: '2026-12-31' })
  await zapisz(id, operacja('splata', 2500))
  const przed = await pobierzDlugi('2026-12-21')
  expect(await pobierzKolejkeSynchronizacji()).toEqual([])
  const kopia = await przygotujBackupDoPrzywracania(JSON.stringify(await utworzBackup())); await przywrocBackup(kopia)
  expect(await pobierzDlugi('2026-12-21')).toEqual(przed)
})
