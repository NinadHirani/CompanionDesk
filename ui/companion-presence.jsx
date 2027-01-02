/**
 * CompanionDesk's original 3D portrait of Pip.
 * This isolated React root is presentation only: no IPC, network, chat or
 * character state mutation. The rest of the app keeps its DOM renderer.
 */
import React, { Component, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, extend, useFrame, useThree } from '@react-three/fiber';
import { MathUtils, PMREMGenerator, Color, ACESFilmicToneMapping } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { gesture } from './pip-motion.mjs';
extend({ RoundedBoxGeometry });

const TONES = Object.freeze({ ready: '#76e0c7', working: '#96b9f3', unavailable: '#eab477', idle: '#aeb9c7' });
function Studio() {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    // Generate a small local studio reflection once per mounted scene.
    // No downloaded HDR, textures, real-time shadows, or postprocessing.
    const room = new RoomEnvironment();
    const generator = new PMREMGenerator(gl);
    const reflection = generator.fromScene(room, .035, .1, 20, { size: 64 });
    room.dispose();
    generator.dispose();
    scene.environment = reflection.texture;
    scene.environmentIntensity = .66;
    invalidate();
    return () => { scene.environment = null; reflection.dispose(); };
  }, [gl, scene, invalidate]);
  return null;
}

function Pip({ host, tone }) {
  const group = useRef(null), head = useRef(null), hand = useRef(null);
  const eyes = useRef(null), aerial = useRef(null);
  const target = useRef({ x: 0, y: 0, blink: -Infinity, wave: -Infinity });
  const { invalidate } = useThree();
  useEffect(() => {
    const state = target.current;
    let timer;
    function blink() {
      state.blink = performance.now();
      invalidate();
      timer = setTimeout(blink, 3900 + Math.random() * 4100);
    }
    function move(event) {
      if (event.pointerType === 'touch') return;
      const rect = host.getBoundingClientRect();
      const x = MathUtils.clamp((event.clientX - rect.left - rect.width/2) / 355, -1, 1);
      const y = MathUtils.clamp((event.clientY - rect.top - rect.height/2) / 350, -1, 1);
      if (x !== state.x || y !== state.y) {
        state.x = x; state.y = y; invalidate();
      }
    }
    function reset() { state.x = state.y = 0; invalidate(); }
    function wave() {
      if (performance.now() - state.wave < 1500) return;
      state.wave = performance.now();
      invalidate();
    }
    function key(event) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); wave(); }
    }
    host.removeAttribute('aria-hidden');
    host.setAttribute('role','button');
    host.setAttribute('aria-label','Wave to Pip');
    host.tabIndex = 0;
    host.addEventListener('keydown',key);
    timer = setTimeout(blink, 3200);
    const area = host.closest('main') || host;
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerleave', reset);
    host.addEventListener('pointerenter', wave);
    host.addEventListener('click', wave);
    window.addEventListener('blur', reset);
    return () => {
      clearTimeout(timer);
      host.removeEventListener('keydown',key);
      host.removeAttribute('role');
      host.removeAttribute('aria-label');
      host.removeAttribute('tabindex');
      host.setAttribute('aria-hidden','true');
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerleave', reset);
      host.removeEventListener('pointerenter', wave);
      host.removeEventListener('click', wave);
      window.removeEventListener('blur', reset);
    };
  }, [host, invalidate]);

  useEffect(() => { invalidate(); }, [tone, invalidate]);
  useFrame((_, delta) => {
    const g = group.current, h = head.current;
    if (!g || !h) return;
    const state = target.current, now = performance.now();
    const pose = gesture(now-state.blink, now-state.wave);
    const x = .06 + state.y * .16;
    const y = -.14 + state.x * .35;
    const dt = Math.min(delta, .05);
    h.rotation.x = MathUtils.damp(h.rotation.x, x, 12, dt);
    h.rotation.y = MathUtils.damp(h.rotation.y, y, 12, dt);
    h.rotation.z = .08 + pose.tilt;
    g.position.y = -.045 + pose.hop;
    g.rotation.y = MathUtils.damp(g.rotation.y, y * .37, 7, dt);
    hand.current.rotation.z = .55 + pose.arm;
    eyes.current.scale.y = pose.eyes;
    aerial.current.rotation.z = -.1 - pose.tilt * .8;
    const unfinished = Math.abs(h.rotation.x-x) + Math.abs(h.rotation.y-y) +
      Math.abs(g.rotation.y-y*.37) > .003;
    if (pose.active || unfinished) invalidate();
  });

  const indicator = TONES[tone] || TONES.idle;
  const pearl = { color: '#e3f0f6', roughness: .31, metalness: .22, clearcoat: .6 };
  const jade = { color: '#009f91', roughness: .27, metalness: .42, clearcoat: .83 };
  const graphite = { color: '#122932', roughness: .24, metalness: .5 };

  return (
    <group ref={group} rotation={[0, -.05, .02]} position={[0,-.045,0]} scale={.91}>
      {[-1, 1].map(d => (
        <group key={d}>
          <Part at={[d*.224,-.91,0]} size={[.25,.33,.29]} r={.11} mat={graphite}/>
          <Part at={[d*.247,-1.06,.05]} size={[.39,.28,.44]} r={.13} mat={pearl}/>
          <Part at={[d*.247,-1.18,.06]} size={[.3,.065,.34]} r={.032} mat={jade}/>
          <group ref={d===1 ? hand : null} position={[d*.405,-.49,.015]} rotation={[0,0,d*.55]}>
            <Part at={[0,-.13,0]} size={[.27,.56,.31]} r={.13} mat={jade}/>
            <Part at={[0,-.395,0]} size={[.29,.3,.33]} r={.14} mat={pearl}/>
          </group>
        </group>
      ))}
      <Part at={[0,-.61,0]} size={[.87,.8,.71]} r={.32} mat={pearl}/>
      <Part at={[0,-.62,.348]} size={[.43,.235,.08]} r={.04} mat={graphite}/>
      <Part at={[0,-.62,.395]} size={[.2,.063,.04]} r={.02}
        mat={{ color:indicator, emissive:indicator, emissiveIntensity:.6 }}/>
      {/* Soft sea-green collar with an enamel sunrise clasp. */}
      <mesh position={[0,-.35,0]} rotation={[Math.PI/2,0,0]}>
        <torusGeometry args={[.32,.074,12,40]}/><meshPhysicalMaterial {...jade}/>
      </mesh>
      <Part at={[.192,-.35,.309]} size={[.11,.11,.095]} r={.043}
        mat={{color:'#ff9028', metalness:.36, roughness:.29}}/>
      <group ref={head} rotation={[.06,-.14,.08]} position={[0,.325,0]}>
        <group ref={aerial} position={[0,.51,0]}>
        <Part at={[0,.155,0]} size={[.07,.32,.07]} r={.035} mat={graphite}/>
        <mesh position={[0,.337,0]}><sphereGeometry args={[.112,24,16]}/>
          <meshPhysicalMaterial color="#ff8420" emissive="#ff8420" emissiveIntensity={.19} clearcoat={1} roughness={.17} metalness={.28}/>
        </mesh>
        </group>
        {[-1,1].map(d => <group key={d}>
          <Part at={[d*.785,0,0]} size={[.35,.57,.46]} r={.165} mat={jade}/>
          <Part at={[d*.93,0,0]} size={[.156,.369,.295]} r={.078} mat={pearl}/>
        </group>)}
        <Part at={[0,0,0]} size={[1.67,1.22,1.05]} r={.51} mat={pearl}/>
        <Part at={[0,0,.16]} size={[1.44,.966,.79]} r={.345} mat={{...graphite,color:'#637c81'}}/>
        <Part at={[0,0,.197]} size={[1.365,.893,.765]} r={.325}
          mat={{color:'#041821', metalness:.28, roughness:.28, clearcoat:.21}}/>
        <group ref={eyes} position={[0,.03,.569]}>
          {[-1,1].map(d => <mesh key={d} position={[d*.286,0,0]}>
            <roundedBoxGeometry args={[.125,.264,.085,4,.042]}/>
            <meshBasicMaterial color="#86ffe3"/>
          </mesh>)}
        </group>
        {[-1,1].map(d => <group key={d}>
          <Part at={[d*.394,-.146,.555]} size={[.118,.046,.068]} r={.023} mat={{color:'#ff977c',emissive:'#ff7951',emissiveIntensity:.65}}/>
        </group>)}
        <mesh position={[0,-.04,.593]} rotation={[0,0,Math.PI*1.2]}>
          <torusGeometry args={[.105,.017,8,22,Math.PI*.6]}/>
          <meshBasicMaterial color="#9effed"/>
        </mesh>
      </group>
    </group>
  );
}

