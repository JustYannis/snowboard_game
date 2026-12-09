// Steuerung: A/D oder Pfeile lenken, Leertaste halten/loslassen springt.
// Handy: linke Hälfte ziehen = lenken, rechte Hälfte drücken = Sprung-Taste.

export class Input {
  enabled = false;
  touchUsed = false;
  private keys = new Set<string>();
  private steerTouch = 0;
  private steerId: number | null = null;
  private steerX = 0;
  private holdIds = new Set<number>();
  private mouseHold = false;

  constructor(layer: HTMLElement, private pad: HTMLElement, private knob: HTMLElement, private jumpBtn: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(k);
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.reset());

    layer.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse') {
        if (e.button === 0) this.mouseHold = true;
        return;
      }
      this.touchUsed = true;
      e.preventDefault();
      layer.setPointerCapture(e.pointerId);
      if (e.clientX < window.innerWidth * 0.5 && this.steerId === null) {
        this.steerId = e.pointerId;
        this.steerX = e.clientX;
        this.steerTouch = 0;
        this.pad.style.left = `${e.clientX}px`;
        this.pad.style.top = `${e.clientY}px`;
        this.pad.classList.add('on');
        this.knob.style.transform = 'translate(-50%, -50%)';
      } else {
        this.holdIds.add(e.pointerId);
        this.jumpBtn.classList.add('down');
      }
    });
    layer.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.steerId) return;
      const dx = e.clientX - this.steerX;
      const max = 58;
      const c = Math.max(-max, Math.min(max, dx));
      this.steerTouch = c / max;
      // Ankerpunkt wandert mit, wenn man weit zieht
      if (Math.abs(dx) > max) this.steerX = e.clientX - Math.sign(dx) * max;
      this.knob.style.transform = `translate(calc(-50% + ${c}px), -50%)`;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        this.mouseHold = false;
        return;
      }
      if (e.pointerId === this.steerId) {
        this.steerId = null;
        this.steerTouch = 0;
        this.pad.classList.remove('on');
      }
      if (this.holdIds.delete(e.pointerId) && this.holdIds.size === 0) this.jumpBtn.classList.remove('down');
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
    window.addEventListener('mouseup', () => (this.mouseHold = false));
  }

  get steer() {
    if (!this.enabled) return 0;
    let s = this.steerTouch;
    const k = this.keys;
    if (k.has('a') || k.has('arrowleft') || k.has('q')) s -= 1;
    if (k.has('d') || k.has('arrowright')) s += 1;
    return Math.max(-1, Math.min(1, s));
  }

  get hold() {
    if (!this.enabled) return false;
    const k = this.keys;
    return k.has(' ') || k.has('w') || k.has('arrowup') || k.has('z') || this.mouseHold || this.holdIds.size > 0;
  }

  get brake() {
    if (!this.enabled) return false;
    return this.keys.has('s') || this.keys.has('arrowdown');
  }

  reset() {
    this.keys.clear();
    this.steerId = null;
    this.steerTouch = 0;
    this.holdIds.clear();
    this.mouseHold = false;
    this.pad.classList.remove('on');
    this.jumpBtn.classList.remove('down');
  }
}
