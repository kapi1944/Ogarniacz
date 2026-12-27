import { schematOchronyDokumentuFinansowego, schematUstawienFz, TABELE_FZ } from './modelePulZobowiazan.ts'
import { czyRekordFz, stanFinansowy, TABELE_OBRAZU_FZ, walidujObrazFz, type ObrazFz, type TabelaFz } from './WalidacjaPulZobowiazan.ts'
import { kanonicznyZapis } from './ZapisFinansowy.ts'
import type { ZmianaFinansowa } from './SynchronizacjaFinansow.ts'

export const MOZLIWOSCI_FZ = {
  wersja: 1, tabele: TABELE_FZ, grupyAtomowe: true, dokumentyChronione: true,
  rozszerzenia: ['wspolneKasy', 'operacjeKas', 'ustawienia'], zrodlaSplat: true,
}
export const TABELE_TRANSPORTU_FZ = [...TABELE_OBRAZU_FZ, 'dokumenty', 'ustawienia'] as const
export const LIMIT_FZ = 20 * 1024 * 1024
export class BladObrazuFz extends Error {}
export type ZmianaFz = ZmianaFinansowa & { zmianaId?: string; installationId: string; bazowyUpdatedAt?: string }
export const kluczFz = ({ tabela, rekord }: ZmianaFinansowa) => tabela + ':' + rekord.id
export const zgodneFz = (a: unknown, b: unknown) => kanonicznyZapis(a) === kanonicznyZapis(b)
export function historiaFz(rekord: ZmianaFz['rekord']) {
  return (rekord as ObrazFz[TabelaFz][number]).historiaWersji ?? []
}

export function kontynuujeFz(przed: ZmianaFz['rekord'], po: ZmianaFz['rekord']) {
  const poprzednie = historiaFz(przed), nowe = historiaFz(po)
  return przed.createdAt === po.createdAt && po.updatedAt > przed.updatedAt && nowe.length > poprzednie.length
    && zgodneFz(nowe[poprzednie.length].przed, stanFinansowy({ ...przed }))
    && zgodneFz(nowe.slice(0, poprzednie.length), poprzednie)
}

export function grupyFz(zmiany: readonly ZmianaFz[]) {
  const grupy = new Map<string, { tabela: string; id: string }[]>()
  for (const { tabela, rekord } of zmiany) {
    if (tabela === 'ustawienia' || tabela === 'dokumenty') continue
    for (const { idOperacjiZrodlowej, skladOperacji } of historiaFz(rekord)) {
      if (!idOperacjiZrodlowej || !skladOperacji) continue
      if (grupy.has(idOperacjiZrodlowej) && !zgodneFz(grupy.get(idOperacjiZrodlowej), skladOperacji)) throw new Error('Sprzeczny skład grupy FZ.')
      grupy.set(idOperacjiZrodlowej, skladOperacji)
    }
  }
  return [...grupy.keys()].sort().map((idOperacjiZrodlowej) => ({ idOperacjiZrodlowej, elementy: grupy.get(idOperacjiZrodlowej)! }))
}

export function potwierdzenieFz(zmiany: readonly ZmianaFz[]) {
  return {
    grupyOperacji: grupyFz(zmiany),
    wersje: zmiany.map(({ tabela, rekord, zmianaId }) => ({
      tabela, id: rekord.id, zmianaId, updatedAt: rekord.updatedAt, rewizja: historiaFz(rekord).length,
    })),
  }
}

export function licznikiFz(zmiany: readonly ZmianaFz[]) {
  return Object.fromEntries(TABELE_TRANSPORTU_FZ.map((tabela) => [tabela, zmiany.filter((z) => z.tabela === tabela).length]))
}

