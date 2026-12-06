/** Continuous controls sampled independently of the renderer's gamepad edge handling. */
export interface LiveGamepadState {
  readonly connected: boolean;
  readonly steer: number;
  readonly forward: number;
  readonly drive: number;
  held(index: number): boolean;
}

export type GamepadProvider = () => ArrayLike<Gamepad | null>;

const neutral = (): LiveGamepadState => ({
  connected: false,
  steer: 0,
  forward: 0,
  drive: 0,
  held: () => false,
});

const browserGamepads: GamepadProvider = () =>
  typeof navigator === "undefined" ? [] : navigator.getGamepads?.() || [];

/**
 * Reuses the original Controller's standard mappings, without changing its
 * previous/current button arrays. Timer reads therefore cannot consume an X,
 * pause or menu edge that the renderer still needs to process.
 */
export class LiveGamepad {
  private selectedIndex = -1;

  constructor(private readonly provider: GamepadProvider = browserGamepads) {}

  sample(): LiveGamepadState {
    let pads: (Gamepad | null)[];
    try {
      pads = Array.from(this.provider());
    } catch {
      this.selectedIndex = -1;
      return neutral();
    }
    const eligible = (pad: Gamepad | null): pad is Gamepad =>
      !!pad && pad.connected && pad.mapping === "standard";
    const pad =
      pads.find(
        (candidate) =>
          eligible(candidate) && candidate.index === this.selectedIndex,
      ) || pads.find(eligible);
    if (!pad) {
      this.selectedIndex = -1;
      return neutral();
    }
    this.selectedIndex = pad.index;
    const axis = (index: number): number => {
      const value = pad.axes[index] || 0;
      return Math.sign(value) * Math.max(0, (Math.abs(value) - 0.16) / 0.84);
    };
    const trigger = (index: number): number =>
      Math.min(
        1,
        Math.max(0, ((pad.buttons[index]?.value || 0) - 0.035) / 0.965),
      );
    // Copy the button values: each result remains a coherent hardware snapshot
    // even when a provider/browser mutates or replaces its Gamepad objects.
    const buttons = pad.buttons.map(
      (button) => button.pressed || button.value > 0.55,
    );
    return {
      connected: true,
      steer: -axis(0),
      forward: -axis(1),
      drive: trigger(7) - trigger(6),
      held: (index) => !!buttons[index],
    };
  }
}
