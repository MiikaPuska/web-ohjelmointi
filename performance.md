# performance.md

## Etusivu (index.html)

| | Ennen | Jälkeen |
|---|---|---|
| Siirretty (arvio, pakattuna) | noin 44 kt | noin 15 kt |
| Tiedostot yhteensä (purettuna) | noin 60 kt | noin 31 kt |
| Pyynnöt | 4 | 4 |
| Lighthouse perf. | TÄYTÄ | TÄYTÄ |
| LCP | TÄYTÄ | TÄYTÄ |

Koot mittasin paikallisella palvelimella, ja siirretty koko on gzip-arvio. Lighthouse-luvut mittasin Chromen incognito-ikkunassa mobiilitilassa, välimuisti pois päältä.

## Mitä muutin
- Logo: 900×300 px PNG (36 kt) → 600×200 px WebP (6 kt). Sitä näytetään 300 px leveänä, joten 600 px riittää tarkoille näytöille.
- Logolle width ja height, jotta sivu ei hyppää latautuessaan.
- Rajapinnasta tulevat kansikuvat: loading="lazy", decoding="async" sekä varattu koko (2:3).
- prefers-reduced-motion huomioitu tyyleissä.
- Varasisällöt ilman JavaScriptiä: kirjaluettelossa ja toivelomakkeessa on vaihtoehtoinen tapa edetä.

## Mikä muutos teki suurimman eron
Logon pienentäminen. Se oli sivun suurin tiedosto, ja pieneni noin 36 kt:sta 6 kt:iin.

## Mikä ei auttanut tai ei ollut tarpeen
-