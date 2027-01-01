// One seeded illustration per colour scheme. No image requests or frame loop.
export function paintLandscape(canvas, night) {
  const w = canvas.width = 1800, h = canvas.height = 1250;
  const c = canvas.getContext('2d');
  let seed = 7263;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const wash = (a,b,y,end) => {
    const g=c.createLinearGradient(0,y,0,end);
    g.addColorStop(0,a); g.addColorStop(1,b); return g;
  };
  c.fillStyle = wash(...(night ? ['#142631','#466265'] : ['#cde7ec','#fff9ea']),0,840);
  c.fillRect(0,0,w,h);
  const haze=(x,y,r,color) => {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+'00');
    c.fillStyle=g; c.fillRect(x-r,y-r,r*2,r*2);
  };
  haze(940,410,940,night?'#43656589':'#fffefae0');
  haze(1490,710,510,night?'#ffd89125':'#ffe4baae');
  if(night) for(let n=0;n<105;n++) {
    c.fillStyle='#faffff77';c.beginPath();c.arc(rand()*w,rand()*680,rand()*1.6,0,7);c.fill();
  }
  // Drifting bands of low cloud.
  for(let i=0;i<20;i++){
    c.save();c.translate(rand()*w,90+rand()*680);c.scale(1,.09+rand()*.14);
    haze(0,0,65+rand()*390,night?'#d2f5ff0d':'#ffffff55'); c.restore();
  }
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
  const layers=night?['#4a686a','#3b595b','#304b50','#223e45','#152f36','#0c222a']:['#d3e2db','#aecdc6','#8eb5ae','#608f89','#386d68','#164c49'];
  const heights=[
    [625,675,642,726,695,789,744,710,742,643,674,600,615],
    [695,726,808,749,805,826,840,815,752,768,708,740,668],
    [758,843,891,875,918,879,933,835,856,808,855,793,750],
    [855,920,1016,991,1036,990,1035,1000,984,939,916,892,847],
    [986,1046,1076,1123,1165,1110,1105,1084,1106,1059,1028,961,919],
    [1097,1143,1190,1222,1280,1300,1300,1263,1244,1200,1153,1132,1040]
  ];
  heights.forEach((points,i)=>{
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
    if(i===5) for(const x of [11,42,126,1630,1700,1757,1793]) pine(x,values[x]+10,110+rand()*157,layers[i]);
  });
  // A small flock at the horizon.
  c.strokeStyle=night?'#aecaca':'#52716e';c.lineWidth=2.6;c.lineCap='round';
  for(const [x,y,r] of [[245,506,16],[194,542,11],[295,490,9],[316,525,7],[1520,410,10],[1552,389,7]]){
    c.beginPath();c.moveTo(x-r,y-r*.35);c.quadraticCurveTo(x-r*.55,y-r*.44,x,y+r*.2);
    c.quadraticCurveTo(x+r*.43,y-r*.66,x+r,y-r*.62);c.stroke();
  }
  const dots=c.getImageData(0,0,w,h), data=dots.data;
  for(let i=0;i<data.length;i+=4){
    const v=(rand()-.5)*9;
    data[i]+=v;data[i+1]+=v;data[i+2]+=v;
  }
  c.putImageData(dots,0,0);
}
