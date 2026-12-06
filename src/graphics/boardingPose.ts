// Solve two hinged bones in the shoulder/hip parent's coordinates. Targets are
// world points on the handline or deck, so hull motion moves the contact with it.
import * as T from 'three';

const down=new T.Vector3(0,-1,0), axis=new T.Vector3(), bend=new T.Vector3();
const joint=new T.Vector3(), tip=new T.Vector3(), inverse=new T.Quaternion();
export function reachContact(first:T.Object3D,second:T.Object3D,world:T.Vector3,
  length:number, lower:number, outward:number, forward:number, weight:number){
  tip.copy(world); first.parent!.worldToLocal(tip);tip.sub(first.position);
  const distance=T.MathUtils.clamp(tip.length(),Math.abs(length-lower)+.001,length+lower-.001);
  axis.copy(tip).normalize();
  bend.set(outward,0,forward);bend.addScaledVector(axis,-bend.dot(axis)).normalize();
  const along=(length*length-lower*lower+distance*distance)/(2*distance);
  joint.copy(axis).multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,length*length-along*along)));
  tip.copy(axis).multiplyScalar(distance).sub(joint).normalize();
  const q=inverse.setFromUnitVectors(down,joint.normalize());
  first.quaternion.slerp(q,weight);
  tip.applyQuaternion(inverse.copy(first.quaternion).invert());
  second.quaternion.slerp(inverse.setFromUnitVectors(down,tip),weight);
}
