<?php
// Spiel-Statistik für Shred Park und Shave the Yeti.
// Holt die Zahlen von den Bestenlisten-Servern (Cloudflare Worker, GET /stats mit Schlüssel)
// und zeigt sie nach der Anmeldung an. Einstellungen: config.php (Vorlage: config.example.php).

declare(strict_types=1);

header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('Cache-Control: no-store');

$cfgFile = __DIR__ . '/config.php';
if (!is_file($cfgFile)) {
    page_simple('Einrichtung fehlt', '<p>Die Datei <code>config.php</code> fehlt. Kopiere <code>config.example.php</code> nach <code>config.php</code> und trage Passwort und Schlüssel ein.</p>');
}
$cfg = require $cfgFile;
date_default_timezone_set($cfg['timezone'] ?? 'Europe/Berlin');

$password = (string)($cfg['password'] ?? '');
if ($password === '' || $password === 'hier-ein-langes-passwort') {
    page_simple('Passwort fehlt', '<p>Bitte in <code>config.php</code> bei <code>password</code> ein eigenes Passwort eintragen.</p>');
}

// ---------- Anmeldung ----------
session_name('gamestats');
session_set_cookie_params([
    'httponly' => true,
    'samesite' => 'Strict',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
]);
session_start();

if (isset($_GET['logout'])) {
    $_SESSION = [];
    session_destroy();
    header('Location: ' . self_url());
    exit;
}

$loginError = false;
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && isset($_POST['password'])) {
    if (hash_equals(hash('sha256', $password), hash('sha256', (string)$_POST['password']))) {
        session_regenerate_id(true);
        $_SESSION['ok'] = true;
        header('Location: ' . self_url());
        exit;
    }
    sleep(2); // bremst Rateversuche
    $loginError = true;
}
if (empty($_SESSION['ok'])) {
    page_login($loginError);
}

// ---------- Daten ----------
$games = $cfg['games'] ?? [];
$gid = (string)($_GET['game'] ?? '');
if (!isset($games[$gid])) $gid = (string)array_key_first($games);
$game = $games[$gid];
$ttl = max(10, (int)($cfg['cache_seconds'] ?? 60));
$res = fetch_stats($gid, $game, $ttl, isset($_GET['refresh']));

$isYeti = $gid === 'shave-the-yeti';
$d = $res['data'];

// ---------- Hilfen ----------
function e($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function n($v): string { return number_format((float)$v, 0, ',', '.'); }
function compact_num(float $v): string {
    if ($v >= 1e9) return rtrim(rtrim(number_format($v / 1e9, 1, ',', '.'), '0'), ',') . ' Mrd.';
    if ($v >= 1e6) return rtrim(rtrim(number_format($v / 1e6, 1, ',', '.'), '0'), ',') . ' Mio.';
    if ($v >= 1e4) return rtrim(rtrim(number_format($v / 1e3, 1, ',', '.'), '0'), ',') . ' Tsd.';
    return n($v);
}
function weekday(int $ts): string { return ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][(int)date('w', $ts)]; }
function ago(int $ms, int $nowMs): string {
    if ($ms <= 0) return '–';
    $s = max(0, intdiv($nowMs - $ms, 1000));
    if ($s < 60) return 'gerade eben';
    if ($s < 3600) return 'vor ' . intdiv($s, 60) . ' Min.';
    if ($s < 86400) return 'vor ' . intdiv($s, 3600) . ' Std.';
    $ts = intdiv($ms, 1000);
    return weekday($ts) . ' ' . date('j.n., H:i', $ts);
}
function when(int $ms): string {
    if ($ms <= 0) return '–';
    $ts = intdiv($ms, 1000);
    return weekday($ts) . ' ' . date('j.n., H:i', $ts);
}
function self_url(array $q = []): string {
    $path = strtok($_SERVER['REQUEST_URI'] ?? '/', '?') ?: '/';
    return $path . ($q ? '?' . http_build_query($q) : '');
}
function nice_max(float $v): float {
    if ($v <= 4) return 4;
    $p = 10 ** floor(log10($v));
    // runde Obergrenze, deren Hälfte auch eine ganze Zahl ist (keine 12,5 an der Achse)
    foreach ([1, 2, 3, 4, 5, 6, 8, 10] as $m) {
        $top = $m * $p;
        if ($top >= $v && fmod($top / 2, 1.0) == 0.0) return $top;
    }
    return 10 * $p;
}

