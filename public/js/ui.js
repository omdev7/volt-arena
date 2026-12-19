// All DOM user interface: menus, HUD, scoreboard, kill feed, hit markers, damage numbers, settings.
import * as THREE from 'three';
import { MODES, WEAPONS, WEAPON_ORDER, TEAM_COLORS, GAME } from '/shared/config.js';
import { settings } from './settings.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const ERRORS = {
  room_not_found: 'That room does not exist (or the server restarted). Check the code.', bad_code: 'Enter the 5-letter room code.',
  room_full: 'That room is full.', server_full: 'The server is full right now. Try again in a minute.', timeout: 'The server did not answer. Try again.',
  server_error: 'Something went wrong on the server.', map_locked: 'Practice rooms cannot change to other modes. Create a new room instead.', not_host: 'Only the host can do that.', too_many_players: 'Too many players for that mode.',
};
export const errText = (e) => ERRORS[e] || 'Could not connect.';

export class UI {
  constructor() {
    this.dn = []; this.v = new THREE.Vector3(); this.deathUntil = 0; this.endUntil = 0; this.toastT = 0; this.tmp = {};
    this.teams = false; this.h = {};
  }

  init(h) {
    this.h = h;
    for (const [id, m] of Object.entries(MODES)) {
      for (const sel of [$('modeSelect'), $('roomModeSelect')]) { const o = document.createElement('option'); o.value = id; o.textContent = `${m.label} (up to ${m.maxPlayers})`; sel.appendChild(o); }
    }
    $('nameInput').value = settings.get('name');
    $('menuQuality').value = settings.get('quality'); $('menuFps').value = String(settings.get('fpsCap'));
    $('menuQuality').onchange = (e) => settings.set('quality', e.target.value);
    $('menuFps').onchange = (e) => settings.set('fpsCap', parseInt(e.target.value, 10));
    $('nameInput').addEventListener('input', (e) => settings.set('name', e.target.value.slice(0, 16)));
    $('codeInput').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    $('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
    $('createBtn').onclick = () => { audio.unlock(); audio.play('click'); h.onCreate($('nameInput').value, $('modeSelect').value); };
    $('joinBtn').onclick = () => { audio.unlock(); audio.play('click'); h.onJoin($('nameInput').value, $('codeInput').value); };
    $('menuSettingsBtn').onclick = () => { this.menuOpenedSettings = true; this.showPause(true, 'gameplay'); };
    $('resumeBtn').onclick = () => { audio.play('click'); h.onResume(); };
    $('leaveBtn').onclick = () => { audio.play('click'); h.onLeave(); };
    $('copyCodeBtn').onclick = () => h.onCopy();
    $('copyCodeHud').onclick = () => h.onCopy();
    $('applyModeBtn').onclick = () => h.onApplyMode($('roomModeSelect').value);
    $('restartBtn').onclick = () => h.onRestart();
    for (const b of document.querySelectorAll('#pauseTabs button')) b.onclick = () => { audio.play('click'); this.tab(b.dataset.tab); };
    this.buildSettings();
    settings.onChange((k) => {
      if (k.startsWith('cross')) this.applyCrosshair();
      if (k === 'quality') { $('menuQuality').value = settings.get('quality'); document.querySelectorAll('#tab-video select')[0].value = settings.get('quality'); }
      if (k === 'fpsCap') { $('menuFps').value = String(settings.get('fpsCap')); document.querySelectorAll('#tab-video select')[1].value = String(settings.get('fpsCap')); }
    });
    this.applyCrosshair();
    const sc = $('scope'), mk = (txt, x, y) => { const n = document.createElement('span'); n.className = 'scope-num'; n.textContent = txt; n.style.left = x; n.style.top = y; sc.appendChild(n); };
    for (let i = 1; i <= 5; i++) { const o = i * 5.8; mk(i * 2, `calc(50% - ${o}vh)`, 'calc(50% - 2.6vh)'); mk(i * 2, `calc(50% + ${o}vh)`, 'calc(50% - 2.6vh)'); }
    for (let i = 1; i <= 3; i++) mk(i * 2, 'calc(50% - 2.8vh)', `calc(50% - ${i * 5.8}vh)`);
    const c = document.createElement('i'); c.className = 'sc'; sc.appendChild(c);
  }

  // ---------------------------------------------------------------- settings UI
  buildSettings() {
    const rows = {
      gameplay: [['range', 'Mouse sensitivity', 'sens', 0.1, 5, 0.05], ['range', 'Field of view', 'fov', 60, 120, 1], ['range', 'Aim smoothing', 'smoothing', 0, 0.9, 0.05], ['range', 'Touch look speed (phones)', 'touchLook', 0.5, 8, 0.25], ['check', 'Invert Y axis', 'invertY'], ['check', 'Head bob', 'headBob'], ['check', 'Speed FOV and slide tilt', 'fovKick']],
      audio: [['range', 'Master volume', 'master', 0, 1, 0.01], ['range', 'Music volume', 'music', 0, 1, 0.01], ['range', 'Effects volume', 'sfx', 0, 1, 0.01]],
      video: [['select', 'Graphics quality', 'quality', [['low', 'Low (coolest)'], ['medium', 'Medium'], ['high', 'High']]], ['select', 'Frame rate limit', 'fpsCap', [['30', '30 FPS (coolest)'], ['60', '60 FPS']]]],
      crosshair: [['color', 'Colour', 'cross.color'], ['range', 'Length', 'cross.size', 2, 24, 1], ['range', 'Gap', 'cross.gap', 0, 16, 1], ['range', 'Thickness', 'cross.thickness', 1, 6, 1], ['range', 'Opacity', 'cross.opacity', 0.2, 1, 0.05], ['check', 'Centre dot', 'cross.dot'], ['check', 'Outline', 'cross.outline']],
    };
    const get = (k) => (k.startsWith('cross.') ? settings.data.cross[k.slice(6)] : settings.get(k));
    for (const [tab, list] of Object.entries(rows)) {
      const host = $('tab-' + tab);
      for (const r of list) {
        const [type, label, key] = r;
        const row = document.createElement('div'); row.className = 'set-row' + (type === 'check' ? ' toggle' : '');
        const l = document.createElement('span'); l.textContent = label; row.appendChild(l);
        let inp, out;
        if (type === 'range') {
          inp = document.createElement('input'); inp.type = 'range'; inp.min = r[3]; inp.max = r[4]; inp.step = r[5]; inp.value = get(key);
          out = document.createElement('output'); out.textContent = Number(inp.value).toFixed(r[5] < 0.1 ? 2 : r[5] < 1 ? 2 : 0);
          inp.oninput = () => { settings.set(key, parseFloat(inp.value)); out.textContent = Number(inp.value).toFixed(r[5] < 1 ? 2 : 0); };
          row.append(inp, out);
        } else if (type === 'check') {
          inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = !!get(key); inp.onchange = () => settings.set(key, inp.checked); row.appendChild(inp);
        } else if (type === 'select') {
          inp = document.createElement('select'); for (const [v, t] of r[3]) { const o = document.createElement('option'); o.value = v; o.textContent = t; inp.appendChild(o); }
          inp.value = String(get(key)); inp.onchange = () => settings.set(key, key === 'fpsCap' ? parseInt(inp.value, 10) : inp.value); row.appendChild(inp); row.appendChild(document.createElement('span'));
        } else if (type === 'color') {
          inp = document.createElement('input'); inp.type = 'color'; inp.value = get(key); inp.oninput = () => settings.set(key, inp.value); row.appendChild(inp); row.appendChild(document.createElement('span'));
        }
        host.appendChild(row);
      }
    }
  }
  applyCrosshair() {
    const c = settings.data.cross, el = $('crosshair');
    el.style.setProperty('--ch', c.color); el.style.setProperty('--cho', c.opacity); el.style.setProperty('--cht', c.thickness + 'px');
    el.style.setProperty('--chs2', c.size + 'px'); el.style.setProperty('--chg', c.gap + 'px');
    el.style.setProperty('--chs', c.outline ? '0 0 0 1px rgba(0,0,0,.75)' : 'none');
    el.querySelector('.dot').style.display = c.dot ? 'block' : 'none';
    const cv = $('crossPreview'), g = cv.getContext('2d'), cx = 90, cy = 60;
    g.clearRect(0, 0, 180, 120); g.globalAlpha = c.opacity;
    const bar = (x, y, w, h) => { if (c.outline) { g.fillStyle = '#000'; g.fillRect(x - 1, y - 1, w + 2, h + 2); } g.fillStyle = c.color; g.fillRect(x, y, w, h); };
    const t = c.thickness, s = c.size, gp = c.gap;
    bar(cx - t / 2, cy - gp - s, t, s); bar(cx - t / 2, cy + gp, t, s); bar(cx - gp - s, cy - t / 2, s, t); bar(cx + gp, cy - t / 2, s, t);
    if (c.dot) bar(cx - 1.5, cy - 1.5, 3, 3);
  }

  // ---------------------------------------------------------------- menus
  setConn(state, text) { $('connDot').className = 'dot ' + (state === 'on' ? 'on' : state === 'off' ? 'off' : ''); $('connText').textContent = text; }
  menuError(msg) { const e = $('menuError'); e.hidden = !msg; e.textContent = msg || ''; }
  menuBusy(b) { $('createBtn').disabled = b; $('joinBtn').disabled = b; }
  showMenu(on) { $('menu').hidden = !on; }
  showHud(on) { $('hud').hidden = !on; }
  tab(name) {
    for (const b of document.querySelectorAll('#pauseTabs button')) b.classList.toggle('on', b.dataset.tab === name);
    for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.id === 'tab-' + name);
    if (name === 'crosshair') this.applyCrosshair();
  }
  showPause(on, tab) {
    $('pause').hidden = !on;
    if (on) {
      this.tab(tab || (this.inRoom ? 'room' : 'gameplay'));
      $('resumeBtn').textContent = this.inRoom ? 'Resume' : 'Back';
      $('leaveBtn').style.display = this.inRoom ? '' : 'none';
      for (const b of document.querySelectorAll('#pauseTabs button')) if (b.dataset.tab === 'room') b.style.display = this.inRoom ? '' : 'none';
    }
  }
  get pauseOpen() { return !$('pause').hidden; }
  clickPrompt(on) { $('clickPrompt').hidden = !on; }
  toast(msg, ms = 3200) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.remove('on'), ms); }

  renderRoom(info, code, myId) {
    this.inRoom = true; this.teams = !!MODES[info.mode]?.teams;
    $('roomCodeBig').textContent = code; $('roomCodeHud').textContent = code;
    $('roomMeta').textContent = `${MODES[info.mode]?.label || ''} · ${info.players.filter((p) => p.c).length}/${info.max} players · ${info.scoreLimit ? 'first to ' + info.scoreLimit : 'practice, no time limit'}`;
    const list = $('playerList'); list.textContent = '';
    for (const p of info.players.filter((q) => q.b !== 2)) {
      const r = document.createElement('div'); r.className = 'prow';
      const sw = document.createElement('i'); sw.className = 'sw'; sw.style.background = p.t >= 0 ? TEAM_COLORS[p.t] : '#8fa3c7';
      const n = document.createElement('span'); n.className = 'grow'; n.textContent = p.n + (p.id === myId ? ' (you)' : '');
      r.append(sw, n);
      if (p.id === info.hostId) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'HOST'; r.appendChild(t); }
      const sp = document.createElement('span'); sp.className = 'muted'; sp.textContent = p.c ? `${p.p} ms` : 'reconnecting…'; r.appendChild(sp);
      list.appendChild(r);
    }
    $('hostTools').style.display = info.hostId === myId ? '' : 'none';
    $('roomModeSelect').value = info.mode;
  }
  leftRoom() { this.inRoom = false; }

  // ---------------------------------------------------------------- HUD
  setHealth(hp) {
    $('hpText').textContent = Math.max(0, Math.round(hp));
    const f = $('hpFill'); f.style.width = Math.max(0, hp) / GAME.maxHealth * 100 + '%'; f.classList.toggle('low', hp <= 30);
  }
  setAmmo(W, a, reloading) {
    const melee = W.type === 'melee', nade = W.type === 'grenade';
    $('weaponName').textContent = W.name; $('ammoMag').textContent = melee ? '∞' : a.mag; $('ammoReserve').textContent = melee || nade ? '' : a.reserve;
    $('ammoMag').classList.toggle('empty', !melee && a.mag === 0);
    $('reloadText').textContent = melee ? 'SWING TO LAUNCH' : nade ? (a.mag === 0 ? 'NO GRENADES' : `${a.mag} LEFT THIS MATCH`) : reloading ? 'RELOADING' : a.mag === 0 && a.reserve === 0 ? 'NO AMMO' : a.mag === 0 ? 'PRESS R' : '';
  }
  setSlots(slot) {
    const host = $('weaponSlots');
    if (!host.children.length) WEAPON_ORDER.forEach((id, i) => { const s = document.createElement('div'); s.className = 'slot'; s.textContent = `${i + 1} ${WEAPONS[id].name}`; s.onclick = () => this.h.onSlot?.(i); host.appendChild(s); });
    [...host.children].forEach((c, i) => c.classList.toggle('on', i === slot));
  }
  setHot(on) { $('crosshair').classList.toggle('hot', on); $('scope').classList.toggle('hot', on); }
  setScope(on) { $('scope').classList.toggle('on', on); $('crosshair').style.display = on ? 'none' : ''; }
  setTimer(sec, state) { $('timer').textContent = sec < 0 ? '∞' : fmtTime(sec); $('matchStatus').textContent = state === 'ended' ? 'Match over' : ''; }
  setScores(info, myId) {
    const me = info.players.find((p) => p.id === myId);
    if (MODES[info.mode]?.teams) {
      $('scoreLeft').innerHTML = `<b style="color:${TEAM_COLORS[0]}">${info.teamScores[0]}</b>Red`;
      $('scoreRight').innerHTML = `<b style="color:${TEAM_COLORS[1]}">${info.teamScores[1]}</b>Blue`;
    } else {
      const rival = info.players.filter((p) => p.id !== myId && p.c && p.b !== 2).sort((a, b) => b.s - a.s)[0];
      $('scoreLeft').innerHTML = `<b>${me ? me.s : 0}</b>${me ? esc(me.n) : 'You'}`;
      $('scoreRight').innerHTML = rival ? `<b>${rival.s}</b>${esc(rival.n)}` : '<b>-</b>Waiting for players';
    }
    if (info.state === 'live') $('matchStatus').textContent = info.scoreLimit ? `First to ${info.scoreLimit}` : 'Practice - no time limit';
  }
  addKill(k, myId, names) {
    const feed = $('killfeed'), row = document.createElement('div');
    row.className = 'kf' + (k.k === myId || k.v === myId ? ' me' : '');
    const col = (t) => (t >= 0 ? TEAM_COLORS[t] : '#fff');
    const w = WEAPONS[WEAPON_ORDER[k.w]]?.name || 'fall';
    row.innerHTML = k.k === null || k.k === k.v
      ? `<span style="color:${col(k.vt)}">${esc(k.vn)}</span><span class="w">eliminated themselves</span>`
      : `<span style="color:${col(k.kt)}">${esc(k.kn)}</span><span class="w">${esc(w)}${k.h ? ' <span class="hs">headshot</span>' : ''}</span><span style="color:${col(k.vt)}">${esc(k.vn)}</span>`;
    feed.prepend(row); while (feed.children.length > 6) feed.lastChild.remove();
    setTimeout(() => row.remove(), 4600);
  }
  banner(text, color) { const b = $('banner'); b.textContent = text; b.style.color = color || ''; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
  hitMarker(kind) { const h = $('hitmarker'); h.setAttribute('class', ''); void h.getBoundingClientRect(); h.setAttribute('class', 'show ' + kind); }
  damageNumber(pos, text, kind) {
    const el = document.createElement('div'); el.className = 'dn ' + kind; el.textContent = text;
    $('damageNumbers').appendChild(el);
    this.dn.push({ el, pos: new THREE.Vector3(pos[0], pos[1] + 0.3, pos[2]), t: 0, dx: (Math.random() - 0.5) * 40 });
  }
  dmgIndicator(rad) {
    const d = document.createElement('div'); d.className = 'di'; d.style.transform = `rotate(${rad}rad)`;
    $('dmgIndicators').appendChild(d); setTimeout(() => d.remove(), 1000);
    const v = $('damageVignette'); v.classList.add('on'); clearTimeout(this.tmp.vig); this.tmp.vig = setTimeout(() => v.classList.remove('on'), 120);
  }
  death(on, text, wait) {
    $('deathScreen').classList.toggle('on', on);
    if (on) { $('deathTitle').textContent = text; this.deathUntil = performance.now() + wait * 1000; } else this.deathUntil = 0;
  }
  scoreboard(on) { $('scoreboard').classList.toggle('on', on); }
  renderScoreboard(info, myId) {
    const teams = !!MODES[info.mode]?.teams;
    $('sbTitle').textContent = `${MODES[info.mode]?.label || ''} · first to ${info.scoreLimit}` + (teams ? ` · Red ${info.teamScores[0]} – Blue ${info.teamScores[1]}` : '');
    const rows = [...info.players].filter((p) => p.b !== 2).sort((a, b) => (teams ? a.t - b.t : 0) || b.s - a.s || a.d - b.d);
    const t = $('sbTable');
    t.innerHTML = '<tr><th>Player</th><th>Elims</th><th>Deaths</th><th>K/D</th><th>Ping</th></tr>' + rows.map((p) =>
      `<tr class="${p.id === myId ? 'me' : ''}"><td><i class="sw" style="background:${p.t >= 0 ? TEAM_COLORS[p.t] : '#8fa3c7'}"></i>${esc(p.n)}</td><td>${p.k}</td><td>${p.d}</td><td>${p.d ? (p.k / p.d).toFixed(2) : p.k.toFixed(2)}</td><td>${p.c ? p.p : '…'}</td></tr>`).join('');
  }
  matchEnd(res, myId) {
    const m = $('matchEnd'); m.hidden = false;
    let title = 'Match over';
    if (res.win.team !== undefined) title = res.win.team < 0 ? 'Draw' : (res.win.team === 0 ? 'Red' : 'Blue') + ' team wins';
    else if (res.win.ids && res.win.ids.length) title = res.win.ids.map((id) => res.players.find((p) => p.id === id)?.n).filter(Boolean).map(esc).join(' & ') + (res.win.ids.includes(myId) ? ' - you win!' : ' wins');
    $('matchEndTitle').innerHTML = title;
    const rows = [...res.players].sort((a, b) => b.s - a.s);
    $('matchEndTable').innerHTML = '<tr><th>Player</th><th>Elims</th><th>Deaths</th></tr>' + rows.map((p) => `<tr class="${p.id === myId ? 'me' : ''}"><td>${esc(p.n)}</td><td>${p.k}</td><td>${p.d}</td></tr>`).join('');
    this.endUntil = performance.now() + res.next * 1000;
  }
  hideMatchEnd() { $('matchEnd').hidden = true; this.endUntil = 0; }

  frame(dt, camera, fps, ping) {
    const now = performance.now(), W = innerWidth, H = innerHeight;
    for (let i = this.dn.length - 1; i >= 0; i--) {
      const d = this.dn[i]; d.t += dt;
      this.v.copy(d.pos).project(camera);
      const k = d.t / 0.9;
      if (k >= 1) { d.el.remove(); this.dn.splice(i, 1); continue; }
      if (this.v.z > 1) { d.el.style.opacity = 0; continue; }
      const x = (this.v.x * 0.5 + 0.5) * W + d.dx * k, y = (-this.v.y * 0.5 + 0.5) * H - k * 70;
      d.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${1 + (1 - k) * 0.25})`;
      d.el.style.opacity = k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35;
    }
    if (this.deathUntil) $('deathText').textContent = `Respawning in ${Math.max(0, Math.ceil((this.deathUntil - now) / 1000))}`;
    if (this.endUntil) $('matchEndNext').textContent = `Next match starts in ${Math.max(0, Math.ceil((this.endUntil - now) / 1000))}s`;
    this.fpsAcc = (this.fpsAcc || 0) + dt; this.frames = (this.frames || 0) + 1;
    if (this.fpsAcc > 0.5) { $('fpsText').textContent = `${Math.round(this.frames / this.fpsAcc)} fps`; this.fpsAcc = 0; this.frames = 0; }
    $('pingText').textContent = ping ? `${Math.round(ping)} ms` : '';
  }
}
