/* COSMOS STUDIO — animations.js
 * Single requestAnimationFrame loop. Simulation time advances only while
 * playing (scaled by the global speed); camera damping always runs.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const T = THREE;

  const DEFAULTS = {
    playing: true, speed: 1,
    rotation: 1, orbit: 1, rings: 1, galaxy: 1,
    twinkle: 0.6, nebulaDrift: 1, showOrbits: true,
  };

  class Animator {
    constructor(app) {
      this.app = app;
      this.settings = Object.assign({}, DEFAULTS);
      this.clock = new T.Clock();
      this.time = 0;
      this._loop = this._loop.bind(this);
    }

    start() { this.clock.start(); requestAnimationFrame(this._loop); }

    setPlaying(v) {
      this.settings.playing = v;
      this.app.emit('playstate', v);
    }
    toggle() { this.setPlaying(!this.settings.playing); }
    set(key, value) { if (key === 'playing') this.setPlaying(value); else this.settings[key] = value; }

    _loop() {
      requestAnimationFrame(this._loop);
      const app = this.app, s = this.settings;
      const dt = Math.min(this.clock.getDelta(), 0.1);
      const simDt = s.playing ? dt * s.speed : 0;
      this.time += simDt;

      app.objects.animate(simDt, s, this.time);
      app.objects.updatePositions(s.showOrbits);
      app.lighting.update(app.objects);
      app.rig.update(dt);
      app.env.update(app.camera, this.time, simDt, s, dt);
      if (app.onFrame) app.onFrame(dt);
      app.renderer.render(app.scene, app.camera);
    }

    serialize() { return Object.assign({}, this.settings); }
    load(s) {
      Object.assign(this.settings, DEFAULTS, s || {});
      this.app.emit('playstate', this.settings.playing);
    }
  }

  C.Animator = Animator;
})();
