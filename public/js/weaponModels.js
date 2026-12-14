// Original low-poly weapon models built from primitives (no external assets).
import * as THREE from 'three';

const mat = (c, m = 0.6, r = 0.5, e = 0, ec = 0) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r, emissive: ec, emissiveIntensity: e });
const M = {
  metal: mat(0x2b3039, 0.8, 0.35), dark: mat(0x14171c, 0.5, 0.55), grip: mat(0x1d1e22, 0.2, 0.9),
  steel: mat(0x9aa3ad, 0.9, 0.3), glass: mat(0x66e0ff, 0.2, 0.1, 1.3, 0x2ab8ff),
  glove: mat(0xe9b98c, 0, 0.8), sleeve: mat(0x2a3550, 0, 0.8),
};
const accentMat = (c) => mat(c, 0.3, 0.4, 0.7, c);

function box(p, w, h, d, m, x, y, z, rx = 0) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.x = rx; p.add(o); return o; }
// cylinder along Z: rFront is the -Z end, rBack the +Z end
function cyl(p, rFront, len, m, x, y, z, rBack = rFront, seg = 14) {
  const g = new THREE.CylinderGeometry(rBack, rFront, len, seg); g.rotateX(Math.PI / 2);
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); p.add(o); return o;
}

export function makeFlashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,230,1)'); grad.addColorStop(0.25, 'rgba(255,200,90,.9)'); grad.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,230,160,.9)'; g.lineWidth = 3;
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + 0.4; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * 31, 32 + Math.sin(a) * 31); g.stroke(); }
  return new THREE.CanvasTexture(c);
}

