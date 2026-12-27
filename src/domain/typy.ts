import type { PersonalizacjaUI } from './personalizacja'
import type { DefinicjaWidokuRejestru, DefinicjaWlasnegoPolaRejestru, PolaWlasne } from './rejestr'

export type Id = string

export interface EncjaBazowa {
  id: Id
  createdAt: string
  updatedAt: string
  usunietoAt?: string
  polaWlasne?: PolaWlasne
}

export type Priorytet = 'niski' | 'normalny' | 'wysoki' | 'krytyczny'
export type StatusAktywnosci = 'aktywne' | 'wstrzymane' | 'zakonczone'

export interface PowiazanieEncji {
  typ: NazwaModulu
  id: Id
}

export interface RegulaPowtarzania {
  typ: 'brak' | 'codziennie' | 'co_x_dni' | 'tygodniowo' | 'dni_tygodnia' | 'miesiecznie' | 'rocznie'
  coIle?: number
  dniTygodnia?: number[]
  dataStartu?: string
}

export interface Zadanie extends EncjaBazowa {
  /** Lokalna, prywatna relacja ćwiczenia do istniejącego wpisu terapii. */
  sesjaTerapiiId?: Id
  tytul: string
  opis: string
  status: 'otwarte' | 'w_toku' | 'wykonane'
  priorytet: Priorytet
  termin?: string
  dataStartu?: string
  szacowanyCzasMin?: number
  projektId?: Id
  kontekst?: string
  miejsceId?: Id
  tagi: string[]
  podzadania: { id: Id; tytul: string; wykonane: boolean }[]
  powtarzanie?: RegulaPowtarzania
  powiazania: PowiazanieEncji[]
  blokowanePrzezIds?: Id[]
  faktycznyCzasMin?: number
  wykonanoAt?: string
  dataElementu?: string
  godzinaElementu?: string
  terminGranicznyElementu?: string
  trybTerminuElementu?: 'o_godzinie' | 'koniec_dnia' | 'bez_godziny'
  statusElementu?: 'otwarty' | 'wykonany' | 'anulowany' | 'pominiety'
  przypomnieniaElementu?: { id: Id; czas?: string; przesuniecieMinuty?: number }[]
  dostepnoscPlanistyczna?: DostepnoscPlanistyczna
  pokazNaPulpicie?: boolean
  zasobyIds?: Id[]

  deadlineMode?: 'AT_TIME' | 'END_OF_DAY' | 'NO_TIME'
  time?: string
}

export interface Projekt extends EncjaBazowa {
  nazwa: string
  opis: string
  status: StatusAktywnosci
  nastepneDzialanie?: string
  blokady: string
  dataStartu?: string
  termin?: string
  celId?: Id
  kamienieMilowe?: { id: Id; nazwa: string; wykonany: boolean; termin?: string }[]
}

export interface ElementPoczekalni extends EncjaBazowa {
  tresc: string
  zrodlo: 'tekst' | 'glos'
  sugerowanyTyp?: NazwaModulu
  status: 'do_sklasyfikowania' | 'nowe' | 'przetworzone'
  przeksztalconoNa?: PowiazanieEncji
}

export interface BlokCzasu extends EncjaBazowa {
  tytul: string
  poczatek: string
  koniec: string
  typ: 'praca' | 'zadanie' | 'wizyta' | 'nawyk' | 'przerwa' | 'wolne' | 'inne'
  powiazanie?: PowiazanieEncji
  elastycznosc: 'twardy' | 'elastyczny'
  status: 'propozycja' | 'zaakceptowany' | 'wykonany' | 'odrzucony'
}

export interface GrafikPracy extends EncjaBazowa {
  dzienTygodnia: number
  aktywny: boolean
  od: string
  do: string
}

export interface WyjatekGrafiku extends EncjaBazowa {
  data: string
  pracuje: boolean
  od?: string
  do?: string
  opis?: string
  dojazdDoPracyMinuty?: number
  powrotZPracyMinuty?: number
  dostepnoscDojazdu?: DostepnoscPlanistyczna
}


