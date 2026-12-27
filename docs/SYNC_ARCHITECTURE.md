# Architektura synchronizacji

## SyncEngine

`SyncEngine` zachowuje model local-first: moduły czytają i zapisują wspólne repozytoria Dexie, a synchronizacja działa obok UI na webie/PWA i Androidzie. Każdy lokalny zapis trafia do trwałej `kolejkaSynchronizacji`; kolejne zmiany tego samego rekordu są scalane, a tombstone jest przenoszony przez `usunietoAt`. Wysłana paczka zachowuje `zmianaId` podczas retry, więc serwer może ją rozpoznać bez ponownego zastosowania. Ostatni udany sync, liczba oczekujących zmian, ostatni błąd i konflikty są trwałe lub wyliczane z IndexedDB.

## Provider

UI zna wyłącznie `SyncEngine` i kontrakt `RepozytoriumZdalne`. `RepozytoriumZdalneHttp` łączy ten kontrakt z `/api/sync/changes`, a serwer zapisuje rekordy trwale w istniejącym SQLite. `RepozytoriumZdalneInMemory` pozostaje wyłącznie providerem testowym.

Serwer wyznacza właściciela danych z zalogowanej sesji `HttpOnly`, nie z danych przesłanych przez klienta. Każde urządzenie przekazuje wyłącznie własny `installationId`. Synchronizacja nie ma alternatywnej ścieżki uwierzytelnienia poza kontem i sesją.

## Endpoint i diagnostyka

Adres klienta ustala centralny `RuntimeConfigService`. Web/PWA odczytuje `window.__OGARNIACZ_RUNTIME_CONFIG__.syncApiUrl`, następnie `VITE_SYNC_API_URL`; gdy endpoint jest pusty, korzysta z `location.origin` wyłącznie dla HTTPS. Dzięki temu Web/PWA serwowane przez własny backend używa same-origin `/api/auth/*` i `/api/sync/*` bez wpisywania adresu ani zmiennej buildu. Jawny endpoint pozostaje dostępny dla osobnego hostingu Web/PWA; błędny endpoint nie jest zastępowany fallbackiem. HTTP i origin `null` nie uruchamiają automatycznej konfiguracji.

Android APK nadal odczytuje osobną konfigurację natywną przez `RuntimeConfigPlugin`, bez fallbacku do originu WebView (`https://localhost`), także przy błędzie odczytu wtyczki. Endpoint musi wskazywać pełny origin HTTPS Tailscale Serve. Sesja jest losowym, hashowanym po stronie bazy tokenem w cookie `HttpOnly; Secure; SameSite=None`, a zapisy wymagają osobnego tokenu CSRF. Android nie ma wyjątku cleartext; surowy HTTP LAN nie jest obsługiwaną ścieżką synchronizacji.

`npm run sync:doctor` wykonuje wyłącznie odczyty: waliduje URL, DNS/IP, `/health`, preflight CORS i dostępność endpointu sesji. Uwierzytelniony sync wymaga interaktywnego logowania w aplikacji. `CORS_ALLOWED_ORIGINS` ogranicza originy i zezwala na credentials wyłącznie dla wpisanych adresów.

Ustawienia → Synchronizacja → Diagnostyka synchronizacji pokazują ostatni wynik połączenia z backendem, stan sesji, czasy udanego pull i push oraz ostatniej próby, bieżące liczby rekordów outboxu i konfliktów, kontrolowany ostatni błąd, protokół/host endpointu i skrócony installationId. Podsumowanie połączenia wskazuje wymagane logowanie, decyzję o konflikcie lub oczekujące zmiany. Stan połączenia jest wynikiem ostatniej operacji, nie osobnym sprawdzaniem zdrowia serwera.

