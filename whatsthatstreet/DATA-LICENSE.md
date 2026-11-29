# Lizenzen der Daten

Der **Code** dieses Projekts steht unter der [MIT-Lizenz](LICENSE). Für die **Daten** im Ordner `data/` gelten andere Bedingungen, je nach Herkunft. Eine Datei mit den Texten der Wikipedia steht unter einer Copyleft-Lizenz (CC BY-SA 4.0); das betrifft nur diese Datei, nicht den Code.

| Datei | Herkunft | Lizenz |
| --- | --- | --- |
| `data/streets.json`, `data/crossings.json` | [Detailnetz Berlin](https://gdi.berlin.de/services/wfs/detailnetz), Senatsverwaltung für Mobilität, Verkehr, Klimaschutz und Umwelt Berlin | [Datenlizenz Deutschland – Zero – Version 2.0](https://www.govdata.de/dl-de/zero-2-0): keine Auflagen. Die Aufbereitung (Filtern, Gruppieren, Vereinfachen) stellen wir unter dieselben Bedingungen. |
| `data/origins.json` | [Wikidata](https://www.wikidata.org), Eigenschaft "benannt nach" (P138) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/deed.de): keine Auflagen. Die Zuordnung zu unseren Straßen stellen wir ebenfalls unter CC0. |
| `data/origin_texts.json` | [Deutschsprachige Wikipedia](https://de.wikipedia.org), Listen "Liste der Straßen und Plätze in Berlin-…" (Spalte "Namensherkunft") | **[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.de)**, siehe unten |

## Texte aus der Wikipedia (`data/origin_texts.json`)

Die Datei enthält Auszüge aus Artikeln der deutschsprachigen Wikipedia. Diese stehen unter der Lizenz **Creative Commons Namensnennung – Weitergabe unter gleichen Bedingungen 4.0 (CC BY-SA 4.0)**. Das gilt auch für die Datei selbst.

- **Quelle und Autoren:** Die Datei nennt unter `pages` die Titel der 93 Listen und die Versionsnummern, aus denen die Texte stammen. Die Autorenlisten stehen in der Versionsgeschichte der jeweiligen Seite. Die App zeigt zu jedem Text die Quelle samt Links zu Seite, Autoren und Lizenz.
- **Änderungen:** Aus den Listen wurde nur die Spalte "Namensherkunft" entnommen. Fußnoten und Wiki-Auszeichnungen wurden entfernt, die Texte auf etwa 240 Zeichen gekürzt und in Name und Beschreibung geteilt.
- **Weitergabe:** Wer diese Datei oder daraus abgeleitete Texte weitergibt oder verändert, muss die Quelle nennen, auf die Lizenz verweisen, Änderungen kenntlich machen und das Ergebnis unter CC BY-SA 4.0 (oder einer kompatiblen Lizenz) veröffentlichen.
- **Abgrenzung:** Die Copyleft-Bedingung gilt für diese Datei und Bearbeitungen ihrer Texte. Der Code der App (MIT) ist ein getrenntes Werk und davon nicht erfasst. Die App liest die Datei zur Laufzeit.

Dieser Hinweis ist eine praktische Zusammenfassung und keine Rechtsberatung. Maßgeblich sind die Lizenztexte.

## Weitere Quellen, die nicht im Repository liegen

- **Karte:** Kartendaten © OpenStreetMap-Mitwirkende ([ODbL](https://opendatacommons.org/licenses/odbl/)), Vektorkacheln und Stil von [OpenFreeMap](https://openfreemap.org) ([OpenMapTiles](https://openmaptiles.org)). Die App lädt sie zur Laufzeit und zeigt die Quellenangabe auf der Karte.
- **Bibliotheken:** Leaflet (BSD-2-Clause), MapLibre GL JS (BSD-3-Clause), maplibre-gl-leaflet (ISC). Sie werden zur Laufzeit von einem CDN geladen.
