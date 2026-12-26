# Wo ist Wichtrup

Fangspiel für den Unterricht mit Quizfragen aus beliebigen Fächern (Klasse 7 bis 13). Die Lehrkraft öffnet die Seite am Computer mit dem TFT und startet ein Spiel. Bis zu 12 Teams treten per QR-Code mit ihren iPads bei. Wichtrup (die Lehrkraft) spielt auf einem eigenen iPad.

- Spiel leiten: Startseite öffnen, „Neues Spiel am TFT starten“.
- Mitgelieferte Kataloge: „Allgemeinwissen 1“ bis „Allgemeinwissen 5“ (je 30 Fragen Klasse 8, je 6 aus Politik, Geschichte, Musik, Naturwissenschaft, Erdkunde) sowie „Physik Klasse 5 · Rätsel 1“ bis „Physik Klasse 12 · Rätsel 3“ (je 30 Fragen, orientiert am Kernlehrplan NRW) stehen in `js/catalogs.js` und landen automatisch in der Bibliothek. Nach Änderungen an den Fragen `LIB_CATALOGS_VERSION` erhöhen.
- Testmodus ohne Netzwerk: `?host=1&local=1` und die Beitritts-Links in weiteren Tabs desselben Browsers öffnen.
- Die Geräte verbinden sich direkt per WebRTC (PeerJS). Es gibt keinen eigenen Server; der TFT-Computer ist der Spielleiter.
- Rätsel-Bibliothek: In der Lobby unter „Bibliothek“ speichert die Lehrkraft Fragen und Regeln unter einem Namen und lädt sie beim nächsten Mal mit „Spielen“. Die Bibliothek liegt im Browser des TFT-Computers; „Exportieren“/„Importieren“ nimmt sie als JSON-Datei auf einen anderen Computer mit. Mit „Fragen ansehen“ klappt die Lehrkraft die Fragen eines Rätsels auf und löscht einzelne über den Papierkorb (mit „Rückgängig“).