/** Zahlen holen (mit Zwischenspeicher, damit die Datenbank geschont wird) */
function fetch_stats(string $gid, array $game, int $ttl, bool $force): array {
    $file = rtrim(sys_get_temp_dir(), '/\\') . '/gamestats-' . sha1($gid . '|' . ($game['url'] ?? '')) . '.json';
    $cached = is_file($file) ? json_decode((string)@file_get_contents($file), true) : null;
    if (!$force && $cached && time() - (int)$cached['at'] < $ttl) return ['data' => $cached['data'], 'at' => (int)$cached['at'], 'error' => null];

    $url = rtrim((string)($game['url'] ?? ''), '/') . '/stats';
    $key = (string)($game['key'] ?? '');
    $body = null; $code = 0; $err = null;
    if ($key === '') {
        $err = 'Kein Schlüssel in config.php eingetragen.';
    } elseif (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_HTTPHEADER => ['x-stats-key: ' . $key, 'accept: application/json'],
            CURLOPT_USERAGENT => 'game-stats-dashboard',
        ]);
        $body = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($body === false) $err = 'Server nicht erreichbar (' . curl_error($ch) . ').';
        curl_close($ch);
    } else {
        $ctx = stream_context_create(['http' => [
            'method' => 'GET',
            'header' => "x-stats-key: $key\r\naccept: application/json\r\nuser-agent: game-stats-dashboard\r\n",
            'timeout' => 8,
            'ignore_errors' => true,
        ]]);
        $body = @file_get_contents($url, false, $ctx);
        if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) $code = (int)$m[1];
        if ($body === false) $err = 'Server nicht erreichbar.';
    }
    if (!$err && $code === 403) $err = 'Der Server lehnt den Schlüssel ab (HTTP 403). Stimmt der Schlüssel in config.php?';
    elseif (!$err && $code !== 200) $err = 'Der Server antwortet mit HTTP ' . $code . '.';
    $data = $err ? null : json_decode((string)$body, true);
    if (!$err && !is_array($data)) $err = 'Die Antwort des Servers war nicht lesbar.';

    if ($err) {
        // lieber alte Zahlen zeigen als gar keine
        return $cached ? ['data' => $cached['data'], 'at' => (int)$cached['at'], 'error' => $err . ' Angezeigt wird der letzte Stand.'] : ['data' => null, 'at' => 0, 'error' => $err];
    }
    @file_put_contents($file, json_encode(['at' => time(), 'data' => $data]), LOCK_EX);
    @chmod($file, 0600);
    return ['data' => $data, 'at' => time(), 'error' => null];
}

/**
 * Säulendiagramm als HTML: $bars = [['v' => Zahl, 'label' => Achsentext|null, 'tip' => Text, 'partial' => bool, 'none' => bool]]
 */
function bar_chart(array $bars, string $title, string $unit, string $cls = ''): string {
    $max = 0;
    foreach ($bars as $b) $max = max($max, (float)$b['v']);
    $top = nice_max($max);
    $ticks = [0, $top / 2, $top];
    $h = '<figure class="chart ' . $cls . '" aria-label="' . e($title) . '"><div class="plot">';
    $h .= '<div class="grid">';
    foreach (array_reverse($ticks) as $t) $h .= '<div class="gl"><span>' . e(compact_num($t)) . '</span></div>';
    $h .= '</div><div class="bars" style="--n:' . count($bars) . '">';
    foreach ($bars as $b) {
        $pct = $top > 0 ? round((float)$b['v'] / $top * 100, 2) : 0;
        $cls = 'bar' . (!empty($b['partial']) ? ' partial' : '') . (!empty($b['none']) ? ' none' : '');
        $h .= '<div class="' . $cls . '" tabindex="0" data-tip="' . e($b['tip']) . '"><i style="height:' . $pct . '%"></i></div>';
    }
    $h .= '</div></div><div class="xaxis" style="--n:' . count($bars) . '">';
    foreach ($bars as $b) $h .= '<span' . (!empty($b['minor']) ? ' class="minor"' : '') . '>' . ($b['label'] !== null ? '<b>' . e($b['label']) . '</b>' : '') . '</span>';
    $h .= '</div>';
    // Tabellenansicht für alle, die keine Diagramme sehen oder Zahlen kopieren wollen
    $h .= '<details class="as-table"><summary>Als Tabelle</summary><table><thead><tr><th>Zeitraum</th><th class="num">' . e($unit) . '</th></tr></thead><tbody>';
    foreach (array_reverse($bars) as $b) {
        if (!empty($b['none'])) continue;
        $h .= '<tr><td>' . e(explode(' · ', $b['tip'])[0]) . '</td><td class="num">' . n($b['v']) . '</td></tr>';
    }
    $h .= '</tbody></table></details></figure>';
    return $h;
}

