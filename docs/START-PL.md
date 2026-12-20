# RoCore po polsku

RoCore pomaga znaleźć miejsca, w których gra Roblox wykonuje niepotrzebną pracę. Wskazuje plik i linię, wyjaśnia możliwy koszt, proponuje zmianę i podpowiada, jak ją sprawdzić. Działa jako wtyczka do Claude Code lub program w terminalu. Po instalacji niczego samodzielnie nie zmienia w grze.

## Jak zacząć

1. Zainstaluj Node.js w wersji 20 lub nowszej. Rozpakuj RoCore poza katalogiem gry.
2. Otwórz terminal w katalogu projektu Roblox. Przygotuj skrypty Luau na dysku, np. z projektu Rojo.
3. Uruchom `claude --plugin-dir "/pełna/ścieżka/do/RoCore"`. Na Windows możesz podać np. `claude --plugin-dir "C:\Tools\RoCore"`.
4. W Claude Code wpisz `/rocore:scan` lub `/rocore:optimize Sprawdź spadki FPS po otwarciu ekwipunku. Pokaż przyczyny i plan testu.`

Claude może też dobrać narzędzia po zwykłym opisie problemu. Jeśli chcesz zmian w kodzie, napisz to wprost. Przydatne polecenie to `/rocore:optimize Zapisz stan początkowy, popraw radar bez zmiany wyboru celu, uruchom lokalne testy i porównaj wyniki.`

## Co oznacza wynik

- **High** oznacza, że warto zacząć od tego miejsca. Statyczna analiza sama nie mierzy czasu wykonywania kodu.
- **Via** pokazuje, skąd powtarzające się wywołanie dotarło do wskazanej funkcji.
- **HOLD** informuje o przekroczeniu ustalonych progów, brakach analizy lub nieporównywalnych pomiarach. **CLEAR** dotyczy tylko sprawdzonego zakresu.
- **p95** to czas, w którym zmieściło się 95% próbek. Przy 60 FPS jedna klatka ma budżet około 16,67 ms. RoCore stosuje 5% tolerancji, więc granica dla p95 to 17,5 ms.

## Jak sprawdzić efekt

Uruchom `/rocore:baseline przed`, wprowadź zmianę i użyj `/rocore:compare przed`. Liczba ostrzeżeń może się zmniejszyć nawet wtedy, gdy problem nadal występuje. Do pomiaru użyj `/rocore:profile` w uruchomionej grze w Studio. Bez połączenia ze Studio otrzymasz kod sondy do uruchomienia ręcznie. Przed zmianą i po niej przejdź tę samą trasę na tym samym urządzeniu i przy tej samej jakości grafiki.

Pełny raport zapiszesz poleceniem `node "/ścieżka/do/RoCore/dist/cli.js" scan --report`. Otwórz `.rocore/reports/latest.html` w katalogu gry. Raport działa offline.

Jeżeli masz też PlayerMind, możesz osobno sprawdzić, czy po optymalizacji gracz nadal widzi właściwy cel i może ukończyć zadanie. Obie wtyczki działają niezależnie.
