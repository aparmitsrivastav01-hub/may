"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

import type { AssistantState } from "@/lib/assistant/types";

interface CoreSceneProps {
  /** The visible 2D canvas the offscreen WebGL frame is copied into. */
  target: HTMLCanvasElement | null;
  state: AssistantState;
  reducedMotion: boolean;
}

/** Deterministic pseudo-random source so the sculpture is identical every load. */
function makeRandom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A shell of points laid out on a fibonacci sphere. Points near the crown and
 * the front are darker and slightly denser, so the sphere reads as a solid form
 * rather than a flat dot cloud.
 */
function buildShell(count: number, radius: number): THREE.BufferGeometry {
  const random = makeRandom(20260121);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const golden = Math.PI * (3 - Math.sqrt(5));
  const dark = new THREE.Color("#131316");
  const mid = new THREE.Color("#5a5a60");
  const light = new THREE.Color("#bdbdb8");
  const scratch = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const y = 1 - 2 * t;
    const planar = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * golden;

    // A shallow bulge plus a little jitter keeps the silhouette organic.
    const swell = 1 + 0.022 * Math.sin(angle * 3.1) + (random() - 0.5) * 0.02;
    const r = radius * swell;

    const x = Math.cos(angle) * planar * r;
    const z = Math.sin(angle) * planar * r;
    const yy = y * r;

    positions[i * 3] = x;
    positions[i * 3 + 1] = yy;
    positions[i * 3 + 2] = z;

    // Shade by height and how far forward the point sits.
    const front = (z / radius + 1) / 2;
    const crown = (yy / radius + 1) / 2;
    const shade = THREE.MathUtils.clamp(0.25 + crown * 0.45 + front * 0.3 + (random() - 0.5) * 0.16, 0, 1);

    if (shade < 0.5) scratch.copy(dark).lerp(mid, shade / 0.5);
    else scratch.copy(mid).lerp(light, (shade - 0.5) / 0.5);

    colors[i * 3] = scratch.r;
    colors[i * 3 + 1] = scratch.g;
    colors[i * 3 + 2] = scratch.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** A single ring of beads sitting on an orbit. */
function buildOrbitBeads(radius: number, count: number, seed: number): THREE.BufferGeometry {
  const random = makeRandom(seed);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const dark = new THREE.Color("#2b2b2f");
  const light = new THREE.Color("#a8a8a4");
  const scratch = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = (random() - 0.5) * 0.012;
    positions[i * 3 + 2] = Math.sin(angle) * radius;

    scratch.copy(dark).lerp(light, random());
    colors[i * 3] = scratch.r;
    colors[i * 3 + 1] = scratch.g;
    colors[i * 3 + 2] = scratch.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

interface Orbit {
  group: THREE.Group;
  speed: number;
  phase: number;
}

interface Assembly {
  root: THREE.Group;
  shell: THREE.Points;
  inner: THREE.Points;
  lattice: THREE.LineSegments;
  orbits: Orbit[];
  disposables: Array<{ dispose: () => void }>;
}

/** Builds the whole sculpture once, imperatively, so nothing re-creates per frame. */
function buildAssembly(): Assembly {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();

  const shellGeometry = buildShell(2400, 1.34);
  const shellMaterial = new THREE.PointsMaterial({
    size: 0.019,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const shell = new THREE.Points(shellGeometry, shellMaterial);
  root.add(shell);
  disposables.push(shellGeometry, shellMaterial);

  // A lighter inner shell that counter-rotates, giving the mass some depth.
  const innerGeometry = buildShell(900, 0.9);
  const innerMaterial = new THREE.PointsMaterial({
    size: 0.014,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const inner = new THREE.Points(innerGeometry, innerMaterial);
  root.add(inner);
  disposables.push(innerGeometry, innerMaterial);

  const latticeGeometry = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1.06, 1));
  const latticeMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color("#cfcfca"),
    transparent: true,
    opacity: 0.65,
  });
  const lattice = new THREE.LineSegments(latticeGeometry, latticeMaterial);
  root.add(lattice);
  disposables.push(latticeGeometry, latticeMaterial);

  const orbitSpecs = [
    { radius: 1.95, tiltX: Math.PI / 2.6, tiltZ: 0.22, speed: 0.16, tube: 0.0035, color: "#2b2b2f", beads: 90 },
    { radius: 2.3, tiltX: Math.PI / 2.05, tiltZ: -0.5, speed: -0.11, tube: 0.003, color: "#8f8f8b", beads: 120 },
    { radius: 2.62, tiltX: Math.PI / 3.1, tiltZ: 0.72, speed: 0.07, tube: 0.0028, color: "#bdbdb8", beads: 150 },
  ];

  const orbits: Orbit[] = orbitSpecs.map((spec, index) => {
    const group = new THREE.Group();
    group.rotation.x = spec.tiltX;
    group.rotation.z = spec.tiltZ;

    const ringGeometry = new THREE.TorusGeometry(spec.radius, spec.tube, 6, 220);
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(spec.color),
      transparent: true,
      opacity: 0.85,
    });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    disposables.push(ringGeometry, ringMaterial);

    const beadGeometry = buildOrbitBeads(spec.radius, spec.beads, 991 + index * 37);
    const beadMaterial = new THREE.PointsMaterial({
      size: 0.026,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const beads = new THREE.Points(beadGeometry, beadMaterial);
    group.add(beads);
    disposables.push(beadGeometry, beadMaterial);

    root.add(group);
    return { group, speed: spec.speed, phase: index * 1.7 };
  });

  return { root, shell, inner, lattice, orbits, disposables };
}

/** How lively the sculpture should be for each assistant state. */
const ENERGY: Record<AssistantState, number> = {
  idle: 0.34,
  listening: 1,
  thinking: 1.3,
  executing: 1.15,
  speaking: 0.92,
};

export default function CoreScene({ target, state, reducedMotion }: CoreSceneProps) {
  const { gl, scene, camera } = useThree();

  const assembly = useMemo(() => buildAssembly(), []);
  const clockRef = useRef(0);
  const energyRef = useRef(ENERGY.idle);
  const contextRef = useRef<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null>(null);
  const latestState = useRef(state);
  latestState.current = state;

  useEffect(() => {
    return () => {
      for (const item of assembly.disposables) item.dispose();
    };
  }, [assembly]);

  useFrame((_, delta) => {
    const dt = reducedMotion ? 0 : Math.min(delta, 0.05);
    const targetEnergy = ENERGY[latestState.current];

    // Ease toward the current state's energy so transitions never snap.
    energyRef.current += (targetEnergy - energyRef.current) * Math.min(1, dt * 4 + (reducedMotion ? 1 : 0));
    const energy = energyRef.current;

    clockRef.current += dt;
    const t = clockRef.current;

    assembly.root.rotation.y += dt * (0.14 + energy * 0.26);
    assembly.root.rotation.x = Math.sin(t * 0.22) * 0.09;

    const breath = 1 + Math.sin(t * (1.1 + energy * 1.6)) * 0.012 * energy;
    assembly.shell.scale.setScalar(breath);
    (assembly.shell.material as THREE.PointsMaterial).size = 0.019 + Math.sin(t * 2.1) * 0.0025 * energy;

    assembly.inner.rotation.y -= dt * (0.2 + energy * 0.5);
    assembly.inner.rotation.z += dt * 0.06;

    assembly.lattice.rotation.y -= dt * (0.1 + energy * 0.3);
    assembly.lattice.rotation.x = Math.cos(t * 0.18) * 0.12;

    for (const orbit of assembly.orbits) {
      orbit.group.rotation.y += dt * orbit.speed * (1 + energy * 2.2);
      orbit.group.rotation.x += Math.sin(t * 0.3 + orbit.phase) * dt * 0.05;
    }

    gl.render(scene, camera);

    const source = gl.domElement;
    if (!target) return;

    if (!contextRef.current || contextRef.current.canvas !== target) {
      const ctx = target.getContext("2d");
      if (!ctx) return;
      contextRef.current = { canvas: target, ctx };
    }

    if (target.width !== source.width || target.height !== source.height) {
      target.width = source.width;
      target.height = source.height;
    }

    const { ctx } = contextRef.current;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(source, 0, 0);
  }, 1);

  return <primitive object={assembly.root} />;
}
