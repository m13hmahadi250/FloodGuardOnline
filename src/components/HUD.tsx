/**
 * Displays the village mission snapshot and forwards player actions through React callbacks.
 * Referenced by: App.tsx.
 */
import React from 'react';
import {
  AlertTriangle,
  Camera,
  Clock,
  Crosshair,
  Cpu,
  Pause,
  PlusSquare,
  RotateCcw,
  Ship,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { HudSnapshot } from '../types/game';
import { Minimap } from './Minimap';

interface HUDProps {
  hud: HudSnapshot;
  muted: boolean;
  showLab: boolean;
  showTouchControls: boolean;
  onToggleMute: () => void;
  onToggleLab: () => void;
  onToggleTouch: () => void;
  onCycleCamera: () => void;
  onPause: () => void;
  onInteract: () => void;
  onRecoverBoat: () => void;
  onSkipTutorial: () => void;
  onTouchInput: (steer: number, throttle: number) => void;
}

const TUTORIAL_STEPS = [
  'W/S controls the throttle. Steer with A/D.',
  'Approach a house porch marked with a green or amber villager icon.',
  'Slow down inside the water ring and press E to board passengers (max 4 seats).',
  'Follow the green route on the minimap to the Shapla School Shelter.',
  'Stop at the School Shelter staircase dock and press E to unload safely.',
];

export const HUD: React.FC<HUDProps> = ({
  hud,
  muted,
  showLab,
  showTouchControls,
  onToggleMute,
  onToggleLab,
  onToggleTouch,
  onCycleCamera,
  onPause,
  onInteract,
  onRecoverBoat,
  onSkipTutorial,
  onTouchInput,
}) => {
  const minutes = Math.floor(hud.timeRemainingSec / 60);
  const seconds = hud.timeRemainingSec % 60;
  const formattedTime = `${minutes < 10 ? '0' : ''}${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
  const isLowTime = hud.timeRemainingSec <= 40;

  return (
    <div className="fixed inset-0 pointer-events-none z-20 flex flex-col justify-between">
      {/* TOP REFERENCE BAR: Sleek Navy Strip matching the target design */}
      <header className="rescue-bar w-full bg-[#0b1d36]/95 border-b-2 border-[#23436e] px-3 sm:px-5 py-2 shadow-lg pointer-events-auto">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Brand Lockup */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-orange-500 text-slate-950 shadow">
              <Ship className="w-5 h-5" />
            </span>
            <div className="leading-tight">
              <div className="font-display font-extrabold text-sm sm:text-base tracking-tight text-white">
                BANGLADESH FLOOD RESCUE
              </div>
              <div className="font-bangla text-[11px] font-semibold text-orange-400">
                বন্যার প্রহরী · M{hud.missionId + 1}
              </div>
            </div>
          </div>

          {/* Objective */}
          <div className="flex items-center gap-2 border-l border-slate-700/80 pl-3 min-w-0 max-w-xs sm:max-w-sm">
            <Crosshair className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="truncate">
              <div className="text-[10px] font-semibold text-slate-400 uppercase leading-none">Objective</div>
              <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5">
                {hud.objectiveText}
              </div>
            </div>
          </div>

          {/* Delivered Safe Count */}
          <div className="flex items-center gap-2 border-l border-slate-700/80 pl-3 shrink-0">
            <Users className="w-4 h-4 text-emerald-400" />
            <div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase leading-none">Rescued</div>
              <div className="font-mono-tabular text-sm sm:text-base font-extrabold text-white mt-0.5">
                <span className="text-emerald-400">{hud.rescuedCount}</span> / {hud.totalRequired}
              </div>
            </div>
          </div>

          {/* Timer */}
          <div className="flex items-center gap-2 border-l border-slate-700/80 pl-3 shrink-0">
            <Clock className={`w-4 h-4 ${isLowTime ? 'text-red-400' : 'text-sky-300'}`} />
            <div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase leading-none">Timer</div>
              <div
                className={`font-mono-tabular text-sm sm:text-base font-extrabold mt-0.5 ${
                  isLowTime ? 'text-red-400' : 'text-white'
                }`}
              >
                {formattedTime}
              </div>
            </div>
          </div>

          {/* Boat Capacity & Medical Cargo */}
          <div className="flex items-center gap-2 border-l border-slate-700/80 pl-3 shrink-0">
            <Ship className="w-4 h-4 text-orange-400" />
            <div>
              <div className="text-[10px] font-semibold text-slate-400 uppercase leading-none">
                Boat Capacity
              </div>
              <div className="font-mono-tabular text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5 mt-0.5">
                <span>
                  {hud.onboardCount + (hud.hasMedicalCargo ? 1 : 0)} / {hud.boatCapacity}
                </span>
                {hud.hasMedicalCargo && (
                  <span
                    title="Medical Supply Crate occupies 1 seat"
                    className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 border border-red-400 text-red-200 font-semibold"
                  >
                    <PlusSquare className="w-3 h-3" />
                    Med
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Compact Utility Buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onCycleCamera}
              title="Switch Camera (C)"
              className="px-2.5 py-1.5 rounded bg-[#132b4d] hover:bg-[#1a3a66] border border-[#2b4d78] text-xs font-semibold text-slate-200 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-orange-400" />
              <span className="uppercase hidden sm:inline">{hud.cameraMode}</span>
            </button>

            <button
              onClick={onToggleLab}
              title="Computer Graphics Lab (G)"
              className={`px-2.5 py-1.5 rounded border text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                showLab
                  ? 'bg-orange-500 border-orange-300 text-slate-950'
                  : 'bg-[#132b4d] border-[#2b4d78] hover:bg-[#1a3a66] text-slate-200'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Lab</span>
            </button>

            <button
              onClick={onToggleMute}
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
              className="p-1.5 rounded bg-[#132b4d] hover:bg-[#1a3a66] border border-[#2b4d78] text-slate-200 cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-red-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
            </button>

            <button
              onClick={onPause}
              title="Pause (Esc)"
              className="px-2.5 py-1.5 rounded bg-[#132b4d] hover:bg-orange-500 hover:text-slate-950 border border-[#2b4d78] text-xs font-semibold text-white flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Pause</span>
            </button>
          </div>
        </div>
      </header>

      {/* UPPER-RIGHT FLOATING MINIMAP & STATUS ALERTS */}
      <div className="flex-1 relative px-3 sm:px-4 pt-3 flex justify-between items-start">
        {/* Left Status Column: Hull Integrity & Dynamic Alerts (Current / Bridge Detour) */}
        <div className="flex flex-col gap-2 max-w-xs">
          {/* Skippable First-Play Tutorial Strip */}
          {hud.tutorialStep < 5 && (
            <div className="pointer-events-auto bg-[#0b1d36]/95 border border-orange-500/70 rounded-lg px-3.5 py-1.5 shadow-lg flex items-center gap-3 max-w-lg">
              <span className="text-xs text-slate-100">
                <strong className="text-orange-400 mr-1">Tip {hud.tutorialStep + 1}/5:</strong>
                {TUTORIAL_STEPS[hud.tutorialStep]}
              </span>
              <button
                onClick={onSkipTutorial}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 shrink-0 cursor-pointer"
              >
                Skip
              </button>
            </div>
          )}

          {hud.hullHealth < 100 && (
            <div className="bg-[#0b1d36]/90 border border-[#2b4d78] rounded-lg px-3 py-1.5 text-xs text-slate-200 pointer-events-auto">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-slate-300">Hull</span>
                <span
                  className={`font-mono-tabular font-bold ${
                    hud.hullHealth < 55 ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {hud.hullHealth}%
                </span>
              </div>
              <div className="w-36 h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                <div
                  className={`h-full ${hud.hullHealth < 55 ? 'bg-amber-400' : 'bg-emerald-400'}`}
                  style={{ width: `${hud.hullHealth}%` }}
                />
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Repair available at School dock</div>
            </div>
          )}

          {hud.statusBannerText && (
            <div className="bg-[#0b1d36]/95 border-2 border-amber-400 rounded-lg px-3 py-2 text-xs font-bold text-amber-200 flex items-center gap-2 shadow-lg">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{hud.statusBannerText}</span>
            </div>
          )}
        </div>

        {/* Right Column: Compact Reference Minimap */}
        <Minimap hud={hud} />
      </div>

      {/* BOTTOM CLUSTER: Contextual Interaction Prompt, Tutorial, and Clean Key Pill */}
      <div className="pb-3 px-3 sm:px-4 flex flex-col items-center gap-2">
        {/* Contextual Docking / Rescue / Unload Prompt */}
        {hud.promptType !== 'none' && (
          <div className="pointer-events-auto bg-[#0b1d36] border-2 border-orange-500 rounded-xl px-4 py-2 shadow-2xl flex items-center gap-3">
            <div>
              <div className="text-[10px] font-bold text-orange-300 uppercase">{hud.activeTargetName}</div>
              <div className="text-xs sm:text-sm font-display font-bold text-white">{hud.promptMessage}</div>
            </div>
            {(hud.promptType === 'rescue_ready' ||
              hud.promptType === 'dropoff_ready' ||
              hud.promptType === 'pickup_medical_ready' ||
              hud.promptType === 'deliver_medical_ready') && (
              <button
                onClick={onInteract}
                className="px-3.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-display font-bold text-xs cursor-pointer transition-colors"
              >
                Action [E]
              </button>
            )}
          </div>
        )}

        {/* Optional Touch Controls Pad */}
        {showTouchControls && (
          <div className="w-full flex items-center justify-between px-2 pb-1 pointer-events-auto">
            <div className="grid grid-cols-3 gap-1.5 bg-[#0b1d36] p-2 rounded-lg border border-slate-700">
              <div />
              <button
                onPointerDown={() => onTouchInput(0, 1)}
                onPointerUp={() => onTouchInput(0, 0)}
                onPointerLeave={() => onTouchInput(0, 0)}
                className="w-12 h-10 rounded bg-slate-800 active:bg-orange-500 text-white font-bold text-xs"
              >
                FWD
              </button>
              <div />
              <button
                onPointerDown={() => onTouchInput(-1, 0.7)}
                onPointerUp={() => onTouchInput(0, 0)}
                onPointerLeave={() => onTouchInput(0, 0)}
                className="w-12 h-10 rounded bg-slate-800 active:bg-orange-500 text-white font-bold text-xs"
              >
                LEFT
              </button>
              <button
                onPointerDown={() => onTouchInput(0, -1)}
                onPointerUp={() => onTouchInput(0, 0)}
                onPointerLeave={() => onTouchInput(0, 0)}
                className="w-12 h-10 rounded bg-slate-800 active:bg-orange-500 text-white font-bold text-xs"
              >
                REV
              </button>
              <button
                onPointerDown={() => onTouchInput(1, 0.7)}
                onPointerUp={() => onTouchInput(0, 0)}
                onPointerLeave={() => onTouchInput(0, 0)}
                className="w-12 h-10 rounded bg-slate-800 active:bg-orange-500 text-white font-bold text-xs"
              >
                RIGHT
              </button>
            </div>
            <button
              onClick={onInteract}
              disabled={
                hud.promptType !== 'rescue_ready' &&
                hud.promptType !== 'dropoff_ready' &&
                hud.promptType !== 'pickup_medical_ready' &&
                hud.promptType !== 'deliver_medical_ready'
              }
              className="px-5 py-3.5 rounded-lg bg-orange-500 disabled:bg-slate-800 text-slate-950 disabled:text-slate-500 font-display font-bold text-xs border-2 border-orange-300 disabled:border-slate-700"
            >
              ACTION [E]
            </button>
          </div>
        )}

        {/* Reference-matched Centered Bottom Control Hint + Discreet Corner Actions */}
        <div className="w-full flex items-center justify-between gap-2">
          <div className="bg-[#0b1d36]/90 border border-[#23436e] rounded-lg px-2.5 py-1 text-xs font-mono-tabular text-slate-200 pointer-events-auto">
            {hud.speedKmh} <span className="text-slate-400">km/h</span>
          </div>

          <div className="bg-[#0b1d36]/92 border border-[#2b4d78] rounded-lg px-3.5 py-1.5 text-xs text-slate-200 flex items-center gap-2 shadow-lg pointer-events-auto">
            <span className="font-mono-tabular font-bold text-white">W A S D</span>
            <span className="text-slate-300">Move</span>
            <span className="text-slate-500">·</span>
            <span className="font-mono-tabular font-bold text-orange-400">E</span>
            <span className="text-slate-300">Rescue / Unload</span>
            <span className="text-slate-500 hidden sm:inline">·</span>
            <span className="hidden sm:inline text-slate-400">C Camera · L Day/Dusk · R Recover</span>
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              onClick={onToggleTouch}
              className="px-2 py-1 rounded bg-[#0b1d36]/90 border border-[#23436e] hover:border-orange-500 text-[11px] font-semibold text-slate-300 cursor-pointer"
            >
              {showTouchControls ? 'Hide Touch' : 'Touch'}
            </button>
            <button
              onClick={onRecoverBoat}
              disabled={hud.recoveryCooldownSec > 0}
              title="Recover stuck boat to School Shelter dock (-10s penalty)"
              className="px-2.5 py-1 rounded bg-[#0b1d36]/90 border border-[#23436e] hover:border-orange-500 disabled:opacity-50 text-[11px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 text-orange-400" />
              <span>{hud.recoveryCooldownSec > 0 ? `${hud.recoveryCooldownSec}s` : 'Recover [R]'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