// ---------- Auswertung ----------
$view = null;
if ($d) {
    $nowMs = (int)$d['now'];
    $hourNow = intdiv($nowMs, 3600000);
    $since = isset($d['tracking_since']) ? (int)$d['tracking_since'] : 0;
    $sinceH = $since ? intdiv($since, 3600000) : $hourNow + 1;
    $byH = [];
    foreach ($d['hours'] as $r) $byH[(int)$r['h']] = $r;

    // letzte 48 Stunden
    $hourBars = [];
    $sum24 = ['subs' => 0, 'amount' => 0, 'newp' => 0];
    for ($h = $hourNow - 47; $h <= $hourNow; $h++) {
        $r = $byH[$h] ?? ['players' => 0, 'newp' => 0, 'subs' => 0, 'amount' => 0];
        $ts = $h * 3600;
        if ($h > $hourNow - 24) foreach ($sum24 as $k => $_) $sum24[$k] += (int)$r[$k];
        $tip = weekday($ts) . ' ' . date('j.n., H', $ts) . '–' . date('H', $ts + 3600) . ' Uhr';
        $none = $h < $sinceH;
        if ($none) $tip .= ' · noch nicht gezählt';
        else {
            $tip .= ' · ' . n($r['players']) . ' Spieler · ' . n($r['newp']) . ' neu';
            $tip .= $isYeti ? ' · ' . n($r['amount']) . ' Münzen verdient' : ' · ' . n($r['subs']) . ' Läufe';
            if ($h === $hourNow) $tip .= ' · laufende Stunde';
        }
        $hh = (int)date('G', $ts);
        $hourBars[] = [
            'v' => (int)$r['players'],
            'label' => $hh % 6 === 0 ? ($hh === 0 ? weekday($ts) . ' ' . date('j.n.', $ts) : date('H', $ts) . ' Uhr') : null,
            'tip' => $tip,
            'partial' => $h === $hourNow,
            'none' => $none,
            'minor' => $hh % 12 !== 0, // am Handy nur alle 12 Stunden beschriften
        ];
    }

    // letzte 14 Tage (Ortszeit)
    $days = [];
    $today = strtotime('today');
    for ($i = 13; $i >= 0; $i--) {
        $ts = strtotime("-$i days", $today);
        $days[date('Y-m-d', $ts)] = ['ts' => $ts, 'subs' => 0, 'amount' => 0, 'newp' => 0, 'any' => false];
    }
    foreach ($byH as $h => $r) {
        $k = date('Y-m-d', $h * 3600);
        if (!isset($days[$k])) continue;
        $days[$k]['subs'] += (int)$r['subs'];
        $days[$k]['amount'] += (int)$r['amount'];
        $days[$k]['newp'] += (int)$r['newp'];
    }
    $dayBars = [];
    $sinceDay = $since ? strtotime(date('Y-m-d', intdiv($since, 1000))) : PHP_INT_MAX;
    foreach ($days as $k => $day) {
        $v = $isYeti ? $day['amount'] : $day['subs'];
        $none = $day['ts'] < $sinceDay;
        $tip = weekday($day['ts']) . ' ' . date('j.n.', $day['ts']);
        if ($none) $tip .= ' · noch nicht gezählt';
        else {
            $tip .= $isYeti ? ' · ' . n($v) . ' Münzen verdient' : ' · ' . n($v) . ' Läufe';
            $tip .= ' · ' . n($day['newp']) . ' neue Spieler';
            if ($day['ts'] === $today) $tip .= ' · heute, läuft noch';
        }
        $dayBars[] = ['v' => $v, 'label' => weekday($day['ts']) . ' ' . date('j.', $day['ts']), 'tip' => $tip, 'partial' => $day['ts'] === $today, 'none' => $none, 'minor' => (count($dayBars) % 2) === 0];
    }

    // Trichter: wie viele Geräte erreichen welchen Schritt (heute und letzte 7 Tage, UTC-Tage)
    $steps = $isYeti
        ? ['open' => 'Spiel geöffnet', 'play' => 'Angefangen zu rasieren', 'sale1' => 'Erster Verkauf', 'buy1' => 'Erstes Upgrade gekauft', 't5' => '5 Minuten gespielt', 'sale10' => '10 Verkäufe', 't15' => '15 Minuten gespielt', 'wake1' => 'Yeti 1 geweckt', 'map2' => 'Autumn Woods betreten', 't30' => '30 Minuten gespielt', 'wake2' => 'Yeti 2 geweckt', 'map3' => 'Crystal Cave betreten', 'wake3' => 'Yeti 3 geweckt']
        : ['open' => 'Spiel geöffnet', 'play' => 'Losgefahren', 'run1' => 'Erster Lauf im Ziel', 'run3' => '3 Läufe', 't5' => '5 Minuten gespielt', 'run10' => '10 Läufe', 't15' => '15 Minuten gespielt', 't30' => '30 Minuten gespielt'];
    $todayKey = gmdate('Y-m-d', intdiv($nowMs, 1000));
    $weekFrom = gmdate('Y-m-d', intdiv($nowMs, 1000) - 6 * 86400);
    $fToday = []; $fWeek = []; $backDays = [];
    foreach ($d['funnel'] ?? [] as $r) {
        $k = (string)$r['ev']; $n = (int)$r['n']; $day = (string)$r['day'];
        if ($k === 'back') { $backDays[$day] = $n; }
        if ($day === $todayKey) $fToday[$k] = ($fToday[$k] ?? 0) + $n;
        if ($day >= $weekFrom) $fWeek[$k] = ($fWeek[$k] ?? 0) + $n;
    }
    $funnel = compact('steps', 'fToday', 'fWeek', 'backDays', 'todayKey', 'weekFrom');

    $view = compact('nowMs', 'since', 'hourBars', 'dayBars', 'sum24', 'funnel');
}

