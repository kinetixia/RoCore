<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="images/banner-still.webp">
    <img src="images/banner.webp" width="100%" alt="Napis rocore z czarnych klocków na żółtej płycie. W drugim O bije świecący rdzeń, a za literami skaczą wysokie pomarańczowe słupki klatek. Potem słupki opadają, a rdzeń zwalnia">
  </picture>
</p>

<h1 align="center">Sprawdź, co Twoja gra Roblox robi w każdej klatce</h1>

Rdzeń na obrazku bije za często i słupki klatek za nim skaczą. Gdy pracy jest mniej, skoki znikają. rocore to wtyczka do Claude Code, która szuka takiej pracy w Twoim kodzie Luau. Pokazuje linię, która ją wykonuje, i zdarzenie, które ciągle ją wywołuje. Potrafi też zmierzyć płynność gry w Studio przed zmianą i po niej.

<p align="center">
  <a href="#instalacja"><strong>Instalacja</strong></a> &nbsp;&nbsp;
  <a href="#przykład">Przykład</a> &nbsp;&nbsp;
  <a href="#polecenia">Polecenia</a> &nbsp;&nbsp;
  <a href="../README.md" lang="en">English</a>
</p>

## Instalacja

Potrzebujesz **Node.js 20 lub nowszego** i **Claude Code**. Otwórz w nim folder projektu Roblox i wpisz po kolei te dwie komendy.

```text
/plugin marketplace add kinetixia/rocore
```

```text
/plugin install rocore@rocore
```

Uruchom Claude Code ponownie i wpisz **`/rocore:scan`**. Na górze listy są miejsca, które warto sprawdzić najpierw, z plikiem, wywołującym je zdarzeniem i kolejnym krokiem. Skan nie zmienia kodu gry. Poproś o raport HTML, a znajdziesz go w pliku `.rocore/reports/latest.html`.

Skrypty masz tylko w Studio? Nie musisz ich eksportować. Otwórz grę, wejdź w **Assistant > ... > Settings > MCP Servers** i włącz **Enable Studio as MCP server**.

Jeśli wtyczka się nie uruchamia, wpisz `/mcp` i sprawdź połączenie z `rocore`.

## Przykład

**Dlaczego radar przeszukuje całą wyspę w każdej klatce?**

rocore znalazł to w Beacon Island, małej przykładowej grze. Jedno zdarzenie uruchamia trzy operacje, które powtarzają się w każdej klatce. Pierwsza przegląda cały świat tylko po to, żeby znaleźć najbliższy nadajnik.

<p>
<picture>
  <source media="(max-width: 600px)" srcset="images/trace-pl-phone.svg">
  <img src="images/trace-pl.svg" width="100%" alt="rocore zaczyna od zdarzenia PreRender w Radar.client.luau, linia 8, i znajduje trzy powtarzane operacje: przeszukiwanie całego świata w Radar.luau, linia 5, wysyłanie danych w linii 13 i zmianę napisu w linii 12">
</picture>
</p>

Pomarańczowe mają wysoki priorytet, więc zacznij od nich.

Poprawiona wersja śledzi oznaczone nadajniki i odświeża wskaźnik 10 razy na sekundę. W lokalnym teście Luau pobliski nadajnik pojawiał się i znikał.

<p>
<picture>
  <source media="(max-width: 600px)" srcset="images/radar-pl-phone.svg">
  <img src="images/radar-pl.svg" width="100%" alt="Aktualizacje kierunku kamery w 600 klatkach: 600 przed zmianą, 100 po zmianie">
</picture>
</p>

**Radar wybrał ten sam cel we wszystkich 100 punktach porównania.** Test liczył wywołania w symulowanym środowisku Roblox. Żeby ocenić płynność i opóźnienie wskaźnika, powtórz tę samą trasę na tym samym urządzeniu i przy tych samych ustawieniach grafiki.

## Działa samo

Nie musisz znać żadnych poleceń. Poproś Claude o zmianę w grze, a rocore porówna projekt sprzed edycji i po niej:

1. Przed pierwszą edycją w sesji zapamiętuje, które wolne miejsca były w kodzie już wcześniej.
2. Po każdej edycji zgłasza tylko to, co ta edycja dodała. Gdy nie ma nic nowego, milczy.
3. Uruchamia też kod gry w symulowanym Robloksie, bez Studio, i porównuje pracę na klatkę, regularne przycięcia, ruch sieciowy i wycieki z początkiem sesji.
4. Jeśli przy końcu pracy zostaje nowy problem o wysokim priorytecie, raz prosi Claude, żeby go sprawdził.

