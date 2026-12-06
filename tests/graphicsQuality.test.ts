import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGraphics, qualityPreset, type GraphicsCapabilities } from '../src/graphics/quality';

const hardware: GraphicsCapabilities = { software: false, coarse: false, maxTextureSize: 8192, hdr: true };

test('corrupt graphics records recover to an independent capability-selected fallback', () => {
  const fallback = qualityPreset('Auto', { ...hardware, software: true });
  for (const record of [undefined, null, false, 12, 'Ultra', [], { preset: 'Impossible' }]) {
    const restored = normalizeGraphics(record, fallback);
    assert.deepEqual(restored, fallback);
    assert.notEqual(restored, fallback);
  }
  const result = normalizeGraphics(null, fallback);
  result.pixelRatio = 2;
  assert.equal(fallback.pixelRatio, .85);
});

test('nonfinite, out-of-range and incorrectly typed saved values cannot escape graphics bounds', () => {
  const fallback = qualityPreset('Medium', hardware);
  const restored = normalizeGraphics({
    pixelRatio: Infinity, vegetation: -300, viewDistance: 1e30, particles: NaN,
    focusDistance: -2, cameraShake: 50, fov: 0, shadowSize: 16384, frameLimit: -1,
    water: 'Unlimited', detail: 4, textureQuality: '32k', shadows: 'false',
    adaptive: null, antialias: 1, postProcessing: false,
  }, fallback);
  assert.equal(restored.pixelRatio, fallback.pixelRatio);
  assert.equal(restored.vegetation, .2);
  assert.equal(restored.viewDistance, 1200);
  assert.equal(restored.particles, fallback.particles);
  assert.equal(restored.focusDistance, 2);
  assert.equal(restored.cameraShake, 1);
  assert.equal(restored.fov, 40);
  assert.equal(restored.shadowSize, fallback.shadowSize);
  assert.equal(restored.frameLimit, fallback.frameLimit);
  assert.equal(restored.water, fallback.water);
  assert.equal(restored.detail, fallback.detail);
  assert.equal(restored.textureQuality, fallback.textureQuality);
  assert.equal(restored.shadows, true, 'the text "false" is not a valid persisted boolean');
  assert.equal(restored.adaptive, fallback.adaptive);
  assert.equal(restored.antialias, fallback.antialias);
  assert.equal(restored.postProcessing, false);
  for (const value of Object.values(restored)) if (typeof value === 'number') assert.ok(Number.isFinite(value));
});

test('legacy-shaped Custom settings retain valid preferences and recover invalid numeric conversion', () => {
  const fallback = qualityPreset('Low', hardware);
  const restored = normalizeGraphics({
    preset: 'Custom', pixelRatio: Number('not a ratio'), reflections: false, shadows: true,
  }, fallback);
  assert.equal(restored.preset, 'Custom');
  assert.equal(restored.pixelRatio, fallback.pixelRatio);
  assert.equal(restored.reflections, false);
  assert.equal(restored.shadows, true);
  assert.equal(restored.water, 'Low', 'new settings retain the selected fallback during migration');
  assert.equal(normalizeGraphics({ pixelRatio: 0 }, fallback).pixelRatio, .5);
});

test('Auto resolves conservatively and the five presets differ in actual rendering budgets', () => {
  const software = qualityPreset('Auto', { ...hardware, software: true });
  const touch = qualityPreset('Auto', { ...hardware, coarse: true });
  const desktop = qualityPreset('Auto', hardware);
  assert.equal(software.preset, 'Auto'); assert.equal(software.detail, 'Low');
  assert.equal(touch.detail, 'Medium'); assert.equal(desktop.detail, 'High');
  assert.equal(software.postProcessing, false); assert.equal(software.reflections, false);
  const presets = (['Low', 'Medium', 'High', 'Ultra', 'Cinematic'] as const).map(name => qualityPreset(name, hardware));
  assert.deepEqual(presets.map(p => p.water), ['Low', 'Medium', 'High', 'Ultra', 'Cinematic']);
  for (let i = 1; i < presets.length; i++) {
    assert.ok(presets[i].pixelRatio > presets[i - 1].pixelRatio);
    assert.ok(presets[i].viewDistance > presets[i - 1].viewDistance);
    assert.ok(presets[i].vegetation >= presets[i - 1].vegetation);
  }
  assert.equal(presets[0].shadows, false);
  assert.equal(presets[2].ambientOcclusion, false);
  assert.equal(presets[3].ambientOcclusion, true);
  assert.equal(presets[4].frameLimit, 0);
  assert.equal(presets[4].adaptive, false);
  const mutated = qualityPreset('High', hardware); mutated.water = 'Low';
  assert.equal(qualityPreset('High', hardware).water, 'High');
});

test('graphics deserialization strips attempted authoritative gameplay fields without mutating input', () => {
  const raw = {
    preset: 'Cinematic', weather: false, cameraShake: 0, particles: 0,
    missionId: 6, elapsed: 0, stage: 6, success: true, owner: 'attacker',
    throttle: 1, traction: 1e6, massKg: 1, collisionEnabled: false,
    environment: { rainScale: 0, currentScale: 0 },
  };
  const before = structuredClone(raw), restored = normalizeGraphics(raw, qualityPreset('High', hardware));
  assert.equal(restored.weather, false); assert.equal(restored.cameraShake, 0);
  for (const key of ['missionId', 'elapsed', 'stage', 'success', 'owner', 'throttle', 'traction', 'massKg', 'collisionEnabled', 'environment'])
    assert.equal(Object.hasOwn(restored, key), false, `${key} is simulation data, not a graphics option`);
  assert.deepEqual(raw, before);
});
