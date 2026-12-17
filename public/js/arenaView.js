// Builds the 3D arena from the SAME box list the server and movement code use.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAPS } from '/shared/maps.js';

function tex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const noise = (g, s, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '255,255,255' : '0,0,0'},${Math.random() * a})`; g.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 6, 1 + Math.random() * 3); } };
const lines = (g, s, n, col, w) => { g.strokeStyle = col; g.lineWidth = w; for (let i = 0; i <= n; i++) { const p = (i * s) / n; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.moveTo(0, p); g.lineTo(s, p); g.stroke(); } };

const STYLES = {
  floor:     { tile: 4, rough: 0.85, draw: (g, s) => { g.fillStyle = '#7c8ba6'; g.fillRect(0, 0, s, s); noise(g, s, 500, .08); lines(g, s, 4, 'rgba(20,30,55,.35)', 2); lines(g, s, 1, 'rgba(56,214,255,.75)', 5); } },
  wall:      { tile: 4, rough: 0.7, draw: (g, s) => { g.fillStyle = '#e4eaf5'; g.fillRect(0, 0, s, s); lines(g, s, 2, 'rgba(60,80,120,.25)', 3); g.fillStyle = '#3d9bff'; g.fillRect(0, s * .46, s, s * .08); noise(g, s, 200, .05); } },
  platform:  { tile: 4, rough: 0.6, draw: (g, s) => { g.fillStyle = '#f1f4fa'; g.fillRect(0, 0, s, s); lines(g, s, 4, 'rgba(60,80,120,.22)', 2); g.strokeStyle = '#ff6a2b'; g.lineWidth = 8; g.strokeRect(4, 4, s - 8, s - 8); } },
  tower:     { tile: 4, rough: 0.6, draw: (g, s) => { g.fillStyle = '#eef1f8'; g.fillRect(0, 0, s, s); lines(g, s, 4, 'rgba(60,80,120,.22)', 2); g.strokeStyle = '#38d6ff'; g.lineWidth = 8; g.strokeRect(4, 4, s - 8, s - 8); } },
  stair:     { tile: 2, rough: 0.7, draw: (g, s) => { g.fillStyle = '#c9d3e6'; g.fillRect(0, 0, s, s); lines(g, s, 2, 'rgba(60,80,120,.3)', 3); noise(g, s, 150, .06); } },
  crate:     { tile: 2, rough: 0.8, draw: (g, s) => { g.fillStyle = '#e08a3c'; g.fillRect(0, 0, s, s); g.strokeStyle = '#8a4b17'; g.lineWidth = 14; g.strokeRect(7, 7, s - 14, s - 14); g.lineWidth = 10; g.beginPath(); g.moveTo(8, 8); g.lineTo(s - 8, s - 8); g.moveTo(s - 8, 8); g.lineTo(8, s - 8); g.stroke(); noise(g, s, 200, .1); } },
  container: { tile: 2.6, rough: 0.5, draw: (g, s) => { g.fillStyle = '#2a9d8f'; g.fillRect(0, 0, s, s); for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? 'rgba(0,0,0,.14)' : 'rgba(255,255,255,.08)'; g.fillRect(i * s / 16, 0, s / 16, s); } noise(g, s, 150, .08); } },
  pillar:    { tile: 2, rough: 0.9, draw: (g, s) => { g.fillStyle = '#aab4c6'; g.fillRect(0, 0, s, s); noise(g, s, 700, .12); g.fillStyle = '#ff6a2b'; g.fillRect(0, s * .9, s, s * .1); } },
  bridge:    { tile: 2, rough: 0.4, metal: 0.5, draw: (g, s) => { g.fillStyle = '#4a5873'; g.fillRect(0, 0, s, s); g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 3; for (let i = -s; i < s * 2; i += 24) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); } } },
  cover:     { tile: 2, rough: 0.75, draw: (g, s) => { g.fillStyle = '#8fa1bd'; g.fillRect(0, 0, s, s); lines(g, s, 2, 'rgba(20,30,55,.3)', 3); g.fillStyle = '#ffd23f'; for (let i = 0; i < 6; i++) { g.save(); g.translate(i * s / 3, 0); g.rotate(.7); g.fillRect(0, -s, s / 12, s * 3); g.restore(); } } },
  bunker:    { tile: 3, rough: 0.8, draw: (g, s) => { g.fillStyle = '#e8d8b4'; g.fillRect(0, 0, s, s); noise(g, s, 400, .1); lines(g, s, 3, 'rgba(90,70,40,.25)', 2); } },
  building:  { tile: 4, rough: 0.5, metal: 0.2, draw: (g, s) => { g.fillStyle = '#5b6f93'; g.fillRect(0, 0, s, s); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x * 7 + y * 3) % 5 === 0 ? '#ffe9a8' : '#a9c8f0'; g.fillRect(x * 32 + 6, y * 32 + 8, 20, 16); } } },
  pad:       { tile: 2, rough: 0.3, emissive: 0xff3fb4, draw: (g, s) => { g.fillStyle = '#ff7ad0'; g.fillRect(0, 0, s, s); g.strokeStyle = '#fff'; g.lineWidth = 14; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(40, 90 + i * 60); g.lineTo(128, 40 + i * 60); g.lineTo(216, 90 + i * 60); g.stroke(); } } },
  rail:      { tile: 2, rough: 0.3, emissive: 0x38d6ff, draw: (g, s) => { g.fillStyle = '#7fe6ff'; g.fillRect(0, 0, s, s); } },
};

function boxGeo(b, tile) {
  const g = new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
  g.translate((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    let u, v;
    if (nx > 0.5) { u = p.getZ(i); v = p.getY(i); } else if (ny > 0.5) { u = p.getX(i); v = p.getZ(i); } else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u / tile, v / tile);
  }
  return g;
}

export function buildArenaView(scene) {
  scene.background = new THREE.Color(0xbfe3ff);
  scene.fog = new THREE.Fog(0xcfe8ff, 70, 200);

  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x3d8ff0) }, bot: { value: new THREE.Color(0xdff0ff) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: ['varying vec3 vP;', 'uniform vec3 top;', 'uniform vec3 bot;', 'void main(){', '  float h = clamp(vP.y * 1.6 + 0.1, 0.0, 1.0);', '  gl_FragColor = vec4(mix(bot, top, pow(h, 0.7)), 1.0);', '  #include <colorspace_fragment>', '}'].join('\n'),
  }));
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xdfeeff, 0x8a97ad, 1.15));
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.2);
  sun.position.set(30, 55, 20);
  sun.castShadow = true;
  const sc = sun.shadow.camera; sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48; sc.near = 5; sc.far = 140;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
  scene.add(sun);

  let arena = null, current = null;
  function setMap(id) {
    if (id === current) return;
    if (arena) { scene.remove(arena); arena.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
    current = id;
    const map = MAPS[id], groups = {};
    for (const b of map.boxes) { const st = STYLES[b.type] || STYLES.cover; (groups[b.type] ||= []).push(boxGeo(b, st.tile)); }
    arena = new THREE.Group();
    for (const [type, geos] of Object.entries(groups)) {
      const st = STYLES[type] || STYLES.cover;
      const m = new THREE.MeshStandardMaterial({ map: tex(256, st.draw), roughness: st.rough, metalness: st.metal || 0, emissive: st.emissive || 0x000000, emissiveIntensity: st.emissive ? 0.9 : 0 });
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), m);
      mesh.castShadow = type !== 'floor'; mesh.receiveShadow = true;
      arena.add(mesh);
    }
    scene.add(arena);
    const sc = sun.shadow.camera, r = map.half + 18; sc.left = -r; sc.right = r; sc.top = r; sc.bottom = -r; sc.updateProjectionMatrix();
  }
  setMap('arena');

  function applyQuality(q) {
    const on = q !== 'low';
    sun.castShadow = on;
    sun.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    scene.fog.far = q === 'low' ? 140 : 200;
  }
  return { applyQuality, sun, setMap };
}
