// Volt Arena client entry: creates the renderer, wires every module together and runs the game loop.
import * as THREE from 'three';
import { GAME, MODES, WEAPONS, WEAPON_ORDER } from '/shared/config.js';
import { settings } from './settings.js';
import { audio } from './audio.js';
import { Net } from './network.js';
import { buildArenaView } from './arenaView.js';
import { Effects } from './effects.js';
import { ViewModel } from './viewmodel.js';
import { RemotePlayers } from './remotePlayers.js';
import { LocalPlayer } from './player.js';
import { Combat } from './combat.js';
import { UI, errText } from './ui.js';
import { Touch, IS_TOUCH } from './touch.js';
import { PracticeArena } from './practice.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.get('quality') === 'high', powerPreference: 'default' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 600);
const arena = buildArenaView(scene);
const fx = new Effects(scene);
const remote = new RemotePlayers(scene, fx);
const vm = new ViewModel();
const ui = new UI();
const net = new Net();
const player = new LocalPlayer(camera, canvas);
const combat = new Combat({ net, vm, player, camera, ui });
player.touch = IS_TOUCH;
document.body.classList.toggle('touch', IS_TOUCH);
const touch = IS_TOUCH ? new Touch(player) : null;
function goFullscreen() {
  if (!IS_TOUCH) return;
  const d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen;
  try { const r = f && f.call(d); if (r && r.catch) r.catch(() => {}); } catch { /* not supported (e.g. iPhone Safari) */ }
  try { const r = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (r && r.catch) r.catch(() => {}); } catch { /* ignore */ }
}

const perf = { t: 0, n: 0 };
const G = { inRoom: false, practice: false, practiceArena: null, code: '', me: null, info: null, killer: null, leaving: false };

// ------------------------------------------------------------------ renderer / quality
let degrade = 1;   // extra resolution reduction applied automatically if the device struggles
function applyQuality() {
  const q = settings.get('quality');
  const base = q === 'high' ? 1.25 : q === 'medium' ? 1 : 0.75;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, base) * degrade);
  arena.applyQuality(q); fx.setQuality(q);
  renderer.setSize(innerWidth, innerHeight, false);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); vm.resize(camera.aspect);
}
addEventListener('resize', resize);
settings.onChange((k) => { if (k === 'quality') { degrade = 1; perf.t = 0; perf.n = 0; applyQuality(); } });
applyQuality(); resize();

// ------------------------------------------------------------------ helpers
const nameOf = (id) => G.info?.players.find((p) => p.id === id)?.n || 'Player';
const teamsOn = () => !!MODES[G.info?.mode]?.teams;

function syncRoomUi() {
  if (!G.info) return;
  remote.setInfo(G.info.players, G.me.id, teamsOn());
  ui.renderRoom(G.info, G.code, G.me.id);
  ui.setScores(G.info, G.me.id);
  ui.renderScoreboard(G.info, G.me.id);
}

function spawnLocal(sp) {
  player.respawn(sp.x, sp.y, sp.z, sp.yaw, sp.ack);
  combat.reset(sp);
  ui.setHealth(sp.hp); ui.death(false); G.killer = null;
}

function enterRoom(res) {
  if (G.practice) exitPractice();
  document.body.classList.add('inroom');
  G.inRoom = true; G.code = res.code; G.me = res.you; G.info = res.room; G.leaving = false;
  net.session = { code: res.code, token: res.you.token };
  remote.clear(); ui.menuError(''); ui.showMenu(false); ui.showHud(true); ui.hideMatchEnd();
  syncRoomUi();
  remote.snapshot(res.snap);
  ui.setTimer(res.left, res.room.state);
  spawnLocal(res.spawn);
  history.replaceState(null, '', location.pathname);
  player.lock();
}

function exitPractice() {
  if (!G.practice) return;
  G.practice = false; combat.practice = null; combat.stop(); player.alive = false; player.unlock();
  G.practiceArena?.dispose(); G.practiceArena = null; arena.setVisible(true);
  document.body.classList.remove('inroom'); ui.practiceMode = false;
  document.getElementById('practiceStats').hidden = true;
  ui.showHud(false); ui.showPause(false); ui.showMenu(true); ui.menuBusy(false); ui.menuError('');
}

