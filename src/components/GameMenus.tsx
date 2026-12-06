/**
 * Renders menus and dialogues. Selecting a convoy mission navigates to its campaign URL; saved progress supplies score and checkpoint information.
 * Referenced by: App.tsx.
 */
import { LEVELS } from '../levels';
import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Compass,
  LifeBuoy,
  Lock,
  Play,
  RotateCcw,
  Settings,
  ShieldAlert,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { AssetLoadingProgress } from '../graphics/assetPipeline';
import {
  MenuModal,
  MissionDefinition,
  MissionScoreBreakdown,
  QualityPreset,
  SaveData,
  ScreenMode,
} from '../types/game';
import { MISSIONS } from '../world/missions';

interface GameMenusProps {
  screenMode: ScreenMode;
  activeModal: MenuModal;
  saveData: SaveData;
  currentMission: MissionDefinition;
  lastScoreBreakdown: MissionScoreBreakdown | null;
  assetProgress?: AssetLoadingProgress | null;
  onStartNewRescue: (missionId: number) => void;
  onContinueCheckpoint: () => void;
  onBeginMissionFromBriefing: () => void;
  onResumeGame: () => void;
  onRestartMission: () => void;
  onReturnToMenu: () => void;
  onSetModal: (modal: MenuModal) => void;
  onUpdateSettings: (
    qualityPreset: QualityPreset,
    masterVolume: number,
    muted: boolean,
    reducedMotion: boolean,
  ) => void;
  onResetAllProgress: () => void;
}

