/**
 * Owns React screen transitions, user preferences and saved scores. It mounts the village renderer and passes menu actions to GameMenus.
 * Referenced by: main.tsx.
 */
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { GameMenus } from './components/GameMenus';
import { GraphicsLab } from './components/GraphicsLab';
import { HUD } from './components/HUD';
import type { AssetLoadingProgress } from './graphics/assetPipeline';
import type { FloodRescueSceneManager } from './graphics/sceneManager';
import { Controller } from './controller';
import { clearAllSaveData, loadSaveData, writeSaveData } from './storage/saveSystem';
import {
  CheckpointData,
  GraphicsLabMetrics,
  HudSnapshot,
  MenuModal,
  MissionDefinition,
  MissionScoreBreakdown,
  QualityPreset,
  SaveData,
  ScreenMode,
} from './types/game';
import { BOAT_CAPACITY } from './world/mapData';
import { MISSIONS } from './world/missions';

const INITIAL_HUD: HudSnapshot = {
  missionId: 1,
  missionTitle: MISSIONS[0].title,
  banglaTitle: MISSIONS[0].banglaTitle,
  objectiveText: 'Rescue villagers from flooded porches',
  statusBannerText: '',
  timeRemainingSec: MISSIONS[0].timeLimitSec,
  totalTimeSec: MISSIONS[0].timeLimitSec,
  waitingCount: MISSIONS[0].totalVillagers,
  onboardCount: 0,
  rescuedCount: 0,
  totalRequired: MISSIONS[0].totalVillagers,
  boatCapacity: BOAT_CAPACITY,
  freeSeats: BOAT_CAPACITY,
  hasMedicalCargo: false,
  medicalDepotAvailable: false,
  medicalDepotPos: { x: -62, z: 12 },
  bridgeBlocked: false,
  bridgePos: { x: -64, z: -58 },
  inCurrentZone: false,
  hullHealth: 100,
  speedKmh: 0,
  throttleState: 'idle',
  promptType: 'none',
  promptMessage: '',
  activeTargetName: '',
  cameraMode: 'chase',
  effectiveQuality: 'Medium',
  priorityRemaining: 0,
  collisionsCount: 0,
  tutorialStep: 0,
  boatX: 2.5,
  boatZ: 24,
  boatHeading: 0.12,
  pickups: [],
  recoveryCooldownSec: 0,
};

const INITIAL_LAB: GraphicsLabMetrics = {
  fps: 60,
  frameTimeMs: 16.6,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  cameraMode: 'chase',
  effectiveQuality: 'Medium',
  showColliders: false,
  showWireframe: false,
  showAxes: false,
  freezeWater: false,
};