function enterPractice() {
  if (G.inRoom) return;
  G.practice = true; ui.practiceMode = true; ui.showMenu(false); ui.showHud(true); ui.showPause(false);
  document.getElementById('practiceStats').hidden = false;
  arena.setVisible(false);
  G.practiceArena = new PracticeArena({ scene, camera, player, ui });
  combat.practice = G.practiceArena;
  const ammo = WEAPON_ORDER.map((id) => [WEAPONS[id].mag, WEAPONS[id].reserve]);
  player.respawn(0, 0, 40, 0, 0); combat.reset({ ammo, w: 0 });
  ui.setHealth(100); ui.death(false); ui.banner('PRACTICE ARENA', '#38d6ff');
  ui.toast('Bots and targets are ready. Press ESC to pause.', 3500); player.lock();
}

function leaveLocal(msg) {
  document.body.classList.remove('inroom');
  G.inRoom = false; G.leaving = true; net.session = null; G.info = null;
  remote.clear(); player.alive = false; combat.stop(); player.unlock(); audio.slideStop();
  ui.leftRoom(); ui.showHud(false); ui.showPause(false); ui.hideMatchEnd(); ui.death(false); ui.scoreboard(false); ui.setScope(false); ui.clickPrompt(false);
  ui.showMenu(true); ui.menuBusy(false); if (msg) ui.menuError(msg);
  fx.clearRockets();
}

async function copyCode() {
  try { await navigator.clipboard.writeText(G.code); }
  catch { const t = document.createElement('textarea'); t.value = G.code; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* ignore */ } t.remove(); }
  ui.toast(`Room code ${G.code} copied - send it to your friends`);
}

// ------------------------------------------------------------------ UI actions
ui.init({
  onCreate(name, mode) {
    goFullscreen();
    ui.menuBusy(true); ui.menuError('');
    if (!net.connected) ui.menuError('Connecting to the server… this can take up to a minute on free hosting.');
    net.emit('room:create', { name, mode }, (res) => { ui.menuBusy(false); if (!res || !res.ok) return ui.menuError(errText(res && res.error)); enterRoom(res); });
  },
  onJoin(name, code) {
    goFullscreen();
    ui.menuBusy(true); ui.menuError('');
    if (!net.connected) ui.menuError('Connecting to the server… this can take up to a minute on free hosting.');
    net.emit('room:join', { name, code }, (res) => { ui.menuBusy(false); if (!res || !res.ok) return ui.menuError(errText(res && res.error)); enterRoom(res); });
  },
  onResume() { if (!G.inRoom && !G.practice) { ui.showPause(false); return; } ui.showPause(false); player.lock(); },
  onLeave() { if (G.practice) { exitPractice(); return; } net.emit('room:leave'); leaveLocal(); },
  onPractice: enterPractice,
  onCopy: copyCode,
  onSlot: (i) => combat.switchTo(i),
  onApplyMode(mode) { net.emit('room:setMode', { mode }, (r) => ui.toast(r && r.ok ? 'Mode changed - new match started' : errText(r && r.error))); },
  onRestart() { net.emit('room:restart', {}, (r) => ui.toast(r && r.ok ? 'Match restarted' : errText(r && r.error))); },
});
const urlCode = new URLSearchParams(location.search).get('room');
if (urlCode) document.getElementById('codeInput').value = urlCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

// ------------------------------------------------------------------ player input hooks
player.h = {
  onLock(locked) {
    touch?.show(locked && (G.inRoom || G.practice));
    if (locked) { ui.showPause(false); ui.clickPrompt(false); audio.unlock(); }
    else if (G.inRoom && !G.leaving) ui.showPause(true, 'room');
    else if (G.practice) ui.showPause(true, 'gameplay');
  },
  onLockError() { if ((G.inRoom || G.practice) && !ui.pauseOpen) ui.clickPrompt(true); },
  onSlot: (s) => combat.switchTo(s),
  onReload: () => combat.reload(),
  onLast: () => combat.switchTo(combat.last),
  onWheel: (d) => combat.cycle(d),
  onFireDown: () => { combat.pendingFire = true; },
  onScoreboard(on) { if (on && G.info) ui.renderScoreboard(G.info, G.me.id); ui.scoreboard(on); },
};
document.addEventListener('click', () => { audio.unlock(); if ((G.inRoom || G.practice) && !player.locked && !ui.pauseOpen) player.lock(); });
document.addEventListener('keydown', () => audio.unlock());
document.addEventListener('pointerdown', () => audio.unlock());

