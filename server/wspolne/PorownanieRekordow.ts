/**
 * Porównanie treści rekordów synchronizacji wspólne dla klienta i serwera.
 *
 * Dwie wersje o tej samej treści, różniące się wyłącznie znacznikami technicznymi
 * (np. ten sam rekord o stabilnym ID utworzony niezależnie na dwóch urządzeniach),
 * nie są konfliktem wymagającym decyzji użytkownika.
 */

/** Pola techniczne pomijane przy porównaniu treści rekordów niefinansowych. */
export const POLA_TECHNICZNE_REKORDU = ['createdAt', 'updatedAt'] as const

/**
 * Kanoniczny zapis wartości: klucze sortowane, pola `undefined` pomijane (jak w JSON),
 * Bloby opisane typem i rozmiarem.
 */
export function kanonicznaWartosc(wartosc: unknown): string {
  if (wartosc === null || typeof wartosc !== 'object') return JSON.stringify(wartosc) ?? 'null'
  if (typeof Blob !== 'undefined' && wartosc instanceof Blob) return JSON.stringify({ typ: wartosc.type, rozmiar: wartosc.size })
  if (Array.isArray(wartosc)) return `[${wartosc.map(kanonicznaWartosc).join(',')}]`
  return `{${Object.entries(wartosc)
    .filter(([, element]) => element !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([klucz, element]) => `${JSON.stringify(klucz)}:${kanonicznaWartosc(element)}`)
    .join(',')}}`
}

/** Kanoniczny zapis treści rekordu bez pól technicznych. */
export function kanonicznaTrescRekordu(rekord: object): string {
  const tresc: Record<string, unknown> = { ...rekord }
  for (const pole of POLA_TECHNICZNE_REKORDU) delete tresc[pole]
  return kanonicznaWartosc(tresc)
}

export function czyRownowaznaTresc(a: object, b: object): boolean {
  return kanonicznaTrescRekordu(a) === kanonicznaTrescRekordu(b)
}
