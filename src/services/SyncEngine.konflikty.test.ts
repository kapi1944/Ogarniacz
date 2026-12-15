import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { baza, inicjalizujBaze } from '../data/BazaOgarniacza'
import { BladKonfliktuSynchronizacji, type NazwaTabeliSynchronizowanej, type RepozytoriumZdalne, type ZmianaSynchronizacji } from '../data/DostawcaSynchronizacji'
import { dodajDoKolejkiSynchronizacji } from '../data/KolejkaSynchronizacji'
import { pobierzRepozytorium } from '../data/Repozytorium'
import { utworzMetadane } from '../domain/fabryki'
import type { EncjaBazowa, Przypomnienie } from '../domain/typy'
import { czyRownowaznaTresc } from '../../server/wspolne/PorownanieRekordow.ts'
import { nazwyTabelSynchronizowanych, pobierzStanSynchronizacji, SyncEngine } from './SyncEngine'
import { utworzZadanie } from './ZadaniaService'

const INSTALACJA_LOKALNA = 'instalacja-lokalna'
const INSTALACJA_ZDALNA = 'instalacja-zdalna'

/**
 * Serwer testowy o semantyce `server/synchronizacja.ts`: przyrostowy pull po czasie serwera
 * i odrzucenie całej paczki (409), gdy baza zmiany nie odpowiada wersji serwera.
 */
class SerwerTestowy implements RepozytoriumZdalne {
  readonly trwale = true
  readonly rekordy = new Map<string, { zmiana: ZmianaSynchronizacji; serwerAt: string }>()
  readonly wysylki: ZmianaSynchronizacji[][] = []
  readonly pobrania: string[] = []
  private kursor?: string
  private zegar = 0

  private czas(): string {
    this.zegar += 1
    return new Date(Date.UTC(2026, 9, 1) + this.zegar * 1000).toISOString()
  }

  zapiszZInnegoUrzadzenia(tabela: NazwaTabeliSynchronizowanej, rekord: EncjaBazowa): void {
    this.rekordy.set(`${tabela}:${rekord.id}`, { zmiana: { tabela, rekord: structuredClone(rekord), installationId: INSTALACJA_ZDALNA }, serwerAt: this.czas() })
  }

  async pobierzZmiany(od: string): Promise<ZmianaSynchronizacji[]> {
    this.pobrania.push(od)
    this.kursor = this.czas()
    return [...this.rekordy.values()].filter(({ serwerAt }) => serwerAt > od).map(({ zmiana }) => structuredClone(zmiana))
  }

  pobierzKursor(): string | undefined { return this.kursor }

  async wyslijZmiany(zmiany: ZmianaSynchronizacji[], od = '1970-01-01T00:00:00.000Z'): Promise<void> {
    this.wysylki.push(structuredClone(zmiany))
    for (const zmiana of zmiany) {
      const istniejacy = this.rekordy.get(`${zmiana.tabela}:${zmiana.rekord.id}`)
      if (!istniejacy) continue
      const nieaktualnaBaza = zmiana.bazowyUpdatedAt ? istniejacy.zmiana.rekord.updatedAt !== zmiana.bazowyUpdatedAt : istniejacy.serwerAt > od
      if (nieaktualnaBaza && istniejacy.zmiana.installationId !== zmiana.installationId && !czyRownowaznaTresc(istniejacy.zmiana.rekord, zmiana.rekord)) throw new BladKonfliktuSynchronizacji()
    }
    for (const zmiana of zmiany) this.rekordy.set(`${zmiana.tabela}:${zmiana.rekord.id}`, { zmiana: structuredClone(zmiana), serwerAt: this.czas() })
  }
}

let licznikCzasu = 0
function utworzSilnik(): SyncEngine {
  return new SyncEngine({
    teraz: () => new Date(Date.UTC(2026, 11, 1) + ++licznikCzasu * 1000).toISOString(),
    czyOnline: () => true,
    installationId: () => INSTALACJA_LOKALNA,
    opoznieniePonowieniaMs: 0,
  })
}

