// Nur im Test-Build (Artefakt, VITE_DEMO=1): ein erfundener Bestenlisten-Server im Browser. Erfundene Fahrer,
// vergebene Pokale (gestern Gold, dazu ein kleiner Verlauf) und die eigenen Läufe des Testers. Im Release-Build fällt
// alles weg (die Bedingung ist dort beim Bauen schon falsch).
import { dayKey, guestName } from './leaderboard';

if (import.meta.env.VITE_DEMO) {
  const BASE = ((import.meta.env.VITE_LB_URL as string | undefined) || '').replace(/\/+$/, '');
  const PUB = 'd3m0d3m0d3m0'.replace(/[^0-9a-f]/g, 'a');
  const NAMES = [
    'SnowCat', 'PowderPete', 'Fr0sty', 'RailQueen', 'nollie_nik', 'GapLord', 'Mika', 'BigAirBen', 'Yuki22', 'shredder',
    'IceIce', 'CorkKing', 'flake_fox', 'SlopeStyle', 'Tomo', 'BoxBandit', 'Lumi', 'Rider4821', 'AvaLanche', 'kickerkid',
    'Glacier', 'NoseGrab', 'Rider7310', 'Pistenpaul', 'Sora',
  ];
  // feste Zahlen, damit die Liste bei jedem Laden gleich aussieht
  const rnd = (i: number) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
  const riders = NAMES.map((name, i) => ({
    name,
    pub: (0x100000000000 + i * 7919).toString(16).slice(-12),
    day: Math.round(48210 * Math.pow(0.93, i) + rnd(i) * 400),
    week: Math.round(61200 * Math.pow(0.94, i) + rnd(i + 50) * 900),
    all: Math.round(88400 * Math.pow(0.95, i) + rnd(i + 90) * 1500),
    tr: { g: Math.max(0, 6 - i), s: Math.max(0, 8 - Math.abs(i - 4)), b: Math.max(0, 12 - Math.abs(i - 9)) },
  }));
  const day = () => dayKey(Date.now());
  const back = (n: number) => dayKey(Date.now() - n * 86400000);
  const resetIn = () => 86400000 - (Date.now() % 86400000);
  // eigene Läufe des Testers (im Speicher, je Seite neu)
  const me = { name: '', day: 0, week: 0, all: 0 };
  const myTr = { g: 1, s: 1, b: 2 };
  const list = [
    { day: back(1), tier: 1, rank: 2, score: 46120, n: 214 },
    { day: back(3), tier: 2, rank: 7, score: 31870, n: 198 },
    { day: back(4), tier: 3, rank: 15, score: 25410, n: 230 },
    { day: back(6), tier: 3, rank: 18, score: 22990, n: 187 },
  ];
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });

  const top = (period: string, mine: string) => {
    if (period === 'trophies') {
      const rows = riders.map((r) => ({ name: r.name, pub: r.pub, score: r.tr.g + r.tr.s + r.tr.b, tr: r.tr }));
      rows.push({ name: me.name || 'You', pub: PUB, score: myTr.g + myTr.s + myTr.b, tr: myTr });
      rows.sort((a, b) => b.tr.g - a.tr.g || b.tr.s - a.tr.s || b.tr.b - a.tr.b);
      const rank = rows.findIndex((r) => r.pub === PUB) + 1;
      return { top: rows.slice(0, 10), me: mine === PUB ? { rank, score: rows[rank - 1].score, tr: myTr } : null, period, key: '', api: 7 };
    }
    const k = (period === 'week' ? 'week' : period === 'all' ? 'all' : 'day') as 'day' | 'week' | 'all';
    const rows = riders.map((r) => ({ name: r.name, pub: r.pub, score: r[k], tr: r.tr }));
    if (me[k] > 0) rows.push({ name: me.name, pub: PUB, score: me[k], tr: myTr });
    rows.sort((a, b) => b.score - a.score);
    const rank = rows.findIndex((r) => r.pub === PUB) + 1;
    const out: Record<string, unknown> = { top: rows.slice(0, 10), me: mine === PUB && rank ? { rank, score: me[k], tr: myTr } : null, period, key: day(), api: 7 };
    if (k === 'day') {
      out.cuts = { g: 3, s: 10, b: 20, bRank: 20, n: rows.length + 180 };
      out.resetIn = resetIn();
    }
    return out;
  };

  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!BASE || !url.startsWith(BASE)) return real(input, init);
    await new Promise((r) => setTimeout(r, 120));
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, '');
    if (path.endsWith('/submit')) {
      const b = JSON.parse(String(init?.body || '{}')) as { pid?: string; score?: number };
      me.name = guestName(String(b.pid || ''));
      const s = Math.max(0, Number(b.score) || 0);
      me.day = Math.max(me.day, s);
      me.week = Math.max(me.week, s);
      me.all = Math.max(me.all, s);
      return json({ ok: true, pub: PUB, name: me.name });
    }
    if (path.endsWith('/top')) return json(top(u.searchParams.get('period') || 'day', u.searchParams.get('me') || ''));
    if (path.endsWith('/me')) {
      return json({ api: 7, tr: myTr, list, yesterday: list[0], streak: 1, closed: back(1), day: day(), resetIn: resetIn() });
    }
    if (path.endsWith('/ghosts')) return json({ ghosts: [] });
    return new Response('', { status: 204 });
  };
}
