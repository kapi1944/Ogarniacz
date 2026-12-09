import { expect, it } from 'vitest'
import { dataPlatnosciWMiesiacu, grupujWpisyWedlugDnia, zbudujWpisyKalendarza, type ZrodlaKalendarzaFinansow } from './KalendarzFinansow'

const meta = (id: string) => ({ id, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' })
const puste: ZrodlaKalendarzaFinansow = { transakcje: [], platnosciStale: [], planyRat: [], raty: [], rachunki: [] }

it('przycina dzień płatności stałej do długości miesiąca', () => {
  expect(dataPlatnosciWMiesiacu(31, '2027-02')).toBe('2027-02-28')
  expect(dataPlatnosciWMiesiacu(5, '2026-12')).toBe('2026-12-05')
})

it('nie dubluje zaksięgowanej płatności stałej ani opłaconej raty', () => {
  const wpisy = zbudujWpisyKalendarza({
    ...puste,
    transakcje: [{ ...meta('t1'), opis: 'Czynsz', kwota: 1500, data: '2026-12-10', kategoria: 'Dom', platnoscStalaId: 'p1' }],
    platnosciStale: [{ ...meta('p1'), nazwa: 'Czynsz', kwota: 1500, dzienMiesiaca: 10, dataStartu: '2026-01-01', kategoria: 'Dom', aktywna: true }, { ...meta('p2'), nazwa: 'Netflix', kwota: 60, dzienMiesiaca: 31, dataStartu: '2026-01-01', kategoria: 'Rozrywka', aktywna: true, rodzaj: 'subskrypcja' }],
    planyRat: [{ ...meta('pr'), nazwa: 'Pralka', kwotaCalkowita: 1200, liczbaRat: 3, dataPierwszejRaty: '2026-11-15', kategoria: 'Dom', status: 'aktywny' }],
    raty: [{ ...meta('r1'), planRatId: 'pr', numer: 1, data: '2026-11-15', kwota: 400, nadplata: 0, status: 'zaplacona' }, { ...meta('r2'), planRatId: 'pr', numer: 2, data: '2026-12-15', kwota: 400, nadplata: 0, status: 'planowana' }],
    rachunki: [{ ...meta('b1'), nazwa: 'Prąd', kwota: 200, termin: '2026-12-20', status: 'niezaplacony' }, { ...meta('b2'), nazwa: 'Woda', kwota: 80, termin: '2026-12-21', status: 'zaplacony' }],
  }, '2026-12')
  expect(wpisy.map((wpis) => [wpis.data, wpis.tytul, wpis.planowany])).toEqual([
    ['2026-12-10', 'Czynsz', false],
    ['2026-12-15', 'Pralka — rata 2', true],
    ['2026-12-20', 'Prąd', true],
    ['2026-12-31', 'Netflix', true],
  ])
})

it('dołącza Pule i rozliczenia, pomija usunięte wpisy i gotówkowe odbicia zakupów', () => {
  const pula = { ...meta('k1'), nazwa: 'Wakacje', opis: '', ikona: '', kolor: '', waluta: 'PLN', saldoPoczatkoweGrosze: 0, status: 'aktywna' as const, pula: { wersja: 1 as const, rodzaj: 'finansowa' as const } }
  const operacja = (id: string, rodzaj: 'wplata' | 'zakup', usunietoAt?: string) => ({ ...meta(id), kasaId: 'k1', typ: rodzaj === 'wplata' ? 'wplyw' as const : 'wydatek' as const, kwotaGrosze: 20000, waluta: 'PLN', dataOperacji: '2026-12-08', kategoria: '', zrodlo: '', opis: '', usunietoAt, powiazaniePuli: { wersja: 1 as const, idOperacjiZrodlowej: id, rolaZapisu: 'gotowka', rodzaj } })
  const wpisy = zbudujWpisyKalendarza({
    ...puste,
    wspolne: {
      kasy: [pula], operacjeKas: [operacja('o1', 'wplata'), operacja('o2', 'zakup'), operacja('o3', 'wplata', '2026-12-09T00:00:00Z')] as never, zakupyPul: [], sprzedazePul: [],
      rozliczenia: [{ ...meta('r'), nazwa: 'Pizza', opis: '', waluta: 'PLN', uczestnicy: [{ id: 'a', nazwa: 'Ala' }, { id: 'b', nazwa: 'Bartek' }], domyslnyPodzial: 'po_rowno', etap: 'aktywne', dataRozpoczecia: '2026-12-01' }],
      wydatkiGrupowe: [{ ...meta('w'), rozliczenieId: 'r', nazwa: 'Pizza', kwotaGrosze: 9600, waluta: 'PLN', dataOperacji: '2026-12-08', finansujacy: [], metodaPodzialu: 'po_rowno', parametryPodzialu: { metoda: 'po_rowno', uczestnicyIds: ['a', 'b'] }, podzialKosztu: [], opis: '' }],
      zwrotyRozliczen: [{ ...meta('z'), rozliczenieId: 'r', odUczestnikaId: 'b', doUczestnikaId: 'a', kwotaGrosze: 4800, waluta: 'PLN', dataOperacji: '2026-12-09', opis: '' }],
    },
  }, '2026-12')
  expect(wpisy.map((wpis) => [wpis.zrodlo, wpis.tytul, wpis.kwota, wpis.adres])).toEqual([
    ['pule', 'Wakacje', 200, '/finanse/pule/k1'],
    ['rozliczenia', 'Pizza', 96, '/finanse/rozliczenia/r'],
    ['rozliczenia', 'Zwrot: Bartek → Ala', 48, '/finanse/rozliczenia/r'],
  ])
  expect([...grupujWpisyWedlugDnia(wpisy).keys()]).toEqual(['2026-12-08', '2026-12-09'])
})
