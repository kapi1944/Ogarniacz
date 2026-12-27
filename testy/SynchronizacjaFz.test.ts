import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CapacitorHttp, type HttpOptions } from '@capacitor/core'
import { uruchomMigracje } from '../server/migracje.ts'
import { utworzSerwer } from '../server/serwer.ts'
import { utworzKonfiguracjeSerwera } from '../server/config.ts'
import { baza, BazaOgarniacza, ustawBazePrzedUruchomieniem } from '../src/data/BazaOgarniacza'
import { RepozytoriumZdalneHttp } from '../src/data/RepozytoriumZdalneHttp'
import { SyncEngine, pobierzKonfliktySynchronizacji } from '../src/services/SyncEngine'
import { utworzPuleFinansowa, edytujPuleFinansowa, pobierzWidokPuli } from '../src/services/WspolneKasyService'
import { zarejestrujZakupPuli, skorygujZakupPuli, pobierzZakupyPuli } from '../src/services/PuleService'
import { stornujOperacjeZobowiazania, utworzZobowiazanie, zarejestrujOperacjeZobowiazania, pobierzDlugi } from '../src/services/ZobowiazaniaService'
import { zarejestrujSprzedazPuli } from '../src/services/SprzedazPulService'

vi.mock('@capacitor/core', async (importuj) => ({
  ...await importuj<typeof import('@capacitor/core')>(), CapacitorHttp: { get: vi.fn(), post: vi.fn() },
}))
vi.mock('../src/services/KontaService', async (importuj) => ({
  ...await importuj<typeof import('../src/services/KontaService')>(), pobierzCsrfKonta: () => 'csrf-test',
}))

const id = () => crypto.randomUUID()
const polecenie = (oczekiwanaRewizja = 0) => ({ idZapisu: id(), oczekiwanaRewizja })
const pula = id(), zakup = id(), partia = id()
const dane = { nazwa: 'Towar', opis: '', rodzaj: 'zakupowa' as const }
let sqlite: DatabaseSync, serwer: ReturnType<typeof utworzSerwer>, adres: string
const telefony: BazaOgarniacza[] = []
const silnik = () => new SyncEngine({ installationId: () => baza.name, czyOnline: () => true, liczbaProb: 1 })
const sync = () => silnik().synchronizuj(new RepozytoriumZdalneHttp(adres, () => baza.name))
const kolejka = () => baza.tabela('kolejkaSynchronizacji').toArray()
const zapisane = () => sqlite.prepare('SELECT tabela, version FROM rekordy_synchronizacji').all()
async function telefon(numer: number) {
  telefony[numer] ??= new BazaOgarniacza('test-fz7-' + id())
  ustawBazePrzedUruchomieniem(telefony[numer])
  await baza.open()
}

async function http(opcje: HttpOptions) {
  const odpowiedz = await fetch(opcje.url, {
    method: opcje.data ? 'POST' : 'GET', headers: { ...opcje.headers, cookie: 'ogarniacz_sesja=sesja-test' },
    body: opcje.data ? JSON.stringify(opcje.data) : undefined,
  })
  return { status: odpowiedz.status, data: await odpowiedz.json(), headers: {}, url: opcje.url }
}

beforeEach(async () => {
  localStorage.clear()
  sqlite = new DatabaseSync(':memory:')
  uruchomMigracje(sqlite)
  const skrot = (wartosc: string) => createHash('sha256').update(wartosc).digest('hex')
  const czas = new Date().toISOString()
  sqlite.prepare("INSERT INTO uzytkownicy (id,email,haslo_hash,utworzono_at,zaktualizowano_at) VALUES ('A','a@example.test','test',?,?)").run(czas, czas)
  sqlite.prepare("INSERT INTO czlonkostwa (wlasciciel_id,uzytkownik_id,rola,status,utworzono_at,zaktualizowano_at) VALUES ('A','A','wlasciciel','aktywne',?,?)").run(czas, czas)
  sqlite.prepare("INSERT INTO sesje (token_hash,uzytkownik_id,aktywny_wlasciciel_id,csrf_hash,wygasa_at,ostatnia_aktywnosc_at,utworzono_at) VALUES (?,'A','A',?,'2099-01-01',?,?)").run(skrot('sesja-test'), skrot('csrf-test'), czas, czas)
  serwer = utworzSerwer(utworzKonfiguracjeSerwera({}), sqlite)
  await new Promise<void>((gotowe) => serwer.listen(0, '127.0.0.1', gotowe))
  const gniazdo = serwer.address()
  if (!gniazdo || typeof gniazdo === 'string') throw new Error('Brak portu testowego.')
  adres = 'http://127.0.0.1:' + gniazdo.port
  vi.mocked(CapacitorHttp.get).mockImplementation(http)
  vi.mocked(CapacitorHttp.post).mockImplementation(http)
  await telefon(0)
  await utworzPuleFinansowa(pula, dane, polecenie())
  await zarejestrujZakupPuli(pula, zakup, { nazwa: 'Dostawa', opis: '', dataZakupu: '2026-11-01', dokumentyIds: [], operacjaGotowkiId: id(), kosztyDodatkowe: [], partie: [{ id: partia, produktId: id(), nazwaProduktu: 'Towar', liczbaSztuk: 1, kosztTowaruGrosze: 1000 }] }, polecenie(), 1)
})
afterEach(async () => {
  vi.resetAllMocks()
  await new Promise<void>((gotowe) => serwer.close(() => gotowe()))
  sqlite.close()
  for (const telefon of telefony.splice(0)) await telefon.delete()
})

