// Bake the printed chart once. Route ink is redrawn on top when its destination changes.
import {riverLand, itinerary, terminals, type Point} from '../world/atlasRiver';
export const bounds={left:-260,top:-755,width:920,height:760};
let paper:HTMLCanvasElement|undefined;
export function chartPaper(){
  if(paper)return paper;
  paper=document.createElement('canvas'); paper.width=460;paper.height=380;
  const g=paper.getContext('2d')!, img=g.createImageData(460,380);
  for(let j=0;j<380;j++)for(let i=0;i<460;i++){
    const x=bounds.left+i*2,z=bounds.top+j*2,y=riverLand(x,z);
    const water=y<0, edge=Math.abs(y)<.35;
    const rgb=water?[133,177,172]:y<1.4?[214,200,159]:[235,222,183];
    const grain=((i*31+j*13+i*j*3)%11)-5;
    const contour=!water && Math.sin(x*.095+Math.cos(z*.14)+z*.062)>.94;
    const v=grain-(edge?24:contour?15:0);
    const n=(j*460+i)*4;
    for(let c=0;c<3;c++)img.data[n+c]=rgb[c]+v;
    img.data[n+3]=255;
  }
  g.putImageData(img,0,0);return paper;
}
export function inkRoute(g:CanvasRenderingContext2D,path:Point[],X:(a:number)=>number,Y:(b:number)=>number,width:number) {
  if(!path.length)return;
  g.save();g.lineJoin='round';g.lineCap='round';
  g.beginPath();path.forEach(([x,z],i)=>i?g.lineTo(X(x),Y(z)):g.moveTo(X(x),Y(z)));
  g.strokeStyle='#fff4d5';g.lineWidth=width+2;g.stroke();
  g.setLineDash([width*2,width*1.65]);g.strokeStyle='#b6482b';g.lineWidth=width;g.stroke();g.restore();
}
export function drawBriefing(canvas:HTMLCanvasElement,id:number){
  canvas.width=920;canvas.height=760;
  const g=canvas.getContext('2d')!, X=(x:number)=>x-bounds.left, Y=(z:number)=>z-bounds.top;
  g.drawImage(chartPaper(),0,0,920,760);inkRoute(g,itinerary(id),X,Y,5);
  const stops: [string,Point][]=[['Launch ghat',terminals.launch],['Kadamtali',terminals.family],['Shapla School',terminals.school],['Bazar Clinic',terminals.clinic],['Bridgehead',terminals.bridge],['Char ghat',terminals.char]];
  g.font='bold 19px Georgia';
  for(const [name,[x,z]] of stops){g.fillStyle='#a23e28';g.beginPath();g.arc(X(x),Y(z),5,0,7);g.fill();g.fillStyle='#f6ecd5';g.fillRect(X(x)+8,Y(z)-18,g.measureText(name).width+12,24);g.fillStyle='#163f38';g.fillText(name,X(x)+14,Y(z));}
  g.fillText('▲ N',856,40);
}
