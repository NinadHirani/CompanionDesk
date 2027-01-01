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
  const group = useRef(null);
  const target = useRef({ x: 0, y: 0 });
  const { invalidate } = useThree();
  useEffect(() => {
    function move(event) {
      if (event.pointerType === 'touch') return;
      const rect = host.getBoundingClientRect();
      target.current.x = MathUtils.clamp((event.clientX - rect.left) / rect.width * 2 - 1, -1, 1);
      target.current.y = MathUtils.clamp((event.clientY - rect.top) / rect.height * 2 - 1, -1, 1);
      invalidate();
    }
    function reset() { target.current = { x: 0, y: 0 }; invalidate(); }
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', reset);
    return () => { host.removeEventListener('pointermove', move); host.removeEventListener('pointerleave', reset); };
  }, [host, invalidate]);

  useEffect(() => { invalidate(); }, [tone, invalidate]);
  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    const x = .11 + target.current.y * .17;
    const y = -.22 + target.current.x * .20;
    const dt = Math.min(delta, .05);
    g.rotation.x = MathUtils.damp(g.rotation.x, x, 11, dt);
    g.rotation.y = MathUtils.damp(g.rotation.y, y, 11, dt);
    const unfinished = Math.abs(g.rotation.x - x) + Math.abs(g.rotation.y - y) > .002;
    if (unfinished) invalidate();
  });

  const indicator = TONES[tone] || TONES.idle;
  const pearl = { color: '#ebf5f3', roughness: .26, metalness: .16, clearcoat: .8 };
  const jade = { color: '#0ac3a3', roughness: .22, metalness: .35, clearcoat: .9 };
  const graphite = { color: '#122932', roughness: .24, metalness: .5 };
  const glow = { color: '#78ffdc', emissive: '#4affcd', emissiveIntensity: .55 };
  return (
    <group ref={group} rotation={[.11, -.22, .035]} position={[0, -.02, 0]} scale={.94}>
      {[-1, 1].map(d => (
        <group key={d}>
          <Part at={[d*.224,-.91,0]} size={[.25,.33,.29]} r={.11} mat={graphite}/>
          <Part at={[d*.247,-1.06,.05]} size={[.39,.28,.44]} r={.13} mat={pearl}/>
          <Part at={[d*.247,-1.18,.06]} size={[.3,.065,.34]} r={.032} mat={jade}/>
          <group position={[d*.405,-.49,0]} rotation={[0,0,d*.44]}>
            <Part at={[0,-.13,0]} size={[.27,.53,.31]} r={.13} mat={jade}/>
            <Part at={[0,-.34,0]} size={[.29,.3,.33]} r={.14} mat={pearl}/>
          </group>
        </group>
      ))}
      <Part at={[0,-.61,0]} size={[.87,.8,.71]} r={.32} mat={pearl}/>
      <Part at={[0,-.62,.348]} size={[.43,.235,.08]} r={.04} mat={graphite}/>
      <Part at={[0,-.62,.395]} size={[.2,.063,.04]} r={.02}
        mat={{ color:indicator, emissive:indicator, emissiveIntensity:.6 }}/>
      <group rotation={[0,0,.085]} position={[0,.32,0]}>
        <Part at={[0,.665,0]} size={[.07,.32,.07]} r={.035} mat={graphite}/>
        <mesh position={[0,.847,0]}><sphereGeometry args={[.112,24,16]}/>
          <meshPhysicalMaterial color="#ff9e27" clearcoat={1} roughness={.17} metalness={.28}/>
        </mesh>
        {[-1,1].map(d => <group key={d}>
          <Part at={[d*.785,0,0]} size={[.35,.57,.46]} r={.165} mat={jade}/>
          <Part at={[d*.93,0,0]} size={[.156,.369,.295]} r={.078} mat={pearl}/>
        </group>)}
        <Part at={[0,0,0]} size={[1.67,1.22,1.05]} r={.51} mat={pearl}/>
        <Part at={[0,0,.16]} size={[1.44,.966,.79]} r={.345} mat={{...graphite,color:'#637c81'}}/>
        <Part at={[0,0,.197]} size={[1.365,.893,.765]} r={.325}
          mat={{color:'#061217', metalness:.38, roughness:.22, clearcoat:.5}}/>
        {[-1,1].map(d => <group key={d}>
          <Part at={[d*.29,.03,.545]} size={[.128,.267,.118]} r={.059} mat={glow}/>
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
        dpr={[1, 1.5]}
        gl={{ alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: false, toneMapping: ACESFilmicToneMapping }}
        camera={{ position: [0, 0, 5], fov: 30, near: .1, far: 30 }}
        fallback={null}
        onCreated={({ gl }) => { gl.setClearColor(new Color('#000000'), 0); onReady(gl.domElement); }}
      >
        <Studio />
        <ambientLight intensity={.7} />
        <directionalLight position={[-3, 5, 5]} intensity={2.2} color="#f4f7ff" />
        <directionalLight position={[4, 1, 1]} intensity={1.15} color="#b6e0df" />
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
