"use client";

import { useRef, useMemo } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float, Line, Stars } from "@react-three/drei";
import { EffectComposer, Bloom, Vignette } from "@react-three/postprocessing";
import * as THREE from "three";

// ── Workflow node layout: Pitch Deck Analyzer fan-out ─────────────────────────

const NODES = [
  // Coordinator – entry, left
  { pos: [-5.0,  0.0,  0.4], r: 0.30, col: "#00d4ff" },
  // Extractor – mid-left
  { pos: [-2.0,  0.0,  0.0], r: 0.22, col: "#818cf8" },
  // 8 Parallel analysts – 3D spread around x≈1.6
  { pos: [ 1.5,  3.8, -0.3], r: 0.17, col: "#a78bfa" },
  { pos: [ 1.7,  2.5,  2.6], r: 0.17, col: "#818cf8" },
  { pos: [ 1.6,  0.8, -3.2], r: 0.17, col: "#60a5fa" },
  { pos: [ 1.5, -1.0,  3.4], r: 0.17, col: "#a78bfa" },
  { pos: [ 1.6, -2.6, -2.4], r: 0.17, col: "#60a5fa" },
  { pos: [ 1.7, -3.8,  0.6], r: 0.17, col: "#818cf8" },
  { pos: [ 1.4,  1.6, -3.0], r: 0.17, col: "#a78bfa" },
  { pos: [ 1.6, -1.8,  2.8], r: 0.17, col: "#60a5fa" },
  // Aggregator – right
  { pos: [ 5.0,  0.0,  0.5], r: 0.27, col: "#00d4ff" },
];

const EDGES = [
  [0, 1],
  [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8], [1, 9],
  [2, 10], [3, 10], [4, 10], [5, 10], [6, 10], [7, 10], [8, 10], [9, 10],
];

// Animate pulses on these edge indices
const PULSE_EDGES = [0, 1, 3, 5, 7, 10, 12, 14, 16];

// ── Components ─────────────────────────────────────────────────────────────────

function NodeSphere({ pos, r, col }) {
  return (
    <mesh position={pos}>
      <sphereGeometry args={[r, 32, 32]} />
      <meshStandardMaterial
        color={col}
        emissive={col}
        emissiveIntensity={2.4}
        roughness={0.12}
        metalness={0.55}
      />
    </mesh>
  );
}

function GraphEdges() {
  return (
    <>
      {EDGES.map(([a, b], i) => (
        <Line
          key={i}
          points={[NODES[a].pos, NODES[b].pos]}
          color="#00d4ff"
          lineWidth={0.5}
          transparent
          opacity={0.28}
        />
      ))}
    </>
  );
}

function DataPulse({ edgeIdx, speed, phase, color }) {
  const ref = useRef();
  const [a, b] = EDGES[edgeIdx];
  const vA = useMemo(() => new THREE.Vector3(...NODES[a].pos), [a]);
  const vB = useMemo(() => new THREE.Vector3(...NODES[b].pos), [b]);

  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = ((clock.elapsedTime * speed + phase) % 1 + 1) % 1;
    ref.current.position.lerpVectors(vA, vB, t);
  });

  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.06, 8, 8]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={6} />
    </mesh>
  );
}

// The entire graph — nodes, edges, pulses — wrapped in one Float so edges stay
// connected as everything drifts together.
function Graph({ mouseRef }) {
  const outerRef = useRef();

  useFrame(() => {
    if (!outerRef.current || !mouseRef.current) return;
    const { x, y } = mouseRef.current;
    outerRef.current.rotation.y += (x * 0.38 - outerRef.current.rotation.y) * 0.042;
    outerRef.current.rotation.x += (-y * 0.20 - outerRef.current.rotation.x) * 0.042;
  });

  return (
    <group ref={outerRef} position={[2.8, 0, 0]}>
      <Float speed={0.45} floatIntensity={0.22} rotationIntensity={0.05}>
        {NODES.map((n, i) => (
          <NodeSphere key={i} pos={n.pos} r={n.r} col={n.col} />
        ))}
        <GraphEdges />
        {PULSE_EDGES.map((ei, i) => (
          <DataPulse
            key={i}
            edgeIdx={ei}
            speed={0.22 + i * 0.038}
            phase={i * 0.14}
            color={i % 2 === 0 ? "#00d4ff" : "#a78bfa"}
          />
        ))}
      </Float>
    </group>
  );
}

// ── Main export (dynamically imported with ssr:false) ──────────────────────────

export default function LandingHero({ mouseRef }) {
  return (
    <Canvas
      camera={{ position: [0, 0, 14], fov: 52 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false }}
    >
      <color attach="background" args={["#000000"]} />
      <ambientLight intensity={0.07} />
      <pointLight position={[8, 8, 10]} intensity={1.4} color="#ffffff" />
      <pointLight position={[-8, -4, -4]} intensity={0.3} color="#8b5cf6" />

      <Graph mouseRef={mouseRef} />

      <Stars
        radius={70}
        depth={40}
        count={1800}
        factor={3.5}
        saturation={0}
        speed={0.35}
      />

      <EffectComposer>
        <Bloom
          intensity={1.8}
          luminanceThreshold={0.22}
          luminanceSmoothing={0.88}
          mipmapBlur
        />
        <Vignette eskil={false} offset={0.12} darkness={0.72} />
      </EffectComposer>
    </Canvas>
  );
}
