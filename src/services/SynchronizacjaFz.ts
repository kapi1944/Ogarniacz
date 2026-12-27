import { BrakSztukPartii, NadmierneUmorzenie } from '../../server/wspolne/ObliczeniaPul.ts'
import type { ZakupPuli } from '../../server/wspolne/modelePulZobowiazan.ts'
import { BladObrazuFz, TABELE_TRANSPORTU_FZ, grupyFz, historiaFz, kluczFz, kontynuujeFz, walidujTransportFz, zgodneFz } from '../../server/wspolne/SynchronizacjaFz.ts'
import { czyRekordFz, stanFinansowy } from '../../server/wspolne/WalidacjaPulZobowiazan.ts'
import { kanonicznyZapis } from '../../server/wspolne/ZapisFinansowy.ts'
import { baza } from '../data/BazaOgarniacza'
import type { ZmianaSynchronizacji as Zmiana } from '../data/DostawcaSynchronizacji'
import { dodajDoKolejkiSynchronizacji, rekordDoSynchronizacji, tabelaKolejki, zachowajLokalneSamopoczucie } from '../data/KolejkaSynchronizacji'
import { powiadomOZmianieDanych } from '../data/ZdarzeniaDanych'
import { utworzMetadane } from '../domain/fabryki'
import type { EncjaBazowa, KonfliktSynchronizacji } from '../domain/typy'
import { wTransakcjiFinansowej } from './ZapisFinansowWspolnych'
import { zbudujWpisHistorii } from './HistoriaZmianService'

export const KONFLIKT_UMORZENIA = 'Umorzenia z obu urządzeń przekraczają saldo. Sprawdź operacje, cofnij błędny zapis i ponów synchronizację.'
export const KONFLIKT_ZAPASU = 'Operacje z obu urządzeń są niespójne. Sprawdź sprzedaż i stan partii, wprowadź rzeczywistą korektę i ponów synchronizację.'
const indeks = (zmiany: Zmiana[]) => new Map(zmiany.map((z) => [kluczFz(z), z]))

async function lokalnyObraz(installationId: string, zdalne: Zmiana[]) {
  const wszystkie: Zmiana[] = []
  for (const tabela of TABELE_TRANSPORTU_FZ) {
    for (const rekord of await baza.tabela(tabela).toArray()) wszystkie.push({ tabela, rekord, installationId })
  }
  const pule = new Set([...wszystkie, ...zdalne].filter((z) => z.tabela === 'wspolneKasy' && czyRekordFz(z.tabela, z.rekord)).map((z) => z.rekord.id))
  const zSerwera = indeks(zdalne)
  return wszystkie.filter(({ tabela, rekord }) => czyRekordFz(tabela, rekord) || zSerwera.has(kluczFz({ tabela, rekord }))
    || tabela === 'operacjeKas' && 'kasaId' in rekord && pule.has(String(rekord.kasaId)))
    .map((z) => ({ ...z, rekord: rekordDoSynchronizacji(z.tabela, z.rekord) }))
}

/** Wspólna Pula, osoba, dokument lub polecenie łączą zależne rekordy. */
function podzielNaSkladowe(zmiany: Zmiana[]) {
  const sasiedzi = new Map<string, Set<string>>()
  const polacz = (a: string, b: string) => {
    if (!sasiedzi.has(a)) sasiedzi.set(a, new Set())
    sasiedzi.get(a)!.add(b)
  }
  for (const zmiana of zmiany) {
    const klucz = kluczFz(zmiana)
    const dane = zmiana.rekord as unknown as Record<string, unknown>
    const powiaz = (tabela: string, id: unknown) => {
      if (typeof id !== 'string') return
      const drugi = tabela + ':' + id
      polacz(klucz, drugi)
      polacz(drugi, klucz)
    }
    polacz(klucz, klucz)
    powiaz('wspolneKasy', dane.pulaId ?? dane.kasaId)
    powiaz('osobyFinansowe', dane.osobaId ?? dane.kupujacyId)
    powiaz('zobowiazania', dane.zobowiazanieId)
    if (zmiana.tabela === 'zakupyPul') {
      const zakup = zmiana.rekord as ZakupPuli
      for (const id of [...zakup.dokumentyIds, ...zakup.partie.flatMap((p) => p.dokumentyIds ?? [])]) powiaz('dokumenty', id)
    }
    for (const grupa of grupyFz([zmiana])) for (const element of grupa.elementy) powiaz(element.tabela, element.id)
  }
  const skladowe: Set<string>[] = []
  for (const pierwszy of sasiedzi.keys()) {
    const klucze = new Set([pierwszy])
    for (const klucz of klucze) {
      for (const drugi of sasiedzi.get(klucz) ?? []) klucze.add(drugi)
      sasiedzi.delete(klucz)
    }
    skladowe.push(klucze)
  }
  return skladowe
}

