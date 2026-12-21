# RoCore po polsku

RoCore pomaga znaleźć miejsca, w których gra Roblox wykonuje niepotrzebną pracę. Wskazuje plik i linię, wyjaśnia możliwy koszt, proponuje zmianę i podpowiada, jak ją sprawdzić. Działa jako wtyczka do Claude Code lub program w terminalu. Po instalacji niczego samodzielnie nie zmienia w grze.

## Jak zacząć

1. Zainstaluj Node.js w wersji 20 lub nowszej. Rozpakuj RoCore poza katalogiem gry.
2. Otwórz terminal w katalogu projektu Roblox. Przygotuj skrypty Luau na dysku, np. z projektu Rojo.
3. Uruchom `claude --plugin-dir "/pełna/ścieżka/do/RoCore"`. Na Windows możesz podać np. `claude --plugin-dir "C:\Tools\RoCore"`.
4. W Claude Code wpisz `/rocore:scan` lub `/rocore:optimize Sprawdź spadki FPS po otwarciu ekwipunku. Pokaż przyczyny i plan testu.`

Claude może też dobrać narzędzia po zwykłym opisie problemu. Jeśli chcesz zmian w kodzie, napisz to wprost. Przydatne polecenie to `/rocore:optimize Zapisz stan początkowy, popraw radar bez zmiany wyboru celu, uruchom lokalne testy i porównaj wyniki.`

## Co sprawdza wersja 0.5.0

Skaner rozpoznaje typowane aliasy, sprawdza pochodzenie sygnału i uwzględnia czekanie w lokalnej funkcji pomocniczej. Jeśli pętla wewnętrzna może wykonać się zero razy, znajdujący się w niej `wait` nie wystarcza do wyciszenia ostrzeżenia.

Aby pomiary wpłynęły na priorytety, podaj w nagraniu `revision` ze skanu mierzonej wersji, warunki testu i lokalizację wywołania. Pole `comparability` informuje o zgodności nagrań. Ustawione limity CPU, GPU i czasu oczekiwania w kolejce wymagają danych po zmianie.

## Co sprawdza wersja 0.4.0

Skaner odróżnia czekanie w pojedynczej gałęzi od czekania w każdej iteracji. Potrafi też powiązać funkcję z tabeli z sygnałem `Heartbeat`. Komunikat `UNKNOWN` wskazuje, gdzie trzeba sprawdzić rzeczywiste podłączenie lub tempo pracy. Gdy wspólna funkcja ma kilka źródeł wywołań, rozwiń wiersz raportu HTML.

Do nagrania można dołączyć zmierzony koszt funkcji, częstotliwość, dane CPU, GPU i sieci. [Instrukcja i przykład](validation.md) pokazują też, jak przeprowadzić próbę w osobnym miejscu testowym. Pomijaj lub opóźniaj wyłącznie pracę kosmetyczną. Zachowaj pełną obsługę zakupów, zapisów i sterowania.

## Co oznacza wynik

- **High** oznacza, że warto zacząć od tego miejsca. Statyczna analiza sama nie mierzy czasu wykonywania kodu.
- **Via** pokazuje, skąd powtarzające się wywołanie dotarło do wskazanej funkcji.
- **HOLD** informuje o przekroczeniu ustalonych progów, brakach analizy lub nieporównywalnych pomiarach. **CLEAR** dotyczy tylko sprawdzonego zakresu.
- **p95** to czas, w którym zmieściło się 95% próbek. Przy 60 FPS jedna klatka ma budżet około 16,67 ms. RoCore stosuje 5% tolerancji, więc granica dla p95 to 17,5 ms.

## Jak sprawdzić efekt

Uruchom `/rocore:baseline przed`, wprowadź zmianę i użyj `/rocore:compare przed`. Liczba ostrzeżeń może się zmniejszyć nawet wtedy, gdy problem nadal występuje. Do pomiaru użyj `/rocore:profile` w uruchomionej grze w Studio. Bez połączenia ze Studio otrzymasz kod sondy do uruchomienia ręcznie. Przed zmianą i po niej przejdź tę samą trasę na tym samym urządzeniu i przy tej samej jakości grafiki.

Pełny raport zapiszesz poleceniem `node "/ścieżka/do/RoCore/dist/cli.js" scan --report`. Otwórz `.rocore/reports/latest.html` w katalogu gry. Raport działa offline.

Jeżeli masz też PlayerMind, możesz osobno sprawdzić, czy po optymalizacji gracz nadal widzi właściwy cel i może ukończyć zadanie. Obie wtyczki działają niezależnie.
## Jak RoCore wybiera następny krok od wersji 0.3.0

Skan łączy operacje wykonywane przez ten sam callback. Uwzględnia zmiany względem zapisanej wersji i stronę pomiaru. Jeśli problem występuje na kliencie, a w kodzie widać tylko ryzyko po stronie serwera, narzędzie poprosi o pomiar klienta. Wynik zawiera powód i sposób weryfikacji. W trybie `ROCORE_TOOLS=auto` zestaw narzędzi dopasowuje się po skanie. Wybór grupy ręcznie ma pierwszeństwo, aż do powrotu do `core`.

`FrameBudget` działa po podłączeniu do kolejki `FrameQueue`. Jest przeznaczony do drobnych efektów, które mogą poczekać. Reaguje na czas klatki i koszt zadań. Próg zaległości pozwala skrócić oczekiwanie kosztem większej pracy w obciążonych klatkach. Przykład znajduje się w [instrukcji](kit.md).

## Nowości w 0.2.0

- **Po każdej edycji** w aktywnym `/rocore:optimize` wtyczka może sprawdzić zmiany zapisane przez narzędzia edycji Claude Code. Samo sprawdzenie nie zmienia kodu. Wyłączysz je przez `ROCORE_GUARD=off`.
- **Kontrola regresji** działa też ręcznie. Po przejrzeniu obecnych wyników użyj `guard --accept`, aby zapisać punkt odniesienia. Każde następne `guard` odnosi się do tego samego stanu. Parametr `--accept` zastępuje poprzedni punkt.
- **Eksport ze Studio** sprawdzisz przez `scan --embedded`. Numer linii w wyniku dotyczy skryptu wewnątrz pliku XML. Obsługiwane są `.rbxlx` i `.rbxmx`.
- **Kilka pomiarów** porównasz przez `/rocore:lab`. Przygotuj 3–12 par nagrań zgodnie z [instrukcją](timing.md). Jedno przycięcie przekraczające ustalony próg wystarczy, aby zatrzymać test mimo lepszej mediany.
- **Mniejszy kontekst** włączysz przez `ROCORE_TOOLS=auto` przed uruchomieniem Claude Code. Sesja zacznie z trzema narzędziami, a dodatkowe grupy można włączać w miarę potrzeb. Jeśli klient nie odświeża listy narzędzi, pozostaw tryb domyślny.
- **Aktualizacje** dla instalacji z marketplace ustaw w Claude Code. W osobnej kopii od 0.2.0 możesz użyć `node dist/cli.js updates enable`. Sprawdzenie odbywa się przy uruchomieniu, najwyżej raz na dobę. `updates rollback` przywraca poprzednią dostępną wersję i wstrzymuje automatyczne aktualizacje. Szczegóły są w [instrukcji instalacji](updates.md).