Opcjonalne metadane diagnostyczne są dopisywane do istniejącego lokalnego `stanSynchronizacji`, bez zmiany indeksów Dexie, encji synchronizowanych ani protokołu. Starsze zapisy pozostają zgodne: brak czasu oznacza „jeszcze nie wykonano”, a kursora `ostatniSync` nie interpretuje się jako czasu pull/push. Czasy odnoszą się do poprawnej odpowiedzi providera; pusty pull jest udany, natomiast push bez wysyłanych zmian nie tworzy nowego czasu. Metadane przeżywają ponowne otwarcie bazy. Liczniki są odczytywane z istniejących tabel przez `useLiveQuery`, bez pollingu UI. Ostatni kontrolowany błąd pozostaje historią także po udanej ponownej synchronizacji; udana odpowiedź usuwa wymóg ponownego logowania.

Diagnostyka nie kopiuje rekordów, treści odpowiedzi, stack trace, emaila konta, cookies, haseł ani tokenów. Komunikaty błędów pochodzą wyłącznie ze słownika kontrolowanych kategorii; starszy surowy błąd nie jest wyświetlany. Endpoint pomija credentials, ścieżkę, query i fragment, a CSRF pokazuje wyłącznie dostępność.

## Lista tabel i odrzucone zmiany

Jedynym źródłem listy tabel przyjmowanych przez serwer jest `server/wspolne/tabeleSynchronizacji.ts`. **Nowa tabela synchronizowana = wpis w tym pliku + zielony test parytetu** `src/services/ParytetTabelSynchronizacji.test.ts`, który porównuje go z `nazwyTabelSynchronizowanych` w `SyncEngine`. Brak wpisu zatrzymał push od 29.10.2026 (`definicjeWlasnychPolRejestru`, `widokiRejestru`).

Gdy zmiana jest niepoprawna, serwer zwraca `400` z `{ error, kod: 'zmiana_odrzucona', tabela, rekordId, powod }` (`nieobslugiwana_tabela`, `niepoprawna_zmiana`, `niepoprawna_klasyfikacja`) i loguje w journald wyłącznie tabelę, ID rekordu i powód — bez treści rekordu. Klient mapuje to na kod `zmiana_odrzucona` i pokazuje tabelę oraz ID rekordu w panelu Synchronizacja i raporcie diagnostycznym.

Aktualny klient wysyła w paczce `obslugujeOdrzucone: true`. Wtedy serwer zapisuje poprawne zmiany, a błędne zwraca w `200 { zapisano, pominiete, odrzucone: [{ tabela, rekordId, zmianaId, powod }] }`. Klient usuwa z kolejki tylko zapisane zmiany; odrzucone trafiają do kwarantanny (opcjonalne pole `kwarantanna` wpisu kolejki, bez zmiany schematu Dexie). Kwarantanna nie jest wysyłana ponownie, ale nadal chroni rekord przed nadpisaniem przez pull. Panel pozwala ją ponowić albo odrzucić; odrzucenie usuwa tylko wpis kolejki, rekord zostaje na urządzeniu. Nowa edycja rekordu tworzy zwykłą zmianę. Jeśli odrzucenia nie da się dopasować do wysłanej zmiany, klient niczego nie usuwa.

Starsze klienty bez `obslugujeOdrzucone` nadal dostają `400` dla całej paczki, bo uznałyby `200` za wysłanie wszystkiego i po cichu usunęły odrzucone wpisy z kolejki. Wspólne finanse i FZ pozostają „wszystko albo nic”: ich błąd zawsze odrzuca całą paczkę, a klient nie akceptuje częściowego zapisu finansów.

`SyncEngine` ponawia wyłącznie błędy przejściowe: brak sieci, timeout, błąd transportu bez statusu i `5xx`. Odpowiedzi `4xx` (400, 403, 404, 409, 413) nie są ponawiane w tym samym przebiegu.

