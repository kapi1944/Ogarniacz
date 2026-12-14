import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { otworzBaze } from './baza.ts'
import { utworzKonfiguracjeSerwera } from './config.ts'
import { uruchomMigracje } from './migracje.ts'
import { utworzSerwer } from './serwer.ts'
import { AdapterHomeAssistant } from './smart-home.ts'

const TERAZ = '2026-09-09T12:00:00.000Z'
const WYGASA = '2099-01-01T00:00:00.000Z'

test('Dom: sesje, izolacja właściciela, listy encji, CSRF i błędy na syntetycznym HA', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  const konfiguracja = utworzKonfiguracjeSerwera({
    HOME_ASSISTANT_URL: 'http://homeassistant.local:8123', HOME_ASSISTANT_TOKEN: 'syntetyczny-sekret',
    HOME_ASSISTANT_OWNER_ID: 'wlasciciel', HOME_ASSISTANT_ENTITIES: 'light.salon,sensor.temperatura,switch.brak',
    HOME_ASSISTANT_CONTROL_ENTITIES: 'light.salon',
  })
  const wywolania: string[] = []
  let awaria = false
  const dom = new AdapterHomeAssistant(konfiguracja.adresHomeAssistant!, konfiguracja.tokenHomeAssistant!, 100, async (adres, opcje) => {
    const sciezka = new URL(String(adres)).pathname
    wywolania.push(`${opcje?.method} ${sciezka}`)
    if (awaria) throw new Error('syntetyczny-sekret http://homeassistant.local:8123')
    if (sciezka === '/api/') return new Response('{}')
    if (sciezka.includes('/services/')) {
      assert.deepEqual(JSON.parse(String(opcje?.body)), { entity_id: 'light.salon' })
      return new Response('[]')
    }
    if (sciezka.endsWith('switch.brak')) return new Response('{}', { status: 404 })
    return new Response(JSON.stringify({ entity_id: sciezka.split('/').at(-1), state: 'on', attributes: { friendly_name: 'Salon', sekret: 'syntetyczny-sekret' } }))
  })
  const serwer = utworzSerwer(konfiguracja, baza, undefined, undefined, undefined, dom)
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', rozwiaz))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const adresDomu = `http://127.0.0.1:${adres.port}/api/dom`
  const naglowki = naglowkiEcho()
  try {
    assert.equal((await fetch(adresDomu)).status, 401)
    konfiguracja.wlascicielHomeAssistant = 'inny'
    assert.equal((await fetch(adresDomu, { headers: naglowki })).status, 403)
    konfiguracja.wlascicielHomeAssistant = 'wlasciciel'
    baza.prepare("UPDATE czlonkostwa SET rola = 'edytor'").run()
    assert.equal((await fetch(adresDomu, { headers: naglowki })).status, 403)
    baza.prepare("UPDATE czlonkostwa SET rola = 'wlasciciel'").run()
    assert.equal(wywolania.length, 0)
    const odczyt = await fetch(adresDomu, { headers: naglowki })
    assert.equal(odczyt.headers.get('cache-control'), 'no-store')
    const dane = await odczyt.json()
    assert.equal(dane.dostepny, true)
    assert.deepEqual(dane.encje.map((encja: { id: string }) => encja.id), konfiguracja.encjeHomeAssistant)
    assert.deepEqual(dane.encje[0].akcje, ['wlacz', 'wylacz'])
    assert.deepEqual(dane.encje[1].akcje, [])
    assert.equal(dane.encje[2].dostepna, false)
    assert.doesNotMatch(JSON.stringify(dane), /syntetyczny-sekret|homeassistant.local/)
    assert.equal(wywolania.includes('GET /api/states'), false)
    wywolania.length = 0
    for (const [sciezka, naglowkiAkcji, status] of [
      ['/light.salon/wlacz', naglowkiEcho('bledny'), 403],
      ['/light.salon/wlacz', { ...naglowki, origin: 'https://obcy.test' }, 403],
      ['/light.obca/wlacz', naglowki, 403],
      ['/sensor.temperatura/wylacz', naglowki, 403],
      ['/light.salon/toggle', naglowki, 404],
      ['/light.salon/wlacz?usluga=toggle', naglowki, 404],
    ] as const) assert.equal((await fetch(adresDomu + sciezka, { method: 'POST', headers: naglowkiAkcji })).status, status)
    assert.equal(wywolania.length, 0)
    for (const akcja of ['wlacz', 'wylacz']) assert.equal((await fetch(`${adresDomu}/light.salon/${akcja}`, { method: 'POST', headers: naglowki })).status, 200)
    assert.deepEqual(wywolania, ['POST /api/services/light/turn_on', 'POST /api/services/light/turn_off'])
    konfiguracja.sterowaneEncjeHomeAssistant = []
    assert.equal((await fetch(`${adresDomu}/light.salon/wlacz`, { method: 'POST', headers: naglowki })).status, 403)
    konfiguracja.sterowaneEncjeHomeAssistant = ['light.salon']
    awaria = true
    const blad = await fetch(`${adresDomu}/light.salon/wlacz`, { method: 'POST', headers: naglowki })
    assert.equal(blad.status, 503)
    assert.doesNotMatch(await blad.text(), /syntetyczny-sekret|homeassistant.local/)
    assert.equal((await (await fetch(adresDomu, { headers: naglowki })).json()).dostepny, false)
    wywolania.length = 0
    konfiguracja.adresHomeAssistant = undefined
    const pusty = await (await fetch(adresDomu, { headers: naglowki })).json()
    assert.deepEqual(pusty, { skonfigurowany: false, dostepny: false, encje: [] })
    assert.equal(wywolania.length, 0)
    baza.prepare('DELETE FROM sesje').run()
    assert.equal((await fetch(`${adresDomu}/light.salon/wlacz`, { method: 'POST', headers: naglowki })).status, 401)
  } finally {
    await new Promise<void>((rozwiaz) => serwer.close(() => rozwiaz()))
    baza.close()
  }
})