/** Wspólna kontrola pełnego obrazu, także po połączeniu niezależnych operacji offline. */
export function walidujTransportFz(zmiany: readonly ZmianaFz[]) {
  const obraz = Object.fromEntries(TABELE_OBRAZU_FZ.map((tabela) => [tabela, zmiany.filter((z) => z.tabela === tabela).map((z) => z.rekord)])) as unknown as ObrazFz
  const pule = new Set(obraz.wspolneKasy.filter((kasa) => kasa.pula).map((kasa) => kasa.id))
  const klucze = new Set<string>()
  const polecenia = new Map<string, string>()
  const dokumenty = new Map<string, ZmianaFz['rekord']>()
  for (const zmiana of zmiany) {
    const { tabela, rekord } = zmiana
    if (klucze.has(kluczFz(zmiana)) || !(TABELE_TRANSPORTU_FZ as readonly string[]).includes(tabela)
      || !rekord.id || !zmiana.installationId || !Number.isFinite(Date.parse(rekord.createdAt)) || !Number.isFinite(Date.parse(rekord.updatedAt))
      || (!czyRekordFz(tabela, rekord) && !(tabela === 'operacjeKas' && pule.has(String((rekord as Record<string, unknown>).kasaId))))) throw new Error('Nieprawidłowy zakres FZ.')
    klucze.add(kluczFz(zmiana))
    if (tabela === 'dokumenty') {
      const dane = rekord as Record<string, unknown>
      schematOchronyDokumentuFinansowego.parse(dane.finansowe)
      const plik = dane.plik as { __ogarniaczBlob?: boolean; base64?: string; mimeType?: string }
      if (!(plik instanceof Blob && plik.size) && !(plik?.__ogarniaczBlob === true && typeof plik.mimeType === 'string' && typeof plik.base64 === 'string' && plik.base64.length && plik.base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(plik.base64))) throw new Error('Brak pliku FZ.')
      dokumenty.set(rekord.id, rekord)
      continue
    }
    if (tabela === 'ustawienia') {
      if (rekord.id !== 'glowne' || rekord.usunietoAt || 'samopoczucie' in rekord) throw new Error('Błędne ustawienia FZ.')
      schematUstawienFz.parse((rekord as Record<string, unknown>).finanseFz)
      continue
    }
    const historia = historiaFz(rekord)
    if (historia.length && rekord.updatedAt !== historia.at(-1)?.znacznikCzasu) throw new Error('Błędny czas rewizji FZ.')
    for (const wersja of historia) {
      if (!wersja.idOperacjiZrodlowej) continue
      const { przed, po } = wersja
      if (przed) {
        const stale = ['pulaId', 'kasaId', 'zobowiazanieId', 'osobaId', 'idOperacjiZrodlowej', 'rolaZapisu',
          'partie', 'kosztyDodatkowe', 'dataZakupu', 'pozycje', 'dataSprzedazy', 'kupujacyId',
          'operacjaPierwszejZaplatyId', 'kwotaPoczatkowaGrosze', 'kierunek', 'dataPowstania', 'saldoPoczatkoweGrosze']
        if (tabela !== 'operacjeKas') stale.push('zrodlo')
        if (tabela !== 'wspolneKasy') stale.push('waluta')
        if (stale.some((pole) => !zgodneFz(przed[pole], po[pole]))) throw new Error('Nie można zastąpić zapisanego faktu FZ.')
      } else if (tabela === 'wspolneKasy' && po.saldoPoczatkoweGrosze !== 0) throw new Error('Nowa Pula wymaga zerowego otwarcia.')
      if (wersja.operacja === 'rozstrzygniecie') {
        const warianty = wersja.wariantyKonfliktu
        if (!warianty || warianty.lokalny.id !== rekord.id || warianty.zdalny.id !== rekord.id
          || !zgodneFz(stanFinansowy(warianty[warianty.wybrano]), po)) throw new Error('Niezgodny wybór wersji FZ.')
      }
      const { tresc } = JSON.parse(wersja.podpisPolecenia)
      const sklad = tresc.zapisy.map(({ tabela, id }: { tabela: string; id: string }) => ({ tabela, id }))
      const zapis = tresc.zapisy.find((z: { tabela: string; id: string }) => z.tabela === tabela && z.id === rekord.id)
      const podpis = kanonicznyZapis(tresc)
      if (tresc.idZapisu !== wersja.idZapisu || tresc.idOperacjiZrodlowej !== wersja.idOperacjiZrodlowej
        || !zgodneFz(sklad, wersja.skladOperacji) || new Set(sklad.map(kanonicznyZapis)).size !== sklad.length
        || zapis?.operacja !== wersja.operacja || !zgodneFz(zapis.dane, wersja.po)
        || polecenia.has(tresc.idOperacjiZrodlowej) && polecenia.get(tresc.idOperacjiZrodlowej) !== podpis) throw new Error('Niezgodna treść operacji FZ.')
      polecenia.set(tresc.idOperacjiZrodlowej, podpis)
    }
  }
  walidujObrazFz(obraz)
  for (const zakup of obraz.zakupyPul) for (const id of [...zakup.dokumentyIds, ...zakup.partie.flatMap((p) => p.dokumentyIds ?? [])]) {
    const dokument = dokumenty.get(id)
    if (!dokument || !zakup.usunietoAt && dokument.usunietoAt) throw new Error('Brak chronionego dokumentu zakupu.')
  }
}
