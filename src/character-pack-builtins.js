'use strict';

// Original rig geometry. Byte is a lightweight interpretation of the owner's
// approved Unknown Developer character design, not the original 3D mesh.
const e=(joint,x,y,rx,ry,fill,stroke)=>({joint,shape:'ellipse',x,y,rx,ry,fill,...(stroke?{stroke,width:1.5}:{})});
const r=(joint,x,y,w,h,rad,fill,stroke)=>({joint,shape:'rect',x,y,w,h,r:rad,fill,...(stroke?{stroke,width:1.5}:{})});
const p=(joint,points,fill)=>({joint,shape:'polygon',points,fill});
const base={version:1,author:'CompanionDesk',license:'MIT',voice:'system',clips:{}};
const bolt={...base,id:'bolt-v2',name:'Bolt',personality:'Precise, steady and quietly playful.',face:'mouth',
  palette:{primary:'#F4B75D',accent:'#CE7131',ink:'#26313A',light:'#FFF1D6',glow:'#73EBDB',shade:'#586572'},
  parts:[
    r('legL',-10,0,20,36,10,'shade','ink'),r('legL',-16,24,32,17,8,'primary','ink'),
    r('legR',-10,0,20,36,10,'shade','ink'),r('legR',-16,24,32,17,8,'primary','ink'),
    r('armL',-11,-2,22,39,11,'shade','ink'),e('armL',0,36,11,11,'primary','ink'),
    r('armR',-11,-2,22,39,11,'shade','ink'),e('armR',0,36,11,11,'primary','ink'),
    r('torso',-31,-8,62,60,22,'primary','ink'),r('torso',-21,1,42,37,14,'light'),
    r('torso',-15,8,30,20,8,'ink'),e('torso',0,18,5,5,'glow'),
    r('head',-9,32,18,15,6,'shade','ink'),e('head',-48,0,13,19,'accent','ink'),e('head',48,0,13,19,'accent','ink'),
    r('head',-51,-38,102,79,30,'primary','ink'),r('head',-44,-31,88,18,9,'light'),r('head',-42,-21,84,48,18,'ink'),
    e('head',-35,32,5,3,'accent'),e('head',35,32,5,3,'accent'),
    r('antenna',-4,-20,8,23,4,'shade','ink'),e('antenna',0,-23,9,9,'glow','ink'),e('antenna',-2,-26,3,3,'light')]};
const byte={...base,id:'byte-preview',name:'Byte',author:'Unknown Developer',license:'Owner-provided design; geometry MIT',
  face:'mouthless',personality:'Curious, confident, slightly mischievous and helpful.',
  palette:{primary:'#30363B',accent:'#B8F35A',ink:'#121519',light:'#F2EDDB',glow:'#F2EDDB',shade:'#4B535A'},
  parts:[
    r('legL',-11,-1,22,35,6,'ink'),r('legL',-10,8,8,15,3,'shade'),r('legL',-15,24,29,17,6,'light','ink'),r('legL',-5,26,6,5,2,'accent'),
    r('legR',-11,-1,22,35,6,'ink'),r('legR',2,8,8,15,3,'shade'),r('legR',-14,24,29,17,6,'light','ink'),r('legR',-1,26,6,5,2,'accent'),
    r('armL',-12,-2,24,38,9,'primary','ink'),r('armL',-10,27,20,5,2,'accent'),e('armL',0,38,11,11,'ink'),
    r('armR',-12,-2,24,38,9,'primary','ink'),r('armR',-10,27,20,5,2,'accent'),e('armR',0,38,11,11,'ink'),
    e('torso',0,-8,31,13,'shade','ink'),r('torso',-33,-6,66,55,11,'primary','ink'),
    p('torso',[[-12,-4],[12,-4],[16,45],[-16,45]],'light'),
    p('torso',[[-32,-1],[-17,-5],[-10,45],[-31,43]],'shade'),p('torso',[[32,-1],[17,-5],[10,45],[31,43]],'shade'),
    r('torso',-30,6,16,12,2,'ink'),r('torso',-27,9,10,2,1,'accent'),r('torso',-27,13,7,2,1,'light'),
    r('torso',-30,27,15,12,2,'primary','ink'),r('torso',15,27,15,12,2,'primary','ink'),
    e('head',-47,0,13,21,'light','ink'),e('head',47,0,13,21,'light','ink'),
    r('head',-54,-4,7,10,3,'accent'),r('head',47,-4,7,10,3,'accent'),
    r('head',-51,-40,102,78,34,'ink','shade'),r('head',-43,-32,86,62,27,'#090C10'),
    p('head',[[-37,-26],[-19,-32],[27,-32],[39,-22],[3,-25]],'#30363B'),r('head',-27,-21,15,3,1.5,'accent')]};
const pip={...base,id:'pip-v2',name:'Pip',personality:'Cheerful and quick.',face:'mouth',
  palette:{primary:'#2DD4BF',accent:'#0F766E',ink:'#123534',light:'#A8FFF0',glow:'#F6FFFB',shade:'#19978C'},
  parts:[e('legL',0,24,17,13,'accent','ink'),e('legR',0,24,17,13,'accent','ink'),
    e('armL',-6,20,13,22,'shade','ink'),e('armR',6,20,13,22,'shade','ink'),e('torso',0,7,43,48,'primary','ink'),
    e('head',0,13,53,53,'primary','ink'),e('head',-15,-19,23,10,'light'),e('head',-33,20,7,4,'accent'),e('head',33,20,7,4,'accent')]};
const nova={...base,id:'nova-v2',name:'Nova',personality:'Quietly curious and focused.',face:'mouth',
  palette:{primary:'#A78BFA',accent:'#6948CA',ink:'#241C43',light:'#F2E8FF',glow:'#FFFFFF',shade:'#8471C7'},
  parts:[e('legL',0,24,12,11,'accent','ink'),e('legR',0,24,12,11,'accent','ink'),
    e('armL',-5,16,12,20,'shade','ink'),e('armR',5,16,12,20,'shade','ink'),e('torso',0,9,38,42,'accent','ink'),
    p('head',[[0,-56],[54,6],[0,61],[-54,6]],'primary'),p('head',[[0,-42],[35,4],[0,30],[-35,4]],'shade'),
    p('head',[[0,-56],[54,6],[0,-12],[-54,6]],'light')]};
module.exports={bolt,byte,pip,nova};