Tabele konfiguracji rejestru (`definicjeWlasnychPolRejestru`, `widokiRejestru`) należą do modułu z `rekord.rejestrId`: `zadania` → Zadania, `notatki` → Notatki, `poczekalnia` → Skrzynka, `subskrypcje` → Finanse. Nieznany rejestr jest niedostępny dla Edytora.

## Konflikty

### Health 2.0 — prywatne źródła dokumentów i starsze APK

Dokument powiązany z lokalnym wynikiem badania otrzymuje `sekcjePrywatnosci: ['dokumentacja']`, a materiał sesji — `['dokumentacja', 'psychoterapia']`. Pole zawiera wyłącznie klasyfikację uprawnień, bez treści ani ID sesji/wyniku. Edytor potrzebuje grantu Dokumenty oraz aktywnych grantów odpowiednich sekcji Zdrowia. Zwykłe dokumenty zachowują dotychczasową synchronizację.

Klasyfikacja narasta: odpięcie lub zmiana źródła nie zdejmuje ochrony. Repozytorium odrzuca jej usunięcie; serwer zachowuje sumę zapisanej i przesłanej klasyfikacji, także przy zapisie ze starszego klienta. Zapis źródła, klasyfikacja dokumentu i aktualizacja oczekującej zmiany odbywają się w jednej transakcji. Istniejące relacje są uzgadniane idempotentnie przed odczytem kolejki; opcjonalne pole nie wymaga nowych tabel ani indeksów Dexie. Pull i rozstrzygnięcie konfliktu zachowują klasyfikację lokalną.

Przed konfliktem treści klient przesyła klasyfikację na pobranej wersji dokumentu. Serwer utrwala samo zaostrzenie dostępu do istniejącego dokumentu również wtedy, gdy późniejszy zapis treści kończy się `409`; treść i `updatedAt` tej wersji pozostają wtedy bez zmian. Ochrona dawnych dokumentów na serwerze zaczyna obowiązywać dopiero po przekazaniu klasyfikacji przez zaktualizowanego klienta do zaktualizowanego serwera. Serwer nie może odtworzyć nieznanych mu lokalnych relacji. Nie usuwa się zdalnych rekordów.

`POST /api/sync/changes` nadal zwraca `200` dla poprawnej paczki, ale pomija całą tabelę `wpisyTerapii` przed kontrolą grantów, konfliktów i zapisem. Historyczne rekordy pozostają nienaruszone, a odczyt nadal wymaga właściwych uprawnień. Odpowiedź ma postać `{ zapisano, pominiete }`: `zapisano` liczy rzeczywiste zapisy (bez pominiętych i wcześniej przetworzonych zmian), a `pominiete` zawiera `{ tabela, rekordId, zmianaId?, powod: 'tabela_lokalna' }`, bez prywatnych treści. Pozostałe prawidłowe rekordy w tej samej paczce synchronizują się normalnie.

**Starsze APK wymagają aktualizacji klienta.** Dotychczasowy klient ignorujący body odpowiedzi `200` może pokazać wysłaną notatkę jako zsynchronizowaną, choć serwer jej nie zapisał. Nie da się poprawić takiego komunikatu w już zainstalowanym APK samą zmianą serwera. Aktualny klient wyklucza `wpisyTerapii` z transportu; nie ma retry blokującego całą paczkę przez lokalną tabelę.

Brak zarejestrowanego kontekstu odmawia chronionych operacji, z wyjątkiem zgodnego konta właściciela. Świadomy tryb lokalny działa po odczytaniu ustawień i zarejestrowaniu kontroli kontekstu; domyślne ustawienia renderowania nie otwierają dostępu przed ich odczytem. Wyłączenie kontekstu rejestruje odmowę również dla właściciela.

Jeżeli lokalna i zdalna wersja tego samego rekordu zmieniły się od ostatniego sync i nie są identyczne, żadna nie nadpisuje drugiej. Obie wersje oraz identyfikatory instalacji trafiają do lokalnego rejestru konfliktów. Ustawienia pozwalają wybrać wersję lokalną albo zdalną. Nie zastosowano CRDT.

