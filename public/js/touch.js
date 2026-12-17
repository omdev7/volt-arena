import { settings } from './settings.js';
// Touch controls for phones/tablets: floating joystick (left), look area (right), action buttons.
// Detected automatically (coarse pointer + no hover). Add ?touch=1 or ?touch=0 to the URL to force on/off.
const q = new URLSearchParams(location.search).get('touch');
export const IS_TOUCH = q === '1' ? true : q === '0' ? false : (matchMedia('(pointer: coarse) and (hover: none)').matches || (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)));

const R = 58;   // joystick radius in pixels

export class Touch {
  constructor(player) {
    this.p = player;
    const root = (this.root = document.createElement('div'));
    root.id = 'touch'; root.hidden = true;
    root.innerHTML = `
      <div id="joyZone"><div id="joyHint"></div><div id="joyBase"><div id="joyKnob"></div></div></div>
      <div id="lookZone"></div>
      <button class="tb" id="tbFire">FIRE</button>
      <button class="tb sm" id="tbJump">JUMP</button>
      <button class="tb sm" id="tbSlide">SLIDE</button>
      <button class="tb sm" id="tbAds">AIM</button>
      <button class="tb xs" id="tbReload">R</button>
      <div id="tbTop"><button class="tb xs" id="tbScore">TAB</button><button class="tb xs" id="tbMenu">☰</button></div>`;
    document.body.appendChild(root);
    const $ = (id) => root.querySelector('#' + id);
    this.base = $('joyBase'); this.knob = $('joyKnob'); this.joyId = null; this.lookId = null; this.lx = 0; this.ly = 0;

    const joy = $('joyZone');
    joy.addEventListener('pointerdown', (e) => {
      if (this.joyId !== null) return;
      this.joyId = e.pointerId; joy.setPointerCapture(e.pointerId);
      this.o = { x: e.clientX, y: e.clientY };
      this.base.style.cssText = `display:block;left:${e.clientX}px;top:${e.clientY}px`; this.knob.style.transform = 'translate(-50%,-50%)';
    });
    joy.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyId) return;
      let dx = (e.clientX - this.o.x) / R, dy = (e.clientY - this.o.y) / R;
      const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      this.knob.style.transform = `translate(calc(-50% + ${dx * R}px), calc(-50% + ${dy * R}px))`;
      this.p.tmove.x = Math.abs(dx) < 0.12 ? 0 : dx; this.p.tmove.y = Math.abs(dy) < 0.12 ? 0 : dy;
      this.p.tSprint = Math.hypot(dx, dy) > 0.93 && dy < -0.45;       // push the stick to the edge to sprint
    });
    const joyEnd = (e) => { if (e.pointerId !== this.joyId) return; this.joyId = null; this.base.style.display = 'none'; this.p.tmove.x = this.p.tmove.y = 0; this.p.tSprint = false; };
    joy.addEventListener('pointerup', joyEnd); joy.addEventListener('pointercancel', joyEnd);

    const look = $('lookZone');
    look.addEventListener('pointerdown', (e) => { if (this.lookId !== null) return; this.lookId = e.pointerId; look.setPointerCapture(e.pointerId); this.lx = e.clientX; this.ly = e.clientY; });
    look.addEventListener('pointermove', (e) => { if (e.pointerId !== this.lookId) return; const k = settings.get('touchLook'); this.p.look((e.clientX - this.lx) * k, (e.clientY - this.ly) * k); this.lx = e.clientX; this.ly = e.clientY; });
    const lookEnd = (e) => { if (e.pointerId === this.lookId) this.lookId = null; };
    look.addEventListener('pointerup', lookEnd); look.addEventListener('pointercancel', lookEnd);

    const hold = (id, down, up) => {
      const b = $(id);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on'); down(); });
      const end = () => { b.classList.remove('on'); up && up(); };
      b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
    };
    // FIRE is also the mobile look joystick: hold to keep firing, drag to
    // rotate the camera. The crosshair remains fixed at the screen centre;
    // Combat.fire() aims using camera.getWorldDirection() on every shot.
    const fire = $('tbFire');
    let firePointerId = null;
    let fireLastX = 0, fireLastY = 0;
    let fireStickX = 0, fireStickY = 0;
    const FIRE_STICK_RADIUS = 42;

    const finishFireDrag = (e) => {
      if (firePointerId === null || (e && e.pointerId !== firePointerId)) return;
      firePointerId = null;
      this.p.fireHeld = false;
      fire.classList.remove('on');
      fire.style.transform = '';
      fireStickX = fireStickY = 0;
    };

    fire.addEventListener('pointerdown', (e) => {
      if (firePointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      firePointerId = e.pointerId;
      fireLastX = e.clientX;
      fireLastY = e.clientY;
      fireStickX = fireStickY = 0;
      try { fire.setPointerCapture(e.pointerId); } catch {}
      fire.classList.add('on');
      this.p.fireHeld = true;
      this.p.h.onFireDown?.();
    }, { passive: false });

    fire.addEventListener('pointermove', (e) => {
      if (e.pointerId !== firePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      const dx = e.clientX - fireLastX;
      const dy = e.clientY - fireLastY;
      const sensitivity = Number(settings.get('touchLook')) || 1;
      if (dx || dy) this.p.look(dx * sensitivity, dy * sensitivity);
      fireLastX = e.clientX;
      fireLastY = e.clientY;

      // Visual joystick travel is bounded, but camera movement is NOT bounded:
      // continued dragging keeps rotating the view while firing.
      fireStickX += dx;
      fireStickY += dy;
      const distance = Math.hypot(fireStickX, fireStickY);
      if (distance > FIRE_STICK_RADIUS) {
        const scale = FIRE_STICK_RADIUS / distance;
        fireStickX *= scale;
        fireStickY *= scale;
      }
      fire.style.transform = `translate(${fireStickX}px, ${fireStickY}px)`;
    }, { passive: false });

    fire.addEventListener('pointerup', finishFireDrag);
    fire.addEventListener('pointercancel', finishFireDrag);
    fire.addEventListener('lostpointercapture', finishFireDrag);
    hold('tbJump', () => { this.p.tJump = true; }, () => { this.p.tJump = false; });
    hold('tbSlide', () => { this.p.tSlide = true; }, () => { this.p.tSlide = false; });
    hold('tbReload', () => this.p.h.onReload?.());
    hold('tbScore', () => this.p.h.onScoreboard?.(true), () => this.p.h.onScoreboard?.(false));
    hold('tbMenu', () => this.p.unlock());
    const ads = $('tbAds');
    ads.addEventListener('pointerdown', (e) => { e.preventDefault(); this.p.adsHeld = !this.p.adsHeld; ads.classList.toggle('on', this.p.adsHeld); });
    this.ads = ads;
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  show(on) {
    this.root.hidden = !on;
    if (!on) { this.p.tmove.x = this.p.tmove.y = 0; this.p.tSprint = this.p.tJump = this.p.tSlide = this.p.fireHeld = false; this.joyId = this.lookId = null; this.base.style.display = 'none'; }
    if (!on || !this.p.adsHeld) this.ads.classList.remove('on');
  }
}
