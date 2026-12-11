// Lauf-Ziele: drei zufällige Aufgaben pro Abfahrt, die mit jedem geschafften Ziel etwas schwerer werden.
// Geben Bonuspunkte und einen Grund, auch mal die Pipe, die Rails oder die XXL zu nehmen.

export type GoalKind = 'spin' | 'air' | 'grinds' | 'grindT' | 'pipeAirs' | 'xxl' | 'clean' | 'mult' | 'combo' | 'runScore' | 'speed' | 'noBail' | 'flakes';

export interface Goal {
  kind: GoalKind;
  target: number;
  text: string;
  reward: number;
  done: boolean;
  /** Fortschritt für Zähl-Ziele (z. B. 2 von 3 Rails) */
  count: number;
}

export interface LandInfo {
  degrees: number;
  air: number;
  kind: string;
  xxl: boolean;
  perfect: boolean;
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const REWARD = [300, 450, 650, 900, 1200];

/** Stufe 0..4 aus der Zahl der bisher geschafften Ziele. */
export const goalTier = (done: number) => Math.min(4, Math.floor(done / 5));

function make(kind: GoalKind, t: number): Goal {
  const pick = (a: number[]) => a[t];
  let target = 0, text = '', w = 1;
  switch (kind) {
    case 'spin': target = pick([360, 540, 720, 900, 1080]); text = `Land a ${target}`; w = 1.1; break;
    case 'air': target = pick([1.4, 1.7, 2.0, 2.3, 2.6]); text = `Get ${target.toFixed(1)} s of air in one jump`; break;
    case 'grinds': target = pick([2, 3, 4, 5, 6]); text = `Grind ${target} rails or boxes`; break;
    case 'grindT': target = pick([1.0, 1.3, 1.6, 1.9, 2.2]); text = `Grind ${target.toFixed(1)} s in one go`; break;
    case 'pipeAirs': target = pick([2, 3, 4, 5, 6]); text = `Boost ${target} airs out of a halfpipe`; break;
    case 'xxl': target = 1; text = 'Stomp the XXL kicker'; w = 1.3; break;
    case 'clean': target = pick([1, 2, 3, 4, 5]); text = target === 1 ? 'Land a clean trick' : `Land ${target} clean tricks`; break;
    case 'mult': target = pick([1.6, 1.9, 2.2, 2.5, 2.8]); text = `Build a ×${target} combo`; w = 1.1; break;
    case 'combo': target = pick([500, 900, 1500, 2400, 3600]); text = `Bank a combo worth ${fmt(target)}`; w = 1.2; break;
    case 'runScore': target = pick([2000, 3500, 5500, 8000, 11000]); text = `Score ${fmt(target)} this run`; break;
    case 'speed': target = pick([70, 76, 82, 88, 94]); text = `Hit ${target} km/h`; w = 0.8; break;
    case 'noBail': target = 1; text = 'Reach the finish without a bail'; w = 1.3; break;
    case 'flakes': target = pick([12, 20, 28, 36, 45]); text = `Collect ${target} snowflakes`; break;
  }
  return { kind, target, text, reward: Math.round((REWARD[t] * w) / 50) * 50, done: false, count: 0 };
}

export class RunGoals {
  list: Goal[] = [];
  onDone: (g: Goal) => void = () => {};
  private bailed = false;

  constructor(tier: number, rand: () => number) {
    const pool: GoalKind[] = ['spin', 'air', 'grinds', 'grindT', 'pipeAirs', 'clean', 'mult', 'combo', 'runScore', 'speed', 'noBail', 'flakes', 'flakes'];
    if (tier >= 1) pool.push('xxl');
    // höchstens ein reines Punkte-Ziel, damit die drei sich unterscheiden
    const scoreKinds: GoalKind[] = ['combo', 'runScore'];
    while (this.list.length < 3 && pool.length) {
      const i = Math.floor(rand() * pool.length);
      const k = pool.splice(i, 1)[0];
      if (this.list.some((g) => g.kind === k)) continue;
      if (scoreKinds.includes(k) && this.list.some((g) => scoreKinds.includes(g.kind))) continue;
      this.list.push(make(k, tier));
    }
  }

  private hit(g: Goal) {
    if (g.done) return;
    g.done = true;
    this.onDone(g);
  }

  private each(kind: GoalKind, fn: (g: Goal) => void) {
    for (const g of this.list) if (g.kind === kind && !g.done) fn(g);
  }

  land(l: LandInfo) {
    this.each('spin', (g) => l.degrees >= g.target && this.hit(g));
    this.each('air', (g) => l.air >= g.target && this.hit(g));
    this.each('xxl', (g) => l.xxl && this.hit(g));
    if (l.perfect) this.each('clean', (g) => ++g.count >= g.target && this.hit(g));
  }

  launch(kind: string) {
    if (kind === 'pipe') this.each('pipeAirs', (g) => ++g.count >= g.target && this.hit(g));
  }

  grind(seconds: number) {
    this.each('grinds', (g) => ++g.count >= g.target && this.hit(g));
    this.each('grindT', (g) => seconds >= g.target && this.hit(g));
  }

  mult(m: number) {
    this.each('mult', (g) => m >= g.target - 1e-6 && this.hit(g));
  }

  bank(gain: number, runPts: number) {
    this.each('combo', (g) => gain >= g.target && this.hit(g));
    this.each('runScore', (g) => runPts >= g.target && this.hit(g));
  }

  speed(kmh: number) {
    this.each('speed', (g) => kmh >= g.target && this.hit(g));
  }

  bail() {
    this.bailed = true;
  }

  flake() {
    this.each('flakes', (g) => ++g.count >= g.target && this.hit(g));
  }

  finish() {
    if (!this.bailed) this.each('noBail', (g) => this.hit(g));
  }

  /** Kurztext für Zähl-Ziele, z. B. "2/3". */
  static progress(g: Goal) {
    if (g.done) return '';
    if (g.kind === 'grinds' || g.kind === 'pipeAirs' || g.kind === 'flakes' || (g.kind === 'clean' && g.target > 1)) return `${g.count}/${g.target}`;
    return '';
  }
}
