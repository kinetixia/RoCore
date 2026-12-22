<h1 align="center">RoCore</h1>

<p align="center">
  <strong>Sprawdź, co Twoja gra Roblox robi w każdej klatce.</strong><br>
  Znajdź kosztowne wywołania w Luau i porównaj płynność gry przed zmianą i po niej.
</p>

<p align="center">
  <a href="#instalacja"><strong>Instalacja</strong></a> &nbsp;·&nbsp;
  <a href="#przykład">Przykład</a> &nbsp;·&nbsp;
  <a href="#polecenia">Polecenia</a> &nbsp;·&nbsp;
  <a href="../README.md" lang="en">English</a>
</p>

## Instalacja

Zainstaluj **Node.js 20 lub nowszy**. Otwórz **Claude Code** w folderze projektu Roblox. Jeśli skrypty masz tylko w Studio, nie musisz ich eksportować. Otwórz grę w Studio, wejdź w **Assistant > ... > Settings > MCP Servers** i włącz **Enable Studio as MCP server**. W projekcie Rojo wtyczka wykorzysta mapowanie plików do śledzenia wywołań między skryptami.

```text
/plugin marketplace add kinetixia/RoCore
/plugin install rocore@rocore
```

Uruchom Claude Code ponownie i wpisz **`/rocore:scan`**. Przy każdym istotnym wyniku zobaczysz miejsce w kodzie i wskazówkę, co sprawdzić. Sam skan pozostawia kod gry bez zmian.

Poproś o raport HTML, a znajdziesz go w pliku `.rocore/reports/latest.html`. Jeśli wtyczka się nie uruchamia, wpisz `/mcp` i sprawdź połączenie z `rocore`.

## Przykład

**Dlaczego radar przeszukuje całą wyspę w każdej klatce?**

W [Beacon Island](../examples/README.md) RoCore wskazuje [linię 8 skryptu klienta](../examples/island/src/client/Radar.client.luau#L8). Zdarzenie `PreRender` uruchamia funkcję, która [przegląda wszystkie obiekty świata](../examples/island/src/shared/Radar.luau#L5) w poszukiwaniu najbliższego nadajnika. Klient wysyła też kierunek kamery w każdej klatce.

[Poprawiona wersja](../examples/revised/src/client/Radar.client.luau) śledzi oznaczone nadajniki i odświeża wskaźnik 10 razy na sekundę. W lokalnym teście Luau pobliski nadajnik pojawiał się i znikał.

```text
Aktualizacje kierunku kamery  ·  600 klatek

Przed   ██████████████████   600
Po      ███                  100
```

**Radar wybrał ten sam cel we wszystkich 100 punktach porównania.** Test liczył wywołania w symulowanym środowisku Roblox. Żeby ocenić płynność i opóźnienie wskaźnika, powtórz tę samą trasę na tym samym urządzeniu i przy tych samych ustawieniach grafiki.

## Działa samo

Nie musisz znać żadnych poleceń. Poproś Claude o zmianę w grze, a RoCore porówna projekt sprzed edycji i po niej:

1. Przed pierwszą edycją w sesji zapamiętuje, które wolne miejsca były w kodzie już wcześniej.
2. Po każdej edycji zgłasza tylko to, co ta edycja dodała. Gdy nie ma nic nowego, milczy.
3. Jeśli przy końcu pracy zostaje nowy problem o wysokim priorytecie, raz prosi Claude, żeby go sprawdził.

Czyta przy tym tylko pliki na dysku i nie zmienia kodu. Wyłączysz to przez `ROCORE_GUARD=off`.

Polecenia są dla pewności:

| Co chcesz sprawdzić? | Polecenie |
| --- | --- |
| Od czego zacząć, gdy gra się zacina? | `/rocore:optimize` |
| Które wywołania się powtarzają i co dodały ostatnie edycje? | `/rocore:scan` |
| Jak płynnie działa teraz gra w Studio i czy jest szybciej niż przedtem? | `/rocore:profile` |
| Czy jest gotowy moduł do puli obiektów, sprzątania lub tagów? | `/rocore:kit` |

Możesz też opisać problem własnymi słowami.

> Gra przycina się, gdy otwieram ekwipunek. Sprawdź, które operacje powtarzają się po otwarciu okna. Pokaż pliki i zaproponuj pomiar w Studio. Zostaw kod bez zmian.

<details>
<summary><strong>Jak czytać wyniki?</strong></summary>

- **High** wskazuje miejsce, które warto sprawdzić w pierwszej kolejności. Koszt w milisekundach wymaga pomiaru.
- **Via** pokazuje, skąd przyszło wywołanie. W raporcie HTML rozwiń wiersz, żeby zobaczyć pozostałe ścieżki.
- **UNKNOWN** oznacza, że trzeba ustalić np. pochodzenie sygnału lub częstotliwość jego wywołań.
- **HOLD** może oznaczać przekroczenie limitu, braki w analizie albo nieporównywalne pomiary. **CLEAR** dotyczy tylko sprawdzonego zakresu.
- **p95** to czas, w którym zmieściło się 95% próbek. Przy 60 FPS jedna klatka ma budżet około 16,67 ms. RoCore stosuje 5% tolerancji, więc granica dla p95 wynosi 17,5 ms.

</details>

<details>
<summary><strong>Jak działa porównywanie zmian?</strong></summary>

RoCore robi to sam przy edycjach wykonanych przez Claude Code. Zmiany z innego edytora zobaczy przy następnej edycji Claude albo gdy poprosisz o sprawdzenie. Po edycji skryptów bezpośrednio w Studio prosi Claude o skan Studio.

Jeśli chcesz stałego punktu odniesienia na dłużej niż jedną sesję, zapisz go w terminalu przez `guard --accept`. Każde kolejne `guard` porówna projekt z tym stanem. Ponowne użycie `--accept` zastępuje poprzedni punkt. Komenda `baseline` pozwala zachować kilka nazwanych porównań.

Do sprawdzenia skryptów osadzonych w plikach `.rbxlx` i `.rbxmx` użyj `scan --embedded`. Numer linii odnosi się do kodu wewnątrz skryptu. [Przewodnik po terminalu](guide.md#guard-a-change) zawiera pełne polecenia.

</details>

## Razem z PlayerMind

PlayerMind przechodzi w Studio wybraną ścieżkę gracza. RoCore sam znajduje ten test i dopisuje do niego pomiar płynności, więc widać, przy którym kroku gra zwalnia. [Scenariusze testów w Studio](https://github.com/kinetixia/PlayerMind/blob/main/docs/STUDIO-TESTS-PL.md) prowadzą przez test solo, multiplayer i mobile obiema wtyczkami.

## Dalej

[Instalacja i aktualizacje](updates.md) · [Wszystkie polecenia](guide.md) · [Pomiary w Studio](timing.md) · [Moduły Luau](kit.md) — dokumentacja angielska.

Jeśli po optymalizacji chcesz sprawdzić, czy gracz nadal widzi cel i może ukończyć zadanie, zobacz [PlayerMind po polsku](https://github.com/kinetixia/PlayerMind/blob/main/docs/START-PL.md).