it('po aktualizacji wysyła starą kolejkę mimo kursora, ponawia po utracie ACK i odtwarza saldo i zapas na drugim telefonie', async () => {
  await baza.tabela('kolejkaSynchronizacji').toCollection().modify({ ostatniBlad: 'FZ: dane lokalne, transport wstrzymany do FZ-7.' })
  const ids = (await kolejka()).map((z) => z.id).sort()
  await baza.tabela('stanSynchronizacji').put({ id: 'glowny', createdAt: '2026-10-01', updatedAt: '2026-10-01', stan: 'oczekuje', liczbaKonfliktow: 0, liczbaOczekujacych: 3, ostatniSync: '2099-01-01', kolejkaZmigrowana: true, finanseWspolneZmigrowane: true })
  baza.close()
  await baza.open()
  vi.mocked(CapacitorHttp.get).mockImplementationOnce((opcje) => http({ ...opcje, url: opcje.url.split('&finansePule')[0] }))
  expect((await sync()).wyslane).toBe(0)
  expect(CapacitorHttp.post).not.toHaveBeenCalled()
  vi.mocked(CapacitorHttp.post).mockImplementationOnce(async (opcje) => {
    const wynik = await http(opcje)
    expect(wynik.status).toBe(200)
    throw new Error('Connection reset')
  })
  await expect(sync()).rejects.toThrow()
  expect(zapisane()).toHaveLength(3)
  expect((await kolejka()).map((z) => z.id).sort()).toEqual(ids)
  await sync()
  expect(await kolejka()).toHaveLength(0)
  expect(zapisane().map((w) => w.version)).toEqual([1, 1, 1])
  await telefon(1)
  expect((await sync()).pobrane).toBe(3)
  expect((await pobierzWidokPuli(pula)).podsumowanie?.saldoGrosze).toBe(-1000)
  expect((await pobierzZakupyPuli(pula)).wynik?.zapas.partie[0].liczbaSztuk).toBe(1)
  expect(await sync()).toMatchObject({ pobrane: 0, wyslane: 0 })
  expect(await baza.tabela('operacjeKas').count()).toBe(1)
})

it('odrzuca niepełny zapis, niepełne ACK i uszkodzony obraz bez częściowego zapisu', async () => {
  vi.mocked(CapacitorHttp.post).mockImplementationOnce((opcje) => http({ ...opcje, data: { ...opcje.data, zmiany: opcje.data.zmiany.filter((z: { tabela: string }) => z.tabela !== 'operacjeKas') } }))
  await expect(sync()).rejects.toThrow()
  expect(zapisane()).toHaveLength(0)
  vi.mocked(CapacitorHttp.post).mockImplementationOnce(async (opcje) => {
    const wynik = await http(opcje)
    wynik.data.potwierdzenieFz.wersje.pop()
    return wynik
  })
  await expect(sync()).rejects.toThrow()
  expect(await kolejka()).toHaveLength(3)
  await telefon(1)
  vi.mocked(CapacitorHttp.get).mockImplementationOnce(async (opcje) => {
    const odpowiedz = await http(opcje)
    odpowiedz.data.obrazFz.zmiany.pop()
    return odpowiedz
  })
  await expect(sync()).rejects.toThrow()
  vi.mocked(CapacitorHttp.get).mockImplementationOnce(async (opcje) => {
    const odpowiedz = await http(opcje)
    const zakup = odpowiedz.data.obrazFz.zmiany.find((z: { tabela: string }) => z.tabela === 'zakupyPul')
    zakup.rekord.pulaId = id()
    return odpowiedz
  })
  await expect(sync()).rejects.toThrow()
  expect(await baza.tabela('wspolneKasy').count()).toBe(0)
  await sync()
  expect(await baza.tabela('zakupyPul').count()).toBe(1)
})

