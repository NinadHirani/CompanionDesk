// Time is measured in seconds of visible, unpaused scenery. All coordinates
// use the same 1800 × 1250 space as the landscape, including on narrow screens.
const {sin, cos, PI} = Math;
const birds = [[335,351,15],[278,384,10],[379,322,8],[408,353,6],[1260,420,10],[1294,399,7]];
const period = (n, length) => ((n % length) + length) % length;

export function birdPose(i, t) {
  const [start, height, size] = birds[i];
  const right = i < 4;
  const wind = right ? 32 : -24;
  const x = period(start + wind*t + 40, 1880) - 40;
  const y = height + 27*sin(t*.39+i*.28) + 7*cos(t*1.33 + i);
  // Short flapping bursts alternate with longer glides.
  const beat = Math.max(0, sin(1.51*t + i*.74));
  const wing = -.45 + beat*.79*sin(12*t + i*2);
  return { x, y, size, wing };
}

export function ripple(row, t) {
  return (1.9*sin(row*.29+t*2.1) + 3.7*sin(row*.16-t*1.38)) * (.55+row/168);
}

export function cadence({hidden, visible, reduced, paused, idle, compact}) {
  if (hidden || !visible || reduced || paused) return 0;
  if (idle) return 8;
  return compact ? 12 : 20;
}

// Schedule at most one future frame. No idle requestAnimationFrame polling
// in a hidden view. Paused time is never added when the user returns.
export function clock(env, render) {
  let fps = 0, timer = null, frame = null, seconds = 0, last = 0;
  function tick(now) {
    frame = null;
    if (!fps) return;
    seconds += Math.max(0, Math.min(.2, (now-last)/1000));
    last = now;
    render(seconds);
    timer = env.setTimeout(() => {
      timer = null;
      frame = env.requestAnimationFrame(tick);
    }, Math.max(0, 1000/fps - 6));
  }
  return {
    repaint() { render(seconds); },
    set(rate) {
      if (rate === fps) return;
      if (timer !== null) env.clearTimeout(timer);
      if (frame !== null) env.cancelAnimationFrame(frame);
      timer = frame = null;
      fps = rate;
      if (fps) {
        last = env.performance.now();
        frame = env.requestAnimationFrame(tick);
      }
    }
  };
}

function light(c,x,y,r,ink) {
  const wash = c.createRadialGradient(x,y,0,x,y,r);
  wash.addColorStop(0,ink);
  wash.addColorStop(1,ink.slice(0,7)+'00');
  c.fillStyle = wash;
  c.fillRect(x-r,y-r,r*2,r*2);
}

function sky(c,scene,t) {
  const {night,ratio,stars} = scene;
  for (let i=0; i<9; i++) {
    const x = period(168+i*296+t*(9+i%3*6),2500)-350;
    c.save();
    c.translate(x,125+(i*79)%268+sin(.24*t+i)*11);
    c.scale(1,.056+.012*(i%4));
    light(c,0,0,300,night?'#cde7ff13':'#ffffff76');
    light(c,80,-71,186,night?'#cde7ff0c':'#ffffff40');
    c.restore();
  }
  for (let i=0; i<stars.length; i++) {
    const {x,y} = stars[i];
    if (y>365) continue;
    c.globalAlpha = .15+.85*Math.pow((1+sin(t*(1+i%5*.25)+i*42))/2,3);
    light(c,x,y,12,'#ceffffaa');
    c.fillStyle = '#fff8ea';
    c.fillRect(x-1,y-6,2,12);
    c.fillRect(x-6,y-1,12,2);
  }
  c.globalAlpha = 1;
  if (night) {
    // One brief meteor every 32 seconds, confined to the open sky.
    const u = period(t+27,32);
    if (u < 1.6) {
      const x = 1420-u*245, y = 40+u*105;
      const tail = c.createLinearGradient(x,y,x+148,y-63);
      tail.addColorStop(0,'#fff6d9'); tail.addColorStop(1,'#fffae500');
      c.globalAlpha = sin(PI*u/1.6);
      c.strokeStyle=tail; c.lineWidth=2;
      c.beginPath();c.moveTo(x,y);c.lineTo(x+148,y-63);c.stroke();
      light(c,x,y,10,'#ffedafca');
      c.globalAlpha=1;
    }
  }
  c.strokeStyle=night?'#c0d5de':'#395e5b';
  c.lineWidth=2.9; c.lineCap='round';
  birds.forEach((_,i)=>{
    const {x,y,size:r,wing} = birdPose(i,t);
    c.save(); c.translate(x,y); c.scale(1,ratio);
    c.beginPath(); c.moveTo(-r,r*wing);
    c.quadraticCurveTo(-.54*r,r*(wing*.5-.3),0,r*.19);
    c.quadraticCurveTo(.52*r,r*(wing*.5-.32),r,r*(wing-.1));
    c.stroke(); c.restore();
  });
}

function lake(c,scene,t) {
  const {water,shore,near,night,ratio} = scene;
  // Displace the reflection in narrow horizontal bands. Reapply the exact
  // foreground silhouette so the bank and trunks stay anchored on land.
  for (let row=0;row<168;row+=3) {
    const offset = ripple(row,t);
    c.drawImage(water,16+offset,row,1768,3,16,shore+row,1768,3);
  }
  for (let i=0;i<96;i++) {
    const z = (i*37)%157;
    const x = 326+(i*137)%1150+sin(i+t*.72)*16;
    const glint = (.5+.5*sin(t*(1.3+i%3*.25)+i*7))**3;
    c.globalAlpha=glint*.81;
    c.fillStyle = night?'#baf3ff':'#fffcda';
    c.fillRect(x,shore+4+z,6+glint*32,1.8);
  }
  c.globalAlpha=1;
  if (night) {
    for(let i=0;i<16;i++) {
      const y=7+i*4;
      c.globalAlpha=.7*(1-i/16);
      c.fillStyle='#ffd079';
      c.fillRect(1352+sin(i*7+t*2)*15,shore+y,18+13*cos(t*2+i),2);
    }
    c.globalAlpha=1;
    light(c,1370,1080-17*Math.sqrt(ratio),64,'#ffb44735');
  }
  c.drawImage(near,0,shore-770,1800,168,0,shore,1800,168);
}

export function renderWeather(c,scene,t) {
  c.clearRect(0,0,1800,1250);
  sky(c,scene,t);
  lake(c,scene,t);
  for (const {tree,x,y,size} of scene.trees) {
    const wind = .017*sin(1.32*t-x*.009)+.009*sin(2.42*t-x*.012);
    c.save(); c.translate(x,y);
    c.transform(1,0,wind*size/225,1,0,0);
    c.drawImage(tree,-120,-270);
    c.restore();
  }
  // Dusk fireflies stay near the treeline at either side of the composer.
  if (scene.night) for (let i=0;i<21;i++) {
    const edge = i%2 ? 1 : -1;
    const x = 900+edge*(550+(i*116)%316+29*sin(i+t*.67));
    const y = 841+(i*47)%280+18*cos(i*2+t*.77);
    c.globalAlpha = (.5+.5*sin(t*1.6+i*12.32))**2;
    light(c,x,y,12,'#ffbd5666');light(c,x,y,4,'#fff6adff');
  }
  c.globalAlpha=1;
}