export type TypUrlopu =
  | 'wypoczynkowy'
  | 'na_zadanie'
  | 'bezplatny'
  | 'okolicznosciowy'
  | 'opieka'
  | 'chorobowe'
  | 'inny'

export type StatusUrlopu = 'planowany' | 'potwierdzony' | 'anulowany'

export interface Urlop extends EncjaBazowa {
  dataOd: string
  dataDo: string
  typ: TypUrlopu
  status: StatusUrlopu
  opis?: string
}

export interface Nawyk extends EncjaBazowa {
  nazwa: string
  czestotliwosc: 'codziennie' | 'dni_robocze' | 'wybrane_dni' | 'x_tygodniowo' | 'interwal'
  dniTygodnia: number[]
  razyWTygodniu?: number
  interwalDni?: number
  oknoOd?: string
  oknoDo?: string
  preferowanyCzas?: string
  minimalnaWersja?: string
  celId?: Id
  aktywny: boolean
}

export interface DziennikNawyku extends EncjaBazowa {
  nawykId: Id
  data: string
  status: 'pelna' | 'minimalna' | 'pominieta'
  powodPominiecia?: string
}

export type TrybDawkowaniaLeku = 'konkretne_godziny' | 'razy_dziennie' | 'co_x_godzin'

export interface DawkaLeku {
  id: Id
  godzina: string
  ilosc?: number
  instrukcja?: string
}

export type PostacLeku = 'tabletka' | 'tabletka_powlekana' | 'kapsulka' | 'syrop' | 'zawiesina' | 'krople' | 'aerozol' | 'inhalacja' | 'saszetka' | 'proszek' | 'roztwor' | 'masc' | 'krem' | 'zel' | 'czopek' | 'plaster' | 'ampulka' | 'fiolka' | 'inna'
export type JednostkaLeku = 'szt.' | 'ml' | 'mg' | 'g' | 'kropla' | 'rozpylenie' | 'dawka' | 'inna'

export interface RuchApteczkiLeku {
  id: Id
  typ: 'dodanie' | 'zuzycie'
  ilosc: number
  data: string
  idWystapienia?: string
  cofnietoAt?: string
  createdAt: string
}

export interface Lek extends EncjaBazowa {
  historiaDawkowania?: WersjaDawkowaniaLeku[]
  /** Jednostka bilansu apteczki niezależna od jednostki kolejnych schematów. */
  jednostkaZapasu?: string | null
  nazwa: string
  /** Pola historyczne; nowe zapisy utrzymują je jako projekcję dawek. */
  dawkaInstrukcja: string
  godziny: string[]
  dawki?: DawkaLeku[]
  trybDawkowania?: TrybDawkowaniaLeku
  liczbaDawekDziennie?: number
  oknoAktywnosciOd?: string
  oknoAktywnosciDo?: string
  interwalGodzin?: number
  pierwszaGodzina?: string
  jednostkaLubPostac?: string
  postac?: PostacLeku
  jednostka?: JednostkaLeku
  moc?: string
  ruchyApteczki?: RuchApteczkiLeku[]
  dniTygodnia?: number[]
  coIleDni?: number
  dataOd?: string
  dataDo?: string
  zapasJednostek?: number
  zuzycieNaDawke?: number
  dataOtwarcia?: string
  dodatkoweInstrukcje?: string
  aktywny: boolean
}

export type KonfiguracjaDawkowaniaLeku = Pick<Lek, 'dawkaInstrukcja' | 'godziny' | 'dawki' | 'trybDawkowania' | 'liczbaDawekDziennie' | 'oknoAktywnosciOd' | 'oknoAktywnosciDo' | 'interwalGodzin' | 'pierwszaGodzina' | 'jednostka' | 'jednostkaLubPostac' | 'dniTygodnia' | 'coIleDni' | 'dataOd' | 'dataDo' | 'zuzycieNaDawke' | 'dodatkoweInstrukcje'>

