import test from "node:test";
import assert from "node:assert/strict";
import { LiveGamepad } from "../src/network/liveGamepad";

function gamepad(index = 0): Gamepad {
  return {
    id: `Test controller ${index}`,
    index,
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({
      pressed: false,
      touched: false,
      value: 0,
    })),
    timestamp: 0,
  } as unknown as Gamepad;
}

const near = (actual: number, expected: number): void =>
  assert.ok(
    Math.abs(actual - expected) < 1e-12,
    `${actual} should equal ${expected}`,
  );

test("live gamepad sampling observes release and disconnect without a rendered Controller poll", () => {
  const pad = gamepad();
  let hardware: (Gamepad | null)[] = [pad];
  const sampler = new LiveGamepad(() => hardware);
  Object.assign(pad.buttons[0], { pressed: true, value: 1 });
  Object.assign(pad.buttons[7], { pressed: true, value: 1 });
  const held = sampler.sample();
  assert.equal(held.held(0), true);
  assert.equal(held.drive, 1);

  // No original Controller instance or render update participates in these reads.
  Object.assign(pad.buttons[0], { pressed: false, value: 0 });
  Object.assign(pad.buttons[7], { pressed: false, value: 0 });
  const released = sampler.sample();
  assert.equal(released.held(0), false);
  assert.equal(released.drive, 0);
  assert.equal(
    held.held(0),
    true,
    "earlier snapshots must not change under later hardware mutations",
  );

  Object.assign(pad.buttons[0], { pressed: true, value: 1 });
  Object.assign(pad.buttons[7], { pressed: true, value: 1 });
  sampler.sample();
  Object.assign(pad, { connected: false });
  const disconnected = sampler.sample();
  assert.equal(disconnected.connected, false);
  assert.equal(disconnected.drive, 0);
  assert.equal(disconnected.steer, 0);
  assert.equal(disconnected.forward, 0);
  assert.equal(disconnected.held(0), false);
  hardware = [];
  assert.equal(sampler.sample().held(7), false);
});

test("live gamepad mappings preserve the original stick deadzone and analog trigger response", () => {
  const pad = gamepad();
  const sampler = new LiveGamepad(() => [pad]);
  (pad.axes as number[])[0] = 0.16;
  (pad.axes as number[])[1] = -0.15;
  Object.assign(pad.buttons[7], { value: 0.035 });
  let sample = sampler.sample();
  near(sample.steer, 0);
  near(sample.forward, 0);
  near(sample.drive, 0);

  (pad.axes as number[])[0] = 0.58;
  (pad.axes as number[])[1] = -1;
  Object.assign(pad.buttons[7], { value: 0.5175 });
  sample = sampler.sample();
  near(sample.steer, -0.5);
  near(sample.forward, 1);
  near(sample.drive, 0.5);

  Object.assign(pad.buttons[6], { value: 1 });
  near(sampler.sample().drive, -0.5);
  Object.assign(pad.buttons[4], { value: 0.56 });
  assert.equal(sampler.sample().held(4), true);
  Object.assign(pad.buttons[4], { value: 0.55 });
  assert.equal(sampler.sample().held(4), false);
  Object.assign(pad.buttons[5], { pressed: true, value: 0 });
  assert.equal(sampler.sample().held(5), true);
});

test("live gamepad keeps its selected standard device across reordered lists and falls back on disconnect", () => {
  const first = gamepad(4),
    second = gamepad(2),
    unsupported = gamepad(0);
  Object.assign(unsupported, { mapping: "" });
  Object.assign(first.buttons[7], { value: 1 });
  Object.assign(second.buttons[6], { value: 1 });
  let hardware: (Gamepad | null)[] = [null, unsupported, first, second];
  const sampler = new LiveGamepad(() => hardware);
  assert.equal(sampler.sample().drive, 1);
  hardware = [second, first, unsupported];
  assert.equal(
    sampler.sample().drive,
    1,
    "selection follows device index, not the list slot",
  );
  Object.assign(first, { connected: false });
  assert.equal(sampler.sample().drive, -1);
  Object.assign(first, { connected: true });
  hardware = [first, second];
  assert.equal(
    sampler.sample().drive,
    -1,
    "reappearing devices do not steal the active selection",
  );
  hardware = [unsupported];
  assert.equal(sampler.sample().connected, false);
});

test("unavailable gamepad access is neutral and recovers on the next successful read", () => {
  const pad = gamepad();
  let unavailable = true;
  const sampler = new LiveGamepad(() => {
    if (unavailable) throw new Error("Gamepad permission unavailable");
    return [pad];
  });
  assert.equal(sampler.sample().connected, false);
  unavailable = false;
  assert.equal(sampler.sample().connected, true);
});
