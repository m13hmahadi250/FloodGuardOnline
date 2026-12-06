/**
 * Projects world locations onto a small navigation display so a player can find the boat, survivors and shelters.
 * Referenced by: HUD.tsx.
 */
import React, { useEffect, useRef } from 'react';
import { HudSnapshot } from '../types/game';
import {
  CANAL_BRIDGE_CONFIG,
  CURRENT_ZONES,
  LAND_ISLANDS,
  SHELTER_CONFIG,
  VILLAGE_HOUSES,
  WORLD_HALF_EXTENT,
  computeNavigableWaterPath,
} from '../world/mapData';

interface MinimapProps {
  hud: HudSnapshot;
}

/**
 * Lightweight 2D Canvas Minimap rendered from actual world map coordinates.
 * Shows landmasses, buildings, current zones, bridge blockade state, docks,
 * shelter, boat heading, and navigable Dijkstra water route guidance.
 */
export const Minimap: React.FC<MinimapProps> = ({ hud }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const padding = 8;
    const drawSpan = size - padding * 2;

    const toMapX = (wx: number) => padding + ((wx + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * drawSpan;
    const toMapY = (wz: number) => padding + ((wz + WORLD_HALF_EXTENT) / (WORLD_HALF_EXTENT * 2)) * drawSpan;

    // 1. Deep Floodwater Background
    ctx.fillStyle = '#092234';
    ctx.fillRect(0, 0, size, size);

    // 2. Active Monsoon Current Zones (if mission has active currents)
    if (hud.missionId === 3 || hud.missionId === 5) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      for (const cz of CURRENT_ZONES) {
        const x1 = toMapX(cz.minX);
        const y1 = toMapY(cz.minZ);
        const x2 = toMapX(cz.maxX);
        const y2 = toMapY(cz.maxZ);
        ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      }
    }

    // 3. Raised Landmasses / Island Banks
    ctx.fillStyle = '#1e3f2b';
    for (const isl of LAND_ISLANDS) {
      const ix = toMapX(isl.x);
      const iy = toMapY(isl.z);
      const iw = (isl.width / (WORLD_HALF_EXTENT * 2)) * drawSpan;
      const id = (isl.depth / (WORLD_HALF_EXTENT * 2)) * drawSpan;
      ctx.fillRect(ix - iw * 0.5, iy - id * 0.5, iw, id);
    }

    // 4. Navigable Boundary Frame
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(padding, padding, drawSpan, drawSpan);

    // 5. All Village Houses
    for (const h of VILLAGE_HOUSES) {
      const hx = toMapX(h.x);
      const hy = toMapY(h.z);
      const hw = Math.max(4, (h.width / (WORLD_HALF_EXTENT * 2)) * drawSpan);
      const hd = Math.max(4, (h.depth / (WORLD_HALF_EXTENT * 2)) * drawSpan);
      ctx.fillStyle = h.hasPickupZone ? '#64748b' : '#334155';
      ctx.fillRect(hx - hw * 0.5, hy - hd * 0.5, hw, hd);
    }

    // 6. Kaliganj Canal Bridge (open vs blocked red X)
    const brX = toMapX(CANAL_BRIDGE_CONFIG.centerX);
    const brY = toMapY(CANAL_BRIDGE_CONFIG.centerZ);
    ctx.strokeStyle = hud.bridgeBlocked ? '#ef4444' : '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(brX - 7, brY);
    ctx.lineTo(brX + 7, brY);
    ctx.stroke();

    if (hud.bridgeBlocked) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(brX - 5, brY - 5);
      ctx.lineTo(brX + 5, brY + 5);
      ctx.moveTo(brX + 5, brY - 5);
      ctx.lineTo(brX - 5, brY + 5);
      ctx.stroke();
    }

    // 7. Compute Active Goal & Navigable Dijkstra Water Route (never through buildings!)
    let activeGoal: { x: number; z: number; color: string } | null = null;
    if (hud.medicalDepotAvailable && hud.freeSeats > 0) {
      activeGoal = {
        x: hud.medicalDepotPos.x,
        z: hud.medicalDepotPos.z,
        color: '#38bdf8',
      };
    } else if (hud.hasMedicalCargo) {
      const medTarget = hud.pickups.find((p) => p.requiresMedical && !p.medicalDelivered);
      if (medTarget) {
        activeGoal = {
          x: medTarget.dockX,
          z: medTarget.dockZ,
          color: '#ef4444',
        };
      }
    } else if (hud.freeSeats === 0 || (hud.waitingCount === 0 && hud.onboardCount > 0)) {
      activeGoal = {
        x: SHELTER_CONFIG.dockX,
        z: SHELTER_CONFIG.dockZ,
        color: '#22c55e',
      };
    } else {
      let bestDist = Infinity;
      for (const p of hud.pickups) {
        if (p.waitingCount <= 0) continue;
        if (p.requiresMedical && !p.medicalDelivered) continue;
        const d = Math.hypot(hud.boatX - p.dockX, hud.boatZ - p.dockZ) - (p.isPriority ? 90 : 0);
        if (d < bestDist) {
          bestDist = d;
          activeGoal = {
            x: p.dockX,
            z: p.dockZ,
            color: p.isPriority ? '#f59e0b' : '#fb923c',
          };
        }
      }
    }

    if (activeGoal) {
      const path = computeNavigableWaterPath(
        hud.boatX,
        hud.boatZ,
        activeGoal.x,
        activeGoal.z,
        hud.bridgeBlocked,
      );
      if (path.length >= 2) {
        ctx.save();
        ctx.strokeStyle = activeGoal.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(toMapX(path[0].x), toMapY(path[0].z));
        for (let i = 1; i < path.length; i++) {
          ctx.lineTo(toMapX(path[i].x), toMapY(path[i].z));
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 8. Medical Supply Depot Marker (when relevant)
    if (hud.medicalDepotAvailable) {
      const mx = toMapX(hud.medicalDepotPos.x);
      const my = toMapY(hud.medicalDepotPos.z);
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(mx - 1.2, my - 3.8, 2.4, 7.6);
      ctx.fillRect(mx - 3.8, my - 1.2, 7.6, 2.4);
    }

    // 9. School Shelter Marker (Green Circle)
    const sx = toMapX(SHELTER_CONFIG.centerX);
    const sy = toMapY(SHELTER_CONFIG.centerZ);
    ctx.beginPath();
    ctx.arc(sx, sy, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#22c55e';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Small house silhouette inside shelter circle
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(sx, sy - 4.2);
    ctx.lineTo(sx - 4.2, sy);
    ctx.lineTo(sx - 2.6, sy);
    ctx.lineTo(sx - 2.6, sy + 3.5);
    ctx.lineTo(sx + 2.6, sy + 3.5);
    ctx.lineTo(sx + 2.6, sy);
    ctx.lineTo(sx + 4.2, sy);
    ctx.closePath();
    ctx.fill();

    // 10. Waiting Rescue Pickup Markers
    for (const p of hud.pickups) {
      if (p.waitingCount <= 0) continue;
      const px = toMapX(p.porchX);
      const py = toMapY(p.porchZ);

      ctx.beginPath();
      ctx.arc(px, py, p.isPriority ? 6.5 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle =
        p.requiresMedical && !p.medicalDelivered ? '#ef4444' : p.isPriority ? '#f59e0b' : '#f97316';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#091526';
      ctx.font = 'bold 8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(p.waitingCount), px, py + 0.5);
    }

    // 11. Rescue Boat Position & Heading Arrow
    const bx = toMapX(hud.boatX);
    const by = toMapY(hud.boatZ);
    const forwardX = -Math.sin(hud.boatHeading);
    const forwardZ = -Math.cos(hud.boatHeading);
    const angle = Math.atan2(forwardZ, forwardX);

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(angle);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(18, -9);
    ctx.lineTo(18, 9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(6.5, 0);
    ctx.lineTo(-4.5, -4);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [hud]);

  return (
    <div className="relative bg-[#0c213b] border-2 border-[#2b4d78] rounded-xl p-1.5 shadow-xl pointer-events-auto">
      <div className="flex items-center justify-between text-[10px] font-bold text-slate-300 px-1 pb-1">
        <span>VILLAGE MAP</span>
        <span className="text-sky-300">N ▲</span>
      </div>
      <canvas
        ref={canvasRef}
        width={176}
        height={176}
        className="rounded-lg border border-slate-700/70 block"
      />
      <div className="mt-1 flex items-center justify-between text-[9px] text-slate-300 px-0.5">
        <span className="flex items-center gap-1">
          <span className="inline-block w-2 h-2 rounded-full bg-orange-500" />
          Rescue
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-400" />
          Priority
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
          Shelter
        </span>
      </div>
    </div>
  );
};