Reguły w prostym języku:

- identyczne wersje są uznawane za tę samą zmianę i nie tworzą duplikatu;
- lokalna zmiana oparta dokładnie na bieżącej wersji serwera może ją bezpiecznie zastąpić;
- zdalna zmiana bez lokalnej edycji jest przyjmowana automatycznie;
- równoległe edycje, edycja kontra usunięcie oraz dwa różne utworzenia tego samego `id` stają się jawnym konfliktem;
- konflikt wykryty przez serwer między pobraniem a wysłaniem powoduje ponowne pobranie i zachowanie obu wersji, nie ciche nadpisanie;
- wybór wersji lokalnej tworzy nową zmianę opartą na wersji zdalnej, a wybór zdalnej usuwa oczekującą zmianę lokalną.

## Offline

Bez połączenia silnik nie modyfikuje danych i zapisuje stan `offline`. Rekord domenowy i wpis trwałej kolejki są zapisywane w jednej transakcji Dexie, więc kolejka przeżywa restart bez osierocenia zmiany. Błąd providera zwiększa licznik prób i zachowuje ostatni błąd, a znacznik ostatniego udanego sync nie przesuwa się. Migracja jednorazowo odbudowuje kolejkę z `updatedAt` dla wcześniejszych baz.

Po skonfigurowaniu klient synchronizuje przy starcie, po wznowieniu aplikacji, po odzyskaniu sieci i trzy sekundy po zmianie zapisanej przez wspólne repozytorium. Żaden z tych przebiegów nie blokuje lokalnego zapisu ani interfejsu. Service worker stosuje dla `/api/` wyłącznie `NetworkOnly` i nie używa odpowiedzi API jako danych offline.

## Widget bridge

`WidgetSnapshotService` tworzy ograniczony `TodayWidgetSnapshot`: datę, najbliższe elementy dnia, pilne lub zaległe zadania, najbliższe przypomnienie i `updatedAt`. Snapshot jest cache/projekcją, nie źródłem prawdy. Na Androidzie bridge zapisuje JSON w prywatnym katalogu danych aplikacji. Zmiany zadań, planera, leków, wizyt i przypomnień odświeżają projekcję bez zależności Reacta od Kotlin.

## Konta i reguły dostępu

Pierwsze konto Właściciela powstaje raz, po podaniu `OWNER_BOOTSTRAP_TOKEN` przechowywanego wyłącznie w env serwera. Hasła są hashowane przez `scrypt`, a endpointy logowania, odzyskiwania i przyjmowania zaproszeń mają limit prób na adres źródłowy. Odzyskanie dostępu wykorzystuje jednorazowe kody, unieważnia wszystkie sesje i wymaga ponownego logowania. Zaproszenie Edytora jest losowym, jednorazowym tokenem ważnym 7 dni.

W prostym języku:

- Właściciel widzi i synchronizuje wyłącznie własny zbiór danych;
- Edytor widzi moduł dopiero po jawnym grancie odczytu, a zmienia go dopiero po osobnym grancie edycji;
- grant konkretnej sekcji nie otwiera całego modułu w ogólnym API synchronizacji;
- ustawienia i dane Echo nie są udostępniane Edytorowi przez sync;
- cofnięcie grantu działa od następnego żądania, a cofnięcie Edytora dodatkowo usuwa jego sesje dla tego Właściciela;
- serwer zawsze wyznacza Właściciela i rolę z sesji, więc UI ani klient nie mogą podmienić identyfikatora konta.

Urządzenie pozostające offline może nadal mieć wcześniej pobraną lokalną kopię — cofnięcie dostępu nie jest zdalnym kasowaniem pamięci urządzenia. Po odzyskaniu sieci serwer nie zwróci już danych ani nie przyjmie kolejnych zmian cofniętego Edytora.

