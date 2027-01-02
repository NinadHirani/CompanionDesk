// Team cutout rigs. Bone pivots and closed contours use original atlas coordinates.
// The solver rotates rigid links in a parent chain. Feet stay planted in stance.
(function(root){
  'use strict';
  const rigs={
    rin:{
      root:[199,262],neck:[198,185],lock:[121,96],tuft:[212,44],
      parts:{
        hair:'M40 12H170L162 46Q106 82 121 152L144 192V250H40Z',
        tuft:'M178 12H233V36L218 45L211 50L211 38L178 33Z',
        head:'M41 156L58 110L63 95L106 80L148 51L169 28L202 33L210 43L220 40L226 28H297V207H232L225 183L210 184L192 187L176 181L163 205L135 171L124 155L96 150Z',
        torso:'M176 183L218 182L232 198L242 269L155 269L160 202Z',
        leftSleeve:'M177 193L157 193L135 230L159 241L168 216Z',
        leftCuff:'M151 222L163 233L159 277L135 274L128 241Z',
        leftHand:'M137 273L158 277L154 298H130Z',
        rightSleeve:'M220 192L225 188L241 196L259 230L234 243L227 222Z',
        rightCuff:'M233 230L254 222L267 246L260 272L240 278L236 254Z',
        rightHand:'M240 276L258 272L266 298H242Z',
        leftThigh:'M162 255H201V309L146 309Z',leftShin:'M147 303H199L200 366H138Z',
        leftShoe:'M144 358H196V402H144Z',
        rightThigh:'M198 255H235L241 288L251 309H197Z',rightShin:'M199 304H248L260 365H200Z',
        rightShoe:'M202 358H253V402H202Z'
      },
      arms:[[173,204,154,232,148,274],[225,204,245,232,249,274]],
      legs:[[179,265,175,306,174,360],[219,265,223,306,226,360]],
      fabric:'#d68a25',pant:'#2b2c43'
    },
    kai:{
      root:[158,260],neck:[159,164],lock:[196,191],tuft:[178,38],
      parts:{
        hair:'M200 188L260 203L258 266H223Z',
        tuft:'M137 4H211L200 30L195 44L187 35L166 28L137 18Z',
        head:'M52 5H137L171 27L187 36L196 44L200 24L218 5H258V165L228 153L212 151L184 164L157 171L128 163L100 153L54 160Z',
        torso:'M120 159L193 161L205 190L196 219L205 257L211 280L222 317L184 313L171 272L145 268L135 315L95 301L111 273L117 250L122 213L107 206Z',
        leftSleeve:'M117 184L134 197L125 227L97 220L99 193Z',
        leftCuff:'M98 216L126 222L115 258L81 254Z',
        leftHand:'M90 254L114 260L111 286L83 286Z',
        rightSleeve:'M192 189L205 192L219 219L194 226Z',
        rightCuff:'M194 220L217 216L230 247L229 255L204 259Z',
        rightHand:'M207 257L221 254L228 279L214 283Z',
        leftThigh:'M122 252H160V305H121Z',leftShin:'M124 294L154 300L157 352H108Z',
        leftShoe:'M101 345H154V388H98Z',
        rightThigh:'M157 253H189L195 309H159Z',rightShin:'M160 299L193 300L205 349H161Z',
        rightShoe:'M163 344H219V389H164Z'
      },
      arms:[[120,199,111,221,101,257],[200,198,206,220,214,257]],
      legs:[[142,264,139,301,135,347],[175,264,178,306,182,347]],
      fabric:'#255569',pant:'#2b282b'
    }
  };
  const memory=new WeakMap(),layers=new WeakMap();
  const radians=Math.PI/180;
  function solve(id,f,t,previous){
    const lively=id==='rin',speed=lively?2.35:1.8;
    const phase=t*speed, breath=Math.sin(phase);
    const speaking=f.state==='speaking',listening=f.state==='listening';
    const emphasis=speaking?Math.sin(t*4.5):0;
    const weight=Math.sin(phase*.47);
    const desired={
      spine:weight*1.35+emphasis*.65,
      neck:(f.gaze||0)*3.2+(listening?(lively?6:-5):0)+breath*.8+emphasis*1.4,
      hair:(lively?3.2:4.5)*Math.sin(phase-.7)-weight,
      tuft:Math.sin(phase-.4)*4+emphasis*2,
      leftShoulder:2+breath*1.5+(speaking?4+emphasis*4:0),
      leftElbow:1.4+1.4*Math.sin(phase-.6)+(speaking?9+emphasis*6:0),
      rightShoulder:-2-breath*1.2-(listening?4:0),
      rightElbow:-1.5-1.5*Math.sin(phase-.6)-(speaking?4-emphasis*3:0),
      leftWrist:Math.sin(phase-.9)*2,rightWrist:-Math.sin(phase-.9)*2,
      leftHip:1.3*weight,rightHip:1.3*weight,
    };
    const dt=t-(previous?.time??t);
    const result={time:t,id};
    for(const key of Object.keys(desired)){
      const lag=(key==="hair"||key==="tuft") ? .18 : .105;
      const mix=!previous||previous.id!==id||dt<0||dt>.4?1:1-Math.exp(-dt/lag);
      result[key]=f.reduced||f.active===false?0:(previous?.[key]||0)*(1-mix)+desired[key]*mix;
    }
    return result;
  }
  // Cache tight, transparent source patches per decoded team image. No per-frame
  // pixel readback or image allocation. Body links retain their original size.
  function prepare(sheet,rig){
    if(layers.has(sheet))return layers.get(sheet);
    const patches={};
    for(const [name,contour] of Object.entries(rig.parts)){
      const scratch=document.createElement('canvas');
      scratch.width=310;scratch.height=410;
      const c=scratch.getContext('2d',{willReadFrequently:true});
      c.clip(new Path2D(contour));c.drawImage(sheet,0,0,310,410,0,0,310,410);
      const data=c.getImageData(0,0,310,410).data;
      let x=310,y=410,r=0,b=0;
      for(let i=3;i<data.length;i+=4)if(data[i]){
        const u=(i>>2)%310,v=Math.floor((i>>2)/310);
        x=Math.min(x,u);r=Math.max(r,u);y=Math.min(y,v);b=Math.max(b,v);
      }
      const tile=document.createElement('canvas');
      tile.width=r-x+1;tile.height=b-y+1;
      tile.getContext('2d').drawImage(scratch,-x,-y);
      patches[name]={x,y,tile};
    }
    layers.set(sheet,patches);
    return patches;
  }
  function draw(ctx,sheet,id,f,t,face){
    const rig=rigs[id],pieces=prepare(sheet,rig),q=solve(id,f,t,memory.get(ctx));
    memory.set(ctx,q);
    function paint(name){
      const {tile,x,y}=pieces[name];ctx.drawImage(tile,x,y);
    }
    function joint([x,y],degrees,body){
      ctx.save();ctx.translate(x,y);ctx.rotate(degrees*radians);ctx.translate(-x,-y);
      body();ctx.restore();
    }
    function cap(x,y,r,color){
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
    }
    const sides=['left','right'];
    const [px,py]=rig.root;
    ctx.fillStyle=rig.pant;ctx.fillRect(px-15,py,30,id==='rin'?39:40);
    // A slight horizontal weight transfer. Solve knee and ankle rotations in
    // opposite directions so the shoe has zero net rotation.
    for(const [i,side] of sides.entries()){
      const [hx,hy,kx,ky,ax,ay]=rig.legs[i],angle=q[side+'Hip'];
      const bend=-angle*(1+(ky-hy)/(ay-ky));
      joint([hx,hy],angle,()=>{
        cap(kx,ky,13,rig.pant);paint(side+'Thigh');
        joint([kx,ky],bend,()=>{
          cap(ax,ay,10,rig.pant);paint(side+'Shin');
          joint([ax,ay],-bend-angle,()=>paint(side+'Shoe'));
        });
      });
    }
    joint(rig.root,q.spine,()=>{
      if(id==='kai')joint(rig.lock,q.hair,()=>paint('hair'));
      paint('torso');
      for(const [i,side] of sides.entries()){
        const [x,y,ex,ey,wx,wy]=rig.arms[i];
        cap(x,y,9,rig.fabric);
        joint([x,y],q[side+'Shoulder'],()=>{
          cap(ex,ey,11,rig.fabric);paint(side+'Sleeve');
          joint([ex,ey],q[side+'Elbow'],()=>{
            cap(wx,wy,7,rig.pant);
            joint([wx,wy],q[side+'Wrist'],()=>{
              // The source mittens touched the jacket. Give each an inner
              // outline as it moves away, behind the painted fingers.
              const rin=id==='rin';
              const handX=wx+(rin?(i?1:-1):(i?2:-1));
              cap(handX,wy+9,10,rin?'#321e24':'#261f24');
              cap(handX,wy+9,8.4,rin?'#ffe0cd':'#dfa578');
              paint(side+'Hand');
            });
            paint(side+'Cuff');
          });
        });
      }
      joint(rig.neck,q.neck,()=>{
        if(id==='rin')joint(rig.lock,q.hair,()=>paint('hair'));
        paint('head');joint(rig.tuft,q.tuft,()=>paint('tuft'));face();
      });
    });
  }
  const api={rigs,solve,draw};
  if(typeof module!=='undefined')module.exports=api;
  else root.CompanionBones=api;
})(globalThis);
