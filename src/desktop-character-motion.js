'use strict';
const WIDTH=192,HEIGHT=232;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function limits(area,w=WIDTH,h=HEIGHT){
  if(!area)return null;
  const {x,y,width,height}=area;
  if(![x,y,width,height,w,h].every(Number.isFinite)||w<=0||h<=0||width<w||height<h)return null;
  return {left:x,right:x+width-w,top:y,floor:y+height-h};
}
function rest(area,ratio=.84,w=WIDTH,h=HEIGHT){
  const l=limits(area,w,h);return l?{x:Math.round(l.left+(l.right-l.left)*clamp(ratio,0,1)),y:l.floor}:null;
}
function overlaps(a,b,w=WIDTH,h=HEIGHT){return a.x<b.x+b.width&&a.x+w>b.x&&a.y<b.y+b.height&&a.y+h>b.y;}
function perch(area,window,w=WIDTH,h=HEIGHT){
  const l=limits(area,w,h);if(!l||!window||![window.x,window.y,window.width,window.height].every(Number.isFinite))return null;
  const y=window.y-h+12;
  if(y<l.top||y>l.floor||window.width<40||window.height<=0||window.x>=area.x+area.width||window.x+window.width<=area.x)return null;
  return {x:Math.round(clamp(window.x+window.width*.75-w/2,l.left,l.right)),y:Math.round(y)};
}
function createMotion({area,now=0,ratio=.84,width=WIDTH,height=HEIGHT}={}){
  let pos=rest(area,ratio,width,height),target=pos?.x,last=now,due=now+8000,vy=0,mode='idle',direction=1,index=0;
  const bounds=()=>limits(area,width,height);
  function place(a,r=ratio,t=last){area=a;ratio=r;pos=rest(area,r,width,height);park(t);return snapshot();}
  function park(t=last){vy=0;mode='idle';target=pos?.x;due=t+8000;last=t;}
  function jump(t=last){if(!pos||mode==='jump')return false;vy=-390;mode='jump';last=t;return true;}
  function snapshot(){return pos&&{x:Math.round(pos.x),y:Math.round(pos.y),motion:mode,direction};}
  function step(t,{active=true,roam=false,near=false,obstacles=[],idleMs=0,sleepAfter=60000}={}){
    const dt=clamp((t-last)/1000,0,.1);last=t;
    const l=bounds();if(!l||!pos)return null;
    if(!active||(near&&mode!=='jump')){if(mode==='jump')pos.y=l.floor;park(t);return snapshot();}
    if(mode==='jump'){
      vy+=980*dt;pos.y=clamp(pos.y+vy*dt,l.top,l.floor);
      if(pos.y===l.top&&vy<0)vy=0;
      if(pos.y===l.floor&&vy>=0){mode='idle';due=t+7000;}
      return snapshot();
    }
    if(idleMs>=sleepAfter){mode='sleep';return snapshot();}
    if(mode==='sleep'){mode='stretch';due=t+1500;return snapshot();}
    if(mode==='stretch'){if(t<due)return snapshot();mode='idle';due=t+4000;}
    if(!roam){park(t);return snapshot();}
    if(t>=due&&!['walk','run'].includes(mode)){
      // Spread visits across the work area, returning home every fourth trip.
      const destination=++index%4===0?ratio:.08+.84*((.52+index*.61803398875)%1);
      target=rest(area,destination,width,height).x;
      mode=Math.abs(target-pos.x)>360?'run':'walk';
    }
    if(['walk','run'].includes(mode)){
      direction=target>=pos.x?1:-1;
      const speed=mode==='run'?110:65;
      const next={x:clamp(pos.x+direction*Math.min(Math.abs(target-pos.x),speed*dt),l.left,l.right),y:l.floor};
      // If already overlapping a window, permit escaping, not moving deeper
      // into a new obstacle.
      const depth=(p,b)=>Math.min(p.x+width-b.x,b.x+b.width-p.x);
      if(obstacles.some(b=>overlaps(next,b,width,height)&&depth(next,b)>depth(pos,b))){park(t);mode='sit';due=t+9000;}
      else{pos=next;if(Math.abs(target-pos.x)<1){mode='sit';due=t+5500+(index*3571)%8200;}}
    }
    return snapshot();
  }
  return {step,place,park,jump,snapshot};
}
module.exports={WIDTH,HEIGHT,limits,rest,overlaps,perch,createMotion};