Klient nie wymaga sekretów w konfiguracji; uwierzytelnienie zapewnia sesja. Web/PWA na własnym HTTPS nie wymaga `VITE_SYNC_API_URL`, natomiast APK zachowuje jawny adres w konfiguracji natywnej. Dane `Blob` korzystają z istniejącego kodowania transportowego backupu. Historia i pamięć Echo oraz lokalne tabele sterujące synchronizacją nie są wysyłane.

## Pule i zobowiązania (FZ-7)

Właściciel żąda pełnego obrazu przez `GET /api/sync/changes?od=…&finanseWspolne=1&finansePuleZobowiazania=1`. Odpowiedź zawiera możliwości `finansePuleZobowiazania` i `obrazFz` z identyfikatorem, licznikami per tabela, grupami i zmianami. Obraz zawiera pełne rewizje, usunięcia, chronione dokumenty i ustawienia z regułą. Przypomnienia FZ pozostają lokalne. Starszy klient otrzymuje zwykłe ustawienia bez reguły i oddzielny obraz F7 bez aktywowanych Pul. Starszy serwer nie dostaje danych FZ. Urządzenie zachowuje kolejkę i wskazuje lokalny zakres.

Klient porównuje historie i sprawdza powiązania, ceny, płatności i stan partii. Przez istniejący POST wysyła powiązane dane wraz z `grupyOperacji` i wersją możliwości, bez częściowego przyjmowania zmian. Serwer sprawdza skład na podstawie historii, łączy zapisane rekordy z paczką i zatwierdza w jednej transakcji SQLite. Zwraca `potwierdzenieFz` z grupami oraz listą wersji i identyfikatorów kolejki. Powtórzenie identycznej treści nie zwiększa wersji w SQLite. Brak lub niezgodność potwierdzenia zachowuje kolejkę. Limit paczki i całego obrazu wynosi 20 MiB. Nie ma stronicowania ani obcinania historii.

Przed zapisem w Dexie klient ponownie sprawdza stan lokalny. Pełne wersje rozbieżnych edycji pozostają do wyboru w Ustawieniach. Rozstrzygnięcie finansowe tworzy rewizję z oboma wariantami i wymaga ponownej synchronizacji. Niezależne spłaty pozostają osobnymi faktami. Przy sprzedaży ponad zapas sprawdź rzeczywiste przyjęcia i wydania. Wprowadź uzasadnioną korektę zakupu, jeśli przyjęcie było błędne. Przy nadmiernych umorzeniach można wycofać błędny wpis w historii długu. Dopiero spójny wynik kolejnej synchronizacji odblokowuje wyliczenia.

Test `npm test -- testy/SynchronizacjaFz.test.ts` używa dwóch baz klientów oraz serwera HTTP i SQLite w pamięci. Przed aktualizacją urządzeń sprawdź zgodny backend na profilu testowym. Podczas aktualizacji zachowaj dane aplikacji, profil i adres serwera. Na pierwszym urządzeniu sprawdź wysłanie wcześniejszych wpisów, a na drugim zgodność historii, salda i zapasu. Po ponownej synchronizacji liczba płatności musi pozostać taka sama.

### Lokalna próba aktualizacji FZ-7

W dwóch odizolowanych profilach Edge na syntetycznym koncie wykonano próbę z rzeczywistym IndexedDB i lokalnym serwerem HTTP z SQLite w pamięci. Pierwszy profil zapisał zakup na kodzie `a4f97e5`. Po zmianie kodu przy zachowaniu tego samego adresu i bazy klient odczytał te same trzy identyfikatory kolejki, wysłał wpisy i otrzymał potwierdzenie. Drugi profil pobrał trzy rekordy. Oba widoki wyświetliły saldo −12,34 PLN, a odczyt magazynu wskazał 3 sztuki. Próba nie obejmowała fizycznych telefonów ani Raspberry Pi.