function Part({at, size, r, mat}) {
  return <mesh position={at}>
    <roundedBoxGeometry args={[...size, 5, r]} />
    <meshPhysicalMaterial {...mat} />
  </mesh>;
}

class SceneBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function Presence({ host, tone, onReady, onFailure }) {
  return (
    <SceneBoundary onFailure={onFailure}>
      <Canvas
        aria-hidden="true"
        frameloop="demand"
        dpr={[1.5, 2]}
        gl={{ alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: false, toneMapping: ACESFilmicToneMapping }}
        camera={{ position: [0, 0, 5], fov: 30, near: .1, far: 30 }}
        fallback={null}
        onCreated={({ gl }) => { gl.setClearColor(new Color('#000000'), 0); onReady(gl.domElement); }}
      >
        <Studio />
        <ambientLight intensity={.36} />
        <directionalLight position={[-3, 5, 5]} intensity={2.05} color="#fff6e6" />
        <directionalLight position={[4, 1, 1]} intensity={.64} color="#a4e4f0" />
        <directionalLight position={[3, 3, -4]} intensity={3.4} color="#ffcf88" />
        <Pip host={host} tone={tone} />
      </Canvas>
    </SceneBoundary>
  );
}

// One mount owns one React root. The host can dispose on hidden/navigation/
// reduced-motion or WebGL failure; no permanent rendering loop survives.
window.CompanionPresence = Object.freeze({
  mount(container, host, initialTone, onFailure) {
    const root = createRoot(container);
    let ended = false, canvas = null, tone = initialTone;
    function loss(event) { event.preventDefault(); onFailure(); }
    function ready(node) {
      if (ended || canvas === node) return;
      if (canvas) canvas.removeEventListener('webglcontextlost', loss);
      canvas = node;
      canvas.addEventListener('webglcontextlost', loss);
      host.classList.add('presence-live');
    }
    const render = () => root.render(<Presence host={host} tone={tone} onReady={ready} onFailure={onFailure} />);
    render();
    return {
      update(next) { if (!ended && next !== tone) { tone = next; render(); } },
      dispose() {
        if (ended) return;
        ended = true;
        if (canvas) canvas.removeEventListener('webglcontextlost', loss);
        host.classList.remove('presence-live');
        root.unmount();
      },
    };
  },
});