it('rozstrzyga dwie edycje na pełnych wersjach, zachowuje oba warianty i synchronizuje wybór', async () => {
  await sync()
  await telefon(1)
  await sync()
  await edytujPuleFinansowa(pula, { ...dane, nazwa: 'Druga' }, polecenie(1))
  await telefon(0)
  await edytujPuleFinansowa(pula, { ...dane, nazwa: 'Pierwsza' }, polecenie(1))
  await sync()
  await telefon(1)
  expect((await sync()).stan).toBe('konflikt')
  expect((await pobierzWidokPuli(pula)).podsumowanie).toBeUndefined()
  const [konflikt] = await pobierzKonfliktySynchronizacji()
  await silnik().rozstrzygnijKonflikt(konflikt.id, { typ: 'lokalny' })
  await sync()
  await telefon(0)
  await sync()
  const wynik = await pobierzWidokPuli(pula)
  expect(wynik.pula.nazwa).toBe('Druga')
  expect(wynik.pula.historiaWersji?.at(-1)?.wariantyKonfliktu?.zdalny.nazwa).toBe('Pierwsza')
})

it('blokuje sprzedaż ostatniej sztuki z drugiego telefonu razem z zapłatą do rzeczywistej korekty przyjęcia', async () => {
  const sprzedaj = () => zarejestrujSprzedazPuli(pula, id(), { dataSprzedazy: '2026-11-03', opis: '', platnoscId: id(), otrzymanoGrosze: 1500, pozycje: [{ id: id(), zakupId: zakup, partiaId: partia, liczbaSztuk: 1, cenaCalkowitaGrosze: 1500, zrodloCeny: 'calkowita' }] }, polecenie(), 1, [{ id: zakup, rewizja: 1 }])
  await sync()
  await telefon(1)
  await sync()
  await sprzedaj()
  await telefon(0)
  await sprzedaj()
  await sync()
  await telefon(1)
  expect((await sync()).stan).toBe('konflikt')
  expect(await kolejka()).toHaveLength(2)
  expect(zapisane()).toHaveLength(5)
  expect((await pobierzZakupyPuli(pula)).wynik).toBeUndefined()
  await skorygujZakupPuli(zakup, id(), { rodzaj: 'rozbieznosc', dataOperacji: '2026-11-02', uzasadnienie: 'Przyjęto dwie sztuki', pozycje: [{ partiaId: partia, zmianaSztuk: 1, zmianaKosztuGrosze: 0 }] }, polecenie(1), 1)
  await sync()
  expect(await kolejka()).toHaveLength(0)
  expect((await pobierzWidokPuli(pula)).podsumowanie?.saldoGrosze).toBe(2000)
})

it('scala dwie niezależne spłaty długu z odroczonej sprzedaży, również przy nadpłacie', async () => {
  const dlug = id()
  await zarejestrujSprzedazPuli(pula, id(), {
    dataSprzedazy: '2026-11-03', opis: '', platnoscId: id(), otrzymanoGrosze: 500,
    kupujacy: { id: id(), rewizja: 0, nowy: { nazwa: 'Kupujący' } }, zobowiazanieId: dlug,
    pozycje: [{ id: id(), zakupId: zakup, partiaId: partia, liczbaSztuk: 1, cenaCalkowitaGrosze: 1500, zrodloCeny: 'calkowita' }],
  }, polecenie(), 1, [{ id: zakup, rewizja: 1 }])
  await sync()
  await telefon(1)
  await sync()
  const splac = () => zarejestrujOperacjeZobowiazania(dlug, id(), { rodzaj: 'splata', potwierdzonoNadplate: false, kwotaGrosze: 600, dataOperacji: '2026-11-04', opis: '' }, polecenie(1))
  await splac()
  await telefon(0)
  await splac()
  await sync()
  await telefon(1)
  await sync()
  expect((await pobierzDlugi()).dlugi[0].wynik?.pozostaloGrosze).toBe(-200)
  await telefon(0)
  await sync()
  expect((await pobierzWidokPuli(pula)).podsumowanie?.saldoGrosze).toBe(700)
  expect(await baza.tabela('operacjeZobowiazan').count()).toBe(2)
})

it('zmiana profilu podczas ACK nie usuwa wpisów i nie zapisuje danych w drugim profilu', async () => {
  vi.mocked(CapacitorHttp.post).mockImplementationOnce(async (opcje) => {
    const odpowiedz = await http(opcje)
    await telefon(1)
    return odpowiedz
  })
  await expect(sync()).rejects.toThrow(/profil/i)
  expect(await baza.tabela('wspolneKasy').count()).toBe(0)
  expect(await baza.tabela('stanSynchronizacji').count()).toBe(0)
  await telefon(0)
  expect(await kolejka()).toHaveLength(3)
  await sync()
  expect(zapisane()).toHaveLength(3)
})

