/* COSMOS STUDIO — lighting.js
 * Ambient, directional (key/fill, casts shadows), point (star light, casts
 * shadows, can follow an object) and a global fresnel rim light whose
 * uniforms are shared by every planet material.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const T = THREE;
  const DEG = Math.PI / 180;

  const DEFAULTS = {
    ambientColor: '#3a4a7a', ambientIntensity: 0.25,
    dirColor: '#cfe0ff', dirIntensity: 0.5, dirAzimuth: -50, dirElevation: 25,
    pointColor: '#ffe6c0', pointIntensity: 3.2, pointPosition: [0, 0, 0], pointFollow: null,
    rimColor: '#4f8dff', rimIntensity: 0.55, rimPower: 3,
    shadows: true, shadowIntensity: 0.9,
  };

  class Lighting {
    constructor(scene) {
      this.scene = scene;
      this.settings = JSON.parse(JSON.stringify(DEFAULTS));

      this.ambient = new T.AmbientLight();
      this.dir = new T.DirectionalLight();
      this.dir.shadow.mapSize.set(2048, 2048);
      const sc = this.dir.shadow.camera;
      sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 300;
      this.dir.shadow.bias = -0.0004;
      this.dir.shadow.normalBias = 0.02;

      this.point = new T.PointLight(0xffffff, 1, 0, 0); // no distance falloff: readable at any scale
      this.point.shadow.mapSize.set(1024, 1024);
      this.point.shadow.camera.near = 0.5;
      this.point.shadow.camera.far = 400;
      this.point.shadow.bias = -0.002;
      this.point.shadow.normalBias = 0.03;

      scene.add(this.ambient, this.dir, this.dir.target, this.point);

      this.rim = {
        color: { value: new T.Color() },
        intensity: { value: 0 },
        power: { value: 3 },
      };
      this.applyAll();
    }

    set(key, value) { this.settings[key] = value; this.apply(key); }

    apply(key) {
      const s = this.settings;
      switch (key) {
        case 'ambientColor': this.ambient.color.set(s.ambientColor); break;
        case 'ambientIntensity': this.ambient.intensity = s.ambientIntensity; break;
        case 'dirColor': this.dir.color.set(s.dirColor); break;
        case 'dirIntensity': this.dir.intensity = s.dirIntensity; break;
        case 'dirAzimuth': case 'dirElevation': {
          const az = s.dirAzimuth * DEG, el = s.dirElevation * DEG, r = 120;
          this.dir.position.set(r * Math.cos(el) * Math.sin(az), r * Math.sin(el), r * Math.cos(el) * Math.cos(az));
          break;
        }
        case 'pointColor': this.point.color.set(s.pointColor); break;
        case 'pointIntensity': this.point.intensity = s.pointIntensity; break;
        case 'pointPosition': this.point.position.fromArray(s.pointPosition); break;
        case 'rimColor': this.rim.color.value.set(s.rimColor); break;
        case 'rimIntensity': this.rim.intensity.value = s.rimIntensity; break;
        case 'rimPower': this.rim.power.value = s.rimPower; break;
        case 'shadows':
          this.dir.castShadow = s.shadows;
          this.point.castShadow = s.shadows;
          break;
        case 'shadowIntensity':
          this.dir.shadow.intensity = s.shadowIntensity;
          this.point.shadow.intensity = s.shadowIntensity;
          break;
      }
    }

    applyAll() { Object.keys(DEFAULTS).forEach((k) => this.apply(k)); }

    /** Per frame: keep the point light on the object it follows. */
    update(objects) {
      const id = this.settings.pointFollow;
      if (!id) return;
      const e = objects.get(id);
      if (!e) { this.settings.pointFollow = null; return; }
      this.point.position.copy(e.root.position);
      const p = this.settings.pointPosition;
      p[0] = e.root.position.x; p[1] = e.root.position.y; p[2] = e.root.position.z;
    }

    serialize() { return JSON.parse(JSON.stringify(this.settings)); }
    load(s) {
      this.settings = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), s || {});
      this.applyAll();
    }
  }

  C.Lighting = Lighting;
})();