Czyta przy tym tylko pliki na dysku i nie zmienia kodu. Wyłączysz to przez `ROCORE_GUARD=off`.

## Polecenia

Przydają się tylko wtedy, gdy chcesz mieć pewność.

| Polecenie | Po co |
| --- | --- |
| `/rocore:optimize` | Od czego zacząć, gdy gra się zacina |
| `/rocore:scan` | Co się powtarza i co dodały edycje |
| `/rocore:profile rehearse` | Najbardziej zajęty kod, pełniejszy serwer i koszt jednego kliknięcia, bez Studio |
| `/rocore:profile` | Czy jest szybciej niż przedtem |
| `/rocore:kit` | Gotowe moduły, np. pula obiektów |

Możesz też opisać problem własnymi słowami.

> Gra przycina się, gdy otwieram ekwipunek. Sprawdź, które operacje powtarzają się po otwarciu okna. Pokaż pliki i zaproponuj pomiar w Studio. Zostaw kod bez zmian.

<details>
<summary><strong>Jak czytać wyniki?</strong></summary>

- **High** wskazuje miejsce, które warto sprawdzić w pierwszej kolejności. Koszt w milisekundach wymaga pomiaru.
- **Via** pokazuje, skąd przyszło wywołanie. W raporcie HTML rozwiń wiersz, żeby zobaczyć pozostałe ścieżki.
- **UNKNOWN** oznacza, że trzeba ustalić np. pochodzenie sygnału lub częstotliwość jego wywołań.
- **HOLD** może oznaczać przekroczenie limitu, braki w analizie albo nieporównywalne pomiary. **CLEAR** dotyczy tylko sprawdzonego zakresu.
- **p95** to czas, w którym zmieściło się 95% próbek. Przy 60 FPS jedna klatka ma budżet około 16,67 ms. rocore stosuje 5% tolerancji, więc granica dla p95 wynosi 17,5 ms.

</details>

<details>
<summary><strong>Jak działa porównywanie zmian?</strong></summary>

rocore robi to sam przy edycjach wykonanych przez Claude Code. Zmiany z innego edytora zobaczy przy następnej edycji Claude albo gdy poprosisz o sprawdzenie. Po edycji skryptów bezpośrednio w Studio prosi Claude o skan Studio.

Jeśli chcesz stałego punktu odniesienia na dłużej niż jedną sesję, zapisz go w terminalu przez `guard --accept`. Każde kolejne `guard` porówna projekt z tym stanem. Ponowne użycie `--accept` zastępuje poprzedni punkt. Komenda `baseline` pozwala zachować kilka nazwanych porównań.

Do sprawdzenia skryptów osadzonych w plikach `.rbxl`, `.rbxm`, `.rbxlx` i `.rbxmx` użyj `scan --embedded`. Numer linii odnosi się do kodu wewnątrz skryptu.

[Przewodnik po terminalu](guide.md#guard-a-change)

</details>

## Razem z playermind

<p>
<a href="https://github.com/kinetixia/playermind/blob/main/docs/START-PL.md">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="images/together-still.webp">
  <img src="images/together.webp" width="100%" alt="Klockowy gracz rusza spod słupków klatek na żółtej płycie rocore, przeskakuje na różową płytę playermind i dochodzi do zielonej flagi">
</picture>
</a>
</p>

playermind przechodzi w Studio wybraną ścieżkę gracza. rocore sam znajduje ten test i dopisuje do niego pomiar płynności, więc widać, przy którym kroku gra zwalnia. Bez Studio obie wtyczki korzystają z jednego symulowanego przebiegu po każdej edycji: playermind mówi, co się zepsuło, a rocore, co zaczęło bardziej obciążać grę. Połączenie ze Studio było na razie sprawdzane tylko na symulacji.

**[Otwórz playermind](https://github.com/kinetixia/playermind/blob/main/docs/START-PL.md)** · [Scenariusze testów w Studio](https://github.com/kinetixia/playermind/blob/main/docs/STUDIO-TESTS-PL.md)

## Dalej

[Instalacja i aktualizacje](updates.md) · [Wszystkie polecenia](guide.md) · [Pomiary w Studio](timing.md) · [Moduły Luau](kit.md)

Te strony są po angielsku.
