/**
 * Reads and validates browser-local progress before restoring it. Defaults permit a first launch or recovery from an invalid record.
 * Referenced by: App.tsx.
 */
import { CheckpointData, SaveData } from '../types/game';
import { MISSIONS } from '../world/missions';

const STORAGE_KEY = 'bfr_save_v1';
const CURRENT_SAVE_VERSION = 1;

export function getDefaultSaveData(): SaveData {
  return {
    version: CURRENT_SAVE_VERSION,
    unlockedMissionId: 1,
    bestScores: {},
    bestStars: {},
    tutorialCompleted: false,
    settings: {
      qualityPreset: 'Auto',
      masterVolume: 0.75,
      muted: false,
      reducedMotion: false,
    },
    checkpoint: null,
  };
}

/**
 * Validates a checkpoint object so corrupted or partial saves never break "Continue".
 */
// Validate the saved structure before it can enter simulation state.
export function isValidCheckpoint(cp: unknown): cp is CheckpointData {
  if (!cp || typeof cp !== 'object') return false;
  const c = cp as Partial<CheckpointData>;
  if (c.version !== CURRENT_SAVE_VERSION) return false;
  if (typeof c.missionId !== 'number') return false;
  const missionExists = MISSIONS.some((m) => m.id === c.missionId);
  if (!missionExists) return false;
  if (typeof c.timeRemainingSec !== 'number' || c.timeRemainingSec <= 5) {
    return false;
  }
  if (!Array.isArray(c.deliveredNpcIds) || c.deliveredNpcIds.length === 0) {
    return false;
  }
  if (typeof c.boatX !== 'number' || typeof c.boatZ !== 'number' || typeof c.boatHeading !== 'number') {
    return false;
  }
  return true;
}

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultSaveData();

    const parsed = JSON.parse(raw) as Partial<SaveData>;
    if (!parsed || parsed.version !== CURRENT_SAVE_VERSION) {
      return getDefaultSaveData();
    }

    const defaults = getDefaultSaveData();
    const validCheckpoint = isValidCheckpoint(parsed.checkpoint) ? parsed.checkpoint : null;

    return {
      version: CURRENT_SAVE_VERSION,
      unlockedMissionId:
        typeof parsed.unlockedMissionId === 'number' &&
        parsed.unlockedMissionId >= 1 &&
        parsed.unlockedMissionId <= MISSIONS.length
          ? parsed.unlockedMissionId
          : 1,
      bestScores: parsed.bestScores && typeof parsed.bestScores === 'object' ? parsed.bestScores : {},
      bestStars: parsed.bestStars && typeof parsed.bestStars === 'object' ? parsed.bestStars : {},
      tutorialCompleted: Boolean(parsed.tutorialCompleted),
      settings: {
        qualityPreset:
          parsed.settings?.qualityPreset === 'Low' ||
          parsed.settings?.qualityPreset === 'Medium' ||
          parsed.settings?.qualityPreset === 'High' ||
          parsed.settings?.qualityPreset === 'Ultra' ||
          parsed.settings?.qualityPreset === 'Cinematic' ||
          parsed.settings?.qualityPreset === 'Auto'
            ? parsed.settings.qualityPreset
            : defaults.settings.qualityPreset,
        masterVolume:
          typeof parsed.settings?.masterVolume === 'number'
            ? Math.max(0, Math.min(1, parsed.settings.masterVolume))
            : defaults.settings.masterVolume,
        muted: Boolean(parsed.settings?.muted),
        reducedMotion: Boolean(parsed.settings?.reducedMotion),
      },
      checkpoint: validCheckpoint,
    };
  } catch {
    return getDefaultSaveData();
  }
}

export function writeSaveData(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private mode errors gracefully
  }
}

export function clearAllSaveData(): SaveData {
  const fresh = getDefaultSaveData();
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem('meghna_complete');
    for (let i = 1; i <= 6; i++) window.localStorage.removeItem('flood_ckpt_m' + i);
    window.sessionStorage.removeItem('dispatched');
  } catch {
    // Ignore
  }
  return fresh;
}
