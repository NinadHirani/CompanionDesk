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
  function render(ctx,pack,q,frame={}){
    const {width,height}=ctx.canvas;
    ctx.clearRect(0,0,width,height);ctx.save();ctx.scale(width/180,height/210);
    ctx.fillStyle='rgba(14,20,27,.22)';ctx.beginPath();ctx.ellipse(90,200,38,5,0,0,Math.PI*2);ctx.fill();
    // Byte's asymmetric face marker stays viewer-left. Rotate joints for
    // gait without mirroring the character's approved front-facing artwork.
    ctx.translate(90,194+q.bob);ctx.scale(1,q.squash);ctx.rotate(q.lean*(frame.direction===-1?-1:1)*rad);ctx.translate(-90,-194);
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
  return {pose,blend,render,neutral};
});
