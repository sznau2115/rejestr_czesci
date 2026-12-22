# Rejestr części komputerowych (PWA)

**Działająca aplikacja:** https://TWOJ-LOGIN.github.io/NAZWA-REPO/  ← wpisz swój link po wdrożeniu

## Funkcje
- dodawanie, edycja i usuwanie części (z cofnięciem), 
- wyszukiwanie, filtr po kategorii, sortowanie, łączna wartość,
- przypomnienie o kończącej się gwarancji (30 dni),
- eksport CSV i JSON, wczytywanie kopii,
- działanie offline (Service Worker + Cache Storage), dane w IndexedDB,
- instalacja jako PWA, jasny i ciemny motyw,
- synchronizacja między urządzeniami (tylko z `server.js`).

## Wdrożenie

### GitHub Pages (bez synchronizacji)
1. Utwórz publiczne repozytorium i wrzuć do niego zawartość tego folderu (`index.html` w głównym katalogu).
2. Settings → Pages → Deploy from a branch → `main`, `/ (root)`.
3. Po chwili aplikacja będzie pod `https://LOGIN.github.io/REPO/`. Wpisz ten link na górze README.

Netlify, Vercel i Firebase Hosting: wystarczy wgrać ten sam folder, bez budowania.

### Render / VPS (z synchronizacją)
- Render: New → Web Service → repozytorium, Start Command: `npm start`.
- VPS: `node server.js` za serwerem z HTTPS (np. Caddy lub nginx).
- Serwer nie ma logowania, więc nie zapisuj w nim prawdziwych, wrażliwych danych.
- Darmowy Render kasuje pliki po restarcie; urządzenie, które ma dane, wyśle je ponownie przy synchronizacji.

HTTPS jest wymagany, bo bez niego Service Worker nie działa (wyjątek: `localhost`).

## Uruchomienie lokalne
Rozpakuj ZIP i otwórz `index.html` (podstawowe funkcje). Offline przez Service Worker i instalacja PWA wymagają `npm start` i adresu http://localhost:3000 albo hostingu z HTTPS.

## Testy (na wdrożonej wersji)
1. DevTools → Application → Service Workers: status „activated and is running”.
2. Application → Cache Storage → `rejestr-czesci-v2`: HTML, CSS, JS, czcionki, ikony.
3. Dodaj część, potem Network → Offline i odśwież: aplikacja i dane są widoczne.
4. Offline dodaj, edytuj i usuń część.
5. Wróć online: z `server.js` znaczniki „Czeka na synchronizację” znikają; na GitHub Pages dane zostają lokalnie.
6. Zainstaluj (przycisk „Zainstaluj” lub menu przeglądarki; iPhone: Udostępnij → Do ekranu początkowego) i przetestuj offline.

## Aktualizacje
Po zmianie dowolnego pliku zwiększ `VERSION` w `sw.js` (np. `v3`). Aplikacja pokaże przycisk „Odśwież”.
