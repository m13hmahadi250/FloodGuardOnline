/** Shared, deterministic environmental conditions. All time is mission seconds;
 * no wall clock, random generator, renderer or graphics-quality setting enters
 * this module. The small configuration is replicated once with mission facts. */
import { windEast, windNorth } from "./monsoon";
import { exposure } from "./waterZones";

export type WeatherPreset =
  "clear" | "cloudy" | "overcast" | "monsoon" | "storm";
export interface EnvironmentConfig {
  version: 1;
  missionId: number;
  seed: number;
  preset: WeatherPreset;
  startHour: number;
  /** Simulated seconds for a full 24-hour lighting cycle; 0 holds the start hour. */
  dayLengthSeconds: number;
  windScale: number;
  rainScale: number;
  currentScale: number;
  initialWetness: number;
}
export interface EnvironmentSample {
  rain: number; // 0..1 local rainfall intensity
  wetness: number; // 0..1 slowly changing surface moisture
  windX: number; // metres/second, east/world +X
  windZ: number; // metres/second, world +Z
  currentScale: number; // multiplier of the existing river-current survey
  waveHeight: number; // metres, amplitude of the local visual/trim wave signal
  visibility: number; // metres, atmospheric visibility estimate for presentation
  daylight: number; // 0..1 daylight blend, independent of graphics quality
  hour: number; // local solar hour 0..24
  sunElevation: number; // normalized sine of solar elevation, -1..1
  cloud: number; // 0..1 cloud-cover blend
  lightning: number; // bounded 0..1 storm flash, presentation only
}

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const smooth = (lo: number, hi: number, x: number) => {
  const q = clamp((x - lo) / (hi - lo));
  return q * q * (3 - 2 * q);
};
const PRESETS: Record<
  WeatherPreset,
  { rain: number; wind: number; cloud: number }
> = {
  clear: { rain: 0, wind: 0.55, cloud: 0.14 },
  cloudy: { rain: 0.08, wind: 0.8, cloud: 0.48 },
  overcast: { rain: 0.18, wind: 0.9, cloud: 0.76 },
  monsoon: { rain: 0.46, wind: 1.1, cloud: 0.88 },
  storm: { rain: 0.64, wind: 1.45, cloud: 0.98 },
};

/** Mission defaults retain daylight for operations 1–5 and the dusk/storm
 * identity of operation 6. Configuration is server-owned, not a client option. */
export function environmentForMission(
  missionId: number,
  seed = missionId * 7919,
): EnvironmentConfig {
  const mission = Math.max(1, Math.min(6, Math.trunc(missionId))),
    preset: WeatherPreset = (
      ["clear", "cloudy", "overcast", "monsoon", "cloudy", "storm"] as const
    )[mission - 1];
  return {
    version: 1,
    missionId: mission,
    seed: Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : mission * 7919,
    preset,
    startHour: [8.5, 10.6, 9.4, 13.1, 15.2, 18.3][mission - 1],
    dayLengthSeconds: 14400,
    windScale: 1,
    rainScale: 1,
    currentScale: 1,
    initialWetness: [0.08, 0.26, 0.4, 0.62, 0.3, 0.76][mission - 1],
  };
}

function rainfall(
  config: EnvironmentConfig,
  t: number,
  x: number,
  z: number,
): number {
  const preset = PRESETS[config.preset],
    phase = (config.seed % 997) * 0.0063,
    // The original storm-front corridor remains centred on the river at x≈280.
    front = 1 - smooth(12, 95, Math.abs(x - (280 + Math.sin(t * 0.014) * 80))),
    modulation = 0.025 * Math.sin(t * 0.017 + phase + z * 0.0015),
    rain =
      preset.rain +
      (config.preset === "storm"
        ? 0.34
        : config.preset === "monsoon"
          ? 0.22
          : 0) *
        front;
  return clamp((rain + (rain ? modulation : 0)) * config.rainScale);
}

/** Sampling the same configuration, mission time and place yields the same
 * result on server and browser. Moisture uses a causal rainfall history sample
 * instead of jumping instantly when a rain band crosses a road. */
export function sampleEnvironment(
  config: EnvironmentConfig,
  elapsed: number,
  x = 0,
  z = 0,
): EnvironmentSample {
  const t = Math.max(0, Number.isFinite(elapsed) ? elapsed : 0),
    preset = PRESETS[config.preset],
    rain = rainfall(config, t, x, z),
    recent =
      (rain * 4 +
        rainfall(config, Math.max(0, t - 20), x, z) * 3 +
        rainfall(config, Math.max(0, t - 60), x, z) * 2 +
        rainfall(config, Math.max(0, t - 120), x, z)) /
      10,
    targetMoisture = clamp(0.045 + recent * 1.12),
    wetness = clamp(
      config.initialWetness +
        (targetMoisture - config.initialWetness) * (1 - Math.exp(-t / 110)),
    ),
    phase = (config.seed % 997) * 0.063,
    windGain = clamp(config.windScale, 0, 3) * preset.wind,
    windX = windEast(t + phase, x, z, rain) * windGain,
    windZ = windNorth(t + phase, x) * windGain,
    riverExposure = exposure(x, z),
    waveHeight =
      (0.025 + riverExposure * (0.045 + Math.hypot(windX, windZ) * 0.022)) *
      (1 + rain * 0.28),
    hour =
      (((config.startHour +
        (config.dayLengthSeconds > 0
          ? (t * 24) / config.dayLengthSeconds
          : 0)) %
        24) +
        24) %
      24,
    sunElevation = Math.sin(((hour - 6) * Math.PI) / 12),
    daylight = smooth(-0.17, 0.24, sunElevation),
    flashPhase = (t + (config.seed % 41)) % 47,
    lightning =
      config.preset === "storm" && rain > 0.5
        ? Math.max(
            Math.exp(-flashPhase * 20),
            flashPhase > 0.16 ? 0.48 * Math.exp(-(flashPhase - 0.16) * 30) : 0,
          )
        : 0;
  return {
    rain,
    wetness,
    windX,
    windZ,
    currentScale: clamp(config.currentScale, 0, 3) * (0.92 + recent * 0.22),
    waveHeight,
    visibility: Math.max(220, 1700 * (1 - rain * 0.66) - preset.cloud * 200),
    daylight,
    hour,
    sunElevation,
    cloud: clamp(preset.cloud + 0.025 * Math.sin(t * 0.007 + phase)),
    lightning,
  };
}

/** A bounded wave sample for hull trim and surface presentation. Mean waterline
 * remains zero, preserving the existing dock/collision survey. */
export function sampleWave(
  sample: EnvironmentSample,
  elapsed: number,
  x: number,
  z: number,
): number {
  return (
    sample.waveHeight *
    (Math.sin(x * 0.14 + z * 0.09 - elapsed * 1.45) * 0.62 +
      Math.sin(x * -0.21 + z * 0.17 - elapsed * 2.05) * 0.25 +
      Math.sin(x * 0.43 - z * 0.31 + elapsed * 2.8) * 0.13)
  );
}
