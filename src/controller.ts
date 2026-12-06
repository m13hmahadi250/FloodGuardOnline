/**
 * Translates browser gamepad axes and buttons into throttle, steering and actions. Rising edges trigger single actions while held inputs drive continuous movement.
 * Referenced by: relief.ts, sceneManager.ts.
 */
// Standard browser gamepad layout, shared by the campaign and front menu.
import { Haptics } from './haptics';
export class Controller {
  readonly feedback = new Haptics();
  active = false;
  connected = false;
  lost = false;
  steer = 0;
  drive = 0;
  forward = 0;
  lookX = 0;
  lookY = 0;
  private previous: boolean[] = [];
  private buttons: boolean[] = [];
  private index = -1;
  keyboard = () => {
    this.active = false;
    this.feedback.stop();
  };
  constructor() {
    window.addEventListener('keydown', this.keyboard);
    window.addEventListener('pointerdown', this.keyboard);
    window.addEventListener('mousemove', this.mouse);
  }
  private mouse = (e: MouseEvent) => {
    if (e.movementX || e.movementY) this.keyboard();
  };
  dispose() {
    this.feedback.select();
    window.removeEventListener('keydown', this.keyboard);
    window.removeEventListener('pointerdown', this.keyboard);
    window.removeEventListener('mousemove', this.mouse);
  }
  held(i: number) {
    return !!this.buttons[i];
  }
  edge(i: number) {
    return this.held(i) && !this.previous[i];
  }
  // Read a fresh hardware snapshot. Compare it with the previous snapshot to detect a single button press.
  poll() {
    let pads: (Gamepad | null)[] = [];
    try {
      pads = Array.from(navigator.getGamepads?.() || []);
    } catch {}
    const eligible = (p: Gamepad | null): p is Gamepad => !!p && p.connected && p.mapping === 'standard';
    const p = pads.find((p) => eligible(p) && p.index === this.index) || pads.find(eligible);
    this.feedback.select(p);
    this.lost = this.connected && !p;
    this.previous = this.buttons;
    this.buttons = [];
    this.steer = this.drive = this.lookX = this.lookY = this.forward = 0;
    if (!p) {
      if (this.connected) this.active = false;
      this.connected = false;
      this.index = -1;
      return;
    }
    if (!this.connected || this.index !== p.index) {
      this.active = true;
      this.previous = [];
    }
    this.connected = true;
    this.index = p.index;
    // Remove small stick drift, then scale the remaining travel back to the full range.
    const axis = (n: number) => {
      const v = p.axes[n] || 0;
      return Math.sign(v) * Math.max(0, (Math.abs(v) - 0.16) / 0.84);
    };
    this.buttons = p.buttons.map((b) => b.pressed || b.value > 0.55);
    this.steer = -axis(0);
    this.forward = -axis(1);
    this.lookX = axis(2);
    this.lookY = axis(3);
    // Reject small resting trigger pressure. Rescale the remaining travel so full throttle
    // and the helicopter collective still reach their original end points.
    const trigger = (i: number) => Math.min(1, Math.max(0, ((p.buttons[i]?.value || 0) - .035) / .965));
    this.drive = trigger(7) - trigger(6);
    if (
      this.buttons.some((v, i) => v && !this.previous[i]) ||
      Math.max(
        Math.abs(this.steer),
        Math.abs(this.forward),
        Math.abs(this.lookX),
        Math.abs(this.lookY),
        Math.abs(this.drive),
      ) > 0.05
    )
      this.active = true;
  }
  // Use D-pad edges to move focus; the A button activates the selected action.
  menu(root: ParentNode) {
    const choices = Array.from(
      root.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),[role="button"]'),
    ).filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
    if (!choices.length || !this.active) return;
    let i = choices.indexOf(document.activeElement as HTMLElement);
    const change = Number(this.edge(13)) - Number(this.edge(12));
    if (i < 0 || change) {
      i = i < 0 ? 0 : (i + change + choices.length) % choices.length;
      choices[i].focus();
    }
    const el = choices[i];
    if (el instanceof HTMLSelectElement) {
      const d = Number(this.edge(15) || this.edge(0)) - Number(this.edge(14));
      if (d) {
        el.selectedIndex = (el.selectedIndex + d + el.length) % el.length;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (this.edge(0)) el.click();
  }
}