function zadanie(id: string, tytul: string, updatedAt: string, createdAt = '2026-08-01T08:00:00.000Z') {
  return { ...utworzZadanie({ tytul, opis: '', priorytet: 'normalny' }), id, createdAt, updatedAt }
}

function podsumowaniePoPracy(data: string, updatedAt: string, echo: Partial<NonNullable<Przypomnienie['echoPoPracy']>> = {}, stan: Przypomnienie['stan'] = 'pominiete'): Przypomnienie {
  const id = `echo-po-pracy:wlasciciel:${data}`
  return {
    id, createdAt: updatedAt, updatedAt, tytul: 'Sprawdź zadania pozostałe po pracy', typ: 'absolutne', czas: `${data}T16:00:00.000Z`,
    priorytet: 'normalny', stan, eskalacja: false, kluczDeduplikacji: id, echoPoPracy: { profilId: 'wlasciciel', data, ...echo },
  } as Przypomnienie
}

describe.sequential('SyncEngine — konflikty bez blokady synchronizacji', () => {
  beforeEach(async () => {
    baza.close()
    await Dexie.delete('ogarniacz-v1')
    await inicjalizujBaze()
    for (const tabela of nazwyTabelSynchronizowanych) await baza.table(tabela).clear()
  })

  it('nierozstrzygnięty konflikt nie blokuje wysyłki pozostałych zmian w kolejnych rundach', async () => {
    const serwer = new SerwerTestowy()
    const bazowe = zadanie('wspolne', 'Wersja bazowa', '2026-10-01T08:00:00.000Z')
    serwer.zapiszZInnegoUrzadzenia('zadania', bazowe)
    const silnik = utworzSilnik()
    await silnik.synchronizuj(serwer)

    await pobierzRepozytorium('zadania').zapisz({ ...bazowe, tytul: 'Edycja lokalna' })
    serwer.zapiszZInnegoUrzadzenia('zadania', { ...bazowe, tytul: 'Edycja zdalna', updatedAt: '2026-10-02T08:00:00.000Z' } as EncjaBazowa)
    expect(await silnik.synchronizuj(serwer)).toMatchObject({ stan: 'konflikt', konflikty: 1 })

    await pobierzRepozytorium('zadania').zapisz(zadanie('nowe', 'Niezależna zmiana', '2026-10-03T08:00:00.000Z'))
    await expect(silnik.synchronizuj(serwer)).resolves.toMatchObject({ stan: 'konflikt', wyslane: 1 })

    expect(serwer.rekordy.get('zadania:nowe')?.zmiana.rekord).toMatchObject({ tytul: 'Niezależna zmiana' })
    expect(serwer.rekordy.get('zadania:wspolne')?.zmiana.rekord).toMatchObject({ tytul: 'Edycja zdalna' })
    expect(serwer.wysylki.flat().map((zmiana) => zmiana.rekord.id)).not.toContain('wspolne')
    expect(await pobierzStanSynchronizacji()).toMatchObject({ liczbaKonfliktow: 1, liczbaOczekujacych: 1, ostatniBlad: undefined })

    await silnik.rozstrzygnijKonflikt('zadania:wspolne', { typ: 'lokalny' })
    expect(await baza.tabela('kolejkaSynchronizacji').toArray()).toMatchObject([{ rekordId: 'wspolne', bazowyUpdatedAt: '2026-10-02T08:00:00.000Z' }])
    await expect(silnik.synchronizuj(serwer)).resolves.toMatchObject({ stan: 'zsynchronizowano' })
    expect(serwer.rekordy.get('zadania:wspolne')?.zmiana.rekord).toMatchObject({ tytul: 'Edycja lokalna' })
  })

  it('po 409 pobiera pełny obraz, zapisuje konflikt spoza kursora i wysyła resztę paczki', async () => {
    const serwer = new SerwerTestowy()
    const bazowe = zadanie('stary-kursor', 'Wersja bazowa', '2026-10-01T08:00:00.000Z')
    serwer.zapiszZInnegoUrzadzenia('zadania', bazowe)
    const silnik = utworzSilnik()
    await silnik.synchronizuj(serwer)
    // Zmiana zdalna trafiła na serwer przed kursorem tego urządzenia (np. kolejka z nieudanej rundy).
    serwer.zapiszZInnegoUrzadzenia('zadania', { ...bazowe, tytul: 'Edycja zdalna', updatedAt: '2026-10-02T08:00:00.000Z' } as EncjaBazowa)
    await silnik.synchronizuj(serwer)
    const edycjaLokalna = { ...bazowe, tytul: 'Edycja lokalna', updatedAt: '2026-10-03T08:00:00.000Z' }
    await baza.tabela('zadania').put(edycjaLokalna)
    await dodajDoKolejkiSynchronizacji('zadania', edycjaLokalna, bazowe)
    await pobierzRepozytorium('zadania').zapisz(zadanie('inne', 'Inna zmiana', '2026-10-03T09:00:00.000Z'))
    await expect(silnik.synchronizuj(serwer)).resolves.toMatchObject({ stan: 'konflikt' })

    expect(serwer.pobrania.at(-1)).toBe('1970-01-01T00:00:00.000Z')
    expect(serwer.rekordy.get('zadania:inne')?.zmiana.rekord).toMatchObject({ tytul: 'Inna zmiana' })
    expect(await baza.tabela('konfliktySynchronizacji').get('zadania:stary-kursor')).toMatchObject({
      lokalny: { tytul: 'Edycja lokalna' }, zdalny: { tytul: 'Edycja zdalna' },
    })
  })

  it('rekordy o tej samej treści i innych znacznikach technicznych nie tworzą konfliktu', async () => {
    const serwer = new SerwerTestowy()
    serwer.zapiszZInnegoUrzadzenia('zadania', zadanie('stabilne-id', 'Ta sama treść', '2026-11-05T00:03:47.000Z', '2026-11-05T00:03:47.000Z'))
    const lokalny = { ...zadanie('stabilne-id', 'Ta sama treść', '2026-11-09T12:55:32.000Z', '2026-11-09T12:55:32.000Z'), usunietoAt: undefined }
    await baza.tabela('zadania').put(lokalny)
    await dodajDoKolejkiSynchronizacji('zadania', lokalny)

    await expect(utworzSilnik().synchronizuj(serwer)).resolves.toMatchObject({ stan: 'zsynchronizowano', konflikty: 0 })
    expect(await baza.tabela('konfliktySynchronizacji').count()).toBe(0)
    expect(await baza.tabela('kolejkaSynchronizacji').count()).toBe(0)
    expect((await baza.tabela('zadania').get('stabilne-id'))?.updatedAt).toBe('2026-11-05T00:03:47.000Z')
  })

  it('podsumowania Echo po pracy z dwóch urządzeń zbiegają do dalszego etapu bez decyzji użytkownika', async () => {
    const serwer = new SerwerTestowy()
    const dostarczoneZdalnie = podsumowaniePoPracy('2026-11-12', '2026-11-12T16:10:24.017Z', { dostarczonoAt: '2026-11-12T16:10:24.017Z' }, 'dostarczone')
    const pominieteZdalnie = podsumowaniePoPracy('2026-11-09', '2026-11-10T12:36:25.000Z')
    serwer.zapiszZInnegoUrzadzenia('przypomnienia', dostarczoneZdalnie)
    serwer.zapiszZInnegoUrzadzenia('przypomnienia', pominieteZdalnie)
    const pominieteLokalnie = podsumowaniePoPracy('2026-11-12', '2026-12-14T09:46:51.000Z')
    const dostarczoneLokalnie = podsumowaniePoPracy('2026-11-09', '2026-11-09T16:10:18.110Z', { dostarczonoAt: '2026-11-09T16:10:18.110Z' }, 'dostarczone')
    for (const rekord of [pominieteLokalnie, dostarczoneLokalnie]) {
      await baza.tabela('przypomnienia').put(rekord)
      await dodajDoKolejkiSynchronizacji('przypomnienia', rekord)
    }

    await expect(utworzSilnik().synchronizuj(serwer)).resolves.toMatchObject({ stan: 'zsynchronizowano', konflikty: 0 })
    expect(await baza.tabela('przypomnienia').get(dostarczoneZdalnie.id)).toMatchObject({ stan: 'dostarczone' })
    expect(serwer.rekordy.get(`przypomnienia:${dostarczoneLokalnie.id}`)?.zmiana).toMatchObject({ installationId: INSTALACJA_LOKALNA, rekord: { stan: 'dostarczone' } })
    expect(await baza.tabela('kolejkaSynchronizacji').count()).toBe(0)
  })

  it('porządkuje konflikty zapisane przez wcześniejszą wersję i odświeża wersję lokalną pozostałych', async () => {
    const serwer = new SerwerTestowy()
    const zdalnyTechniczny = zadanie('tylko-metadane', 'Bez zmian', '2026-11-05T00:03:47.000Z')
    const lokalnyTechniczny = zadanie('tylko-metadane', 'Bez zmian', '2026-11-09T12:55:32.000Z', '2026-11-09T12:55:32.000Z')
    const zdalnyPrawdziwy = zadanie('prawdziwy', 'Tytuł zdalny', '2026-11-28T22:54:51.000Z')
    const lokalnyPrawdziwy = zadanie('prawdziwy', 'Tytuł lokalny', '2026-11-09T12:56:13.000Z')
    for (const [lokalny, zdalny] of [[lokalnyTechniczny, zdalnyTechniczny], [lokalnyPrawdziwy, zdalnyPrawdziwy]] as const) {
      serwer.zapiszZInnegoUrzadzenia('zadania', zdalny)
      await baza.tabela('zadania').put(lokalny)
      await dodajDoKolejkiSynchronizacji('zadania', lokalny)
      await baza.tabela('konfliktySynchronizacji').put({
        ...utworzMetadane(`zadania:${lokalny.id}`), tabela: 'zadania', rekordId: lokalny.id, lokalny, zdalny,
        wykrytoAt: '2026-12-01T00:00:00.000Z', lokalnaInstallationId: INSTALACJA_LOKALNA, zdalnaInstallationId: INSTALACJA_ZDALNA,
      })
    }
    // Późniejsza edycja lokalna rekordu czekającego na decyzję.
    await pobierzRepozytorium('zadania').zapisz({ ...lokalnyPrawdziwy, tytul: 'Nowsza edycja lokalna' })
    await baza.tabela('stanSynchronizacji').put({ ...(await pobierzStanSynchronizacji()), ostatniSync: '2027-01-01T00:00:00.000Z', kolejkaZmigrowana: true })

    await expect(utworzSilnik().synchronizuj(serwer)).resolves.toMatchObject({ stan: 'konflikt' })

    expect(await baza.tabela('konfliktySynchronizacji').get('zadania:tylko-metadane')).toBeUndefined()
    expect(await baza.tabela('zadania').get('tylko-metadane')).toMatchObject({ updatedAt: zdalnyTechniczny.updatedAt })
    expect(await baza.tabela('konfliktySynchronizacji').get('zadania:prawdziwy')).toMatchObject({ lokalny: { tytul: 'Nowsza edycja lokalna' }, zdalny: { tytul: 'Tytuł zdalny' } })
    expect(serwer.wysylki).toHaveLength(0)
    expect(await pobierzStanSynchronizacji()).toMatchObject({ liczbaKonfliktow: 1, liczbaOczekujacych: 1 })
  })
})