export interface WersjaDawkowaniaLeku {
  id: Id
  obowiazujeOd: string
  zapisanoAt: string
  konfiguracja: KonfiguracjaDawkowaniaLeku
  notatka?: string
  /** Stary schemat znamy dopiero od chwili uchwycenia; wcześniejszy początek jest nieznany. */
  poczatekNieznany?: boolean
  poczatekInterwalu?: string
}

export interface DziennikLeku extends EncjaBazowa {
  lekId: Id
  dawkaId?: Id
  /** Wiąże wystąpienie ze starszym wpisem bez zmiany jego historycznego ID. */
  idWystapienia?: string
  wersjaDawkowaniaId?: Id
  planowanaDawka?: DawkaLeku
  planowanaJednostka?: string
  /** Pełny czas rozróżnia powtórzone godziny podczas jesiennej zmiany czasu. */
  planowanyCzas?: string
  data: string
  planowanaGodzina: string
  status: 'oczekuje' | 'zazyte' | 'odroczone' | 'pominiete'
  reakcjaAt?: string
  /** Brak pola w historii oznacza nieznany czas przyjęcia, nie reakcjaAt. */
  przyjetoAt?: string
  przyjetaIlosc?: number
  przyjetaJednostka?: string
  /** Ilość w przyjetaJednostka, której nie rozliczono w apteczce. */
  nierozliczonaIlosc?: number
  rozbieznoscApteczki?: string
  odroczoneDo?: string
}

export interface Wizyta extends EncjaBazowa {
  nazwa: string
  status: 'do_umowienia' | 'umowiona' | 'odbyta' | 'anulowana'
  data?: string
  godzina?: string
  terminGraniczny?: string
  miejsce?: string
  lekarzPlacowka?: string
  kontaktId?: Id
  notatka: string
  notatkaPrzed?: string
  notatkaPo?: string
  skierowanieId?: Id
  pytania: string[]
  dokumentyIds: Id[]
  checklista: string[]
}

export type TypCeluSkierowania = 'specjalista' | 'badanie' | 'zabieg' | 'rehabilitacja' | 'inne'
export type StatusSkierowania = 'nowe' | 'do_umowienia' | 'umowiono' | 'zrealizowano' | 'anulowano' | 'wygaslo'

export interface Skierowanie extends EncjaBazowa {
  nazwa: string
  wystawca?: string
  dataWystawienia: string
  typCelu: TypCeluSkierowania
  cel: string
  kod?: string
  terminWaznosci?: string
  placowka?: string
  notatka?: string
  status: StatusSkierowania
  wizytaId?: Id
}

export interface PozycjaRecepty {
  id: Id
  nazwaLeku: string
  lekId?: Id
  ilosc: number
  iloscZrealizowana: number
  dawkowanie?: string
  odplatnosc?: string
  notatka?: string
}

export interface Recepta extends EncjaBazowa {
  kod?: string
  dataWystawienia: string
  wystawca?: string
  terminRealizacji?: string
  status: 'do_realizacji' | 'czesciowo_zrealizowana' | 'zrealizowana' | 'wygasla' | 'anulowana'
  notatka?: string
  pozycje: PozycjaRecepty[]
  wizytaId?: Id
}

export interface Terapia extends EncjaBazowa {
  nazwa: string
  rodzaj?: 'psychoterapia' | 'rehabilitacja' | 'leczenie' | 'inne'
  dataRozpoczecia?: string
  status: 'aktywna' | 'zakonczona' | 'wstrzymana'
  notatka?: string
}

export interface WpisTerapii extends EncjaBazowa {
  /** Obecność tego pola chroni cały wpis jako lokalną sesję psychoterapii. */
  psychoterapia?: import('./psychoterapia').SzczegolyPsychoterapii
  terapiaId: Id
  dataCzas: string
  tytul?: string
  tresc: string
  samopoczucie?: number
  obserwacje?: string
  zalecenia?: string
  tematNastepnegoSpotkania?: string
  wizytaId?: Id
}