async function zapiszWersje({ tabela, rekord }: Zmiana, lokalny?: EncjaBazowa) {
  const znane = new Set(lokalny && historiaFz(lokalny).map((w) => w.idZapisu))
  for (const wersja of historiaFz(rekord)) {
    if (znane.has(wersja.idZapisu)) continue
    const stan = (dane: typeof wersja.po) => ({ ...dane, id: rekord.id, createdAt: rekord.createdAt, updatedAt: wersja.znacznikCzasu })
    const wpis = zbudujWpisHistorii(tabela, wersja.przed ? stan(wersja.przed) : undefined, stan(wersja.po), wersja.operacja === 'przywrocenie' || wersja.operacja === 'rozstrzygniecie' ? 'aktualizacja' : wersja.operacja, wersja.znacznikCzasu)
    if (wpis) await baza.tabela('historiaZmian').put({ ...wpis, id: 'finanse:' + tabela + ':' + rekord.id + ':' + wersja.idZapisu })
  }
  const przed = await baza.table(tabela).get(rekord.id)
  await baza.table(tabela).put(zachowajLokalneSamopoczucie(tabela, rekord, przed))
}

export async function synchronizujFz(
  installationId: string, zdalne: Zmiana[], zwykle: Zmiana[], wyslij: (zmiany: Zmiana[]) => Promise<void>, sprawdz: () => void,
) {
  walidujTransportFz(zdalne)
  const { lokalne, kolejka } = await wTransakcjiFinansowej('edycja', async () => {
    sprawdz()
    const lokalne = await lokalnyObraz(installationId, zdalne)
    const serwer = indeks(zdalne)
    // Starsze wpisy zachowują ID. Uzupełniamy także fakty sprzed kursora i po przywróceniu kopii.
    for (const z of lokalne) {
      if (serwer.has(kluczFz(z))) continue
      if (!await tabelaKolejki().where('[tabela+rekordId]').equals([z.tabela, z.rekord.id]).count()) await dodajDoKolejkiSynchronizacji(z.tabela, z.rekord)
    }
    return { lokalne, kolejka: new Map((await tabelaKolejki().toArray()).map((w) => [w.tabela + ':' + w.rekordId, w])) }
  })
  sprawdz()
  const telefon = indeks(lokalne), serwer = indeks(zdalne)
  const zakres = new Set([...telefon.keys(), ...serwer.keys()])
  for (const zmiana of zwykle) if (zakres.has(kluczFz(zmiana))) serwer.set(kluczFz(zmiana), zmiana)
  const konflikty: KonfliktSynchronizacji[] = []
  const zapasy: string[] = []
  const pobrane: Zmiana[] = []
  const potwierdzone: string[] = []
  let wyslane = 0
  let konfliktUmorzeniaFz = false
  for (const klucze of podzielNaSkladowe([...lokalne, ...zdalne])) {
    const wynik = new Map<string, Zmiana>()
    const wysylka = new Set<string>()
    const odbior: Zmiana[] = []
    const rozbiezne: KonfliktSynchronizacji[] = []
    for (const klucz of klucze) {
      const a = telefon.get(klucz), b = serwer.get(klucz), wpis = kolejka.get(klucz)
      if (!a && !b) continue
      if (wpis?.kwarantanna) throw new BladObrazuFz('Zablokowany wpis FZ wymaga sprawdzenia.')
      if (a && wpis && !zgodneFz(wpis.rekord, a.rekord)) throw new BladObrazuFz('Nieaktualna wersja w kolejce FZ.')
      if (!a && b) { wynik.set(klucz, b); odbior.push(b); continue }
      if (!a) continue
      wynik.set(klucz, a)
      if (!b || zgodneFz(a.rekord, b.rekord)) {
        if (wpis) wysylka.add(klucz)
        continue
      }
      const dodatkowy = a.tabela === 'dokumenty' || a.tabela === 'ustawienia'
      if (dodatkowy ? !wpis : kontynuujeFz(a.rekord, b.rekord)) {
        // Po utracie ACK drugi telefon mógł już dopisać kolejną rewizję.
        if (wpis) wysylka.add(klucz)
        wynik.set(klucz, b)
        odbior.push(b)
      } else if (wpis && (dodatkowy ? wpis.bazowyUpdatedAt === b.rekord.updatedAt : kontynuujeFz(b.rekord, a.rekord))) {
        wysylka.add(klucz)
      } else {
        rozbiezne.push({ ...utworzMetadane(klucz), tabela: a.tabela, rekordId: a.rekord.id, lokalny: a.rekord, zdalny: b.rekord,
          wykrytoAt: new Date().toISOString(), lokalnaInstallationId: installationId, zdalnaInstallationId: b.installationId })
      }
    }
    if (rozbiezne.length) {
      const grupaFz = rozbiezne.map((k) => k.id)
      konflikty.push(...rozbiezne.map((k) => ({ ...k, grupaFz })))
      continue
    }
    try { walidujTransportFz([...wynik.values()]) } catch (blad) {
      const pule = [...wynik.values()].filter((z) => z.tabela === 'wspolneKasy').map((z) => z.rekord.id)
      if (blad instanceof NadmierneUmorzenie) { konfliktUmorzeniaFz = true; continue }
      if (!pule.length || !(blad instanceof BrakSztukPartii)) throw new BladObrazuFz('Nie można połączyć danych FZ.')
      zapasy.push(...pule)
      continue
    }
    // Domknięcie obejmuje także wcześniejsze grupy skompaktowanego rekordu.
    for (const klucz of wysylka) for (const grupa of grupyFz([wynik.get(klucz)!])) {
      for (const element of grupa.elementy) wysylka.add(element.tabela + ':' + element.id)
    }
    if (wysylka.size) {
      const paczka = [...wysylka].map((klucz) => {
        const { tabela, rekord } = kolejka.has(klucz) ? telefon.get(klucz)! : wynik.get(klucz)!
        const zmianaId = kolejka.get(klucz)?.id ?? 'fz:' + klucz + ':' + historiaFz(rekord).at(-1)!.idZapisu
        return { tabela, rekord, installationId, zmianaId, bazowyUpdatedAt: serwer.get(klucz)?.rekord.updatedAt }
      })
      sprawdz()
      await wyslij(paczka)
      sprawdz()
      for (const klucz of wysylka) if (kolejka.has(klucz)) potwierdzone.push(kolejka.get(klucz)!.id)
      wyslane += paczka.filter((z) => kolejka.has(kluczFz(z))).length
    }
    pobrane.push(...odbior)
  }

  await wTransakcjiFinansowej('edycja', async () => {
    sprawdz()
    const teraz = indeks(await lokalnyObraz(installationId, zdalne))
    for (const zmiana of pobrane) {
      const klucz = kluczFz(zmiana)
      if (!zgodneFz(teraz.get(klucz), telefon.get(klucz))) throw new BladObrazuFz('Dane FZ zmieniły się podczas synchronizacji.')
      teraz.set(klucz, zmiana)
    }
    walidujTransportFz([...teraz.values()])
    for (const z of pobrane) await zapiszWersje(z, telefon.get(kluczFz(z))?.rekord)
    await tabelaKolejki().bulkDelete(potwierdzone)
    const rejestr = baza.tabela('konfliktySynchronizacji')
    await rejestr.filter((k) => !!k.grupaFz && zakres.has(k.id)).delete()
    await rejestr.bulkPut(konflikty)
    await baza.tabela('stanSynchronizacji').update('glowny', {
      niekompletneFz: undefined, ograniczenieFz: undefined, konfliktyZapasowFz: zapasy, konfliktUmorzeniaFz,
    })
    sprawdz()
  })
  sprawdz()
  for (const tabela of new Set(pobrane.map((z) => z.tabela))) powiadomOZmianieDanych(tabela)
  return { zakres, wyslane, pobrane: pobrane.length, konflikty: konflikty.length + zapasy.length + Number(konfliktUmorzeniaFz) }
}

