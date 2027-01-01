/**
 * CompanionDesk's original 3D interpretation of its existing brand mark.
 * This isolated React root is presentation only: no IPC, network, chat or
 * character state mutation. The rest of the app keeps its DOM renderer.
 */
import React, { Component, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { MathUtils, PMREMGenerator, Color, ACESFilmicToneMapping } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const TONES = Object.freeze({ ready: '#76e0c7', working: '#96b9f3', unavailable: '#eab477', idle: '#aeb9c7' });
const ARC_START = .91;
const ARC_LENGTH = Math.PI * 2 - ARC_START * 2;
const RADIUS = .65;
const POS = angle => [RADIUS * Math.cos(angle), RADIUS * Math.sin(angle), .235];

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
    scene.environmentIntensity = .85;
    invalidate();
    return () => { scene.environment = null; reflection.dispose(); };
  }, [gl, scene, invalidate]);
  return null;
}

function Mark({ host, tone }) {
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
    const x = .27 + target.current.y * .17;
    const y = -.42 + target.current.x * .20;
    const dt = Math.min(delta, .05);
    g.rotation.x = MathUtils.damp(g.rotation.x, x, 11, dt);
    g.rotation.y = MathUtils.damp(g.rotation.y, y, 11, dt);
    const unfinished = Math.abs(g.rotation.x - x) + Math.abs(g.rotation.y - y) > .002;
    if (unfinished) invalidate();
  });

  const silver = { color: '#d8e1e2', metalness: .65, roughness: .23, clearcoat: .65, clearcoatRoughness: .18 };
  const indicator = TONES[tone] || TONES.idle;
  return (
    <group ref={group} rotation={[.27, -.42, .045]}>
      {/* Chamfered brushed-metal rim and deep teal glass face. */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -.11]}>
        <cylinderGeometry args={[1.045, 1.045, .29, 64]} />
        <meshStandardMaterial color="#516164" metalness={.82} roughness={.32} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, .07]}>
        <cylinderGeometry args={[1.01, 1.04, .14, 64]} />
        <meshPhysicalMaterial color="#122e30" metalness={.38} roughness={.21} clearcoat={1} clearcoatRoughness={.13} />
      </mesh>
      <mesh position={[0, 0, .147]}>
        <torusGeometry args={[.98, .016, 8, 64]} />
        <meshStandardMaterial color="#8b9e9e" metalness={.85} roughness={.26} />
      </mesh>
      {/* Original CompanionDesk C and dot: dimensional rather than a generic AI swirl. */}
      <mesh position={[0, 0, .235]} rotation={[0, 0, ARC_START]}>
        <torusGeometry args={[RADIUS, .083, 12, 64, ARC_LENGTH]} />
        <meshPhysicalMaterial {...silver} />
      </mesh>
      {[ARC_START, ARC_START + ARC_LENGTH].map(angle => (
        <mesh key={angle} position={POS(angle)}>
          <sphereGeometry args={[.083, 16, 12]} />
          <meshPhysicalMaterial {...silver} />
        </mesh>
      ))}
      <mesh position={[.65, 0, .235]}>
        <sphereGeometry args={[.103, 24, 16]} />
        <meshPhysicalMaterial color={indicator} emissive={indicator} emissiveIntensity={.16} metalness={.28} roughness={.22} clearcoat={1} />
      </mesh>
    </group>
  );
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
        <Mark host={host} tone={tone} />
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
