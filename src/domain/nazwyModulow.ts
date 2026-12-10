import type { NazwaModulu } from './typy'

/** Nazwy modułów do wyświetlania użytkownikowi, np. jako źródło przypomnienia. */
export const NAZWY_MODULOW: Record<NazwaModulu, string> = {
  zadania: 'Zadania', projekty: 'Projekty', skrzynka: 'Poczekalnia', planer: 'Planer', grafik: 'Grafik pracy', nawyki: 'Nawyki', leki: 'Leki', wizyty: 'Wizyty',
  zdrowie: 'Zdrowie', skierowania: 'Skierowania', przypomnienia: 'Przypomnienia', zakupy: 'Zakupy', rachunki: 'Rachunki', miasto: 'Na mieście', miejsca: 'Miejsca',
  cele: 'Cele', notatki: 'Notatki', pomysly: 'Pomysły', na_pozniej: 'Na później', kontakty: 'Kontakty', dokumenty: 'Dokumenty', finanse: 'Finanse',
  samochod: 'Samochód', terminy: 'Terminy', echo: 'Echo', ustawienia: 'Ustawienia',
}