test('manifest PWA jest dostępny z właściwym MIME i bez trwałego cache', async () => {
  const katalog = await mkdtemp(join(tmpdir(), 'ogarniacz-manifest-'))
  const sciezka = join(katalog, 'manifest.webmanifest')
  const tresc = JSON.stringify({ name: 'Ogarniacz', display: 'standalone' })
  const baza = new DatabaseSync(':memory:')
  const konfiguracja = { ...utworzKonfiguracjeSerwera({}), sciezkaZasobowStatycznych: katalog }
  const serwer = utworzSerwer(konfiguracja, baza)
  try {
    await writeFile(sciezka, tresc)
    await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', rozwiaz))
    const adres = serwer.address()
    assert.ok(adres && typeof adres === 'object')
    const odpowiedz = await fetch(`http://127.0.0.1:${adres.port}/manifest.webmanifest`)
    assert.equal(odpowiedz.status, 200)
    assert.equal(odpowiedz.headers.get('content-type'), 'application/manifest+json; charset=utf-8')
    assert.equal(odpowiedz.headers.get('cache-control'), 'no-cache')
    assert.equal(await odpowiedz.text(), tresc)
  } finally {
    if (serwer.listening) await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
    baza.close()
    await unlink(sciezka)
    await rmdir(katalog)
  }
})