export interface Przypomnienie extends EncjaBazowa {
  echoPoPracy?: {
    profilId: string
    data: string
    dostarczonoAt?: string
    /** Zamknięte okno natywnego alarmu bez potwierdzenia odbioru. */
    zamknietoOknoAt?: string
    zaplanowanoNa?: string
  }
  /** Odniesienie do generatora; nie jest osobnym schematem dawkowania. */
  dawkaLeku?: {
    lekId: Id
    dawkaId: Id
    idWystapienia: string
    data: string
    planowanyCzas: string
    wersjaDawkowaniaId?: Id
    status: DziennikLeku['status']
    wersjaStanu: string
    nieaktualne?: boolean
  }
  tytul: string
  zrodlo?: PowiazanieEncji
  typ: 'absolutne' | 'wzgledne' | 'cykliczne'
  czas?: string
  przesuniecieMin?: number
  powtarzanie?: RegulaPowtarzania
  priorytet: Priorytet
  stan: 'nowe' | 'dostarczone' | 'odroczone' | 'wykonane' | 'pominiete' | 'eskalowane'
  eskalacja: boolean
  odroczoneDo?: string
  kluczDeduplikacji?: string
}

export interface ListaZakupow extends EncjaBazowa {
  nazwa: string
  sklep?: string
  lokalizacja?: string
  budzet?: number
  aktywna: boolean
  planowanaData?: string
  planowanaGodzina?: string
  priorytet?: 'normalny' | 'pilny' | 'asap'
}

export interface PozycjaZakupow extends EncjaBazowa {
  listaId: Id
  nazwa: string
  ilosc: string
  jednostka?: string
  cenaPlanowana?: number
  cenaRzeczywista?: number
  kategoria?: string
  kupione: boolean
}

export interface Rachunek extends EncjaBazowa {
  nazwa: string
  kwota: number
  termin: string
  status: 'niezaplacony' | 'zaplacony'
  powtarzanie?: RegulaPowtarzania
  kategoria?: string
  metodaPlatnosci?: 'przelew' | 'karta' | 'gotowka' | 'automatyczna'
  automatycznaPlatnosc?: boolean
  kontaktId?: Id
  dokumentId?: Id
  progiPrzypomnieniaMin?: number[]
}

export interface PlatnoscRachunku extends EncjaBazowa {
  rachunekId: Id
  kwota: number
  zaplaconoAt: string
  transakcjaId?: Id
}

export interface Notatka extends EncjaBazowa {
  tytul: string
  tresc: string
  tagi: string[]
  powiazania: PowiazanieEncji[]
  data?: string
  godzina?: string
  przypieta?: boolean
  przypomnienieAt?: string
}

export interface Pomysl extends EncjaBazowa {
  tytul: string
  opis: string
  status: 'nowy' | 'rozwiniety' | 'zrealizowany'
  tagi?: string[]
  wartosc?: number
  wysilek?: number
}

export interface NaPozniej extends EncjaBazowa {
  tytul: string
  typ: 'przeczytac' | 'obejrzec' | 'sprawdzic' | 'kupic' | 'rozwazyc'
  adres?: string
  opis?: string
  status: 'oczekuje' | 'wykonane'
  tagi?: string[]
  priorytet?: Priorytet
  przewidywanyCzasMin?: number
  pokazPonownie?: string
}

export interface Cel extends EncjaBazowa {
  nazwa: string
  opis: string
  status: StatusAktywnosci
  horyzont?: string
  projektyIds: Id[]
  nawykiIds: Id[]
  postep: number
  trybPostepu?: 'reczny' | 'miernik' | 'projekty' | 'nawyki'
  wartoscStartowa?: number
  wartoscBiezaca?: number
  wartoscDocelowa?: number
  jednostka?: string
  ostatniReviewAt?: string
}

export interface Kontakt extends EncjaBazowa {
  nazwa: string
  rola?: string
  telefon?: string
  email?: string
  adres?: string
  miejsceId?: Id
  strona?: string
  notatki?: string
}