type VillageRequest = { mission:MissionDefinition; mode:'briefing'|'playing'; checkpoint:CheckpointData|null; dispatched?:boolean };
function dispatchedVillage():VillageRequest|null {
  if(location.hash!=='#village')return null;
  const chapter=Number(new URLSearchParams(location.search).get('river'));
  const mission=MISSIONS.find(m=>m.id===chapter-1);
  try{
    return mission&&sessionStorage.getItem('dispatched')===String(chapter)
      ?{mission,mode:'briefing',checkpoint:null,dispatched:true}:null;
  }catch{return null;}
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneManagerRef = useRef<FloodRescueSceneManager | null>(null);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [saveData, setSaveData] = useState<SaveData>(() => loadSaveData());
  const [screenMode, setScreenMode] = useState<ScreenMode>('menu');
  const [activeModal, setActiveModal] = useState<MenuModal>('none');
  const [currentMission, setCurrentMission] = useState<MissionDefinition>(MISSIONS[0]);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [labMetrics, setLabMetrics] = useState<GraphicsLabMetrics>(INITIAL_LAB);
  const [showLab, setShowLab] = useState(false);
  const [showTouchControls, setShowTouchControls] = useState(false);
  const [lastScoreBreakdown, setLastScoreBreakdown] = useState<MissionScoreBreakdown | null>(null);
  const [assetProgress, setAssetProgress] = useState<AssetLoadingProgress | null>(null);
  const [villageRequest,setVillageRequest]=useState<VillageRequest|null>(dispatchedVillage);
  const [sceneLoading,setSceneLoading]=useState(Boolean(villageRequest));

  // Sync audio preferences on mount
  useEffect(() => {
    soundEngine.setSettings(saveData.settings.masterVolume, saveData.settings.muted);
  }, [saveData.settings.masterVolume, saveData.settings.muted]);

  // Callbacks passed via stable ref to FloodRescueSceneManager
  // Store results when the scene signals mission completion and present the score screen.
  const handleMissionEnd = useCallback((breakdown: MissionScoreBreakdown) => {
    setLastScoreBreakdown(breakdown);
    setScreenMode(breakdown.victory ? 'victory' : 'failure');

    setSaveData((prev) => {
      const nextBestScores = { ...prev.bestScores };
      const nextBestStars = { ...prev.bestStars };
      let nextUnlocked = prev.unlockedMissionId;

      if (breakdown.victory) {
        const prevScore = nextBestScores[breakdown.missionId] || 0;
        if (breakdown.totalScore > prevScore) {
          nextBestScores[breakdown.missionId] = breakdown.totalScore;
        }
        const prevStars = nextBestStars[breakdown.missionId] || 0;
        if (breakdown.starsEarned > prevStars) {
          nextBestStars[breakdown.missionId] = breakdown.starsEarned;
        }
        if (breakdown.missionId >= nextUnlocked && breakdown.missionId < MISSIONS.length) {
          nextUnlocked = breakdown.missionId + 1;
        }
      }

      const updated: SaveData = {
        ...prev,
        unlockedMissionId: nextUnlocked,
        bestScores: nextBestScores,
        bestStars: nextBestStars,
        // Clear checkpoint when mission completes
        checkpoint: breakdown.victory ? null : prev.checkpoint,
      };
      writeSaveData(updated);
      return updated;
    });
  }, []);

  const handleCheckpointSaved = useCallback((checkpoint: CheckpointData) => {
    setSaveData((prev) => {
      const updated: SaveData = {
        ...prev,
        checkpoint,
      };
      writeSaveData(updated);
      return updated;
    });
  }, []);

  const handleTutorialComplete = useCallback(() => {
    setSaveData((prev) => {
      if (prev.tutorialCompleted) return prev;
      const updated: SaveData = {
        ...prev,
        tutorialCompleted: true,
      };
      writeSaveData(updated);
      return updated;
    });
  }, []);

  // The opaque atlas menu needs no WebGL scene or world assets. Create the
  // original village renderer only for its dispatch route or legacy Continue.
  useEffect(() => {
    if(!villageRequest)return;
    const container = canvasMountRef.current;
    if (!container) return;
    let cancelled=false,manager:FloodRescueSceneManager|undefined;
    setSceneLoading(true);setWebglError(null);setAssetProgress(null);
    void import('./graphics/sceneManager').then(({FloodRescueSceneManager})=>{
      if(cancelled)return;
      const initialSave = loadSaveData();
      manager = new FloodRescueSceneManager(
      container,
      {
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
          const nextMode = sceneManagerRef.current?.screenMode;
          if (nextMode) {
            setScreenMode((prev) => (prev !== nextMode ? nextMode : prev));
          }
        },
        onLabUpdate: (metrics) => {
          setLabMetrics(metrics);
        },
        onMissionEnd: handleMissionEnd,
        onCheckpointSaved: handleCheckpointSaved,
        onTutorialComplete: handleTutorialComplete,
        onAssetProgress: (prog) => setAssetProgress(prog),
      },
      initialSave.settings.qualityPreset,
      initialSave.settings.reducedMotion,
      initialSave.tutorialCompleted,
    );

      sceneManagerRef.current = manager;
      manager.loadMission(villageRequest.mission,villageRequest.mode,villageRequest.checkpoint);
      if(villageRequest.dispatched)history.replaceState(null,'',location.pathname);
      setCurrentMission(villageRequest.mission);setScreenMode(villageRequest.mode);setSceneLoading(false);
    }).catch(error=>{
      if(cancelled)return;
      manager?.dispose();manager=undefined;sceneManagerRef.current=null;container.replaceChildren();
      setSceneLoading(false);
      setWebglError('The village scene could not start. Enable WebGL 2 and hardware acceleration, or return to the menu. Your saved checkpoint is unchanged.');
      console.warn('Village scene unavailable.',error);
    });

    // Keyboard shortcut [G] to toggle Graphics Lab
    const onKeyDown = (e: KeyboardEvent) => {
      if (sceneManagerRef.current && e.code === 'KeyG' && !e.repeat) {
        setShowLab((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled=true;
      window.removeEventListener('keydown', onKeyDown);
      manager?.dispose();
      if(sceneManagerRef.current===manager)sceneManagerRef.current=null;
      container.replaceChildren();
    };
  }, [villageRequest,handleCheckpointSaved, handleMissionEnd, handleTutorialComplete]);

  // Keep controller menu navigation without starting an invisible 3D world.
  useEffect(()=>{
    if(villageRequest)return;
    const controller=new Controller();let frame=0,lastPoll=0,stopped=false;
    const tick=(now:number)=>{
      frame=0;if(stopped||document.hidden)return;
      frame=requestAnimationFrame(tick);
      if(now-lastPoll<32)return;lastPoll=now;controller.poll();
      document.documentElement.classList.toggle('menu-pad',controller.active);
      const menu=document.querySelector('.atlas-home.modal-open>div:last-child')||document.querySelector('.atlas-home');
      if(menu&&controller.active)controller.menu(menu);
    };
    const visibility=()=>{cancelAnimationFrame(frame);frame=0;if(!document.hidden&&!stopped)frame=requestAnimationFrame(tick);};
    document.addEventListener('visibilitychange',visibility);visibility();
    return()=>{stopped=true;cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',visibility);controller.dispose();document.documentElement.classList.remove('menu-pad');};
  },[villageRequest]);

  // Menu & Gameplay Action Handlers
  const handleStartNewRescue = (missionId: number) => {
    soundEngine.playUiClick();
    location.assign(location.pathname + '?campaign=' + (missionId + 1) + '#relief');
  };

  const handleBeginMissionFromBriefing = () => {
    soundEngine.playUiClick();
    setScreenMode('playing');
    sceneManagerRef.current?.setScreenMode('playing');
  };

  const handleContinueCheckpoint = () => {
    const cp = saveData.checkpoint;
    if (!cp) return;
    soundEngine.playUiClick();
    const mission = MISSIONS.find((m) => m.id === cp.missionId) || MISSIONS[0];
    setCurrentMission(mission);
    setActiveModal('none');
    setSceneLoading(true);setVillageRequest({mission,mode:'playing',checkpoint:cp});
  };

  const handleResumeGame = () => {
    soundEngine.playUiClick();
    setScreenMode('playing');
    sceneManagerRef.current?.setScreenMode('playing');
  };

  const handleRestartMission = () => {
    soundEngine.playUiClick();
    setScreenMode('playing');
    sceneManagerRef.current?.loadMission(currentMission, 'playing', null);
  };

  const handleReturnToMenu = () => {
    soundEngine.playUiClick();
    setScreenMode('menu');
    setVillageRequest(null);setSceneLoading(false);setWebglError(null);setShowLab(false);
  };

  const handleUpdateSettings = (
    qualityPreset: QualityPreset,
    masterVolume: number,
    muted: boolean,
    reducedMotion: boolean,
  ) => {
    soundEngine.playUiClick();
    soundEngine.setSettings(masterVolume, muted);
    if (sceneManagerRef.current) {
      sceneManagerRef.current.reducedMotion = reducedMotion;
      sceneManagerRef.current.setQualityPreset(qualityPreset);
    }

    setSaveData((prev) => {
      const updated: SaveData = {
        ...prev,
        settings: {
          qualityPreset,
          masterVolume,
          muted,
          reducedMotion,
        },
      };
      writeSaveData(updated);
      return updated;
    });
  };

  const handleResetAllProgress = () => {
    soundEngine.playUiClick();
    const fresh = clearAllSaveData();
    setSaveData(fresh);
    if (sceneManagerRef.current) {
      sceneManagerRef.current.tutorialStep = 0;
      sceneManagerRef.current.loadMission(MISSIONS[0], 'menu', null);
    }
  };

  const handleSkipTutorial = () => {
    soundEngine.playUiClick();
    if (sceneManagerRef.current) {
      sceneManagerRef.current.tutorialStep = 5;
      sceneManagerRef.current.emitHudSnapshot();
    }
    handleTutorialComplete();
  };

  if (webglError) {
    return (
      <main className="w-screen h-screen bg-[#081526] flex items-center justify-center p-6 text-center">
        <div className="max-w-md bg-[#0b192c] border-2 border-orange-500 rounded-xl p-6 shadow-2xl">
          <h1 className="font-display text-2xl font-bold text-white mb-2">
            Bangladesh Flood Rescue — বন্যার প্রহরী
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">{webglError}</p>
          <button type="button" onClick={handleReturnToMenu} className="mt-4 rounded bg-orange-500 px-4 py-2 text-slate-950">Return to menu</button>
        </div>
      </main>
    );
  }

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#081526] select-none">
      {/* Dedicated Isolated Full-Viewport WebGL Container */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full z-0" />
      {sceneLoading&&<section className="atlas-loading" style={{zIndex:40}} role="status"><div><h1>Opening river scene</h1><progress aria-label="Loading river scene"/><p><button type="button" onClick={handleReturnToMenu}>Return to menu</button></p></div></section>}

      {/* Active Gameplay HUD */}
      {screenMode === 'playing' && (
        <HUD
          hud={hud}
          muted={saveData.settings.muted}
          showLab={showLab}
          showTouchControls={showTouchControls}
          onToggleMute={() =>
            handleUpdateSettings(
              saveData.settings.qualityPreset,
              saveData.settings.masterVolume,
              !saveData.settings.muted,
              saveData.settings.reducedMotion,
            )
          }
          onToggleLab={() => setShowLab((v) => !v)}
          onToggleTouch={() => setShowTouchControls((v) => !v)}
          onCycleCamera={() => {
            sceneManagerRef.current?.cycleCameraMode();
          }}
          onPause={() => {
            soundEngine.playUiClick();
            setScreenMode('paused');
            sceneManagerRef.current?.setScreenMode('paused');
          }}
          onInteract={() => {
            sceneManagerRef.current?.triggerInteractAction();
          }}
          onRecoverBoat={() => {
            sceneManagerRef.current?.triggerBoatRecovery();
          }}
          onSkipTutorial={handleSkipTutorial}
          onTouchInput={(steer, throttle) => {
            if (sceneManagerRef.current) {
              sceneManagerRef.current.input.analogSteer = steer;
              sceneManagerRef.current.input.analogThrottle = throttle;
            }
          }}
        />
      )}

      {/* Optional Educational Computer Graphics Lab Overlay */}
      {showLab && (
        <GraphicsLab
          metrics={labMetrics}
          onToggleColliders={(v) => sceneManagerRef.current?.setColliderVisibility(v)}
          onToggleWireframe={(v) => sceneManagerRef.current?.setWireframeMode(v)}
          onToggleAxes={(v) => sceneManagerRef.current?.setAxesVisibility(v)}
          onToggleFreezeWater={(v) => sceneManagerRef.current?.setFreezeWater(v)}
          onCycleCamera={() => sceneManagerRef.current?.cycleCameraMode() || 'chase'}
          onClose={() => setShowLab(false)}
        />
      )}

      {/* Title Screen, Mission Briefing, Pause & Results Modals */}
      <GameMenus
        screenMode={screenMode}
        activeModal={activeModal}
        saveData={saveData}
        currentMission={currentMission}
        lastScoreBreakdown={lastScoreBreakdown}
        assetProgress={assetProgress}
        onStartNewRescue={handleStartNewRescue}
        onContinueCheckpoint={handleContinueCheckpoint}
        onBeginMissionFromBriefing={handleBeginMissionFromBriefing}
        onResumeGame={handleResumeGame}
        onRestartMission={handleRestartMission}
        onReturnToMenu={handleReturnToMenu}
        onSetModal={(m) => {
          soundEngine.playUiClick();
          setActiveModal((prev) => (prev === m ? 'none' : m));
        }}
        onUpdateSettings={handleUpdateSettings}
        onResetAllProgress={handleResetAllProgress}
      />
    </main>
  );
}