// ------------------------------------------------------------------ network events
net.h = {
  onStatus(state, text) {
    ui.setConn(state, text);
    if (G.inRoom && state === 'off') ui.toast('Connection lost - trying to reconnect…', 4000);
  },
  onRejoined(res) {
    if (!G.inRoom) { enterRoom(res); ui.toast('Back in your room'); return; }   // page was reloaded
    ui.toast('Reconnected'); G.info = res.room; G.me = res.you; remote.clear(); syncRoomUi(); remote.snapshot(res.snap); spawnLocal(res.spawn);
  },
  onSessionLost() { if (!G.inRoom) { ui.showMenu(true); return; } leaveLocal('The server restarted and your room no longer exists. Create a new room and share the new code.'); },
  onShutdown(m) { ui.toast(m && m.message ? m.message : 'The server is restarting…', 6000); },
};
const on = (ev, fn) => net.on(ev, (d) => { if (G.inRoom) fn(d || {}); });

on('room:players', (info) => { G.info = info; syncRoomUi(); });
on('snap', (m) => remote.snapshot(m));
on('match:time', (m) => ui.setTimer(m.r, m.s));
on('match:start', (info) => { G.info = info; ui.hideMatchEnd(); syncRoomUi(); ui.banner('MATCH START', '#fff'); ui.setTimer(info.left, 'live'); });
on('match:end', (res) => { G.info = res; syncRoomUi(); ui.matchEnd(res, G.me.id); ui.setTimer(0, 'ended'); });
on('ammo', (m) => combat.onServerAmmo(m));
on('hp', (m) => ui.setHealth(m.hp));
on('respawn', (sp) => { spawnLocal(sp); audio.play('respawn'); });
on('correct', (c) => player.correct(c.x, c.y, c.z, c.ack));
on('room:closed', () => leaveLocal('The room was closed.'));
on('server:shutdown', (m) => ui.toast(m.message || 'The server is restarting…', 6000));

on('dead', (m) => {
  player.kill(); combat.stop(); G.killer = m.by; audio.play('death'); ui.setScope(false);
  ui.death(true, m.name ? `Eliminated by ${m.name}` : 'Eliminated', m.wait);
  fx.deathBurst([player.s.x, player.s.y, player.s.z], 0xff4d5e);
});
on('dmg', (m) => {
  ui.setHealth(m.hp); audio.play('hurt');
  player.flinch += Math.min(0.05, m.d * 0.0008);
  if (m.o) {
    const dx = m.o[0] - player.s.x, dz = m.o[2] - player.s.z;
    ui.dmgIndicator(Math.atan2(dx, -dz) + player.yaw);
  } else ui.dmgIndicator(0);
});
on('hit', (m) => {
  const kind = m.k ? 'kill' : m.c ? 'crit' : '';
  ui.hitMarker(m.k ? 'kill' : m.c ? 'crit' : 'normal');
  ui.damageNumber(m.p, m.d, kind);
  audio.play(m.k ? 'kill' : m.c ? 'crit' : 'hit');
  if (m.k) ui.banner(`ELIMINATED ${nameOf(m.t).toUpperCase()}`, '#ff4d5e');
});
on('kill', (k) => ui.addKill(k, G.me.id));
on('shot', (s) => {
  const W = WEAPONS[WEAPON_ORDER[s.w]]; if (!W) return;
  const mine = s.id === G.me.id;
  let from;
  if (mine) from = new THREE.Vector3(0.18, -0.14, -0.8).applyMatrix4(camera.matrixWorld);
  else { from = remote.muzzleWorld(s.id) || new THREE.Vector3(...s.o); audio.play(W.id, { pos: { x: s.o[0], z: s.o[2] }, vol: 0.9 }); }
  const fa = [from.x, from.y, from.z];
  for (const e of s.e) {
    fx.tracer(fa, e, W.tracer);
    if (e[3] === 1 || e[3] === 2) fx.impact([e[0], e[1], e[2]], e[4], e[3]);
  }
  if (!mine && s.e[0]) { const d = new THREE.Vector3(s.e[0][0] - from.x, s.e[0][1] - from.y, s.e[0][2] - from.z).normalize(); fx.muzzleFlash(fa, d); }
});
on('proj:spawn', (p) => {
  if (p.g) { fx.grenadeSpawn(p.id, p.o); if (p.own !== G.me.id) audio.play('throw', { pos: { x: p.o[0], z: p.o[2] } }); return; }
  fx.rocketSpawn(p.id, p.o, p.d, p.s);
  if (p.own !== G.me.id) audio.play('rpg', { pos: { x: p.o[0], z: p.o[2] } });
});
on('gren', (m) => fx.grenadeSet(m.g));
on('swing', (m) => { if (m.id !== G.me.id) { const p = remote.positionOf(m.id); if (p) audio.play('swing', { pos: { x: p.x, z: p.z } }); } });
on('launch', (m) => { player.launch(m.vx, m.vy, m.vz); audio.play('launch'); fx.addShake(0.2); });
on('proj:explode', (p) => { fx.rocketExplode(p.id, p.p, camera.position); audio.play('explosion', { pos: { x: p.p[0], z: p.p[2] }, vol: 1 }); });

