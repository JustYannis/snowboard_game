<?php
// Einstellungen der Statistik-Seite. Als config.php speichern und ausfüllen.
// Diese Datei nie öffentlich teilen: sie enthält das Passwort und die Schlüssel für die Server.

return [
    // Passwort für die Anmeldung auf der Seite
    'password' => 'hier-ein-langes-passwort',

    // Zeitzone für Uhrzeiten und Tage
    'timezone' => 'Europe/Berlin',

    // Wie lange die Zahlen zwischengespeichert werden (Sekunden)
    'cache_seconds' => 60,

    // Die Spiele: Adresse des Bestenlisten-Servers und Schlüssel für /stats
    // (der Schlüssel muss zum Secret STATS_KEY des Workers passen)
    'games' => [
        'shred-park' => [
            'name' => 'Shred Park',
            'url' => 'https://shred-park-lb.shredpark.workers.dev',
            'key' => '',
        ],
        'shave-the-yeti' => [
            'name' => 'Shave the Yeti',
            'url' => 'https://shave-the-yeti-lb.shredpark.workers.dev',
            'key' => '',
        ],
    ],
];