export interface Dokument extends EncjaBazowa {
  finansowe?: { wersja: 1; tylkoWlasciciel: true }
  /** Trwała klasyfikacja uprawnień; bez treści i identyfikatorów prywatnych źródeł. */
  sekcjePrywatnosci?: ('dokumentacja' | 'psychoterapia')[]
  medyczne?: import('./badania').MetadaneMedyczne
  nazwa: string
  typ?: string
  nazwaPliku?: string
  mimeType?: string
  rozmiar?: number
  plik?: Blob
  terminWaznosci?: string
  powiazania: PowiazanieEncji[]
}

export interface Wydatek extends EncjaBazowa {
  kwota: number
  waluta?: string
  data: string
  kategoria: string
  opis: string
  powiazanie?: PowiazanieEncji
  platnoscStalaId?: Id
  rataId?: Id
  rodzaj?: 'wydatek' | 'przychod' | 'transfer'
  zrodloTransferu?: string
  celTransferu?: string
  kontoId?: Id
  kontoDoceloweId?: Id
}

export interface KontoFinansowe extends EncjaBazowa {
  nazwa: string
  typ: 'gotowka' | 'konto' | 'karta_portfel'
  aktywne: boolean
}

export interface Miejsce extends EncjaBazowa {
  nazwa: string
  adres: string
  typ?: string
  szerokosc?: number
  dlugosc?: number
  notatka?: string
}

export interface PlatnoscStala extends EncjaBazowa {
  nazwa: string
  kwota: number
  dzienMiesiaca: number
  dataStartu: string
  kategoria: string
  aktywna: boolean
  rodzaj?: 'subskrypcja' | 'inna'
  historiaKwot?: { data: string; kwota: number }[]
}

export interface PlanRat extends EncjaBazowa {
  nazwa: string
  kwotaCalkowita: number
  liczbaRat: number
  dataPierwszejRaty: string
  kategoria: string
  status: 'aktywny' | 'splacony'
}

export interface Rata extends EncjaBazowa {
  planRatId: Id
  numer: number
  data: string
  kwota: number
  nadplata: number
  status: 'planowana' | 'zaplacona'
}

export interface Budzet extends EncjaBazowa {
  nazwa: string
  kategoria?: string
  okres: string
  limit: number
}

export interface Pojazd extends EncjaBazowa {
  nazwa: string
  marka?: string
  model?: string
  rok?: number
  numerRejestracyjny?: string
  vin?: string
  przebieg?: number
  historiaPrzebiegu?: { data: string; przebieg: number }[]
  historiaSerwisowa?: { id: Id; typ: 'olej' | 'serwis' | 'opony' | 'naprawa' | 'inne'; data: string; przebieg?: number; opis: string; koszt?: number }[]
  tankowania?: { id: Id; data: string; przebieg: number; litry: number; cena: number; pelnyBak?: boolean }[]
  opony?: { id: Id; nazwa: string; typ?: 'letnie' | 'zimowe' | 'caloroczne'; dataZmiany?: string; przebieg?: number; sezon?: string }[]
  ocDo?: string
  kosztOc?: number
  dataOplatyOc?: string
  ubezpieczyciel?: string
  numerPolisy?: string
  przegladDo?: string
  wymianaOlejuDo?: string
  wymianaOlejuPrzebieg?: number
  planowanySerwisData?: string
  planowanySerwisGodzina?: string
  notatka?: string
}

export interface TerminWaznosci extends EncjaBazowa {
  nazwa: string
  typ: string
  dataWaznosci: string
  status: 'aktualne' | 'do_odnowienia' | 'odnowione'
  regulaOdnowienia?: RegulaPowtarzania
  dokumentId?: Id
}

export type RyzykoDzialania = 'niskie' | 'umiarkowane' | 'wysokie'

export interface PamiecEcho extends EncjaBazowa {
  tresc: string
  typ: 'fakt' | 'preferencja' | 'regula'
  zrodlo: string
  wrazliwosc: 'zwykla' | 'wrazliwa'
  sposob: 'zaproponowane' | 'reczne'
}

export interface ProfilEdytora extends EncjaBazowa {
  nazwa: string
  aktywny: boolean
}

export interface Uprawnienie extends EncjaBazowa {
  owner: 'wlasciciel'
  editorId: Id
  modul: NazwaModulu
  sekcja?: string
  odczyt: boolean
  edycja: boolean
  status: 'aktywne' | 'cofniete'
}

