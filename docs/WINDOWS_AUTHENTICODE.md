# Authenticode w wydaniach Windows

## Inwentaryzacja

Ogarniacz 1.2.3 używa .NET 8 WinForms, WebView2 i Inno Setup. CI publikuje samodzielny pakiet x64. Audyt Ultimate Pomagiera potwierdził brak podpisów w historycznym Setup, Ogarniacz.Desktop.exe i osadzonej Ogarniacz.Desktop.dll oraz ważne podpisy Microsoft w zbadanych bibliotekach .NET i WebView2. Oba projekty odnotowały blokady składników przez Smart App Control. Zachowanie konkretnego nowego pobrania ocenia się na czystym Windows 11.

| Składnik Ogarniacza | Kontrola |
| --- | --- |
| Ogarniacz.Desktop.dll | MSBuild podpisuje i sprawdza DLL przygotowaną przez PrepareForBundle przed GenerateSingleFileBundle. Sprawdza też podpisy pozostałych binariów w pakiecie. |
| Ogarniacz.Desktop.exe | SignTool po dotnet publish, przed pakowaniem Inno Setup. |
| Ogarniacz-X.Y.Z-Setup.exe i deinstalator unins*.exe | SignTool w Inno Setup oraz SignedUninstaller. Każdy build ma osobny katalog podpisanego deinstalatora. Runner weryfikacyjny sprawdza finalny Setup, wykonuje cichą instalację i sprawdza zainstalowane pliki. |
| .NET i WebView2Loader.dll | Zachowujemy oryginalne podpisy. Windows sprawdza zaufanie i podmiot Microsoft. W wariancie podpisanym osobno publikowane biblioteki natywne dają się sprawdzić również po instalacji. Zatwierdzenie przyszłego dostawcy wymaga dopisania jego tożsamości do polityki pakietu. |
| Aktualizator i skróty | Aktualizator jest częścią głównego EXE i otwiera przeglądarkę. Skróty wskazują ten sam EXE. WebView2 Runtime jest instalowany przez Microsoft poza pakietem. |

Weryfikacja własnych plików wymaga osadzonego Authenticode, pełnego Subject i odcisku SHA-256 certyfikatu, skrótu pliku SHA-256 oraz kryptograficznie powiązanego znacznika czasu RFC 3161 z SHA-256. SignTool /pa /all /tw oraz Windows sprawdzają podpisy i zaufanie łańcuchów. Istniejące podpisy pozostają w plikach. Niezatwierdzony lub nieprawidłowy podpis zależności przerywa build.

Sumy powstają po kompilacji i weryfikacji Setup. Przy wznowieniu odczytujemy finalne bajty, plik .sha256 i potwierdzenie windows.json z rozmiarem, wersją i SHA źródła. Publikacja porównuje wynik niezależnego joba, skrót podany w odbiorze i skrót tych samych bajtów użytych do publikacji. Dotychczasowa kontrola zestawu sprawdza też SHA256SUMS.txt, wydanie.json, latest.json Androida i integralność zasobów draftu. Windows odczytuje tag i oficjalny zasób GitHub Release.

## Środowisko GitHub

Job podpisujący przyjmuje wyłącznie ręczny przebieg oficjalnego workflow na main i używa efemerycznego runnera GitHub. Środowisko windows-signing dopuszcza tylko gałąź main, wymaga zatwierdzenia, blokuje samodzielne zatwierdzanie i obejście reguł przez administratora. Osoba uruchamiająca przebieg i zatwierdzający muszą być różnymi użytkownikami. Jeżeli właściciel ma uruchamiać przebieg, dodaj drugiego zaufanego recenzenta w ustawieniach środowiska. Zwykłe CI na push i PR używa buildu bez certyfikatu.

Po uzyskaniu certyfikatu ustaw w środowisku windows-signing:

| Rodzaj | Nazwa | Wartość |
| --- | --- | --- |
| Sekret | ESIGNER_USER | Użytkownik konta SSL.com eSigner uprawniony do podpisu. |
| Sekret | ESIGNER_PASSWORD | Hasło tego konta. |
| Sekret | ESIGNER_TOTP_SECRET | Ziarno TOTP przypisane do eSigner CKA dla dostępu automatycznego. |
| Zmienna środowiska | WINDOWS_SIGN_TIMESTAMP | Endpoint RFC 3161 zatwierdzony przez dostawcę. Materiały integracji eSigner wskazują http://ts.ssl.com. |

Dodatkowo ustaw **zmienne repozytorium** WINDOWS_SIGN_SUBJECT i WINDOWS_AUTHENTICODE_CERT_SHA256. Niezależny job weryfikacyjny potrzebuje publicznej tożsamości, bez dostępu do środowiska z kluczem. Wpisz pełny Subject i 64 znaki hex odcisku SHA-256 publicznego certyfikatu końcowego. W obu repozytoriach ustaw ten sam odcisk. Zweryfikuj nowy odcisk z dostawcą przy odnowieniu certyfikatu. Ustal u dostawcy zakres licencji i dostęp eSigner CKA dla wspólnego certyfikatu.

