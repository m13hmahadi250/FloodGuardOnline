// Each caption selects its own locally bundled Bangla recording. Weather can append
// a second sentence to any dispatch, so play those two recordings in sequence.
import manifest from './radioLines.json';
const recordings: Record<string,string> = manifest;
const weather = 'সামনে ভারী বৃষ্টি! বয়া দেখে আস্তে চলুন।';
export class RadioVoice {
  readonly player = new Audio();
  private sequence = 0;
  private pending = '';
  constructor(volume:number) {
    this.player.volume = volume;
    this.player.preload = 'none';
    // Mobile browsers may initially block a transmission started by the frame loop.
    const unlock = () => {if(this.pending)this.say(this.pending);};
    window.addEventListener('pointerup',unlock);
    window.addEventListener('keydown',unlock);
    window.addEventListener('pagehide',()=>this.stop());
  }
  stop() {
    this.sequence++;
    this.pending='';
    this.player.onended=null;
    this.player.pause();
  }
  say(line:string) {
    this.stop();
    if(!line)return;
    const token=this.sequence;
    const suffix=' · '+weather;
    const parts=line.endsWith(suffix)?[line.slice(0,-suffix.length),weather]:[line];
    const play=(index:number)=>{
      if(token!==this.sequence||index>=parts.length)return;
      const id=recordings[parts[index]];
      if(!id)return;
      this.player.src='/assets/audio/radio/'+id+'.mp3';
      this.player.onended=()=>play(index+1);
      this.player.play().catch(error=>{
        if(token===this.sequence&&error.name==='NotAllowedError')this.pending=line;
      });
    };
    play(0);
  }
}
