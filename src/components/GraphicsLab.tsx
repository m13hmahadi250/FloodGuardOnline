/**
 * Displays renderer metrics and exposes teaching controls for axes, colliders, wireframe and water animation.
 * Referenced by: App.tsx.
 */
import React from 'react';
import { CameraMode, GraphicsLabMetrics } from '../types/game';

interface GraphicsLabProps {
  metrics: GraphicsLabMetrics;
  onToggleColliders: (v: boolean) => void;
  onToggleWireframe: (v: boolean) => void;
  onToggleAxes: (v: boolean) => void;
  onToggleFreezeWater: (v: boolean) => void;
  onCycleCamera: () => CameraMode;
  onClose: () => void;
}

/**
 * Educational Computer Graphics Inspection Panel ("Graphics Lab")
 * Hidden during normal play; toggleable via [G] or HUD button for university project defense.
 */
export const GraphicsLab: React.FC<GraphicsLabProps> = ({
  metrics,
  onToggleColliders,
  onToggleWireframe,
  onToggleAxes,
  onToggleFreezeWater,
  onCycleCamera,
  onClose,
}) => {
  return (
    <aside
      aria-label="Computer Graphics Lab"
      className="fixed top-20 left-4 z-30 w-80 bg-[#091526] border-2 border-orange-500/80 rounded-lg p-3.5 text-xs text-slate-200 shadow-2xl pointer-events-auto"
    >
      <div className="flex items-center justify-between border-b border-slate-700 pb-2 mb-2.5">
        <div>
          <h3 className="font-display font-bold text-sm text-orange-400">Computer Graphics Lab</h3>
          <p className="text-[11px] text-slate-400">Pipeline Telemetry & Scene Inspectors</p>
        </div>
        <button
          onClick={onClose}
          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-colors"
        >
          Close [G]
        </button>
      </div>

      {/* Real-time Pipeline Metrics */}
      <div className="grid grid-cols-2 gap-2 bg-[#0f233c] p-2.5 rounded border border-slate-800 mb-3 font-mono-tabular">
        <div>
          <div className="text-[10px] text-slate-400">FRAME RATE</div>
          <div className="text-sm font-bold text-emerald-400">
            {metrics.fps} FPS{' '}
            <span className="text-xs font-normal text-slate-400">({metrics.frameTimeMs} ms)</span>
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400">QUALITY TIER</div>
          <div className="text-sm font-bold text-sky-300">{metrics.effectiveQuality}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400">DRAW CALLS</div>
          <div className="text-sm font-bold text-white">{metrics.drawCalls}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400">TRIANGLES</div>
          <div className="text-sm font-bold text-white">{metrics.triangles.toLocaleString()}</div>
        </div>
        <div className="col-span-2 pt-1 border-t border-slate-800 flex items-center justify-between">
          <span className="text-[10px] text-slate-400">PROJECTION MATRIX:</span>
          <span className="text-xs font-bold text-orange-300 uppercase">
            {metrics.cameraMode === 'orthographic' ? 'Orthographic' : `Perspective (${metrics.cameraMode})`}
          </span>
        </div>
      </div>

      {/* Interactive Graphics Course Toggles */}
      <div className="space-y-1.5 mb-3">
        <button
          onClick={() => onToggleColliders(!metrics.showColliders)}
          className={`w-full flex items-center justify-between px-3 py-1.5 rounded border text-left transition-colors ${
            metrics.showColliders
              ? 'bg-orange-500/20 border-orange-500 text-orange-200 font-semibold'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span>Bounding Volumes (AABB / Circle)</span>
          <span className="font-mono-tabular">{metrics.showColliders ? 'ON' : 'OFF'}</span>
        </button>

        <button
          onClick={() => onToggleWireframe(!metrics.showWireframe)}
          className={`w-full flex items-center justify-between px-3 py-1.5 rounded border text-left transition-colors ${
            metrics.showWireframe
              ? 'bg-orange-500/20 border-orange-500 text-orange-200 font-semibold'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span>Mesh Topology Wireframe</span>
          <span className="font-mono-tabular">{metrics.showWireframe ? 'ON' : 'OFF'}</span>
        </button>

        <button
          onClick={() => onToggleAxes(!metrics.showAxes)}
          className={`w-full flex items-center justify-between px-3 py-1.5 rounded border text-left transition-colors ${
            metrics.showAxes
              ? 'bg-orange-500/20 border-orange-500 text-orange-200 font-semibold'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span>World & Boat Hierarchy Axes</span>
          <span className="font-mono-tabular">{metrics.showAxes ? 'ON' : 'OFF'}</span>
        </button>

        <button
          onClick={() => onToggleFreezeWater(!metrics.freezeWater)}
          className={`w-full flex items-center justify-between px-3 py-1.5 rounded border text-left transition-colors ${
            metrics.freezeWater
              ? 'bg-orange-500/20 border-orange-500 text-orange-200 font-semibold'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span>Freeze GLSL Water Vertex Waves</span>
          <span className="font-mono-tabular">{metrics.freezeWater ? 'FROZEN' : 'LIVE'}</span>
        </button>

        <button
          onClick={onCycleCamera}
          className="w-full flex items-center justify-between px-3 py-1.5 rounded border bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors"
        >
          <span>Switch Camera Projection [C]</span>
          <span className="font-mono-tabular text-orange-400">{metrics.cameraMode.toUpperCase()}</span>
        </button>
      </div>

      {/* Academic Attribution Note */}
      <div className="bg-[#06101e] p-2.5 rounded border border-slate-800 text-[11px] leading-relaxed text-slate-400">
        <p className="text-slate-200 font-semibold mb-1">Explicit Project Algorithms vs. Three.js:</p>
        <p>
          • <span className="text-slate-200">Explicitly implemented:</span> Fixed-step kinematics,
          SpatialHashGrid broad-phase, Circle-vs-AABB sliding collision, custom GLSL water wave displacement,
          pooled wake particles, and world-to-minimap coordinate projection.
        </p>
        <p className="mt-1">
          • <span className="text-slate-200">Three.js internals:</span> Scene graph matrix multiplication,
          frustum culling, PBR BRDF lighting, and PCF shadow mapping.
        </p>
      </div>
    </aside>
  );
};