Skrypt przygotujESigner.ps1 jest adapterem dostawcy. Sprawdza przypiętą sumę archiwum CKA 1.1.2 oraz podpis SSL Corp i udostępnia certyfikat w CurrentUser\My bieżącego runnera. Klucz pozostaje w chmurowym HSM. Tylko ten krok otrzymuje dane dostępowe. Etap sprzątania usuwa lokalny klucz sesji i wyładowuje certyfikat. SignTool wybiera certyfikat po odcisku i może korzystać również z innego KSP/HSM udostępniającego klucz w tym magazynie. Wymaga to własnego kroku przygotowującego, przy tej samej kontroli podpisów.

## Pierwszy podpisany kandydat i odbiór

1. Pozostaw repozytoryjne WINDOWS_AUTHENTICODE_REQUIRED puste lub ustawione na false. Na main z zielonym CI uruchom **Publikuj Ogarniacza** z kandydat_windows=true, verify_only=false i wybranym podbiciem wersji. Przebieg rezerwuje wersję na main i buduje Windows bez tworzenia tagu, GitHub Release ani zmiany kanałów. Wysłany artefakt Actions ma przyrostek -windows-authenticode. Kolejna próba tej samej rezerwacji używa resume_version i kandydat_windows=true.
2. Pobierz Setup wraz z .sha256 z kontrolowanego źródła HTTPS przez przeglądarkę. Na czystej maszynie Windows 11 x64 zachowaj Mark of the Web i aktywny Smart App Control oraz SmartScreen. Zapisz wersję systemu, stan zabezpieczeń i godzinę. Porównaj Get-FileHash -Algorithm SHA256, wyświetlanego wydawcę, Get-AuthenticodeSignature oraz wynik signtool verify /pa /all /v /tw. Odczytaj komunikaty SmartScreen i ewentualne zdarzenia 3077 i 3089 w Microsoft-Windows-CodeIntegrity/Operational.
3. Zainstaluj z konta bez podwyższenia uprawnień, uruchom z obu skrótów i po restarcie. Sprawdź podpis głównego EXE, kopii deinstalatora i zewnętrznych bibliotek. Jeżeli obraz pozwala, sprawdź komunikat aplikacji przy braku WebView2 Runtime. Uruchom deinstalator i zweryfikuj oczekiwane zachowanie profilu na danych testowych.
4. Na osobnym obrazie z działającą starszą wersją i syntetycznymi danymi sprawdź wykrycie nowej wersji i otwarcie pobrania. Przed publikacją test windows/TestyAktualizacji sprawdza diagnostykę przy kontrolowanej odpowiedzi GitHub Release. Na obrazie uruchom ręcznie dokładnie ten odebrany Setup. Wykrycie wydania przez rzeczywisty klient potwierdź po przyszłej publikacji. Sprawdź aktualizację na miejscu, jedno wystąpienie pozycji instalacji, adres serwera, ustawienia, logowanie i istniejące rekordy. AppId pozostaje {5C14B35A-38BC-461F-8798-507EA25A4496}, dane WebView2 są w %LOCALAPPDATA%\Ogarniacz\Desktop\WebView2. Jeśli SAC blokuje starą wersję, odnotuj to i użyj odrębnego obrazu z przygotowanym profilem. Zachowaj aktywne zabezpieczenia i znaczniki pobrania.
5. Udokumentuj SHA-256 dokładnie przetestowanego Setup. Po pozytywnym odbiorze ustaw WINDOWS_AUTHENTICODE_REQUIRED=true. Od tego momentu auto-publish pomija automatyczne wydanie. Do późniejszej, osobno autoryzowanej publikacji użyj **Wznów częściowe wydanie wszystkich platform** z numerem rezerwacji i odebrany_windows_sha256. Po zmianie podpisu, instalatora lub odcisku wymagany jest ponowny odbiór. Gdy archiwum wygaśnie, zbuduj ponownie w trybie kandydata z tym samym resume_version i ponów odbiór nowego skrótu.

## Porównanie z Ultimate Pomagierem

| Obszar | Ogarniacz | Ultimate Pomagier |
| --- | --- | --- |
| Pakowanie | .NET 8 i Inno Setup. Podpis własnej DLL przed bundle, EXE przed Inno, Setup i deinstalator w Inno. | Tauri i NSIS. Podpis EXE, składników NSIS, Setup i deinstalatora w ścieżce NSIS. |
| Wydawca | SSL.com eSigner CKA, magazyn Windows i SignTool. Pełny Subject i SHA-256 certyfikatu. | Ta sama ścieżka CKA, SignTool i pin SHA-256 certyfikatu na potrzeby opcjonalnego Authenticode. |
| Aktualizacja | Przeglądarka otwiera pobranie z GitHub Releases. Potwierdzenie artefaktu, .sha256 i sumy kompletnego wydania. | Aktualizator Tauri sprawdza dodatkowy podpis .sig dla tych samych bajtów finalnego NSIS, latest.json i windows-stabilny.json. Używa dotychczasowego osobnego klucza Tauri. |
| Odbiór | Kandydat w archiwum Actions, niezależna weryfikacja i SHA-256 podany przy wznowieniu. | Weryfikacja szkicu wydania i odebranego SHA-256. MSIX z Microsoft Store to osobny kanał Pomagiera. |

Punkty odniesienia to audyt Authenticode i procedura MSIX w dokumentacji Ultimate Pomagiera, odpowiednio docs/desktop-windows.md i docs/dystrybucja-windows-msix.md.