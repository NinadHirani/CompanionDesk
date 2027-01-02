// Paint the expensive ridges and grain once. Retain only the lake band,
// near pines and a shoreline mask for the moving layer.
export function paintLandscape(canvas, night, aspect) {
  const w = canvas.width = 1800, h = canvas.height = 1250;
  const ratio = Math.max(.28, Math.min(2.4, aspect*h/w || 1));
  const base = canvas.getContext('2d');
  let c = base;
  const surface = (width, height) => {
    const layer = document.createElement('canvas');
    layer.width = width;
    layer.height = height;
    return layer;
  };
  const shore = 1082;
  const water = surface(w, h-shore);
  const near = surface(w, h-770);
  const trees = [];
  const stars = [];
  let seed = 7263;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const wash = (a,b,y,end) => {
    const g=c.createLinearGradient(0,y,0,end);
    g.addColorStop(0,a); g.addColorStop(1,b); return g;
  };
  // Alpine light. Keep the sky clear behind the portrait and concentrate
  // the sharpest detail around the outside of the reading area.
  const sky = c.createLinearGradient(0,0,0,820);
  const colors = night ? ['#101d37','#223f5b','#405977','#cf8584'] :
    ['#96cedb','#d7eeeb','#fff4d6','#ffbd91'];
  colors.forEach((color,i)=>sky.addColorStop([0,.38,.72,1][i],color));
  c.fillStyle = sky;
  c.fillRect(0,0,w,h);
  const haze=(x,y,r,color) => {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+'00');
    c.fillStyle=g; c.fillRect(x-r,y-r,r*2,r*2);
  };
  haze(870,394,790,night?'#518ea951':'#fffff8ce');
  haze(1510,553,560,night?'#ffbc9224':'#ffbf83a0');
  const disk = (x,y,r,ink) => {
    c.fillStyle=ink;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
  };
  if (night) {
    for(let n=0;n<310;n++) {
      const x=rand()*w, y=rand()*660;
      disk(x,y,rand()*1.7,'#f5ffffae');
      if (n%14===0) {
        haze(x,y,9,'#c9f9ff87');
        stars.push({x,y});
      }
    }
    // A faint arc of stars.
    for(let i=0;i<1400;i++) {
      disk(rand()*w, rand()*260 + Math.pow(rand(),2)*100, rand(), '#e8f1ff50');
    }
  }
  const sx=1505, sy=night?311:435;
  haze(sx,sy,night?215:310,night?'#d5e6ff60':'#fffbd9d9');
  c.save();
  c.translate(sx,sy);
  c.scale(1/Math.sqrt(ratio), Math.sqrt(ratio));
  c.translate(-sx,-sy);
  disk(sx,sy,night?41:67,night?'#fff3d7':'#fffef0');
  if(night) for(let j=0;j<22;j++){
    const a=rand()*6.28,r=rand()*31;
    disk(sx+r*Math.cos(a),sy+r*Math.sin(a),rand()*7,'#91857c16');
  }
  c.restore();
  for(let i=0;i<52;i++){
    c.save();c.translate(rand()*w,190+rand()*545);c.scale(1,.016+rand()*.068);
    haze(0,0,90+rand()*430,night?'#ffaa860e':'#ffffff64'); c.restore();
  }
  // Snow on the sunlit faces of the peaks, tapering into the lower mist.
  const path = (points, fill) => {
    c.fillStyle=fill;c.beginPath();
    for(const [x,y] of points) c.lineTo(x,y);
    c.closePath();c.fill();
  };
  function peak(x, y, width, height) {
    const base=y+height;
    if (ratio < .8) y += (base-y)*.28;
    height=base-y;
    const left=[],right=[];
    for(let j=0;j<=72;j++) {
      const t=j/72;
      const z=t*height;
      const noise=()=>Math.sin(t*13+x)*15*t+Math.sin(t*37)*7+(rand()-.5)*12;
      left.push([x-t*width+noise(),y+z]);
      right.push([x+t*width*.88+noise(),y+z]);
    }
    path([...left,...right.reverse()],wash(night?'#5b5876':'#a8b8bc',night?'#696482':'#fde0bd',y,base));
    c.save(); c.clip();
    const face=wash(night?'#b18a9a':'#fff1d9',night?'#665d7a':'#efc8af',y,base);
    path([[x,y],...right.slice().reverse(),[x+width*.32,base],[x+11,y+height*.33],[x+41,y+height*.41]],face);
    for(let i=0;i<27;i++) {
      const t=rand()*.45, dx=width*t*.8;
      const z=y+t*height;
      path([[x+dx,z],[x+dx+rand()*40,z+46],[x+dx+rand()*110,z+rand()*154]],night?'#db93a02d':'#fff8dfaa');
    }
    c.restore();
  }
  for(const args of [[344,574,475,267],[115,412,470,373],[235,507,314,283],[1430,570,365,245],[1745,396,480,366],[1600,540,267,269]]) peak(...args);
  const pine=(x,y,size,color)=>{
    c.save(); c.translate(x,y);c.scale(size*.38,size); c.fillStyle=color;
    c.beginPath(); c.moveTo(-.022,.08); c.lineTo(0,-1); c.lineTo(.022,.08); c.fill();
    for(let side of [-1,1]){
      c.beginPath();c.moveTo(0,-1);
      for(let j=0;j<24;j++){
        const t=(j+1)/25;
        const s=(.08+t)*side*(.43+rand()*.55);
        c.lineTo(s*.45,t*.94-1); c.lineTo(s,t*.94-.95+rand()*.08);
        c.lineTo(s*.32,t*.94-.985);
      }
      c.lineTo(0,0);c.fill();
    }
    c.restore();
  };
  const layers=night?['#585874','#465775','#33556b','#234256','#132b3c','#081c28']:['#d3e2db','#aecdc6','#8eb5ae','#608f89','#386d68','#164c49'];
  const heights=[
    [625,675,642,726,695,789,744,710,742,643,674,600,615],
    [695,726,808,749,805,826,840,815,752,768,708,740,668],
    [758,843,891,875,918,879,933,835,856,808,855,793,750],
    [855,920,1016,991,1036,990,1035,1000,984,939,916,892,847],
    [986,1046,1076,1123,1165,1110,1105,1084,1106,1059,1028,961,919],
    [1008,1089,1152,1236,1300,1320,1310,1320,1293,1260,1176,1115,1004]
  ];
  heights.forEach((points,i)=>{
    if (i === 5) {
      // Reflect the hills in a sheltered alpine lake. Sample only the
      // visible band, then break up the reflection with wind ripples.

      c.save();
      c.translate(0,shore*2);
      c.scale(1,-1);
      c.drawImage(canvas,0,shore-168,w,168,0,shore-168,w,168);
      c.restore();
      c.fillStyle=wash(night?'#688a9677':'#ffefc9bc',night?'#1c4654ed':'#619c9ae6',shore,h);
      c.fillRect(0,shore,w,168);
      for(let k=0;k<1750;k++) {
        const x=rand()*w, y=shore+rand()*168;
        c.fillStyle=rand()<.48?'#174d5a21':(night?'#f1d4c337':'#fff4d59e');
        c.fillRect(x,y,rand()*49,rand()*1.9);
      }
      // Small timber boathouse, lights on after dusk.
      const x=1370, y=1080;
      c.save();
      c.translate(x,y);
      c.scale(1/Math.sqrt(ratio), Math.sqrt(ratio));
      c.translate(-x,-y);
      path([[x-44,y],[x-44,y-29],[x-20,y-53],[x+44,y-29],[x+44,y]],night?'#101f2d':'#755045');
      path([[x-53,y-26],[x-20,y-60],[x+21,y-60],[x+56,y-26],[x+10,y-26],[x-20,y-51],[x-45,y-26]],night?'#091729':'#343f3d');
      for(const dx of [-28,9,25]) {
        c.fillStyle=night?'#ffcb70':'#ffdd9b';c.fillRect(x+dx,y-22,10,13);
        haze(x+dx+5,y-17,25,night?'#ff922980':'#fee29838');
        for(let j=1;j<40;j+=3) {
          c.fillStyle=night?'#ffb24398':'#ffe2a385';
          c.fillRect(x+dx+rand()*8,y+j+7,rand()*14,1.5);
        }
      }
      c.fillStyle=layers[5];c.fillRect(x-88,y,196,5); c.restore();
      water.getContext('2d').drawImage(canvas,0,-shore);
      c = near.getContext('2d');
      c.translate(0,-770);
    }
    const values=Array(w+1);
    function ridge(a,b,amp) {
      if (b-a<2) return;
      const m=(a+b)>>1;
      values[m]=(values[a]+values[b])/2+(rand()-.5)*amp;
      ridge(a,m,amp*.58);ridge(m,b,amp*.58);
    }
    points.forEach((v,k)=>{values[k*150]=v;if(k)ridge((k-1)*150,k*150,44-i*4);});
    c.beginPath();c.moveTo(0,h);
    values.forEach((v,x)=>c.lineTo(x,v));
    c.lineTo(w,h);c.closePath();
    c.fillStyle=wash(layers[i],night?'#426067':'#edf4e9',Math.min(...points),Math.max(...points)+155);
    c.fill();
    if(i>0) for(let x=0;x<w;x+=1+Math.floor(rand()*(i+2))){
      pine(x,values[x]+2,2+Math.pow(rand(),2)*[0,4,11,30,59,114][i],layers[i]);
    }
    if (i === 5) {
      base.drawImage(near,0,770);
      // A separate sprite pivots at each trunk, never at the horizon.
      for (const x of [11,42,126,1630,1700,1757,1793]) {
        const size=110+rand()*157;
        const tree=surface(240,300);
        c=tree.getContext('2d');
        pine(120,270,size,layers[i]);
        trees.push({tree,x,y:values[x]+10,size});
      }
      c=base;
    }
  });
  const dots=c.getImageData(0,0,w,h), data=dots.data;
  for(let i=0;i<data.length;i+=4){
    const v=(rand()-.5)*9;
    data[i]+=v;data[i+1]+=v;data[i+2]+=v;
  }
  c.putImageData(dots,0,0);
  return { night, ratio, trees, water, stars, near, shore };
}