const BUILDERS = {
  smg(root, A, parts) {
    box(root, 0.055, 0.075, 0.30, M.metal, 0, 0.02, -0.15);
    box(root, 0.05, 0.055, 0.14, M.dark, 0, 0.012, -0.38);
    box(root, 0.057, 0.01, 0.2, A, 0, 0.04, -0.16);
    cyl(root, 0.011, 0.12, M.steel, 0, 0.015, -0.5);
    cyl(root, 0.017, 0.045, M.dark, 0, 0.015, -0.585);
    box(root, 0.025, 0.012, 0.22, M.dark, 0, 0.064, -0.16);
    box(root, 0.012, 0.025, 0.012, M.dark, 0, 0.078, -0.30);
    box(root, 0.012, 0.025, 0.012, M.dark, 0, 0.078, -0.04);
    parts.mag = box(root, 0.04, 0.15, 0.05, M.dark, 0, -0.10, -0.17, 0.12);
    box(root, 0.04, 0.10, 0.045, M.grip, 0, -0.075, -0.035, -0.25);
    box(root, 0.04, 0.06, 0.14, M.metal, 0, 0.01, 0.1);
    box(root, 0.043, 0.01, 0.12, A, 0, 0.045, 0.1);
    return { muzzle: [0, 0.015, -0.62], hip: [0.17, -0.17, -0.3], ads: [0, -0.07, -0.22], rh: [0, -0.06, -0.03], lh: [0, -0.04, -0.37] };
  },
  shotgun(root, A, parts) {
    cyl(root, 0.014, 0.66, M.steel, 0, 0.022, -0.46);
    cyl(root, 0.013, 0.5, M.metal, 0, -0.012, -0.4);
    box(root, 0.058, 0.09, 0.26, M.metal, 0, 0.0, -0.02);
    box(root, 0.06, 0.012, 0.2, A, 0, 0.048, -0.04);
    parts.pump = box(root, 0.055, 0.052, 0.17, M.dark, 0, -0.012, -0.42);
    box(parts.pump, 0.059, 0.012, 0.17, A, 0, 0.028, 0);
    box(root, 0.045, 0.085, 0.3, M.grip, 0, -0.005, 0.2, 0.06);
    box(root, 0.04, 0.1, 0.045, M.grip, 0, -0.075, 0.0, -0.25);
    box(root, 0.008, 0.02, 0.008, M.dark, 0, 0.05, -0.78);
    cyl(root, 0.017, 0.03, M.dark, 0, 0.022, -0.8);
    return { muzzle: [0, 0.022, -0.83], hip: [0.17, -0.17, -0.25], ads: [0, -0.075, -0.2], rh: [0, -0.06, 0.0], lh: [0, -0.045, -0.42] };
  },
  sniper(root, A, parts) {
    box(root, 0.05, 0.07, 0.45, M.metal, 0, 0.0, -0.08);
    cyl(root, 0.012, 0.58, M.steel, 0, 0.015, -0.6);
    cyl(root, 0.02, 0.1, M.dark, 0, 0.015, -0.92);
    cyl(root, 0.026, 0.22, M.dark, 0, 0.085, -0.1);
    cyl(root, 0.033, 0.03, M.metal, 0, 0.085, -0.22);
    cyl(root, 0.033, 0.03, M.metal, 0, 0.085, 0.02);
    box(root, 0.054, 0.012, 0.3, A, 0, 0.037, -0.1);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.029, 16), M.glass); lens.position.set(0, 0.085, 0.037); root.add(lens);
    box(root, 0.014, 0.025, 0.03, M.metal, 0, 0.05, -0.05); box(root, 0.014, 0.025, 0.03, M.metal, 0, 0.05, -0.17);
    parts.bolt = new THREE.Group(); parts.bolt.position.set(0.03, 0.02, 0.02); root.add(parts.bolt);
    cyl(parts.bolt, 0.006, 0.06, M.steel, 0.02, 0.0, 0);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), M.dark); knob.position.set(0.055, 0, 0); parts.bolt.add(knob);
    parts.mag = box(root, 0.035, 0.07, 0.07, M.dark, 0, -0.065, -0.05);
    box(root, 0.045, 0.09, 0.28, M.grip, 0, -0.01, 0.2, 0.04);
    box(root, 0.045, 0.03, 0.14, M.dark, 0, 0.05, 0.22);
    box(root, 0.04, 0.1, 0.045, M.grip, 0, -0.075, 0.04, -0.25);
    return { muzzle: [0, 0.015, -0.98], hip: [0.18, -0.17, -0.2], ads: [0, -0.087, -0.14], rh: [0, -0.06, 0.03], lh: [0, -0.035, -0.4] };
  },
  rpg(root, A, parts) {
    cyl(root, 0.055, 0.85, M.metal, 0, 0, -0.35);
    cyl(root, 0.055, 0.15, M.dark, 0, 0, 0.12, 0.078);
    cyl(root, 0.06, 0.025, A, 0, 0, -0.12); cyl(root, 0.06, 0.025, A, 0, 0, -0.6);
    parts.rocket = new THREE.Group(); parts.rocket.position.set(0, 0, -0.8); root.add(parts.rocket);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.17, 14), M.steel); nose.geometry.rotateX(-Math.PI / 2); nose.position.z = -0.1; parts.rocket.add(nose);
    cyl(parts.rocket, 0.045, 0.1, A, 0, 0, 0);
    for (let i = 0; i < 4; i++) { const f = box(parts.rocket, 0.005, 0.05, 0.06, M.dark, 0, 0, 0.06); f.rotation.z = (i * Math.PI) / 2; f.position.set(Math.cos(i * Math.PI / 2) * 0.05, Math.sin(i * Math.PI / 2) * 0.05, 0.06); f.rotation.z = (i * Math.PI) / 2 + Math.PI / 2; }
    box(root, 0.04, 0.1, 0.045, M.grip, 0, -0.1, 0.0, -0.2);
    box(root, 0.035, 0.09, 0.04, M.grip, 0, -0.1, -0.38, 0.1);
    box(root, 0.03, 0.035, 0.12, M.dark, 0, 0.075, -0.2);
    box(root, 0.02, 0.012, 0.02, M.glass, 0, 0.098, -0.2);
    box(root, 0.012, 0.03, 0.012, M.dark, 0, 0.085, -0.6);
    return { muzzle: [0, 0, -0.98], hip: [0.2, -0.2, -0.22], ads: [0, -0.095, -0.18], rh: [0, -0.1, 0.0], lh: [0, -0.1, -0.38] };
  },
  grenade(root, A, parts) {
    parts.nade = new THREE.Group(); root.add(parts.nade);
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 12), mat(0x3f6f4a, 0.3, 0.6)); body.position.set(0, 0.02, -0.12); parts.nade.add(body);
    box(parts.nade, 0.03, 0.03, 0.04, M.steel, 0, 0.082, -0.12);
    box(parts.nade, 0.02, 0.012, 0.1, M.steel, 0.036, 0.085, -0.12);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.004, 6, 12), M.steel); ring.position.set(0.06, 0.09, -0.12); ring.rotation.y = Math.PI / 2; parts.nade.add(ring);
    cyl(parts.nade, 0.06, 0.012, A, 0, 0.02, -0.12);
    return { muzzle: [0, 0.02, -0.2], hip: [0.18, -0.2, -0.3], ads: [0.14, -0.18, -0.3], rh: [0.02, -0.03, -0.02], lh: [-0.14, -0.28, -0.05], noflash: true };
  },
  melee(root, A, parts) {
    const g = new THREE.Group(); g.rotation.x = -0.55; root.add(g);
    box(g, 0.035, 0.5, 0.035, M.dark, 0, 0.18, 0);
    for (let i = 0; i < 5; i++) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.007, 6, 14), M.steel); c.rotation.x = Math.PI / 2; c.position.y = 0.05 + i * 0.035; g.add(c); }
    box(g, 0.15, 0.11, 0.11, M.metal, 0, 0.47, 0);
    box(g, 0.152, 0.03, 0.112, A, 0, 0.47, 0);
    box(g, 0.03, 0.09, 0.09, M.steel, 0.09, 0.47, 0); box(g, 0.03, 0.09, 0.09, M.steel, -0.09, 0.47, 0);
    box(g, 0.045, 0.1, 0.045, M.grip, 0, -0.04, 0);
    return { muzzle: [0, 0.3, -0.3], hip: [0.2, -0.22, -0.32], ads: [0.2, -0.22, -0.32], rh: [0, -0.02, 0.0], lh: [-0.2, -0.3, 0.0], noflash: true };
  },
};

/** returns { root, muzzle:Object3D, parts, view } ; model faces -Z, origin near the grip */
export function buildWeapon(id, color) {
  const root = new THREE.Group(), parts = {};
  const view = BUILDERS[id](root, accentMat(new THREE.Color(color).getHex()), parts);
  const muzzle = new THREE.Object3D(); muzzle.position.set(...view.muzzle); root.add(muzzle);
  return { root, muzzle, parts, view };
}

/** gloved hands + sleeves for the first-person model */
export function addHands(m) {
  const mk = (p) => {
    const g = new THREE.Group();
    box(g, 0.05, 0.05, 0.07, M.glove, 0, 0, 0);
    box(g, 0.056, 0.056, 0.34, M.sleeve, 0, -0.03, 0.2, 0.35);
    g.position.set(...p); m.root.add(g); return g;
  };
  m.rhand = mk(m.view.rh); m.lhand = mk(m.view.lh);
  m.lhand.userData.base = m.lhand.position.clone();
}