export interface DziennikEcho extends EncjaBazowa {
  opis: string
  dzialanie: string
  encja?: PowiazanieEncji
  ryzyko: RyzykoDzialania
  wymagaloPotwierdzenia: boolean
  wynik: 'wykonane' | 'odrzucone' | 'blad'
}

export type ModulHistorii = 'finanse' | 'leki' | 'wizyty' | 'samochod' | 'zadania' | 'rejestr'
export type OperacjaHistorii = 'utworzenie' | 'aktualizacja' | 'usuniecie'

export interface WpisHistoriiZmian extends EncjaBazowa {
  modul: ModulHistorii
  typEncji: string
  encjaId: Id
  operacja: OperacjaHistorii
  znacznikCzasu: string
  zmienionePola: string[]
  przed?: Record<string, unknown>
  po?: Record<string, unknown>
}

export type StatusSynchronizacji = 'zsynchronizowano' | 'synchronizacja' | 'oczekuje' | 'offline' | 'konflikt' | 'blad'

export interface StanSynchronizacji extends EncjaBazowa {
  stan: StatusSynchronizacji
  ostatniSync?: string
  ostatniBlad?: string
  ostatniPull?: string
  ostatniPush?: string
  ostatniaProba?: string
  polaczenie?: 'dostepne' | 'niedostepne' | 'offline'
  kodOstatniegoBledu?: 'brak_sesji' | 'sesja_wygasla' | 'csrf' | 'brak_polaczenia' | 'konflikt' | 'zmiana_odrzucona' | 'blad_synchronizacji'
  czasOstatniegoBledu?: string
  /** Tabela i ID rekordu ostatniej zmiany odrzuconej przez serwer (bez treści); tylko przy `zmiana_odrzucona`. */
  odrzuconaZmiana?: { tabela: string; rekordId?: string }
  sesjaWymagaLogowania?: boolean
  liczbaKonfliktow: number
  liczbaOczekujacych: number
  kolejkaZmigrowana?: boolean
  finanseWspolneZmigrowane?: boolean
  ograniczenieFinansowWspolnych?: string
  finanseWspolneNiekompletne?: boolean
  ograniczenieFz?: string
  niekompletneFz?: boolean
  konfliktyZapasowFz?: string[]
  konfliktUmorzeniaFz?: boolean
}

export interface ZmianaKolejkiSynchronizacji extends EncjaBazowa {
  tabela: string
  rekordId: string
  operacja: 'utworzenie' | 'aktualizacja' | 'usuniecie'
  rekord: EncjaBazowa
  bazowyUpdatedAt?: string
  liczbaProb: number
  ostatniBlad?: string
  /** Zmiana odrzucona przez serwer: nie jest wysyłana ponownie, dopóki użytkownik jej nie ponowi lub nie edytuje rekordu. */
  kwarantanna?: { powod: string; czas: string }
}

export interface KonfliktSynchronizacji extends EncjaBazowa {
  tabela: string
  rekordId: string
  lokalny: EncjaBazowa
  zdalny: EncjaBazowa
  wykrytoAt: string
  lokalnaInstallationId?: string
  zdalnaInstallationId?: string
  grupaFz?: string[]
}

export type MotywAplikacji = 'jasny' | 'ciemny' | 'systemowy'
export type GestoscInterfejsu = 'komfortowa' | 'zwarta'
export type DostepnoscPlanistyczna = 'czesciowa' | 'pelna'
export type ZakresZmianyHarmonogramu = 'tylko_ten_dzien' | 'nowa_regula'
export type TypSzybkiegoDodawania = 'zadanie' | 'notatka' | 'wydarzenie' | 'przypomnienie' | 'wizyta' | 'lek' | 'wydatek' | 'samochod'

export interface DaneSzybkiegoDodawania {
  data?: string
  typ?: TypSzybkiegoDodawania
  tresc?: string
  tytul?: string
}