it('zatrzymuje nadmierne umorzenie do storna, zachowując historię obu urządzeń', async () => {
  const dlug = id(), osobaId = id(), operacja = id()
  await utworzZobowiazanie(dlug, {
    osobaId, nowaOsoba: { id: osobaId, dane: { nazwa: 'Osoba' } }, rewizjaOsoby: 0, kierunek: 'do_mnie', nazwa: 'Pożyczka',
    kwotaPoczatkowaGrosze: 1000, waluta: 'PLN', dataPowstania: '2026-11-01', opis: '', rodzajZrodla: 'pozyczka',
  }, polecenie())
  const umorz = (zapis: string) => zarejestrujOperacjeZobowiazania(dlug, zapis, {
    rodzaj: 'umorzenie', kwotaGrosze: 600, dataOperacji: '2026-11-02', opis: 'Umorzenie', potwierdzonoNadplate: false,
  }, polecenie(1))
  await sync()
  await telefon(1)
  await sync()
  await umorz(operacja)
  await telefon(0)
  await umorz(id())
  await sync()
  await telefon(1)
  expect((await sync()).stan).toBe('konflikt')
  expect((await pobierzDlugi()).dlugi[0].wynik).toBeUndefined()
  await stornujOperacjeZobowiazania(operacja, id(), 'Podwójne umorzenie', polecenie(1))
  await sync()
  expect((await pobierzDlugi()).dlugi[0].wynik?.pozostaloGrosze).toBe(400)
  expect(await baza.tabela('operacjeZobowiazan').count()).toBe(3)
})

it('zachowuje nowszy wpis kolejki po ACK poprzedniej wersji i nie dubluje historii', async () => {
  vi.mocked(CapacitorHttp.post).mockImplementationOnce(async (opcje) => {
    const odpowiedz = await http(opcje)
    const wpis = (await kolejka()).find((w) => w.tabela === 'zakupyPul')!
    await baza.tabela('kolejkaSynchronizacji').delete(wpis.id)
    await baza.tabela('kolejkaSynchronizacji').add({ ...wpis, id: id() })
    return odpowiedz
  })
  expect((await sync()).stan).toBe('oczekuje')
  expect(await kolejka()).toHaveLength(1)
  await sync()
  expect(await kolejka()).toHaveLength(0)
  expect(zapisane().map((w) => w.version)).toEqual([1, 1, 1])
})

it('wycofuje całą paczkę i identyfikatory ponowień, gdy SQLite odmawia zapisu zakupu', async () => {
  sqlite.exec("CREATE TRIGGER przerwij BEFORE INSERT ON rekordy_synchronizacji WHEN NEW.tabela = 'zakupyPul' BEGIN SELECT RAISE(ABORT, 'test'); END")
  await expect(sync()).rejects.toThrow()
  expect(zapisane()).toHaveLength(0)
  expect(sqlite.prepare('SELECT * FROM przetworzone_zmiany_synchronizacji').all()).toHaveLength(0)
  expect(await kolejka()).toHaveLength(3)
  sqlite.exec('DROP TRIGGER przerwij')
  await sync()
  expect(zapisane()).toHaveLength(3)
})

it('przywraca brakujący wpis starej kolejki i pełną historię skompaktowanego zakupu', async () => {
  await skorygujZakupPuli(zakup, id(), {
    rodzaj: 'cena', dataOperacji: '2026-11-02', uzasadnienie: 'Korekta kosztu',
    pozycje: [{ partiaId: partia, zmianaSztuk: 0, zmianaKosztuGrosze: 250 }],
  }, polecenie(1), 1)
  await baza.tabela('kolejkaSynchronizacji').where('tabela').equals('operacjeKas').delete()
  await sync()
  await telefon(1)
  await sync()
  expect((await baza.tabela('zakupyPul').get(zakup))?.historiaWersji).toHaveLength(2)
  expect((await pobierzZakupyPuli(pula)).wynik?.wartoscZapasuGrosze).toBe(1250)
  expect((await pobierzWidokPuli(pula)).podsumowanie?.saldoGrosze).toBe(-1000)
})

it('po utracie potwierdzenia nie cofa kolejnej rewizji zapisanej już z drugiego urządzenia', async () => {
  vi.mocked(CapacitorHttp.post).mockImplementationOnce(async (opcje) => {
    await http(opcje)
    throw new Error('Connection reset')
  })
  await expect(sync()).rejects.toThrow()
  await telefon(1)
  await sync()
  await edytujPuleFinansowa(pula, { ...dane, nazwa: 'Nowa nazwa' }, polecenie(1))
  await sync()
  await telefon(0)
  expect((await sync()).stan).toBe('zsynchronizowano')
  expect(await kolejka()).toHaveLength(0)
  expect((await pobierzWidokPuli(pula)).pula.nazwa).toBe('Nowa nazwa')
  expect(zapisane().find((w) => w.tabela === 'wspolneKasy')?.version).toBe(2)
})