export const GameMenus: React.FC<GameMenusProps> = ({
  screenMode,
  activeModal,
  saveData,
  currentMission,
  lastScoreBreakdown,
  assetProgress,
  onStartNewRescue,
  onContinueCheckpoint,
  onBeginMissionFromBriefing,
  onResumeGame,
  onRestartMission,
  onReturnToMenu,
  onSetModal,
  onUpdateSettings,
  onResetAllProgress,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  React.useEffect(() => {
    const root = document.documentElement;
    const touch = (value:boolean) => root.classList.toggle('menu-touch',value);
    touch(matchMedia('(pointer: coarse)').matches);
    const pointer = (e:PointerEvent) => touch(e.pointerType === 'touch');
    const keyboard = () => touch(false);
    window.addEventListener('pointerdown',pointer);
    window.addEventListener('keydown',keyboard);
    return () => {
      window.removeEventListener('pointerdown',pointer);
      window.removeEventListener('keydown',keyboard);
      root.classList.remove('menu-touch','menu-pad');
    };
  }, []);
  const validCheckpoint = saveData.checkpoint;
  // v5: the six levels run in one engine and keep their own progress and checkpoints.
  const v5Progress: Record<string, { stars: number; best: number }> = (() => {
    try {
      return JSON.parse(localStorage.getItem('flood_v5_progress') || '{}');
    } catch {
      return {};
    }
  })();
  const v5Done = Object.keys(v5Progress)
    .map(Number)
    .filter((n) => n >= 1 && n <= 6);
  const unlockedId = Math.max(
    saveData.unlockedMissionId,
    v5Done.length ? Math.min(5, Math.max(...v5Done)) : 0,
  );
  const v5CkptLevel =
    [6, 5, 4, 3, 2, 1].find(
      (n) => localStorage.getItem('flood_v5_ckpt_l' + n) || localStorage.getItem('flood_ckpt_m' + n),
    ) || 0;
  const sailed =
    localStorage.getItem('meghna_complete') === '1' ||
    Boolean(validCheckpoint) ||
    unlockedId > 1 ||
    v5Done.length > 0 ||
    Object.keys(saveData.bestScores).length > 0;
  const launchMeghna = () => location.assign(location.pathname + '?campaign=1#relief');
  const checkpointMission = validCheckpoint ? MISSIONS.find((m) => m.id === validCheckpoint.missionId) : null;

  // 1. MAIN TITLE SCREEN & SUB-MODALS
  if (screenMode === 'menu') {
    return (
      <div className={'atlas-home' + (activeModal !== 'none' ? ' modal-open' : '')}>
        <div className="atlas-photo" aria-hidden="true" />
        <section className="atlas-leaf">
          <div className="atlas-imprint">RIVER ATLAS<br/>OF BANGLADESH</div>
          <div className="atlas-heading">
            <svg viewBox="0 0 120 48" width="108" aria-hidden="true" fill="currentColor"><path d="M8 26l18 2 6-13h29l10 8 37-5-13 15H22z M39 12V5h11v7z"/><path d="M4 40q12-7 25-2t25 0 25 0 33-2" fill="none" stroke="currentColor" strokeWidth="3"/></svg>
            <h1 aria-label="Floodguard"><svg viewBox="0 0 720 92" aria-hidden="true" focusable="false"><text x="8" y="72" textLength="704" lengthAdjust="spacingAndGlyphs" fontSize="90" fontWeight="bold" fill="currentColor">FLOODGUARD</text></svg></h1><p>Bangladesh Flood Rescue</p>
          </div>
          <nav aria-label="Main menu">
            <button onClick={() => v5CkptLevel ? location.assign(location.pathname + '?campaign=' + v5CkptLevel + '&continue=1#relief') : validCheckpoint ? onContinueCheckpoint() : launchMeghna()}><Play/> {v5CkptLevel || validCheckpoint ? 'Continue' : 'Start expedition'}</button>
            <button onClick={() => location.assign(location.pathname + '?online=1#multiplayer')}><Users/> Online co-op</button>
            <button onClick={()=>onSetModal('missions')}><Compass/> Missions</button>
            <button onClick={()=>onSetModal('settings')}><Settings/> Settings</button>
          </nav>
          <div className="atlas-input-hints" aria-label="Menu controls"><span data-for="keys"><kbd>Tab</kbd> Choose <kbd>Enter</kbd> Select</span><span data-for="pad"><kbd>✥</kbd> D-pad <kbd>A</kbd> Select</span><span data-for="touch">Tap to select · Swipe to scroll</span></div>
          <div className="atlas-links"><button onClick={()=>onSetModal('howto')}>How to play</button><button onClick={()=>onSetModal('credits')}>Credits</button></div>
        </section>
        {/* Right Side: Contextual Menu Sub-Panel */}
        {activeModal !== 'none' && (
          <div className="w-full max-w-lg bg-[#0b1d36]/95 border-2 border-[#23436e] rounded-xl p-6 shadow-2xl pointer-events-auto max-h-[86vh] overflow-y-auto">
            {activeModal === 'missions' && (
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-white">Campaign · 6 missions</h2>
                    <p className="text-xs text-slate-400">যেকোনো মিশন বেছে নিন · All six missions are open</p>
                  </div>
                  <button
                    onClick={() => onSetModal('none')}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Close
                  </button>
                </div>

                <div className="mission-grid">
                  {LEVELS.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => location.assign(location.pathname + '?campaign=' + m.id + '#relief')}
                    >
                      <small>
                        MISSION {String(m.id).padStart(2, '0')}{' '}
                        {v5Progress[m.id] ? ' · ' + '★'.repeat(v5Progress[m.id].stars) : ''}
                      </small>
                      <strong>{m.bn}</strong>
                      <span>{m.name}</span>
                      <ChevronRight size={18} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeModal === 'howto' && (
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <h2 className="font-display text-xl font-bold text-white">How to Play — নির্দেশিকা</h2>
                  <button
                    onClick={() => onSetModal('none')}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Close
                  </button>
                </div>

                <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
                  <div className="bg-[#102542] p-3.5 rounded-lg border border-slate-800">
                    <h3 className="font-bold text-orange-400 text-sm mb-1">1. Steering & River Hazards</h3>
                    <p>
                      সরঞ্জাম নিয়ে ট্রাক ফেরিতে তুলুন। ওপারের ঘাটে ক্রেন দিয়ে প্রথমে বোট, তারপর রসদের প্যালেট নামান। পানিতে নামার পর মিনিম্যাপের লাল ভাঙা রেখা পরের ঘাট পর্যন্ত নদীর বাঁক দেখায়।
                    </p>
                  </div>

                  <div className="bg-[#102542] p-3.5 rounded-lg border border-slate-800">
                    <h3 className="font-bold text-orange-400 text-sm mb-1">2. Boarding & 4-Seat Capacity</h3>
                    <p>
                      ঘাটের খুব কাছে বোট প্রায় স্থির করুন। নির্দেশনা এলে <strong className="atlas-input-hints"><span data-for="keys">কীবোর্ডে E</span><span data-for="pad">কন্ট্রোলারে A</span><span data-for="touch">স্ক্রিনের ✋ বাটন</span></strong> ধরে রাখুন। চারটি আসনে যাত্রী ও রসদের জায়গা ভাগ হয়।
                    </p>
                  </div>

                  <div className="bg-[#102542] p-3.5 rounded-lg border border-slate-800">
                    <h3 className="font-bold text-emerald-400 text-sm mb-1">
                      3. Dynamic Detours & Shelter Delivery
                    </h3>
                    <p>
                      পরিবারকে শাপলা স্কুলের জেটিতে নামান। চিকিৎসার মিশনে রোগীর গন্তব্য বাজার ক্লিনিক। ঘাট পাল্টালে চার্টে পরের জলপথ দেখা যাবে। পজ মেনু থেকে Controls খুলে বর্তমান যানের বোতামগুলো দেখতে পারবেন।
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeModal === 'settings' && (
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <h2 className="font-display text-xl font-bold text-white">
                    Graphics, Audio & Save Settings
                  </h2>
                  <button
                    onClick={() => onSetModal('none')}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Close
                  </button>
                </div>

                <div className="space-y-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-200 mb-1.5">
                      Graphics Quality Preset
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {(['Low', 'Medium', 'High', 'Ultra', 'Cinematic', 'Auto'] as QualityPreset[]).map((q) => (
                        <button
                          key={q}
                          onClick={() => {
                            try { localStorage.removeItem('floodguard.graphics.v2'); localStorage.setItem('floodguard.display.preset',q); localStorage.removeItem('floodguard.display.adaptive'); } catch {}
                            onUpdateSettings(
                              q,
                              saveData.settings.masterVolume,
                              saveData.settings.muted,
                              saveData.settings.reducedMotion,
                            );
                          }}
                          className={`py-2 px-3 rounded border font-semibold transition-colors ${
                            saveData.settings.qualityPreset === q
                              ? 'bg-orange-500 border-orange-300 text-slate-950'
                              : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-[#102542] p-3.5 rounded-lg border border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">
                        Master Volume ({Math.round(saveData.settings.masterVolume * 100)}%)
                      </span>
                      <button
                        onClick={() =>
                          onUpdateSettings(
                            saveData.settings.qualityPreset,
                            saveData.settings.masterVolume,
                            !saveData.settings.muted,
                            saveData.settings.reducedMotion,
                          )
                        }
                        className={`px-3 py-1 rounded font-semibold ${
                          saveData.settings.muted
                            ? 'bg-red-500/20 text-red-300 border border-red-500/50'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                        }`}
                      >
                        {saveData.settings.muted ? 'Muted' : 'Audio Active'}
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={saveData.settings.masterVolume}
                      onChange={(e) =>
                        onUpdateSettings(
                          saveData.settings.qualityPreset,
                          parseFloat(e.target.value),
                          saveData.settings.muted,
                          saveData.settings.reducedMotion,
                        )
                      }
                      className="w-full accent-orange-500"
                    />
                  </div>

                  <div className="bg-[#102542] p-3.5 rounded-lg border border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-200">Reduced Camera Motion</div>
                      <div className="text-[11px] text-slate-400">
                        Minimizes FOV shifts and velocity look-ahead sway
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        onUpdateSettings(
                          saveData.settings.qualityPreset,
                          saveData.settings.masterVolume,
                          saveData.settings.muted,
                          !saveData.settings.reducedMotion,
                        )
                      }
                      className={`px-3 py-1.5 rounded font-semibold border ${
                        saveData.settings.reducedMotion
                          ? 'bg-orange-500 text-slate-950 border-orange-300'
                          : 'bg-slate-900 text-slate-300 border-slate-700'
                      }`}
                    >
                      {saveData.settings.reducedMotion ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="pt-2 border-t border-slate-800">
                    {!confirmReset ? (
                      <button
                        onClick={() => setConfirmReset(true)}
                        className="px-3.5 py-2 rounded bg-red-950/60 hover:bg-red-900/70 border border-red-800 text-red-200 font-semibold flex items-center gap-2 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Reset All Saved Progress</span>
                      </button>
                    ) : (
                      <div className="bg-red-950/80 border border-red-600 rounded-lg p-3 flex items-center justify-between">
                        <span className="text-red-100 font-semibold">
                          Erase unlocked missions, stars & checkpoints?
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => {
                              onResetAllProgress();
                              setConfirmReset(false);
                            }}
                            className="px-3 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-bold"
                          >
                            Confirm Reset
                          </button>
                          <button
                            onClick={() => setConfirmReset(false)}
                            className="px-2.5 py-1 rounded bg-slate-800 text-slate-200"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeModal === 'credits' && (
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-white">
                      Project Credits & CG Work Allocation
                    </h2>
                    <p className="text-xs text-slate-400">
                      University Computer Graphics Course Project (4-Member Structure)
                    </p>
                  </div>
                  <button
                    onClick={() => onSetModal('none')}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Close
                  </button>
                </div>

                <div className="space-y-2.5 text-xs text-slate-300">
                  <p className="text-slate-400 italic">
                    Proposed four-student engineering & technical art module allocation:
                  </p>
                  <div className="bg-[#102542] p-3 rounded border border-slate-800">
                    <div className="font-bold text-orange-400">
                      Member 1 — Environment Art, Procedural Models & Lighting
                    </div>
                    <p className="text-slate-300 mt-0.5">
                      Stilted tin-roof houses with hipped roofs and bamboo weave, School Shelter, Medical
                      Clinic, Canal Bridge, Banana/Palm/Mango flora (
                      <code>src/graphics/proceduralAssets.ts</code>).
                    </p>
                  </div>
                  <div className="bg-[#102542] p-3 rounded border border-slate-800">
                    <div className="font-bold text-orange-400">
                      Member 2 — Boat Kinematics, Currents, Camera & Colliders
                    </div>
                    <p className="text-slate-300 mt-0.5">
                      Fixed-timestep boat physics, SpatialHashGrid broad-phase, Circle-vs-AABB sliding
                      collision, current forces, and low-chase/orthographic camera (
                      <code>src/simulation/boatController.ts</code>).
                    </p>
                  </div>
                  <div className="bg-[#102542] p-3 rounded border border-slate-800">
                    <div className="font-bold text-orange-400">
                      Member 3 — NPC Rescue State Machine & 5 Connected Missions
                    </div>
                    <p className="text-slate-300 mt-0.5">
                      Explicit NPC states, seated/standing poses, medical cargo mechanics, dynamic bridge
                      detour, and scoring (<code>src/simulation/npcSystem.ts</code>,{' '}
                      <code>src/world/missions.ts</code>).
                    </p>
                  </div>
                  <div className="bg-[#102542] p-3 rounded border border-slate-800">
                    <div className="font-bold text-orange-400">
                      Member 4 — Shaders, Wake Pool, Minimap, Audio & Save System
                    </div>
                    <p className="text-slate-300 mt-0.5">
                      GLSL water wave shader, InstancedMesh wake pool, Dijkstra water-route minimap, Web Audio
                      synth, and checkpoints (<code>src/graphics/waterAndEffects.ts</code>,{' '}
                      <code>Minimap.tsx</code>).
                    </p>
                  </div>
                  <div className="bg-[#09172a] p-3 rounded border border-slate-800 text-[11px] text-slate-400">
                    <div className="font-bold text-sky-300 mb-0.5">
                      Bundled CC0 / MIT Asset Attribution (<code>/public/assets/asset-manifest.json</code>)
                    </div>
                    <p>
                      • 1K PBR Textures (<code>corrugated_iron_02</code>, <code>bamboo_wall</code>,{' '}
                      <code>clay_plaster</code>, <code>wood_planks</code>), 1K Sky HDRI (
                      <code>kloppenheim_06_puresky</code>), and glTF 3D model (<code>fern_02</code>): Poly
                      Haven (CC0 1.0 Public Domain).
                    </p>
                    <p className="mt-0.5">
                      • Seamless Water Normal Map (<code>waternormals.jpg</code>): Three.js Examples (MIT
                      License).
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // 2. MISSION BRIEFING MODAL
  if (screenMode === 'briefing') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/60 pointer-events-auto">
        <div className="w-full max-w-lg bg-[#0b1d36] border-2 border-orange-500 rounded-xl p-6 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
            <div>
              <div className="text-xs font-bold uppercase text-orange-400">
                Mission Briefing · অভিযান নির্দেশনা
              </div>
              <h2 className="font-display text-2xl font-extrabold text-white mt-0.5">
                {currentMission.title}
              </h2>
              <div className="font-bangla text-sm text-amber-300 font-semibold">
                {currentMission.banglaTitle}
              </div>
            </div>
            <div className="text-right font-mono-tabular">
              <div className="text-[11px] text-slate-400">TIME LIMIT</div>
              <div className="text-lg font-bold text-white">
                {Math.floor(currentMission.timeLimitSec / 60)}m {currentMission.timeLimitSec % 60}s
              </div>
            </div>
          </div>

          <p className="text-sm text-slate-200 leading-relaxed mb-3.5">{currentMission.briefingText}</p>

          {/* Objective Sequence */}
          <div className="bg-[#102542] rounded-lg p-3 border border-slate-800 mb-3.5">
            <div className="text-[11px] font-bold uppercase text-sky-300 mb-1.5">Objective Sequence</div>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-200">
              {currentMission.objectiveSequence.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </div>

          {currentMission.priorityNote && (
            <div className="bg-amber-500/15 border border-amber-400/60 rounded-lg p-3 mb-4 flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-100 leading-relaxed">{currentMission.priorityNote}</p>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5 bg-[#102542] p-3 rounded-lg border border-slate-800 text-center mb-5">
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Villagers</div>
              <div className="font-mono-tabular text-base font-bold text-emerald-400">
                {currentMission.totalVillagers} People
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Pickup Points</div>
              <div className="font-mono-tabular text-base font-bold text-orange-400">
                {currentMission.pickups.length} Homes
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Boat Seats</div>
              <div className="font-mono-tabular text-base font-bold text-sky-300">4 Capacity</div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              onClick={onReturnToMenu}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              Back to Menu
            </button>
            <button
              onClick={onBeginMissionFromBriefing}
              className="flex-1 py-2.5 px-5 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LifeBuoy className="w-4 h-4" />
              <span>Launch Rescue Boat</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. PAUSE MENU MODAL
  if (screenMode === 'paused') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto">
        <div className="w-full max-w-sm bg-[#0b1d36] border-2 border-[#23436e] rounded-xl p-6 shadow-2xl">
          <h2 className="font-display text-2xl font-bold text-white text-center">Mission Paused</h2>
          <p className="text-xs text-slate-400 text-center mt-1 mb-5">
            {currentMission.title} · {currentMission.banglaTitle}
          </p>

          <div className="space-y-2.5">
            <button
              onClick={onResumeGame}
              className="w-full py-2.5 px-4 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-display font-bold text-sm transition-colors cursor-pointer"
            >
              Resume Rescue [Esc]
            </button>

            <button
              onClick={onRestartMission}
              className="w-full py-2.5 px-4 rounded-lg bg-[#102542] hover:bg-[#163258] border border-slate-700 text-slate-100 font-semibold text-xs transition-colors cursor-pointer"
            >
              Restart Mission From Beginning
            </button>

            <button
              onClick={onReturnToMenu}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
            >
              Return to Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. VICTORY OR FAILURE RESULTS BREAKDOWN
  if ((screenMode === 'victory' || screenMode === 'failure') && lastScoreBreakdown) {
    const isWin = lastScoreBreakdown.victory;
    const nextMission = MISSIONS.find((m) => m.id === lastScoreBreakdown.missionId + 1);

    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/70 pointer-events-auto">
        <div className="launch-panel w-full max-w-md bg-[#0b1d36] border-2 border-orange-500 rounded-xl p-6 shadow-2xl">
          <div className="text-center border-b border-slate-800 pb-4 mb-4">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[#102542] border border-slate-700 mb-2">
              {isWin ? (
                <Award className="w-6 h-6 text-emerald-400" />
              ) : (
                <ShieldAlert className="w-6 h-6 text-red-400" />
              )}
            </div>
            <h2 className="font-display text-2xl font-extrabold text-white">
              {isWin ? 'All Villagers Safely Evacuated!' : 'Mission Incomplete'}
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              {isWin
                ? 'Every stranded villager reached the Shapla Primary School Shelter.'
                : lastScoreBreakdown.failureReason}
            </p>

            {isWin && (
              <div className="flex items-center justify-center gap-2 mt-3">
                {[1, 2, 3].map((s) => (
                  <Star
                    key={s}
                    className={`w-7 h-7 ${
                      s <= lastScoreBreakdown.starsEarned ? 'text-amber-400 fill-amber-400' : 'text-slate-700'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#102542] rounded-lg p-4 border border-slate-800 space-y-2 text-xs font-mono-tabular mb-5">
            <div className="flex items-center justify-between text-slate-200">
              <span>
                Delivered to Shelter ({lastScoreBreakdown.rescuedCount}/{lastScoreBreakdown.totalRequired} ×
                100):
              </span>
              <span className="font-bold text-emerald-400">+{lastScoreBreakdown.rescuePoints}</span>
            </div>

            {lastScoreBreakdown.priorityBonus > 0 && (
              <div className="flex items-center justify-between text-amber-300">
                <span>Priority Evacuation Bonus:</span>
                <span className="font-bold">+{lastScoreBreakdown.priorityBonus}</span>
              </div>
            )}

            <div className="flex items-center justify-between text-slate-200">
              <span>Remaining Time Bonus ({lastScoreBreakdown.timeRemainingSec}s × 5):</span>
              <span className="font-bold text-sky-300">+{lastScoreBreakdown.timeBonus}</span>
            </div>

            <div className="flex items-center justify-between text-slate-300">
              <span>Obstacle Bump Penalty ({lastScoreBreakdown.collisionsCount} × -25):</span>
              <span className="font-bold text-red-400">-{lastScoreBreakdown.collisionPenalty}</span>
            </div>

            <div className="pt-2 border-t border-slate-700 flex items-center justify-between text-sm font-bold text-white">
              <span>TOTAL MISSION SCORE</span>
              <span className="text-orange-400">{lastScoreBreakdown.totalScore} PTS</span>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 text-center mb-5 font-mono-tabular">
            Star Thresholds: ★ {currentMission.starThresholds[0]} · ★★ {currentMission.starThresholds[1]} ·
            ★★★ {currentMission.starThresholds[2]}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              onClick={onReturnToMenu}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              Mission Select
            </button>

            <button
              onClick={onRestartMission}
              className="px-4 py-2.5 rounded-lg bg-[#132a46] hover:bg-[#193658] border border-slate-700 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              Retry Mission
            </button>

            {isWin && nextMission ? (
              <button
                onClick={() => onStartNewRescue(nextMission.id)}
                className="flex-1 py-2.5 px-4 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Next: Mission {nextMission.id + 1}</span>
              </button>
            ) : isWin ? (
              <div className="flex-1 py-2.5 px-3 rounded-lg bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 font-display font-bold text-xs flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>All 5 Operations Complete</span>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  return null;
};
