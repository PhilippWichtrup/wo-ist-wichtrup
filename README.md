# Wo ist Wichtrup

Fangspiel für den Unterricht mit Quizfragen aus beliebigen Fächern (Klasse 7 bis 13). Die Lehrkraft öffnet die Seite am Computer mit dem TFT und startet ein Spiel. Bis zu 12 Teams treten per QR-Code mit ihren iPads bei. Wichtrup (die Lehrkraft) spielt auf einem eigenen iPad.

- Spiel leiten: Startseite öffnen, „Neues Spiel am TFT starten“.
- Testmodus ohne Netzwerk: `?host=1&local=1` und die Beitritts-Links in weiteren Tabs desselben Browsers öffnen.
- Die Geräte verbinden sich direkt per WebRTC (PeerJS). Es gibt keinen eigenen Server; der TFT-Computer ist der Spielleiter.
- Rätsel-Bibliothek: In der Lobby unter „Bibliothek“ speichert die Lehrkraft Fragen und Regeln unter einem Namen und lädt sie beim nächsten Mal mit „Spielen“. Die Bibliothek liegt im Browser des TFT-Computers; „Exportieren“/„Importieren“ nimmt sie als JSON-Datei auf einen anderen Computer mit. Mit „Fragen ansehen“ klappt die Lehrkraft die Fragen eines Rätsels auf und löscht einzelne über den Papierkorb (mit „Rückgängig“).
