import * as T from 'three';

export interface HumanMotionState {
  time: number;
  dt: number;
  speed?: number;
  distance?: number;
  seated?: boolean;
  operator?: boolean;
  interacting?: boolean;
  rain?: number;
  turn?: number;
  /** Preserve the existing boarding IK or a mission-specific patient pose. */
  preservePose?: boolean;
}
export interface GaitState { phase: number; blend: number; run: number; }
/** Distance drives stride phase; exponential blending remains stable at varying render rates. */
export function advanceGait(gait:GaitState,speed:number,dt:number,distance?:number):GaitState {
  const h=Number.isFinite(dt)?Math.max(0,Math.min(.15,dt)):0;
  const velocity=Number.isFinite(speed)?Math.min(8,Math.abs(speed)):0;
  const travel=Number.isFinite(distance)?Math.max(0,Math.min(1.2,distance!)):velocity*h;
  return {
    phase:(gait.phase+travel*2.4)%(Math.PI*2),
    blend:T.MathUtils.damp(gait.blend,Math.min(1,velocity/.8),11,h),
    run:T.MathUtils.damp(gait.run,T.MathUtils.smoothstep(velocity,3.3,5.4),7,h),
  };
}
interface CachedHuman {
  rig:T.Object3D;
  upper?:T.Object3D;
  head?:T.Object3D;
  legs:(T.Object3D|undefined)[];
  knees:(T.Object3D|undefined)[];
  feet:(T.Object3D|undefined)[];
  arms:(T.Object3D|undefined)[];
  elbows:(T.Object3D|undefined)[];
  eyes:(T.Object3D|undefined)[];
  materials:{material:T.MeshStandardMaterial;roughness:number}[];
  gait:GaitState;
  seated:boolean;
  seed:number;
}
const humans=new WeakMap<T.Object3D,CachedHuman>();

/** Joint lookup and material collection happen once per actual original character rig. */
export function registerHumanRealism(root:T.Group):void {
  const rig=root.getObjectByName('humanRig');if(!rig)return;
  const materials=new Set<T.MeshStandardMaterial>();
  root.traverse(node=>{if(node instanceof T.Mesh){const list=Array.isArray(node.material)?node.material:[node.material];for(const m of list)if(m instanceof T.MeshStandardMaterial && m.userData.humanCloth)materials.add(m);}});
  humans.set(root,{
    rig,upper:rig.getObjectByName('upperBody'),head:rig.getObjectByName('head'),
    legs:['legL','legR'].map(n=>rig.getObjectByName(n)),knees:['kneeL','kneeR'].map(n=>rig.getObjectByName(n)),
    feet:['footL','footR'].map(n=>rig.getObjectByName(n)),
    arms:['leftArmPivot','rightArmPivot'].map(n=>rig.getObjectByName(n)),elbows:['leftElbow','rightElbow'].map(n=>rig.getObjectByName(n)),
    eyes:['leftEye','rightEye'].map(n=>rig.getObjectByName(n)),materials:[...materials].map(material=>({material,roughness:material.roughness})),
    gait:{phase:0,blend:0,run:0},seated:!!root.userData.characterConfig?.isSeated,seed:(root.userData.motionSeed||0)*.137,
  });
}

/** Local skeletal presentation only. Never changes a player's or NPC's authoritative world transform. */
export function updateHumanRealism(root:T.Group,state:HumanMotionState):void {
  const a=humans.get(root);if(!a)return;
  const dt=Math.max(0,Math.min(.15,state.dt)),t=state.time+a.seed;
  const seated=state.seated??!!root.userData.characterConfig?.isSeated;
  if(a.seated!==seated){a.seated=seated;a.gait={phase:0,blend:0,run:0};}
  a.gait=advanceGait(a.gait,seated?0:state.speed||0,dt,state.distance);
  const {phase,blend,run}=a.gait;
  if(!state.preservePose){
    if(!seated){
      const amplitude=(.49+.20*run)*blend;
      for(let i=0;i<2;i++){
        const cycle=phase+i*Math.PI, swing=Math.sin(cycle),lift=Math.max(0,swing);
        if(a.legs[i])a.legs[i]!.rotation.x=swing*amplitude;
        if(a.knees[i])a.knees[i]!.rotation.x=-lift*(.65+.52*run)*blend;
        if(a.feet[i])a.feet[i]!.rotation.x=T.MathUtils.lerp(-swing*.18,lift*.21,run)*blend;
        if(a.arms[i])a.arms[i]!.rotation.x=state.interacting?.48:-swing*(.38+.24*run)*blend+.035;
        if(a.elbows[i])a.elbows[i]!.rotation.x=T.MathUtils.damp(a.elbows[i]!.rotation.x,state.interacting?1.28:.18+run*.88,10,dt);
      }
      a.rig.position.y=a.rig.scale.y*(.07+Math.sin(phase*2)*.013*blend);
      if(a.upper){a.upper.rotation.x=.07*run*blend;a.upper.rotation.y=Math.sin(phase)*.055*blend;}
    }else{
      a.rig.position.y=-.79*a.rig.scale.y;
      for(let i=0;i<2;i++){
        if(a.arms[i])a.arms[i]!.rotation.x=state.operator?-.18+(i?1:-1)*(state.turn||0)*.045:.19;
        if(a.elbows[i])a.elbows[i]!.rotation.x=state.operator?2.28:1.06;
      }
      if(a.upper){a.upper.rotation.x=0;a.upper.rotation.y=0;}
    }
    if(a.upper)a.upper.position.y=Math.sin(t*1.75)*.0035*(1-blend)+Math.abs(Math.sin(phase))*.019*blend;
  }
  if(a.head){a.head.rotation.y=Math.sin(t*.43)*.035*(1-blend);a.head.rotation.x=Math.sin(t*.76)*.012+(state.rain||0)*.025;}
  const blinkTime=((t%5.1)+5.1)%5.1, blink=blinkTime<.17?Math.sin(blinkTime/.17*Math.PI):0;
  for(const eye of a.eyes)if(eye)eye.scale.y=1-.92*blink;
  for(const item of a.materials)item.material.roughness=Math.max(.45,item.roughness-(state.rain||0)*.22);
}