$updated = $res['at'] ? date('H:i', $res['at']) : '–';
?><!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title><?= e($game['name']) ?> · Statistik</title>
<link rel="stylesheet" href="assets/style.css?v=1">
</head>
<body data-game="<?= e($gid) ?>">
<header class="top">
  <div class="wrap top-in">
    <span class="brand">Spiel-Statistik</span>
    <nav class="games" aria-label="Spiel wählen">
      <?php foreach ($games as $k => $g): ?>
        <a href="<?= e(self_url(['game' => $k])) ?>" data-g="<?= e($k) ?>"<?= $k === $gid ? ' aria-current="page"' : '' ?>><?= e($g['name']) ?></a>
      <?php endforeach; ?>
    </nav>
    <div class="meta">
      <span>Stand <?= e($updated) ?> Uhr</span>
      <a href="<?= e(self_url(['game' => $gid, 'refresh' => 1])) ?>">Aktualisieren</a>
      <a href="<?= e(self_url(['logout' => 1])) ?>">Abmelden</a>
    </div>
  </div>
</header>

<main class="wrap">
<?php if ($res['error']): ?>
  <p class="notice" role="alert"><?= e($res['error']) ?></p>
<?php endif; ?>

<?php if ($d && $view): $t = $d['totals']; $a = $d['active']; ?>
  <section class="kpis" aria-label="Kennzahlen">
    <div class="hero">
      <div class="label">Aktiv in der letzten Stunde</div>
      <div class="value"><?= n($a['h1']) ?></div>
      <div class="sub"><?= n($a['h24']) ?> in 24 Stunden · <?= n($a['d7']) ?> in 7 Tagen</div>
    </div>
    <dl class="stats">
      <div><dt>Neu, 24 h</dt><dd><?= n($a['new24']) ?></dd></div>
      <?php if ($isYeti): ?>
        <div><dt>Verdient, 24 h</dt><dd><?= e(compact_num($view['sum24']['amount'])) ?></dd></div>
        <div><dt>Spieler gesamt</dt><dd><?= n($t['players']) ?></dd><dd class="note"><?= n($t['cg']) ?> mit CG-Konto</dd></div>
        <div><dt>Verdient gesamt</dt><dd><?= e(compact_num((float)$t['earned'])) ?></dd></div>
        <div><dt>Höchstes Yeti-Level</dt><dd><?= n($t['max_level']) ?></dd><dd class="note"><?= n($t['reborn']) ?> mit Rebirth</dd></div>
      <?php else: ?>
        <div><dt>Läufe, 24 h</dt><dd><?= n($view['sum24']['subs']) ?></dd></div>
        <div><dt>Spieler gesamt</dt><dd><?= n($t['players']) ?></dd><dd class="note"><?= n($t['cg']) ?> mit CG-Konto</dd></div>
        <div><dt>Läufe gesamt</dt><dd><?= n($t['runs']) ?></dd><dd class="note"><?= $t['players'] > 0 ? number_format($t['runs'] / $t['players'], 1, ',', '.') : '0' ?> pro Spieler</dd></div>
        <div><dt>Bester Lauf</dt><dd><?= n($t['best']) ?></dd></div>
      <?php endif; ?>
    </dl>
  </section>

  <?php $f = $view['funnel']; $base = max(1, (int)($f['fWeek']['open'] ?? 0)); $baseT = max(1, (int)($f['fToday']['open'] ?? 0)); ?>
  <section class="block funnel">
    <h2>Wo hören die Spieler auf? <span>neue Geräte, letzte 7 Tage</span></h2>
    <?php if (empty($f['fWeek'])): ?>
      <p class="empty">Noch keine Daten. Gezählt wird ab dem Spiel-Update mit dem Zähler.</p>
    <?php else: ?>
    <table class="steps">
      <thead><tr><th>Schritt</th><th class="bar-col"><span class="sr">Anteil</span></th><th class="num">7 Tage</th><th class="num">Anteil</th><th class="num">Heute</th></tr></thead>
      <tbody>
      <?php foreach ($f['steps'] as $k => $label): $n = (int)($f['fWeek'][$k] ?? 0); $pct = min(100, $n / $base * 100); $nt = (int)($f['fToday'][$k] ?? 0); ?>
        <tr>
          <td><?= e($label) ?></td>
          <td class="bar-col"><div class="hbar" title="<?= e(number_format($pct, 0, ',', '.')) ?> % von „Spiel geöffnet“"><i style="width:<?= round($pct, 1) ?>%"></i></div></td>
          <td class="num"><?= n($n) ?></td>
          <td class="num"><?= $k === 'open' ? '100&nbsp;%' : e(number_format($pct, 0, ',', '.')) . '&nbsp;%' ?></td>
          <td class="num muted"><?= n($nt) ?></td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
    <p class="foot">Jedes Gerät zählt pro Schritt nur einmal. Spieler, die das Spiel schon vor dem Zähler hatten, sind nicht dabei.
      Wiedergekommen an einem anderen Tag: <b><?= n($f['backDays'][$f['todayKey']] ?? 0) ?></b> heute, <b><?= n(array_sum(array_filter($f['backDays'], fn($v, $day) => $day >= $f['weekFrom'], ARRAY_FILTER_USE_BOTH))) ?></b> in 7 Tagen.</p>
    <?php endif; ?>
  </section>

  <section class="block">
    <h2>Aktive Spieler pro Stunde <span>letzte 48 Stunden</span></h2>
    <?= bar_chart($view['hourBars'], 'Aktive Spieler pro Stunde, letzte 48 Stunden', 'Spieler') ?>
  </section>

  <section class="block">
    <h2><?= $isYeti ? 'Verdiente Münzen pro Tag' : 'Läufe pro Tag' ?> <span>letzte 14 Tage</span></h2>
    <?= bar_chart($view['dayBars'], $isYeti ? 'Verdiente Münzen pro Tag' : 'Läufe pro Tag', $isYeti ? 'Münzen' : 'Läufe', 'chart-days') ?>
  </section>
  <?php if ($view['since']): ?>
    <p class="foot">Stunden, Tage und neue Spieler werden seit <?= e(when($view['since'])) ?> Uhr gezählt. Davor gibt es nur die Spielerliste.</p>
  <?php endif; ?>

  <div class="tables">
    <section class="block">
      <h2>Zuletzt aktiv</h2>
      <table class="list">
        <thead><tr><th>Spieler</th><th class="num"><?= $isYeti ? 'Verdient' : 'Bester Lauf' ?></th><th class="num"><?= $isYeti ? 'Level' : 'Läufe' ?></th><th class="num">Zuletzt</th></tr></thead>
        <tbody>
        <?php foreach ($d['recent'] as $r): ?>
          <tr>
            <td><?= e($r['name']) ?><?php if ($r['cg']): ?> <abbr class="tag" title="Mit CrazyGames-Konto angemeldet">CG</abbr><?php endif; ?><?php if ((int)$r['first_ts'] > $view['nowMs'] - 86400000): ?> <span class="tag new" title="Zum ersten Mal dabei: <?= e(when((int)$r['first_ts'])) ?>">neu</span><?php endif; ?></td>
            <td class="num"><?= n($r['score']) ?></td>
            <td class="num"><?= n($isYeti ? $r['level'] : $r['runs']) ?></td>
            <td class="num ago" title="<?= e(when((int)$r['last_ts'])) ?>"><?= e(ago((int)$r['last_ts'], $view['nowMs'])) ?></td>
          </tr>
        <?php endforeach; ?>
        <?php if (!$d['recent']): ?><tr><td colspan="4" class="empty">Noch niemand gespielt.</td></tr><?php endif; ?>
        </tbody>
      </table>
    </section>

    <section class="block">
      <h2>Bestenliste <span>gesamt</span></h2>
      <table class="list">
        <thead><tr><th class="rk">#</th><th>Spieler</th><th class="num"><?= $isYeti ? 'Verdient' : 'Punkte' ?></th><th class="num">Zuletzt</th></tr></thead>
        <tbody>
        <?php foreach ($d['top'] as $i => $r): ?>
          <tr>
            <td class="rk"><?= $i + 1 ?></td>
            <td><?= e($r['name']) ?><?php if ($r['cg']): ?> <abbr class="tag" title="Mit CrazyGames-Konto angemeldet">CG</abbr><?php endif; ?></td>
            <td class="num"><?= n($r['score']) ?></td>
            <td class="num ago" title="<?= e(when((int)$r['last_ts'])) ?>"><?= e(ago((int)$r['last_ts'], $view['nowMs'])) ?></td>
          </tr>
        <?php endforeach; ?>
        <?php if (!$d['top']): ?><tr><td colspan="4" class="empty">Noch keine Einträge.</td></tr><?php endif; ?>
        </tbody>
      </table>
    </section>
  </div>
<?php endif; ?>
</main>
<div id="tip" role="tooltip" hidden></div>
<script src="assets/app.js?v=1" defer></script>
</body>
</html>
<?php

function page_simple(string $title, string $html): void {
    http_response_code(200);
    echo '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">';
    echo '<title>' . htmlspecialchars($title) . '</title><link rel="stylesheet" href="assets/style.css?v=1"></head><body class="center"><main class="card"><h1>' . htmlspecialchars($title) . '</h1>' . $html . '</main></body></html>';
    exit;
}

function page_login(bool $error): void {
    echo '<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">';
    echo '<title>Anmelden · Spiel-Statistik</title><link rel="stylesheet" href="assets/style.css?v=1"></head><body class="center">';
    echo '<main class="card"><h1>Spiel-Statistik</h1><form method="post" action="' . htmlspecialchars(self_url()) . '">';
    echo '<label for="pw">Passwort</label><input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>';
    if ($error) echo '<p class="error" role="alert">Das Passwort stimmt nicht.</p>';
    echo '<button type="submit">Anmelden</button></form></main></body></html>';
    exit;
}
