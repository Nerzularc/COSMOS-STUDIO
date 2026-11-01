/* COSMOS STUDIO — camera.js
 * Orbit-style camera rig with damping: 360° rotation, pan (horizontal/vertical
 * movement), zoom, focus and reset with smooth transitions. Supports mouse
 * drag, scroll wheel, and one/two-finger touch gestures via Pointer Events.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const T = THREE;
  const DEG = Math.PI / 180;

  class CameraRig {
    constructor(camera, dom) {
      this.camera = camera;
      this.dom = dom;
      this.defaults = { azimuth: 35, elevation: 18, distance: 48, target: [0, 0, 0], fov: 50 };
      this.minDistance = 2;
      this.maxDistance = 450;
      this.cur = { az: 0, el: 0, dist: 10, target: new T.Vector3() };
      this.goal = { az: 0, el: 0, dist: 10, target: new T.Vector3() };
      this.fovGoal = this.defaults.fov;
      /** Optional hook: return true to claim a pointerdown (e.g. object dragging). */
      this.interceptor = null;
      this.pointers = new Map();
      this.mode = null;
      this._pinch = 0;
      this._mid = new T.Vector2();
      this._v1 = new T.Vector3();
      this._v2 = new T.Vector3();
      this.load(this.defaults, true);
      this._bind();
    }

    // ---------------------------------------------------------- public API
    rotate(dxPx, dyPx) {
      this.goal.az -= dxPx * 0.006;
      this.goal.el = clamp(this.goal.el + dyPx * 0.006, -85 * DEG, 85 * DEG);
    }
    pan(dxPx, dyPx) {
      const h = this.dom.clientHeight || 1;
      const worldPerPx = (2 * this.cur.dist * Math.tan((this.camera.fov * DEG) / 2)) / h;
      this.camera.updateMatrixWorld();
      this._v1.setFromMatrixColumn(this.camera.matrixWorld, 0).multiplyScalar(-dxPx * worldPerPx);
      this._v2.setFromMatrixColumn(this.camera.matrixWorld, 1).multiplyScalar(dyPx * worldPerPx);
      this.goal.target.add(this._v1).add(this._v2);
    }
    zoom(factor) { this.goal.dist = clamp(this.goal.dist * factor, this.minDistance, this.maxDistance); }

    setAzimuth(deg) { this.goal.az = this.cur.az + wrapAngle(deg * DEG - this.cur.az); }
    setElevation(deg) { this.goal.el = clamp(deg * DEG, -85 * DEG, 85 * DEG); }
    setDistance(d) { this.goal.dist = clamp(d, this.minDistance, this.maxDistance); }
    setFov(f) { this.fovGoal = clamp(f, 15, 110); }
    setTarget(i, v) { this.goal.target.setComponent(i, v); }

    focusOn(position, radius) {
      this.goal.target.copy(position);
      this.goal.dist = clamp(Math.max(radius * 4.5, 4), this.minDistance, this.maxDistance);
    }
    reset() { this.load(this.defaults, false); }

    getState() {
      return {
        azimuth: wrapAngle(this.goal.az) / DEG,
        elevation: this.goal.el / DEG,
        distance: this.goal.dist,
        fov: this.fovGoal,
        target: this.goal.target.toArray(),
      };
    }

    update(dt) {
      const k = 1 - Math.exp(-dt * 9);
      const c = this.cur, g = this.goal;
      c.az += (g.az - c.az) * k;
      c.el += (g.el - c.el) * k;
      c.dist += (g.dist - c.dist) * k;
      c.target.lerp(g.target, k);
      if (Math.abs(this.camera.fov - this.fovGoal) > 0.01) {
        this.camera.fov += (this.fovGoal - this.camera.fov) * k;
        this.camera.updateProjectionMatrix();
      }
      const ce = Math.cos(c.el);
      this.camera.position.set(
        c.target.x + c.dist * ce * Math.sin(c.az),
        c.target.y + c.dist * Math.sin(c.el),
        c.target.z + c.dist * ce * Math.cos(c.az)
      );
      this.camera.lookAt(c.target);
    }

    serialize() {
      const s = this.getState();
      return { azimuth: s.azimuth, elevation: s.elevation, distance: s.distance, fov: s.fov, target: s.target };
    }
    load(s, immediate) {
      s = Object.assign({}, this.defaults, s || {});
      this.goal.az = immediate ? s.azimuth * DEG : this.cur.az + wrapAngle(s.azimuth * DEG - this.cur.az);
      this.goal.el = clamp(s.elevation * DEG, -85 * DEG, 85 * DEG);
      this.goal.dist = clamp(s.distance, this.minDistance, this.maxDistance);
      this.goal.target.fromArray(s.target);
      this.fovGoal = s.fov;
      if (immediate) {
        this.cur.az = this.goal.az; this.cur.el = this.goal.el; this.cur.dist = this.goal.dist;
        this.cur.target.copy(this.goal.target);
        this.camera.fov = s.fov; this.camera.updateProjectionMatrix();
        this.update(0);
      }
    }

    // -------------------------------------------------------------- input
    _bind() {
      const d = this.dom;
      d.style.touchAction = 'none';
      d.addEventListener('contextmenu', (e) => e.preventDefault());
      d.addEventListener('pointerdown', (e) => this._down(e));
      d.addEventListener('pointermove', (e) => this._move(e));
      d.addEventListener('pointerup', (e) => this._up(e));
      d.addEventListener('pointercancel', (e) => this._up(e));
      d.addEventListener('wheel', (e) => {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        this.zoom(Math.exp(clamp(dy, -200, 200) * 0.0012));
      }, { passive: false });
    }

    _down(e) {
      if (this.pointers.size === 0 && this.interceptor && this.interceptor(e)) return;
      this.dom.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.mode = e.button === 1 || e.button === 2 || e.shiftKey ? 'pan' : 'rotate';
      } else if (this.pointers.size === 2) {
        this.mode = 'touch';
        this._pinchState();
      }
    }

    _pinchState() {
      const [a, b] = [...this.pointers.values()];
      this._pinch = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      this._mid.set((a.x + b.x) / 2, (a.y + b.y) / 2);
    }

    _move(e) {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.mode === 'rotate') this.rotate(dx, dy);
      else if (this.mode === 'pan') this.pan(dx, dy);
      else if (this.mode === 'touch' && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        this.zoom(this._pinch / dist);
        this.pan(mx - this._mid.x, my - this._mid.y);
        this._pinch = dist;
        this._mid.set(mx, my);
      }
    }

    _up(e) {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 1) this.mode = 'rotate';
      else if (this.pointers.size === 0) this.mode = null;
    }
  }

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function wrapAngle(a) {
    a = (a + Math.PI) % (Math.PI * 2);
    if (a < 0) a += Math.PI * 2;
    return a - Math.PI;
  }

  C.CameraRig = CameraRig;
})();