// a swipe in from the screen edge on a phone triggers the browser's "back" gesture and would leave the game
if (IS_TOUCH) { history.pushState({ g: 1 }, ''); addEventListener('popstate', () => history.pushState({ g: 1 }, '')); }
net.connect();

// ------------------------------------------------------------------ main loop
let last = performance.now(), netAcc = 0;
const r3 = (v) => Math.round(v * 1000) / 1000;

function sendInput() {
  if (!player.alive) return;
  const s = player.s;
  net.send('p:in', { x: r3(s.x), y: r3(s.y), z: r3(s.z), yaw: r3(player.yaw), pitch: r3(player.pitch), f: player.flags(), ack: player.ack });
}

function lookAtKiller(dt) {
  const p = G.killer != null ? remote.positionOf(G.killer) : null;
  if (!p) return;
  const dx = p.x - player.s.x, dz = p.z - player.s.z, dy = p.y + 1.2 - (player.s.y + 1.4);
  const ty = Math.atan2(-dx, -dz), tp = Math.atan2(dy, Math.hypot(dx, dz)), k = 1 - Math.exp(-dt * 5);
  let d = ((ty - player.yaw + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2;
  player.yaw += d * k; player.pitch += (tp - player.pitch) * k;
}

function autoDegrade(dt) {
  perf.t += dt; perf.n++;
  if (perf.t < 3) return;
  const fps = perf.n / perf.t; perf.t = 0; perf.n = 0;
  if (fps >= 20) return;
  const q = settings.get('quality');
  if (q === 'high') { settings.set('quality', 'medium'); ui.toast('Running slowly - lowered graphics to Medium'); }
  else if (q === 'medium') { settings.set('quality', 'low'); ui.toast('Running slowly - lowered graphics to Low'); }
  else if (degrade > 0.55) { degrade = 0.6; applyQuality(); ui.toast('Still slow - lowered resolution. Close other tabs/programs if possible.', 5000); }
}

function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { last = now; return; }                         // do nothing while the tab is in the background
  if (now - last < 1000 / settings.get('fpsCap') - 2) return;          // frame-rate limit (default 30) keeps laptops cool
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  autoDegrade(dt);
  if (G.inRoom || G.practice) {
    player.update(dt, G.practice ? G.practiceArena.boxes : undefined);
    combat.update(dt);
    if (G.practice) {
      G.practiceArena.update(dt);
      document.getElementById('practiceScore').textContent = String(G.practiceArena.score);
      document.getElementById('practiceAccuracy').textContent = `${G.practiceArena.shots ? Math.round(G.practiceArena.hits / G.practiceArena.shots * 100) : 0}%`;
    }
    if (!player.alive) { lookAtKiller(dt); vm.hidden = true; } else if (!player.locked) vm.hidden = false;
    player.applyCamera(dt, vm.adsAmount, combat.W.adsZoom, fx.shakeAmt, !player.alive);
    vm.update(dt, { ads: player.adsHeld && player.alive && player.locked, sprinting: player.s.sprinting && player.alive, sliding: player.s.sliding, onGround: player.s.onGround, speed: player.speed });
    if (G.inRoom) { netAcc += dt; if (netAcc >= 1 / 30) { netAcc = 0; sendInput(); } }
  } else {
    const t = now / 1000 * 0.12;
    camera.position.set(Math.cos(t) * 46, 20, Math.sin(t) * 46); camera.lookAt(0, 3, 0);
    if (camera.fov !== 62) { camera.fov = 62; camera.updateProjectionMatrix(); }
  }
  remote.update(now, dt);
  fx.update(dt);
  ui.frame(dt, camera, 0, net.rtt);
  renderer.clear();
  renderer.render(scene, camera);
  if ((G.inRoom || G.practice) && !vm.hidden) vm.render(renderer);
}
requestAnimationFrame(frame);
