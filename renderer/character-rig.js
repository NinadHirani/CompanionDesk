'use strict';
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.CompanionRig=factory();
})(typeof self!=='undefined'?self:this,function(){
  const pivots={torso:[90,117],head:[90,65],armL:[57,117],armR:[123,117],legL:[76,155],legR:[104,155],antenna:[90,28]};
  const rad=Math.PI/180;
  const neutral=Object.freeze({bob:0,head:0,armL:0,armR:0,legL:0,legR:0,antenna:0,eye:1,mouth:.25,lean:0,squash:1});
  function pose(state,t,reduced=false){
    const q={...neutral};
    if(reduced) return q;
    const a=Math.sin(t*2.8),w=Math.sin(t*7);
    q.bob=a*1.8;q.head=a*2;q.antenna=Math.sin(t*3.4)*5;
    const blink=t%4.7;if(blink>4.5)q.eye=Math.max(.12,Math.abs(blink-4.6)*9);
    if(state==='walk'||state==='run'){
      const k=state==='run'?1.4:1;q.legL=w*26*k;q.legR=-w*26*k;q.armL=-w*22*k;q.armR=w*22*k;
      q.bob=-Math.abs(w)*5*k;q.lean=state==='run'?9:4;
    }else if(state==='jump'){q.armL=36;q.armR=-36;q.legL=-18;q.legR=18;q.bob=-5;}
    else if(state==='sleep'){q.eye=.1;q.head=11;q.bob=a*.7+9;q.squash=.91;}
    else if(state==='sit'){q.legL=-32;q.legR=32;q.bob=8;q.squash=.95;}
    else if(state==='stretch'){q.armL=135;q.armR=-135;q.bob=-3;q.eye=.7;}
    else if(state==='listening'){q.head=-9;q.armR=-42;q.eye=1.1;}
    else if(state==='thinking'){q.head=a*7;q.armR=115;q.eye=.75;}
    else if(state==='speaking'){q.mouth=.4+Math.abs(Math.sin(t*12))*.6;q.head=a*4;q.armR=-20+a*8;}
    else if(state==='working'){q.armL=20+w*20;q.armR=-20-w*20;q.head=-4;q.eye=.85;}
    else if(state==='error'){q.head=w*8;q.eye=.65;q.mouth=.15;}
    else if(state==='happy'){q.armL=125;q.armR=-125;q.bob=-Math.abs(w)*7;q.eye=.55;q.mouth=.75;}
    else if(state==='awaiting_approval'||state==='notification'){q.armR=-60;q.eye=1.1;q.head=-4;}
    else if(state==='paused'){Object.assign(q,neutral,{eye:.65});}
    return q;
  }
  function blend(a,b,amount){
    const t=Math.max(0,Math.min(1,amount));
    if(t===0)return {...a};if(t===1)return {...b};
    const r={};for(const k of Object.keys(neutral))r[k]=a[k]+(b[k]-a[k])*t;return r;
  }
  function shape(ctx,p,palette){
    const resolve=c=>palette[c]||c;
    ctx.beginPath();
    if(p.shape==='ellipse')ctx.ellipse(p.x,p.y,p.rx,p.ry,0,0,Math.PI*2);
    else if(p.shape==='rect')ctx.roundRect(p.x,p.y,p.w,p.h,Math.min(p.r,p.w/2,p.h/2));
    else if(p.shape==='polygon'){p.points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();}
    else return;
    ctx.fillStyle=resolve(p.fill);ctx.fill();
    if(p.stroke){ctx.strokeStyle=resolve(p.stroke);ctx.lineWidth=p.width;ctx.lineJoin='round';ctx.stroke();}
  }
  function enterJoint(ctx,id,q){
    const [x,y]=pivots[id];
    if(id==='antenna'){ctx.translate(...pivots.head);ctx.rotate(q.head*rad);ctx.translate(x-pivots.head[0],y-pivots.head[1]);}
    else ctx.translate(x,y);
    ctx.rotate((q[id]||0)*rad);
  }
  // Pip's porcelain finish is reserved for the built-in preset. Custom
  // packages, including ones with the same id, keep their own geometry.
  function pip(ctx,q,frame){
    function paint(x,y,w,h,r,colors){
      const g=ctx.createLinearGradient(x-w*.25,y-h*.5,x+w*.12,y+h*.55);
      colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
      ctx.beginPath();ctx.roundRect(x-w/2,y-h/2,w,h,r);ctx.fillStyle=g;ctx.fill();
    }
    const pearl=['#ffffff','#edf6f4','#b7cecf','#769499'];
    const jade=['#92ffe2','#32d4b5','#197c79','#164d50'];
    const ink=['#44616b','#11252c','#081721','#122b33'];
    function joint(name,draw){ctx.save();enterJoint(ctx,name,q);draw();ctx.restore();}
    for(const side of [-1,1]){
      joint(side<0?'legL':'legR',()=>{
        paint(0,11,23,32,11,ink);paint(side*3,23,30,24,12,pearl);
        paint(side*3,31,21,5,3,jade);
      });
      joint(side<0?'armL':'armR',()=>{
        ctx.rotate(-side*.39);paint(side*3,12,21,40,11,jade);paint(side*3,29,23,23,12,pearl);
      });
    }
    joint('torso',()=>{
      paint(0,13,70,69,30,pearl);
      paint(0,-5,49,10,5,jade);
      paint(14,-5,8,8,4,['#fff4bf','#ffbc52','#ce672c']);
      paint(0,10,43,27,14,ink);paint(0,10,20,6,3,jade);
    });
    joint('antenna',()=>{
      paint(0,-6,6,23,3,ink);paint(0,-16,17,17,9,['#fff4bf','#ffbc52','#ce672c']);
    });
    joint('head',()=>{
      for(const side of [-1,1]) {
        paint(61*side,6,26,45,13,jade);
        paint(70*side,6,12,29,6,pearl);
      }
      paint(0,2,129,94,44,pearl);
      paint(0,3,112,77,36,['#698386','#eefaf8']);
      paint(0,3,108,73,35,ink);
      const x=(frame.gaze||0)*6;
      for(const side of [-1,1]){
        paint(side*23+x,2,11,Math.max(2,q.eye*22),6,['#f2ffff','#69ffe0']);
        paint(side*32+x,15,10,4,2,['#ffb591','#de8769']);
      }
      ctx.beginPath();ctx.moveTo(-7+x,10);ctx.quadraticCurveTo(x,16,7+x,10);
      ctx.lineCap='round';ctx.lineWidth=3;ctx.strokeStyle='#aaffed';ctx.stroke();
      const pulse=Number.isFinite(frame.speechPulse)?frame.speechPulse:q.mouth;
      if(pulse>.3)paint(x,13,12,10*pulse,6,['#aaffed','#5feac8']);
      paint(-14,-23,48,4,2,['#ffffff24','#ffffff05']);
    });
  }
  function drawPipPreview(canvas){
    const ctx=canvas.getContext('2d');
    ctx.save();ctx.translate(canvas.width/2,canvas.height/2);
    const scale=canvas.height/210;ctx.scale(scale,scale);ctx.translate(-90,-98);
    pip(ctx,{...neutral,head:-6},{});
    ctx.restore();
  }
  function render(ctx,pack,q,frame={}){
    const {width,height}=ctx.canvas;
    ctx.clearRect(0,0,width,height);ctx.save();ctx.scale(width/180,height/210);
    ctx.fillStyle='rgba(14,20,27,.22)';ctx.beginPath();ctx.ellipse(90,200,38,5,0,0,Math.PI*2);ctx.fill();
    // Byte's asymmetric face marker stays viewer-left. Rotate joints for
    // gait without mirroring the character's approved front-facing artwork.
    ctx.translate(90,194+q.bob);ctx.scale(1,q.squash);ctx.rotate(q.lean*(frame.direction===-1?-1:1)*rad);ctx.translate(-90,-194);
    if(pack.finish==='porcelain'){pip(ctx,q,frame);ctx.restore();return;}
    for(const p of pack.parts){ctx.save();enterJoint(ctx,p.joint,q);shape(ctx,p,pack.palette);ctx.restore();}
    if(pack.face!=='none'){
      ctx.save();enterJoint(ctx,'head',q);
      const gaze=(frame.gaze||0)*5;
      const pulse=Number.isFinite(frame.speechPulse)?frame.speechPulse:null;
      const eye=q.eye*(pack.face==='mouthless'&&pulse!==null?1-.18*pulse:1);
      ctx.fillStyle=pack.palette.glow;
      for(const x of [-19,19]){
        ctx.beginPath();ctx.roundRect(x-7+gaze,-10+(1-eye)*8,14,Math.max(2,19*eye),7);ctx.fill();
        if(eye>.4&&pack.face!=='mouthless'){ctx.fillStyle=pack.palette.light;ctx.beginPath();ctx.arc(x-2+gaze,-5,2.5,0,Math.PI*2);ctx.fill();ctx.fillStyle=pack.palette.glow;}
      }
      if(pack.face==='mouth'){const mouth=pulse===null?q.mouth:.15+pulse*.85;ctx.beginPath();ctx.roundRect(-8,14,16,2+mouth*9,5);ctx.fill();}
      ctx.restore();
    }
    ctx.restore();
  }
  return {pose,blend,render,neutral,drawPipPreview};
});
