# RD-2A — checkpoint współbieżności dostarczania (2026-12-03)

Checkpoint pracy P01 na PR #10 (`codex/rytm-dnia-rd2a`). Pozwala wznowić pracę bez ponownego audytu.

## Stan wyjściowy

- Baza: `ca6124c` (PR #10), `main` w chwili startu = `a550fa3`; w trakcie pracy `main` przeszedł na `ab24384` (scalony PR #8, wyłącznie `windows/*`, brak konfliktów).
- Przerwana sesja Codexa wykonała dla P01 tylko audyt i wstrzymała scalenie; nie zostawiła niezapisanych zmian.
- Worktree Claude: `___Projekty_GitHub/Ogarniacz-P01-RD2A`.

## Potwierdzone błędy (przed poprawką)

Testy jednostkowe (blok „współbieżne dostarczanie…” w `src/app/SilnikPrzypomnien.test.tsx`) i ten sam scenariusz w Chrome na buildzie `ca6124c`:

- A/B/C: wykonanie, ponowne odroczenie, usunięcie lub pominięcie w trakcie oczekiwania adaptera na service workera — powiadomienie mimo to wyświetlone;
- D: dwie karty tego samego originu — dwa wyświetlenia jednego rekordu;
- E/F: zmiana profilu, odebranie dostępu, zgody lub zmiana ustawień w tym oknie — wyświetlenie ze starego snapshotu;
- tag = ścieżka nawigacji: dwa przypomnienia o tej samej ścieżce zastępowały się w systemie.

## Naprawa

`src/services/DostarczaniePrzypomnien.ts` — blokada Web Locks `ogarniacz-dostarczenie:<baza profilu>:<id>` (`ifAvailable`) obejmuje: przygotowanie adaptera (`przygotujWyswietlanie`) → ostatnią walidację rekordu, uprawnień, zgody i ustawień z bazy → wyświetlenie z tagiem `przypomnienie:<id>|<termin>` → `oznaczDostarczeniePrzypomnienia` z kontekstem bazy i sygnału profilu. Bez Web Locks systemowe wyświetlenie jest pomijane. Opis i ograniczenia: `docs/ARCHITECTURE.md` (Przypomnienia).

## Weryfikacja lokalna

- Testy zakresowe i regresje (silnik, adapter, leki, podsumowania po pracy, harmonogram Androida): 265/265.
- Pełne `npm test`: 1654 przechodzi; 12 niepowodzeń to timeouty w modułach bez związku (finanse, ustawienia, multimedia). `NawigacjaUstawien` pada lokalnie identycznie na niezmienionym `ca6124c`.
- Lint (bez błędów), typecheck, build, `pwa:smoke`: OK.
- Chrome, dwie karty w jednym kontekście przeglądarki (osobne okna, obie widoczne, wspólne IndexedDB/SW/Web Locks): D, A, B, C, zamknięcie karty trzymającej blokadę, dwie ścieżki — OK; na buildzie `ca6124c` D/A/B/C/ścieżka — BŁĄD.

## Pozostało

- [ ] Commit i push na PR #10, CI Web/Android/Windows dla końcowego HEAD.
- Fizyczny Android i zainstalowany klient Windows — nietestowane ręcznie.