export type TypKafelkaPulpitu = 'zadania' | 'pilne' | 'wizyty' | 'leki' | 'finanse' | 'samochod' | 'zakupy' | 'poczekalnia' | 'notatki'
export type RozmiarKafelkaPulpitu = 'small' | 'medium' | 'large'
export type ZakresCzasuKafelkaPulpitu = 'today' | '3d' | '7d' | '30d' | 'custom'

export interface KonfiguracjaKafelkaPulpitu {
  id: string
  typ: TypKafelkaPulpitu
  widoczny: boolean
  kolejnosc: number
  rozmiar: RozmiarKafelkaPulpitu
  zakresCzasu: ZakresCzasuKafelkaPulpitu
  limit: number
}
export interface UstawieniaWygladu {
  motyw: MotywAplikacji
  gestosc: GestoscInterfejsu
  promienKart: number
  promienPol: number
  czasAnimacjiMs: number
  personalizacja: PersonalizacjaUI
}

export interface UstawieniaNawigacji {
  szerokoscMenu: number
  wysokoscPozycji: number
  menuDomyslnieZwiniete: boolean
  przypiete: boolean
  zachowanieNaMalymEkranie: 'nakladka' | 'stale'
}

export interface UstawieniaPulpitu {
  pokazAlerty: boolean
  pokazKafelki: boolean
  pokazOsCzasu: boolean
  pokazMiniatury: boolean
  pokazWykonane: boolean
  efektyAsap: boolean
  limitAlertow: number
  odrzuconeSugestieEcho: string[]
  kafelki: KonfiguracjaKafelkaPulpitu[]
}

export interface UstawieniaHarmonogramu {
  dniPracy: number[]
  godzinaRozpoczecia: string
  godzinaZakonczenia: string
  poczatekSnu: string
  koniecSnu: string
  skalaSnuNaOsi: number
  dojazdDoPracyMinuty: number
  powrotZPracyMinuty: number
  dostepnoscDojazdu: DostepnoscPlanistyczna
  zezwalajNaPelnaDostepnoscDojazdu: boolean
  domyslnyZakresZmiany: ZakresZmianyHarmonogramu
}

export interface UstawieniaZadan {
  domyslnyPriorytet: Priorytet
  domyslnyTrybTerminu: 'o_godzinie' | 'koniec_dnia' | 'bez_godziny'
  pokazPoWykonaniu: boolean
}

export interface UstawieniaSzybkiegoDodawania {
  widoczneTypy: TypSzybkiegoDodawania[]
  kolejnoscTypow: TypSzybkiegoDodawania[]
  uczKolejnosci: boolean
  parserWlaczony: boolean
  licznikiUzyc: Record<TypSzybkiegoDodawania, number>
}

export interface UstawieniaDostepnosci {
  ograniczRuch: boolean
  wysokiKontrast: boolean
  nieTylkoKolor: boolean
}

export interface Ustawienia extends EncjaBazowa {
  kokpit?: unknown
  finanseFz?: import('zod').infer<typeof import('../../server/wspolne/modelePulZobowiazan.ts').schematUstawienFz>
  podsumowaniePoPracy: {
    wlaczone: boolean
    opoznienieMinuty: number
    zalegle: boolean
    dzisiaj: boolean
    priorytety: boolean
  }
  samopoczucie?: import('./samopoczucie').UstawieniaSamopoczucia
  wersja: 1
  wyglad: UstawieniaWygladu
  nawigacja: UstawieniaNawigacji
  pulpit: UstawieniaPulpitu
  harmonogram: UstawieniaHarmonogramu
  zadania: UstawieniaZadan
  szybkieDodawanie: UstawieniaSzybkiegoDodawania
  dostepnosc: UstawieniaDostepnosci
  powiadomienia: boolean
  ukrywajSzczegolyZdrowotneWPowiadomieniach: boolean
  proaktywnoscEcho: boolean
  echoWyciszone: boolean
  glosEcho: boolean
  hejEcho: boolean
  automatycznyOdczytEcho: boolean
  trybRozmowyEcho: 'szybki' | 'swobodny'
  pamiecPreferencjiEcho: boolean
  internetEcho: boolean
  modulyEcho: NazwaModulu[]
  trybUzytkownika: 'wlasciciel' | 'edytor'
  aktywnyEdytorId?: Id
}