function dodajSesjeWlasciciela(baza: DatabaseSync, token = 'token-wlasciciela', csrf = 'csrf-wlasciciela'): void {
  const hash = (wartosc: string) => createHash('sha256').update(wartosc).digest('hex')
  baza.prepare('INSERT INTO uzytkownicy (id, email, haslo_hash, utworzono_at, zaktualizowano_at) VALUES (?, ?, ?, ?, ?)')
    .run('wlasciciel', 'owner@example.test', 'hash-testowy', TERAZ, TERAZ)
  baza.prepare("INSERT INTO czlonkostwa (wlasciciel_id, uzytkownik_id, rola, status, utworzono_at, zaktualizowano_at) VALUES (?, ?, 'wlasciciel', 'aktywne', ?, ?)")
    .run('wlasciciel', 'wlasciciel', TERAZ, TERAZ)
  baza.prepare('INSERT INTO sesje (token_hash, uzytkownik_id, aktywny_wlasciciel_id, csrf_hash, wygasa_at, ostatnia_aktywnosc_at, utworzono_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(hash(token), 'wlasciciel', 'wlasciciel', hash(csrf), WYGASA, TERAZ, TERAZ)
}

function naglowkiSynchronizacji(instalacja: string, csrf?: string): Record<string, string> {
  return {
    cookie: 'ogarniacz_sesja=token-wlasciciela',
    'x-ogarniacz-installation-id': instalacja,
    'content-type': 'application/json',
    ...(csrf ? { 'x-ogarniacz-csrf': csrf } : {}),
  }
}

function naglowkiEcho(csrf = 'csrf-wlasciciela'): Record<string, string> {
  return {
    cookie: 'ogarniacz_sesja=token-wlasciciela',
    origin: 'https://localhost',
    'content-type': 'application/json',
    'x-ogarniacz-csrf': csrf,
  }
}

test('konfiguracja odrzuca niepoprawny port', () => {
  assert.throws(() => utworzKonfiguracjeSerwera({ PORT: '70000' }), /PORT/)
})

test('konfiguracja serwera domyślnie nasłuchuje na loopbacku i ogranicza CORS do originu Capacitor', () => {
  const konfiguracja = utworzKonfiguracjeSerwera({})
  assert.equal(konfiguracja.host, '127.0.0.1')
  assert.deepEqual(konfiguracja.dozwolonePochodzeniaCors, ['https://localhost'])
})

test('konfiguracja modelu Echo pozostaje kompletna i wskazuje wyłącznie loopback', () => {
  const konfiguracja = utworzKonfiguracjeSerwera({
    ECHO_MODEL_URL: 'http://127.0.0.1:11434/api/chat',
    ECHO_MODEL: 'model-testowy',
  })
  assert.equal(konfiguracja.adresModeluEcho, 'http://127.0.0.1:11434/api/chat')
  assert.equal(konfiguracja.nazwaModeluEcho, 'model-testowy')
  assert.throws(() => utworzKonfiguracjeSerwera({ ECHO_MODEL: 'model-testowy' }), /ustawione razem/)
  assert.throws(() => utworzKonfiguracjeSerwera({ ECHO_MODEL_URL: 'http://192.168.1.10:11434/api/chat', ECHO_MODEL: 'model-testowy' }), /loopback/)
})

test('CORS odrzuca HTTP LAN i wildcardy, zachowując origin Capacitor oraz HTTPS Tailscale', () => {
  const konfiguracja = utworzKonfiguracjeSerwera({ CORS_ALLOWED_ORIGINS: 'https://localhost,https://serwer.tailnet.ts.net' })
  assert.deepEqual(konfiguracja.dozwolonePochodzeniaCors, ['https://localhost', 'https://serwer.tailnet.ts.net'])
  assert.throws(() => utworzKonfiguracjeSerwera({ CORS_ALLOWED_ORIGINS: 'http://serwer.local' }), /HTTPS/)
  assert.throws(() => utworzKonfiguracjeSerwera({ CORS_ALLOWED_ORIGINS: '*' }), /HTTPS/)
})

test('migracje tworzą schemat centralnej bazy idempotentnie', () => {
  const baza = new DatabaseSync(':memory:')
  assert.equal(uruchomMigracje(baza), 8)
  assert.equal(uruchomMigracje(baza), 8)
  assert.equal(baza.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'rekordy_synchronizacji'").get()?.name, 'rekordy_synchronizacji')
  baza.close()
})

test('otwarcie bazy uruchamia migracje', () => {
  const otwartaBaza = otworzBaze(utworzKonfiguracjeSerwera({ DATABASE_PATH: ':memory:' }))
  assert.equal(otwartaBaza.liczbaMigracji, 8)
  assert.equal(otwartaBaza.baza.prepare('SELECT COUNT(*) AS liczba FROM migracje').get()?.liczba, 8)
  otwartaBaza.baza.close()
})

test('healthcheck nie ujawnia konfiguracji ani sekretów', async () => {
  const baza = new DatabaseSync(':memory:')
  const serwer = utworzSerwer(utworzKonfiguracjeSerwera({ PORT: '8788', DATABASE_PATH: '/tajna/sciezka.sqlite' }), baza)
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const odpowiedz = await fetch(`http://127.0.0.1:${adres.port}/health`)
  const dane = await odpowiedz.json() as Record<string, unknown>
  assert.equal(odpowiedz.status, 200)
  assert.deepEqual(dane, { status: 'ok', service: 'ogarniacz-api', database: 'connected' })
  assert.equal(odpowiedz.headers.get('strict-transport-security'), 'max-age=31536000')
  assert.equal(odpowiedz.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(odpowiedz.headers.get('x-frame-options'), 'DENY')
  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('endpoint Echo wymaga sesji, CSRF i dozwolonego originu, zachowując kontrakt', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  let liczbaWywolan = 0
  const serwer = utworzSerwer(utworzKonfiguracjeSerwera({ CORS_ALLOWED_ORIGINS: 'https://localhost' }), baza, async (wiadomosc) => ({
    rozmowaId: wiadomosc.rozmowaId ?? 'nowa-rozmowa',
    tryb: 'pelny_agent',
    odpowiedz: `Przyjęto przez ${wiadomosc.zrodlo} (${++liczbaWywolan}).`,
  }))
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const url = `http://127.0.0.1:${adres.port}/api/echo/message`
  const tresc = JSON.stringify({ wiadomosc: 'Co mam jutro?', zrodlo: 'stt' })

  const bezSesji = await fetch(url, { method: 'POST', headers: { origin: 'https://localhost', 'content-type': 'application/json', 'x-ogarniacz-csrf': 'csrf-wlasciciela' }, body: tresc })
  assert.equal(bezSesji.status, 401)
  const zlyOrigin = await fetch(url, { method: 'POST', headers: { ...naglowkiEcho(), origin: 'https://zly.test' }, body: tresc })
  assert.equal(zlyOrigin.status, 403)
  const naglowkiBezCsrf = naglowkiEcho()
  delete naglowkiBezCsrf['x-ogarniacz-csrf']
  const bezCsrf = await fetch(url, { method: 'POST', headers: naglowkiBezCsrf, body: tresc })
  assert.equal(bezCsrf.status, 403)
  const zlyCsrf = await fetch(url, { method: 'POST', headers: naglowkiEcho('zly-csrf'), body: tresc })
  assert.equal(zlyCsrf.status, 403)
  const poprawne = await fetch(url, { method: 'POST', headers: naglowkiEcho(), body: tresc })
  assert.equal(poprawne.status, 200)
  assert.deepEqual(await poprawne.json(), { rozmowaId: 'nowa-rozmowa', tryb: 'pelny_agent', odpowiedz: 'Przyjęto przez stt (1).' })
  assert.equal(liczbaWywolan, 1)

  const preflight = await fetch(url, { method: 'OPTIONS', headers: { origin: 'https://localhost', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-ogarniacz-csrf' } })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost')
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'GET, POST, PUT, OPTIONS')
  assert.equal(preflight.headers.get('access-control-allow-headers'), 'Content-Type, X-Ogarniacz-Installation-Id, X-Ogarniacz-CSRF, X-Ogarniacz-User-Id, X-Ogarniacz-Owner-Id')
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true')
  const obcePochodzenie = await fetch(url, { method: 'OPTIONS', headers: { origin: 'https://zly.test' } })
  assert.equal(obcePochodzenie.status, 403)
  assert.equal(obcePochodzenie.headers.get('access-control-allow-origin'), null)

  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('endpoint Echo bez providera zwraca kontrolowany tryb ograniczony', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  const serwer = utworzSerwer(utworzKonfiguracjeSerwera({ PORT: '8788', DATABASE_PATH: ':memory:' }), baza)
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const odpowiedz = await fetch(`http://127.0.0.1:${adres.port}/api/echo/message`, { method: 'POST', headers: naglowkiEcho(), body: JSON.stringify({ wiadomosc: 'Cześć' }) })
  assert.equal(odpowiedz.status, 503)
  assert.deepEqual(await odpowiedz.json(), { status: 'niedostepny', tryb: 'ograniczony_lokalny', odpowiedz: 'Pełna rozmowa z Echo nie jest jeszcze dostępna.' })
  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('endpoint Echo anuluje obsługę po zamknięciu połączenia', { timeout: 2_000 }, async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  let rozpocznij!: () => void
  let potwierdzAnulowanie!: () => void
  const rozpoczecie = new Promise<void>((rozwiaz) => { rozpocznij = rozwiaz })
  const anulowanie = new Promise<void>((rozwiaz) => { potwierdzAnulowanie = rozwiaz })
  const serwer = utworzSerwer(utworzKonfiguracjeSerwera({ DATABASE_PATH: ':memory:' }), baza, async (_wiadomosc, sygnal) => {
    rozpocznij()
    await new Promise<never>((_rozwiaz, odrzuc) => {
      sygnal.addEventListener('abort', () => {
        potwierdzAnulowanie()
        odrzuc(new DOMException('Anulowano', 'AbortError'))
      }, { once: true })
    })
  })
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const kontroler = new AbortController()
  const zadanieKlienta = fetch(`http://127.0.0.1:${adres.port}/api/echo/message`, {
    method: 'POST',
    headers: naglowkiEcho(),
    body: JSON.stringify({ wiadomosc: 'Przerwij mnie' }),
    signal: kontroler.signal,
  })

  await rozpoczecie
  kontroler.abort()
  await assert.rejects(zadanieKlienta, { name: 'AbortError' })
  await anulowanie

  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('transport modelu Echo wymaga sesji, CSRF i dozwolonego originu', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  const konfiguracja = utworzKonfiguracjeSerwera({ CORS_ALLOWED_ORIGINS: 'https://localhost' })
  let liczbaWywolan = 0
  const serwer = utworzSerwer(konfiguracja, baza, undefined, undefined, async () => {
    liczbaWywolan += 1
    return { message: { content: '{"typ":"odpowiedz"}' } }
  })
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const url = `http://127.0.0.1:${adres.port}/api/echo/model`
  const tresc = JSON.stringify({ format: { type: 'object' }, messages: [{ role: 'user', content: 'Cześć' }] })

  const bezSesji = await fetch(url, { method: 'POST', headers: { origin: 'https://localhost', 'content-type': 'application/json', 'x-ogarniacz-csrf': 'csrf-wlasciciela' }, body: tresc })
  assert.equal(bezSesji.status, 401)
  const zlyOrigin = await fetch(url, { method: 'POST', headers: { ...naglowkiEcho(), origin: 'https://zly.test' }, body: tresc })
  assert.equal(zlyOrigin.status, 403)
  const zlyCsrf = await fetch(url, { method: 'POST', headers: naglowkiEcho('zly-csrf'), body: tresc })
  assert.equal(zlyCsrf.status, 403)
  const poprawne = await fetch(url, { method: 'POST', headers: naglowkiEcho(), body: tresc })
  assert.equal(poprawne.status, 200)
  assert.deepEqual(await poprawne.json(), { message: { content: '{"typ":"odpowiedz"}' } })
  assert.equal(liczbaWywolan, 1)

  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('transport modelu Echo odrzuca zbyt duże żądanie', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  const konfiguracja = utworzKonfiguracjeSerwera({ CORS_ALLOWED_ORIGINS: 'https://localhost' })
  const serwer = utworzSerwer(konfiguracja, baza, undefined, undefined, async () => ({ message: { content: '{}' } }))
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')

  const odpowiedz = await fetch(`http://127.0.0.1:${adres.port}/api/echo/model`, {
    method: 'POST',
    headers: naglowkiEcho(),
    body: JSON.stringify({ format: { type: 'object' }, messages: [{ role: 'user', content: 'x'.repeat(512 * 1024) }] }),
  })
  assert.equal(odpowiedz.status, 413)

  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('sync przenosi rekord z instalacji A do instalacji B', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  const konfiguracja = utworzKonfiguracjeSerwera({ PORT: '8788', DATABASE_PATH: ':memory:' })
  const serwer = utworzSerwer(konfiguracja, baza)
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const url = `http://127.0.0.1:${adres.port}/api/sync/changes`
  const rekord = { id: 'zadanie-a', createdAt: '2026-09-01T08:00:00.000Z', updatedAt: '2026-09-01T09:00:00.000Z', tytul: 'Z urządzenia A' }
  const naglowkiA = naglowkiSynchronizacji('instalacja-a', 'csrf-wlasciciela')
  const paczka = { od: '1970-01-01T00:00:00.000Z', installationId: 'instalacja-a', zmiany: [{ zmianaId: 'zmiana-idempotentna-a', tabela: 'zadania', rekord, installationId: 'instalacja-a' }] }
  const wyslanie = await fetch(url, { method: 'POST', headers: naglowkiA, body: JSON.stringify(paczka) })
  assert.equal(wyslanie.status, 200)
  const ponowienie = await fetch(url, { method: 'POST', headers: naglowkiA, body: JSON.stringify(paczka) })
  assert.equal(ponowienie.status, 200)
  assert.equal(baza.prepare('SELECT version FROM rekordy_synchronizacji WHERE rekord_id = ?').get('zadanie-a')?.version, 1)
  assert.equal(baza.prepare('SELECT COUNT(*) AS liczba FROM przetworzone_zmiany_synchronizacji').get()?.liczba, 1)

  const pobranie = await fetch(`${url}?od=1970-01-01T00%3A00%3A00.000Z`, { headers: naglowkiSynchronizacji('instalacja-b') })
  assert.equal(pobranie.status, 200)
  const pobraneDane = await pobranie.json() as { zmiany: unknown[]; synchronizowanoDo: string }
  assert.deepEqual(pobraneDane.zmiany, [{ tabela: 'zadania', rekord, installationId: 'instalacja-a' }])
  assert.ok(!Number.isNaN(Date.parse(pobraneDane.synchronizowanoDo)))
  assert.equal(baza.prepare('SELECT COUNT(*) AS liczba FROM instalacje').get()?.liczba, 2)
  const uzytkownicy = baza.prepare('SELECT id, email, haslo_hash, zaktualizowano_at FROM uzytkownicy').all()
  assert.equal(uzytkownicy.length, 1)
  assert.equal(uzytkownicy[0]?.id, 'wlasciciel')
  assert.equal(uzytkownicy[0]?.email, 'owner@example.test')
  assert.equal(uzytkownicy[0]?.haslo_hash, 'hash-testowy')
  assert.equal(uzytkownicy[0]?.zaktualizowano_at, TERAZ)
  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('sync przenosi konta finansowe i miejsca przez serwer między urządzeniami wraz z aktualizacją i tombstone', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  const konfiguracja = utworzKonfiguracjeSerwera({ PORT: '8788', DATABASE_PATH: ':memory:' })
  const serwer = utworzSerwer(konfiguracja, baza)
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const url = `http://127.0.0.1:${adres.port}/api/sync/changes`
  const naglowki = (instalacja: string, csrf?: string) => naglowkiSynchronizacji(instalacja, csrf)
  const wyslij = async (instalacja: string, tabela: string, rekord: Record<string, unknown>, zmianaId: string, bazowyUpdatedAt?: string) => {
    const odpowiedz = await fetch(url, {
      method: 'POST',
      headers: naglowki(instalacja, 'csrf-wlasciciela'),
      body: JSON.stringify({
        od: '1970-01-01T00:00:00.000Z',
        installationId: instalacja,
        zmiany: [{ zmianaId, bazowyUpdatedAt, tabela, rekord, installationId: instalacja }],
      }),
    })
    assert.equal(odpowiedz.status, 200)
  }

  try {
    for (const { tabela, rekord } of [
      { tabela: 'kontaFinansowe', rekord: { id: 'konto-a', nazwa: 'Konto główne', typ: 'konto', aktywne: true } },
      { tabela: 'miejsca', rekord: { id: 'miejsce-a', nazwa: 'Apteka', adres: 'ul. Zdrowa 1', typ: 'apteka' } },
    ]) {
      const utworzony = { ...rekord, createdAt: '2026-09-10T08:00:00.000Z', updatedAt: '2026-09-10T08:00:00.000Z' }
      await wyslij('instalacja-a', tabela, utworzony, `utworzenie-${tabela}`)

      const pobranieB = await fetch(`${url}?od=1970-01-01T00%3A00%3A00.000Z`, { headers: naglowki('instalacja-b') })
      assert.equal(pobranieB.status, 200)
      const zmianaUtworzenia = (await pobranieB.json() as {
        zmiany: { tabela: string; rekord: Record<string, unknown>; installationId: string }[]
      }).zmiany.find((zmiana) => zmiana.tabela === tabela && zmiana.rekord.id === rekord.id)
      assert.deepEqual(zmianaUtworzenia, { tabela, rekord: utworzony, installationId: 'instalacja-a' })

      const zaktualizowany = { ...utworzony, nazwa: `${rekord.nazwa} po aktualizacji`, updatedAt: '2026-09-10T09:00:00.000Z' }
      await wyslij('instalacja-b', tabela, zaktualizowany, `aktualizacja-${tabela}`, utworzony.updatedAt)
      await wyslij('instalacja-b', tabela, zaktualizowany, `aktualizacja-${tabela}`, utworzony.updatedAt)
      assert.equal(baza.prepare('SELECT version FROM rekordy_synchronizacji WHERE tabela = ? AND rekord_id = ?').get(tabela, rekord.id)?.version, 2)

      const tombstone = { ...zaktualizowany, updatedAt: '2026-09-10T10:00:00.000Z', usunietoAt: '2026-09-10T10:00:00.000Z' }
      await wyslij('instalacja-b', tabela, tombstone, `usuniecie-${tabela}`, zaktualizowany.updatedAt)
      const pobranieA = await fetch(`${url}?od=1970-01-01T00%3A00%3A00.000Z`, { headers: naglowki('instalacja-a') })
      assert.equal(pobranieA.status, 200)
      const zmianaTombstone = (await pobranieA.json() as { zmiany: { tabela: string; rekord: Record<string, unknown>; installationId: string }[] }).zmiany
        .find((zmiana) => zmiana.tabela === tabela && zmiana.rekord.id === rekord.id)
      assert.deepEqual(zmianaTombstone, { tabela, rekord: tombstone, installationId: 'instalacja-b' })
      const zapisany = baza.prepare('SELECT deleted_at, server_updated_at FROM rekordy_synchronizacji WHERE tabela = ? AND rekord_id = ?').get(tabela, rekord.id)
      assert.equal(zapisany?.deleted_at, tombstone.usunietoAt)
      assert.ok(!Number.isNaN(Date.parse(String(zapisany?.server_updated_at))))
    }
  } finally {
    await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
    baza.close()
  }
})

test('sync obsługuje preflight CORS wyłącznie dla aplikacji Capacitor', async () => {
  const baza = new DatabaseSync(':memory:')
  const serwer = utworzSerwer(utworzKonfiguracjeSerwera({ DATABASE_PATH: ':memory:' }), baza)
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const url = `http://127.0.0.1:${adres.port}/api/sync/changes`
  const preflight = await fetch(url, {
    method: 'OPTIONS',
    headers: {
      origin: 'https://localhost',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,x-ogarniacz-installation-id,x-ogarniacz-csrf',
    },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://localhost')
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'GET, POST, PUT, OPTIONS')
  assert.equal(preflight.headers.get('access-control-allow-headers'), 'Content-Type, X-Ogarniacz-Installation-Id, X-Ogarniacz-CSRF, X-Ogarniacz-User-Id, X-Ogarniacz-Owner-Id')
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true')

  const obcePochodzenie = await fetch(url, { method: 'OPTIONS', headers: { origin: 'https://obca-strona.example' } })
  assert.equal(obcePochodzenie.status, 403)
  assert.equal(obcePochodzenie.headers.get('access-control-allow-origin'), null)
  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})

test('sync odrzuca ciche nadpisanie nowszej wersji z innej instalacji', async () => {
  const baza = new DatabaseSync(':memory:')
  uruchomMigracje(baza)
  dodajSesjeWlasciciela(baza)
  const konfiguracja = utworzKonfiguracjeSerwera({ DATABASE_PATH: ':memory:' })
  const serwer = utworzSerwer(konfiguracja, baza)
  await new Promise<void>((rozwiaz) => serwer.listen(0, '127.0.0.1', () => rozwiaz()))
  const adres = serwer.address()
  assert.ok(adres && typeof adres === 'object')
  const url = `http://127.0.0.1:${adres.port}/api/sync/changes`
  const wyslij = (instalacja: string, tytul: string, updatedAt: string) => fetch(url, {
    method: 'POST',
    headers: naglowkiSynchronizacji(instalacja, 'csrf-wlasciciela'),
    body: JSON.stringify({
      od: '1970-01-01T00:00:00.000Z',
      installationId: instalacja,
      zmiany: [{ tabela: 'zadania', installationId: instalacja, rekord: { id: 'wspolne', createdAt: '2026-09-01T08:00:00.000Z', updatedAt, tytul } }],
    }),
  })

  assert.equal((await wyslij('instalacja-a', 'Wersja A', '2026-09-01T09:00:00.000Z')).status, 200)
  assert.equal((await wyslij('instalacja-b', 'Wersja B', '2026-09-01T10:00:00.000Z')).status, 409)
  assert.equal(JSON.parse(String(baza.prepare('SELECT dane_json FROM rekordy_synchronizacji').get()?.dane_json)).tytul, 'Wersja A')
  // Ta sama treść zapisana niezależnie na drugim urządzeniu różni się tylko znacznikami — to nie konflikt.
  assert.equal((await wyslij('instalacja-b', 'Wersja A', '2026-09-01T11:00:00.000Z')).status, 200)
  await new Promise<void>((rozwiaz, odrzuc) => serwer.close((blad) => blad ? odrzuc(blad) : rozwiaz()))
  baza.close()
})
