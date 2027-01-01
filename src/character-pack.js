'use strict';

// Versioned declarative asset format. Importing is data-only: no scripts,
// raw SVG/HTML, paths, remote URLs, arbitrary properties or executable clips.
const MAX_BYTES = 128 * 1024;
const JOINTS = Object.freeze(['torso','head','armL','armR','legL','legR','antenna']);
const STATES = Object.freeze(['idle','listening','thinking','speaking','working','paused','awaiting_approval','error','walk','run','jump','sleep','stretch','sit','happy','notification']);
const COLORS = ['primary','accent','ink','light','glow','shade'];
const shapes = {ellipse:['x','y','rx','ry'],rect:['x','y','w','h','r'],polygon:['points']};
const fail = message => { throw new Error('invalid_character_pack: '+message); };
function obj(v,keys) {
  if (!v || typeof v!=='object' || Object.getPrototypeOf(v)!==Object.prototype ||
    Object.keys(v).some(k=>!keys.includes(k))) fail('unexpected field');
}
function str(v,max) { if(typeof v!=='string'||!v.trim()||v.length>max)fail('invalid text');return v.trim(); }
function num(v,min=-240,max=240) {if(!Number.isFinite(v)||v<min||v>max)fail('invalid coordinate');return v;}
function color(v) {if(!COLORS.includes(v)&&!(typeof v==='string'&&/^#[0-9a-fA-F]{6}$/.test(v)))fail('invalid color');return v;}
function validate(raw) {
  obj(raw,['version','id','name','license','author','palette','personality','voice','face','parts','clips']);
  if(raw.version!==1||typeof raw.id!=='string'||!(/^[a-z0-9-]{1,48}$/).test(raw.id))fail('version or id');
  obj(raw.palette,COLORS);
  const palette={};
  for(const k of COLORS){if(typeof raw.palette[k]!=='string'||!(/^#[0-9a-fA-F]{6}$/).test(raw.palette[k]))fail('palette');palette[k]=raw.palette[k];}
  if(!Array.isArray(raw.parts)||!raw.parts.length||raw.parts.length>96)fail('part count');
  const parts=raw.parts.map(part=>{
    if(!part||typeof part!=='object'||!JOINTS.includes(part.joint)||!Object.hasOwn(shapes,part.shape))fail('shape or joint');
    obj(part,['joint','shape','fill','stroke','width',...shapes[part.shape]]);
    const p={joint:part.joint,shape:part.shape,fill:color(part.fill)};
    if(part.stroke!==undefined){p.stroke=color(part.stroke);p.width=num(part.width??1,.5,5);}
    if(part.shape==='polygon'){
      if(!Array.isArray(part.points)||part.points.length<3||part.points.length>32)fail('polygon');
      p.points=part.points.map(pt=>{if(!Array.isArray(pt)||pt.length!==2)fail('point');return pt.map(x=>num(x));});
    }else for(const k of shapes[part.shape])p[k]=num(part[k],['rx','ry','w','h','r'].includes(k)?0:-240,240);
    return p;
  });
  const clips={};obj(raw.clips??{},STATES);
  for(const [key,clip] of Object.entries(raw.clips??{})){if(!STATES.includes(clip))fail('clip');clips[key]=clip;}
  const face=raw.face??'mouth';
  if(!['mouth','mouthless','none'].includes(face))fail('face');
  // OS speech settings/consent remain authoritative.
  if(raw.voice!==undefined&&raw.voice!=='system')fail('voice');
  return {version:1,id:raw.id,name:str(raw.name,40),author:str(raw.author,80),license:str(raw.license,120),
    personality:str(raw.personality??'Helpful companion.',160),palette,voice:'system',face,parts,clips};
}
function parse(text){if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX_BYTES)fail('size limit');return validate(JSON.parse(text));}
module.exports={MAX_BYTES,JOINTS,STATES,validate,parse};
