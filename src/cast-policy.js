'use strict';
const styles = Object.freeze({
  rin:'Rin is lively, curious, candid and gently playful. Use warm short phrases and occasional light humour.',
  kai:'Kai is calm, observant and direct. Prefer understated wit and a precise next step.'
});
function style(db) {
  let id;
  try { id=JSON.parse(db.getSetting('desktop_character_v2','{}')).pack; } catch { return ''; }
  return Object.hasOwn(styles,id) ? styles[id]+' Keep the user’s chosen name and preferences. Respond seriously to distress. Never invent feelings or shared experiences.' : '';
}
function quiet(settings,date) {
  if (settings.proactive_quiet_enabled===false) return false;
  const time=String(date.getHours()).padStart(2,'0')+':'+String(date.getMinutes()).padStart(2,'0');
  const start=settings.proactive_quiet_start||'22:00', end=settings.proactive_quiet_end||'09:00';
  return start<end ? time>=start && time<end : time>=start || time<end;
}
function socialClock(start) {
  let after=start+1800000, pending=false, ignored=0;
  return {
    due(now,blocked){
      if (blocked || now<after) return false;
      if(pending) ignored++;
      if(ignored>=2){after=now+86400000;ignored=0;pending=false;return false;}
      pending=true;
      after=now+(ignored?3600000:1800000);
      return true;
    },
    reset(now){after=now+1800000;ignored=0;pending=false;}
  };
}
module.exports={style,quiet,styles,socialClock};

function time(value){
  return typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)?value:'';
}
function briefingDue(at,last,day,now){
  return Boolean(time(at)) && (!last || last<day) &&
    now.getHours()*60+now.getMinutes()>=Number(at.slice(0,2))*60+Number(at.slice(3));
}
function maskHit(bits,x,y){
  if(!(bits instanceof Uint8Array)||bits.length!==1392||!(x>=0&&x<1&&y>=0&&y<1))return false;
  const index=Math.floor(y*116)*96+Math.floor(x*96);
  return Boolean(bits[index>>3]&(1<<(index&7)));
}
function speechPulse(elapsed,duration){
  if(elapsed<0||elapsed>=duration)return 0;
  const beats=Math.max(1,Math.round(duration/180));
  return Math.sin(Math.PI*(elapsed/duration*beats%1));
}
Object.assign(module.exports,{time,briefingDue,maskHit,speechPulse});