export async function sprawdzKompletnoscFz(pulaId?: string | null) {
  const stan = await baza.tabela('stanSynchronizacji').get('glowny')
  if (stan?.niekompletneFz) throw new Error(stan.ograniczenieFz || 'Brak kompletnego obrazu Pul i zobowiązań.')
  if ((await baza.tabela('konfliktySynchronizacji').toArray()).some((k) => k.grupaFz)) throw new Error('Wybierz pełną wersję operacji w Ustawieniach i ponów synchronizację.')
  if (stan?.konfliktUmorzeniaFz) throw new Error(KONFLIKT_UMORZENIA)
  if (stan?.konfliktyZapasowFz?.some((id) => pulaId === undefined || pulaId === id)) throw new Error(KONFLIKT_ZAPASU)
}

export async function rozstrzygnijFz(konflikt: KonfliktSynchronizacji, wybor: 'lokalny' | 'zdalny', sprawdz: () => void) {
  await wTransakcjiFinansowej('edycja', async () => {
    sprawdz()
    const rejestr = baza.tabela('konfliktySynchronizacji')
    const grupa = await rejestr.bulkGet(konflikt.grupaFz!)
    if (!zgodneFz(konflikt, grupa.find((k) => k?.id === konflikt.id))) throw new Error('Konflikt uległ zmianie.')
    const idZapisu = crypto.randomUUID()
    const zapisy = grupa.map((k) => {
      if (!k || !zgodneFz(k.grupaFz, konflikt.grupaFz) || !(TABELE_TRANSPORTU_FZ as readonly string[]).includes(k.tabela)) throw new Error('Brak członka konfliktu.')
      return { tabela: k.tabela as Zmiana['tabela'], id: k.rekordId, operacja: 'rozstrzygniecie', dane: stanFinansowy({ ...k[wybor] }) }
    })
    const skladOperacji = zapisy.map(({ tabela, id }) => ({ tabela, id }))
    const tresc = { idZapisu, idOperacjiZrodlowej: idZapisu, zapisy }
    for (const [i, zapis] of zapisy.entries()) {
      const k = grupa[i]!
      const { tabela, id, operacja } = zapis
      const przed = await baza.table(tabela).get(id)
      if (!przed || !zgodneFz(rekordDoSynchronizacji(tabela, przed), k.lokalny)) throw new Error('Zmieniono dane konfliktu.')
      const updatedAt = new Date(Math.max(Date.now(), Date.parse(k.zdalny.updatedAt) + 1, Date.parse(k.lokalny.updatedAt) + 1)).toISOString()
      const historia = historiaFz(k.zdalny)
      const oczekiwanaRewizja = historia.length
      const wersja = {
        idZapisu, idOperacjiZrodlowej: idZapisu, skladOperacji, operacja, znacznikCzasu: updatedAt, oczekiwanaRewizja, rewizja: oczekiwanaRewizja + 1,
        przed: stanFinansowy({ ...k.zdalny }), po: zapis.dane, podpisPolecenia: kanonicznyZapis({ operacja, tresc, oczekiwanaRewizja }),
        wariantyKonfliktu: JSON.parse(kanonicznyZapis({ wybrano: wybor, lokalny: k.lokalny, zdalny: k.zdalny })),
      }
      const rekord = zachowajLokalneSamopoczucie(tabela, {
        ...k[wybor], updatedAt, createdAt: k.zdalny.createdAt,
        ...(tabela === 'ustawienia' || tabela === 'dokumenty' ? {} : { rewizja: wersja.rewizja, historiaWersji: [...historia, wersja] }),
      }, przed)
      await zapiszWersje({ tabela, rekord, installationId: k.lokalnaInstallationId! }, przed)
      await tabelaKolejki().where('[tabela+rekordId]').equals([tabela, id]).delete()
      await dodajDoKolejkiSynchronizacji(tabela, rekord, k.zdalny)
    }
    walidujTransportFz(await lokalnyObraz('lokalny', []))
    await rejestr.bulkDelete(konflikt.grupaFz!)
    await baza.tabela('stanSynchronizacji').update('glowny', { niekompletneFz: true, ograniczenieFz: 'Ponów synchronizację, aby potwierdzić wybraną wersję.' })
    sprawdz()
  })
}