export type NazwaModulu =
  | 'zadania'
  | 'projekty'
  | 'skrzynka'
  | 'planer'
  | 'grafik'
  | 'nawyki'
  | 'leki'
  | 'wizyty'
  | 'zdrowie'
  | 'skierowania'
  | 'przypomnienia'
  | 'zakupy'
  | 'rachunki'
  | 'miasto'
  | 'miejsca'
  | 'cele'
  | 'notatki'
  | 'pomysly'
  | 'na_pozniej'
  | 'kontakty'
  | 'dokumenty'
  | 'finanse'
  | 'samochod'
  | 'terminy'
  | 'echo'
  | 'ustawienia'

export interface MapaTabel {
  zakupyPul: import('../../server/wspolne/modelePulZobowiazan.ts').ZakupPuli
  sprzedazePul: import('../../server/wspolne/modelePulZobowiazan.ts').SprzedazPuli
  osobyFinansowe: import('../../server/wspolne/modelePulZobowiazan.ts').OsobaFinansowa
  zobowiazania: import('../../server/wspolne/modelePulZobowiazan.ts').Zobowiazanie
  operacjeZobowiazan: import('../../server/wspolne/modelePulZobowiazan.ts').OperacjaZobowiazania
  wspolneKasy: import('./modeleFinansowWspolnych').WspolnaKasa
  operacjeKas: import('./modeleFinansowWspolnych').OperacjaKasy
  rozliczenia: import('./modeleFinansowWspolnych').Rozliczenie
  wydatkiGrupowe: import('./modeleFinansowWspolnych').WydatekGrupowy
  zwrotyRozliczen: import('./modeleFinansowWspolnych').ZwrotRozliczenia
  wazneInformacjeZdrowotne: import('./historiaZdrowia').WaznaInformacjaZdrowotna
  wynikiBadan: import('./badania').WynikBadania
  wpisySamopoczucia: import('./samopoczucie').WpisSamopoczucia
  zadania: Zadanie
  projekty: Projekt
  skrzynka: ElementPoczekalni
  blokiCzasu: BlokCzasu
  grafikPracy: GrafikPracy
  wyjatkiGrafiku: WyjatekGrafiku
  urlopy: Urlop
  nawyki: Nawyk
  dziennikNawykow: DziennikNawyku
  leki: Lek
  dziennikLekow: DziennikLeku
  wizyty: Wizyta
  skierowania: Skierowanie
  recepty: Recepta
  terapie: Terapia
  wpisyTerapii: WpisTerapii
  przypomnienia: Przypomnienie
  listyZakupow: ListaZakupow
  pozycjeZakupow: PozycjaZakupow
  rachunki: Rachunek
  platnosciRachunkow: PlatnoscRachunku
  notatki: Notatka
  pomysly: Pomysl
  naPozniej: NaPozniej
  cele: Cel
  kontakty: Kontakt
  dokumenty: Dokument
  wydatki: Wydatek
  platnosciStale: PlatnoscStala
  planyRat: PlanRat
  raty: Rata
  budzety: Budzet
  kontaFinansowe: KontoFinansowe
  miejsca: Miejsce
  pojazdy: Pojazd
  terminyWaznosci: TerminWaznosci
  pamiecEcho: PamiecEcho
  uprawnienia: Uprawnienie
  edytorzy: ProfilEdytora
  dziennikEcho: DziennikEcho
  definicjeWlasnychPolRejestru: DefinicjaWlasnegoPolaRejestru
  widokiRejestru: DefinicjaWidokuRejestru
  ustawienia: Ustawienia
  historiaZmian: WpisHistoriiZmian
  stanSynchronizacji: StanSynchronizacji
  konfliktySynchronizacji: KonfliktSynchronizacji
  kolejkaSynchronizacji: ZmianaKolejkiSynchronizacji
}

export type NazwaTabeli = keyof MapaTabel
