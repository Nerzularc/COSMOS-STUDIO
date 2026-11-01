/* COSMOS STUDIO — objects.js
 * Object manager: creates, updates, duplicates, resets, deletes and
 * serialises celestial objects. Every object is described by a plain JSON
 * `params` record so it can be saved/loaded; the Three.js graph is derived.
 *
 * Scene graph per object:
 *   root  (position, uniform scale)
 *    └─ tilt (rotation X/Y/Z from params — axial tilt / orientation)
 *        ├─ body (mesh or points; spins around local Y)
 *        ├─ atmosphere shells / rings / galaxy core glow
 *        └─ proxy (invisible pick mesh for particle objects)
 *    └─ corona sprite (stars only)
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const T = THREE;
  const DEG = Math.PI / 180;

  C.OBJECT_TYPES = {
    terrestrial: { label: 'Planet', icon: '◍', sphere: true },
    gas: { label: 'Gas giant', icon: '◉', sphere: true },
    moon: { label: 'Moon', icon: '●', sphere: true },
    star: { label: 'Star', icon: '✷', sphere: true },
    galaxy: { label: 'Galaxy', icon: '֍', particle: true },
    nebula: { label: 'Nebula', icon: '☁', particle: true },
  };

  const COMMON = {
    position: [0, 0, 0], rotation: [0, 0, 0], scale: 1,
    roughness: 0.85, metalness: 0, opacity: 1, emissive: 0,
    texture: 'noise', seed: 1,
    atmosphere: 0, atmosphereColor: '#5ab4ff',
    rings: false, ringColor: '#d8c8a8', ringOpacity: 0.85,
    spinSpeed: 0.2,
    orbitParent: null, orbitRadius: 10, orbitSpeed: 0.3, orbitAngle: 0, orbitTilt: 0,
    arms: 3, particleSize: 1,
  };
  const TYPE_DEFAULTS = {
    terrestrial: { name: 'Terra', scale: 1.2, baseColor: '#4f8a4a', secondaryColor: '#1d4f8f', texture: 'earth', roughness: 0.8, atmosphere: 1, atmosphereColor: '#6ab8ff', rotation: [0, 0, 23], spinSpeed: 0.25 },
    gas: { name: 'Jove', scale: 2.6, baseColor: '#e0bf95', secondaryColor: '#9a6244', texture: 'gas', roughness: 0.65, atmosphere: 0.6, atmosphereColor: '#ffd6a0', rings: true, rotation: [0, 0, 14], spinSpeed: 0.4, orbitSpeed: 0.12 },
    moon: { name: 'Luna', scale: 0.42, baseColor: '#c3c7cf', secondaryColor: '#555b68', texture: 'noise', roughness: 0.95, spinSpeed: 0.1, orbitSpeed: 1.2 },
    star: { name: 'Helios', scale: 3, baseColor: '#ffd27a', secondaryColor: '#ff6a1f', texture: 'noise', roughness: 1, emissive: 1.8, atmosphere: 1.2, atmosphereColor: '#ffb347', spinSpeed: 0.05 },
    galaxy: { name: 'Andros', scale: 1, baseColor: '#ffe2b8', secondaryColor: '#5b74ff', texture: 'none', emissive: 1, opacity: 0.9, spinSpeed: 0.06, rotation: [24, 0, 8] },
    nebula: { name: 'Aurora Cloud', scale: 1, baseColor: '#a35cff', secondaryColor: '#25cfff', texture: 'none', emissive: 1, opacity: 0.5, spinSpeed: 0.02 },
  };

  C.defaultParams = function (type) {
    return JSON.parse(JSON.stringify(Object.assign({ type }, COMMON, TYPE_DEFAULTS[type])));
  };

  // Shared resources (never disposed — reused by every object).
  const SPHERE = new T.SphereGeometry(1, 96, 64);
  const RING = (() => {
    const g = new T.RingGeometry(1.35, 2.35, 160, 1);
    const pos = g.attributes.position, uv = g.attributes.uv, v = new T.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      uv.setXY(i, (v.length() - 1.35) / 1.0, 0.5);
    }
    return g;
  })();
  const CIRCLE = (() => {
    const pts = [];
    for (let i = 0; i < 128; i++) { const a = (i / 128) * Math.PI * 2; pts.push(new T.Vector3(Math.cos(a), 0, Math.sin(a))); }
    return new T.BufferGeometry().setFromPoints(pts);
  })();
  const ORBIT_MAT = new T.LineBasicMaterial({ color: 0x6fa8ff, transparent: true, opacity: 0.28, depthWrite: false });
  const PROXY_MAT = new T.MeshBasicMaterial();
  const GALAXY_R = 12, NEBULA_R = 9;

  function rng(seed) {
    let s = (seed * 2654435761) >>> 0 || 1;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  function gauss(r) { return (r() + r() + r() - 1.5) / 1.5; }

  class ObjectManager {
    constructor(scene, rim) {
      this.scene = scene;
      this.rim = rim;
      this.map = new Map();
      this.order = [];
      this.counter = 0;
      this.onStructure = null; // called when objects are added/removed/re-parented/renamed
      this._frame = 0;
      this._tmp = new T.Vector3();
    }

    get(id) { return this.map.get(id); }
    list() { return this.order.map((id) => this.map.get(id)); }

    add(type, overrides, silent) {
      const params = Object.assign(C.defaultParams(type), overrides || {});
      if (!params.id || this.map.has(params.id)) params.id = 'obj' + ++this.counter;
      const num = parseInt(String(params.id).replace(/\D/g, ''), 10);
      if (num > this.counter) this.counter = num;
      const entry = { params, type, root: null, tilt: null, body: null, material: null, texKey: null };
      this.map.set(params.id, entry);
      this.order.push(params.id);
      this._build(entry);
      if (!silent) this._structure();
      return params.id;
    }

    remove(id) {
      const e = this.map.get(id);
      if (!e) return;
      this.list().forEach((o) => { if (o.params.orbitParent === id) this.setOrbitParent(o.params.id, null, true); });
      this._dispose(e);
      this.map.delete(id);
      this.order.splice(this.order.indexOf(id), 1);
      this._structure();
    }

    duplicate(id) {
      const e = this.map.get(id);
      if (!e) return null;
      const p = JSON.parse(JSON.stringify(e.params));
      delete p.id;
      p.name = e.params.name + ' copy';
      if (p.orbitParent) p.orbitAngle = (p.orbitAngle + 40) % 360;
      else {
        const r = this.boundingRadius(id) * 2.5 + 1;
        p.position = [e.root.position.x + r, e.root.position.y, e.root.position.z];
      }
      return this.add(e.type, p);
    }

    /** Restore the type's default look, keeping identity, placement and orbit. */
    reset(id) {
      const e = this.map.get(id);
      if (!e) return;
      const keep = ['id', 'name', 'position', 'orbitParent', 'orbitRadius', 'orbitAngle', 'orbitTilt', 'orbitSpeed'];
      const fresh = C.defaultParams(e.type);
      keep.forEach((k) => { fresh[k] = e.params[k]; });
      this._dispose(e);
      e.params = fresh;
      this._build(e);
    }

    clear() {
      this.list().forEach((e) => this._dispose(e));
      this.map.clear();
      this.order = [];
      this.counter = 0;
    }

    /** Set one parameter and push it to the scene graph in real time. */
    set(id, key, value) {
      const e = this.map.get(id);
      if (!e) return;
      const p = e.params;
      if (key === 'orbitParent') { this.setOrbitParent(id, value); return; }
      p[key] = value;
      switch (key) {
        case 'name': this._structure(); break;
        case 'position': case 'scale': case 'rotation': this._applyTransform(e); break;
        case 'baseColor': case 'secondaryColor': case 'texture': case 'seed': case 'arms':
          if (C.OBJECT_TYPES[e.type].particle) this._buildParticles(e);
          else this._scheduleTextures(e);
          this._applyMaterial(e);
          break;
        case 'rings': this._applyRings(e); break;
        default: this._applyMaterial(e);
      }
    }

    /** Re-parent an orbit without visually jumping (and refuse cycles). */
    setOrbitParent(id, parentId, silent) {
      const e = this.map.get(id);
      if (!e) return false;
      const p = e.params;
      if (parentId && !this.canOrbit(id, parentId)) return false;
      const world = e.root.position.clone();
      if (parentId) {
        const parent = this.map.get(parentId);
        const off = world.sub(parent.root.position);
        p.orbitParent = parentId;
        p.orbitTilt = 0;
        p.orbitRadius = Math.max(Math.hypot(off.x, off.z), this.boundingRadius(parentId) + this.boundingRadius(id) + 0.5);
        p.orbitAngle = ((Math.atan2(off.z, off.x) / DEG) + 360) % 360;
      } else {
        p.orbitParent = null;
        p.position = world.toArray();
      }
      this.updatePositions(false);
      if (!silent) this._structure();
      return true;
    }

    canOrbit(id, parentId) {
      let cur = parentId, guard = 0;
      while (cur && guard++ < 100) {
        if (cur === id) return false;
        const e = this.map.get(cur);
        cur = e ? e.params.orbitParent : null;
      }
      return this.map.has(parentId);
    }

    /** Drag-to-move: free objects move; orbiting objects change orbit radius/phase. */
    moveTo(id, world) {
      const e = this.map.get(id);
      if (!e) return;
      const p = e.params;
      const parent = p.orbitParent && this.map.get(p.orbitParent);
      if (parent) {
        const off = this._tmp.copy(world).sub(parent.root.position);
        const ct = Math.max(Math.cos(p.orbitTilt * DEG), 0.15);
        const z = off.z / ct;
        p.orbitRadius = Math.max(0.5, Math.hypot(off.x, z));
        p.orbitAngle = ((Math.atan2(z, off.x) / DEG) + 360) % 360;
      } else {
        p.position = [world.x, world.y, world.z];
      }
      this.updatePositions(false);
    }

    boundingRadius(id) {
      const e = this.map.get(id);
      if (!e) return 1;
      const p = e.params;
      let r = 1.1;
      if (e.type === 'galaxy') r = GALAXY_R;
      else if (e.type === 'nebula') r = NEBULA_R;
      else if (e.type === 'star') r = 1.3;
      else if (p.rings) r = 2.35;
      return r * p.scale;
    }

    getPickables() {
      const out = [];
      this.map.forEach((e) => { e.pickables.forEach((m) => out.push(m)); });
      return out;
    }

    // ----------------------------------------------------------- per frame
    animate(dt, s, time) {
      if (dt === 0) return;
      this.map.forEach((e) => {
        const p = e.params;
        const mult = e.type === 'galaxy' ? s.galaxy : e.type === 'nebula' ? s.nebulaDrift : s.rotation;
        e.body.rotation.y += p.spinSpeed * dt * mult;
        if (e.ring) e.ring.rotation.z += dt * s.rings * 0.15;
        if (e.type === 'nebula') e.body.scale.setScalar(1 + 0.035 * Math.sin(time * 0.4 * s.nebulaDrift));
        if (p.orbitParent) p.orbitAngle = (p.orbitAngle + p.orbitSpeed * dt * s.orbit * 20) % 360;
      });
    }

    updatePositions(showOrbits) {
      this._frame++;
      this.map.forEach((e) => this._resolve(e, 0));
      if (showOrbits === undefined) return;
      this.map.forEach((e) => {
        const p = e.params;
        const parent = p.orbitParent && this.map.get(p.orbitParent);
        e.orbitLine.visible = !!(showOrbits && parent);
        if (e.orbitLine.visible) {
          e.orbitLine.position.copy(parent.root.position);
          e.orbitLine.scale.setScalar(p.orbitRadius);
          e.orbitLine.rotation.set(p.orbitTilt * DEG, 0, 0);
        }
      });
    }

    _resolve(e, depth) {
      if (e._frame === this._frame) return;
      e._frame = this._frame;
      const p = e.params;
      const parent = p.orbitParent && this.map.get(p.orbitParent);
      if (parent && depth < 50) {
        this._resolve(parent, depth + 1);
        const a = p.orbitAngle * DEG, t = p.orbitTilt * DEG, r = p.orbitRadius;
        e.root.position.set(
          parent.root.position.x + Math.cos(a) * r,
          parent.root.position.y - Math.sin(a) * r * Math.sin(t),
          parent.root.position.z + Math.sin(a) * r * Math.cos(t)
        );
      } else {
        e.root.position.fromArray(p.position);
      }
    }

    // ----------------------------------------------------------- building
    _build(e) {
      const p = e.params;
      const info = C.OBJECT_TYPES[e.type];
      e.root = new T.Group();
      e.tilt = new T.Group();
      e.root.add(e.tilt);
      e.pickables = [];
      e.ring = null;
      e.texKey = null;

      if (info.sphere) {
        const isStar = e.type === 'star';
        e.material = new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, bumpScale: 2 });
        if (!isStar) C.applyRim(e.material, this.rim);
        e.body = new T.Mesh(SPHERE, e.material);
        e.body.castShadow = !isStar;
        e.body.receiveShadow = !isStar;
        e.tilt.add(e.body);
        e.atmo = C.createAtmosphere(SPHERE);
        e.tilt.add(e.atmo.inner, e.atmo.halo);
        if (isStar) {
          e.corona = new T.Sprite(new T.SpriteMaterial({ map: C.sharedTextures.glow(), blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
          e.root.add(e.corona);
        }
        this._pick(e, e.body);
        this._applyTextures(e);
        this._applyRings(e);
      } else {
        e.material = new T.PointsMaterial({
          size: 0.2, map: C.sharedTextures.softDot(), vertexColors: true, transparent: true,
          depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true,
        });
        e.body = new T.Points(new T.BufferGeometry(), e.material);
        e.tilt.add(e.body);
        if (e.type === 'galaxy') {
          e.core = new T.Sprite(new T.SpriteMaterial({ map: C.sharedTextures.glow(), blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
          e.core.scale.setScalar(9);
          e.tilt.add(e.core);
        }
        const proxy = new T.Mesh(SPHERE, PROXY_MAT);
        proxy.visible = false;
        if (e.type === 'galaxy') proxy.scale.set(GALAXY_R, GALAXY_R * 0.25, GALAXY_R);
        else proxy.scale.setScalar(NEBULA_R * 0.8);
        e.tilt.add(proxy);
        this._pick(e, proxy);
        this._buildParticles(e);
      }

      e.orbitLine = new T.LineLoop(CIRCLE, ORBIT_MAT);
      e.orbitLine.visible = false;
      this.scene.add(e.orbitLine);
      this._applyTransform(e);
      this._applyMaterial(e);
      this.scene.add(e.root);
      e._frame = -1;
      this._resolve(e, 0);
    }

    _pick(e, mesh) {
      mesh.userData.objectId = e.params.id;
      e.pickables.push(mesh);
    }

    _applyTransform(e) {
      const p = e.params;
      e.root.scale.setScalar(p.scale);
      e.tilt.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG);
      if (!p.orbitParent) e.root.position.fromArray(p.position);
    }

    _scheduleTextures(e) {
      // Texture generation costs ~30–80 ms, so coalesce rapid colour-picker input.
      clearTimeout(e.texTimer);
      e.texTimer = setTimeout(() => { if (this.map.get(e.params.id) === e) this._applyTextures(e); }, 60);
    }

    _applyTextures(e) {
      const p = e.params, m = e.material;
      const old = e.texKey;
      if (p.texture === 'none') {
        m.map = m.bumpMap = m.emissiveMap = null;
        e.texKey = null;
      } else {
        const t = C.textures.acquire(p.texture, p.baseColor, p.secondaryColor, p.seed);
        m.map = t.map;
        m.bumpMap = p.texture === 'gas' ? null : t.bump;
        m.emissiveMap = t.emissive || t.map;
        e.texKey = t.key;
      }
      if (old) C.textures.release(old);
      m.needsUpdate = true;
      this._applyMaterial(e);
    }

    _applyRings(e) {
      const p = e.params;
      const want = p.rings && C.OBJECT_TYPES[e.type].sphere && e.type !== 'star';
      if (want && !e.ring) {
        const mat = new T.MeshStandardMaterial({
          map: C.sharedTextures.ring(), side: T.DoubleSide, transparent: true, depthWrite: false,
          alphaTest: 0.05, roughness: 0.9, metalness: 0,
        });
        e.ring = new T.Mesh(RING, mat);
        e.ring.rotation.x = -Math.PI / 2;
        e.ring.castShadow = true;
        e.ring.receiveShadow = true;
        e.tilt.add(e.ring);
        this._pick(e, e.ring);
      } else if (!want && e.ring) {
        e.tilt.remove(e.ring);
        e.ring.material.dispose();
        e.pickables.splice(e.pickables.indexOf(e.ring), 1);
        e.ring = null;
      }
      this._applyMaterial(e);
    }

    _applyMaterial(e) {
      const p = e.params, m = e.material;
      if (C.OBJECT_TYPES[e.type].sphere) {
        m.roughness = p.roughness;
        m.metalness = p.metalness;
        const transparent = p.opacity < 0.999;
        if (m.transparent !== transparent) { m.transparent = transparent; m.depthWrite = !transparent; m.needsUpdate = true; }
        m.opacity = p.opacity;
        if (p.texture === 'none') { m.color.set(p.baseColor); m.emissive.set(p.baseColor); }
        else { m.color.set(0xffffff); m.emissive.set(0xffffff); }
        m.emissiveIntensity = p.emissive;
        e.atmo.uniforms.glowColor.value.set(p.atmosphereColor);
        e.atmo.uniforms.glowIntensity.value = p.atmosphere;
        e.atmo.inner.visible = e.atmo.halo.visible = p.atmosphere > 0;
        if (e.corona) {
          e.corona.material.color.set(p.atmosphereColor);
          e.corona.material.opacity = Math.min(1, p.atmosphere * 0.7);
          e.corona.scale.setScalar(3 + p.atmosphere * 3);
          e.corona.visible = p.atmosphere > 0;
        }
        if (e.ring) {
          e.ring.material.color.set(p.ringColor);
          e.ring.material.opacity = p.ringOpacity;
        }
      } else {
        m.opacity = p.opacity;
        m.size = (e.type === 'galaxy' ? 0.22 : 1.1) * p.particleSize;
        m.color.setScalar(p.emissive);
        if (e.core) {
          e.core.material.color.set(p.baseColor);
          e.core.material.opacity = Math.min(1, p.opacity * 0.55 * p.emissive);
        }
      }
    }

    _buildParticles(e) {
      const p = e.params, r = rng(p.seed + (e.type === 'galaxy' ? 0 : 99));
      const c1 = new T.Color(p.baseColor), c2 = new T.Color(p.secondaryColor), tmp = new T.Color();
      let n, pos, col;
      if (e.type === 'galaxy') {
        n = 16000; pos = new Float32Array(n * 3); col = new Float32Array(n * 3);
        const arms = Math.max(1, Math.round(p.arms));
        for (let i = 0; i < n; i++) {
          let x, y, z, t;
          if (i < n * 0.18) { // central bulge
            const rr = Math.abs(gauss(r)) * GALAXY_R * 0.18;
            const th = r() * Math.PI * 2, u = r() * 2 - 1, s = Math.sqrt(1 - u * u);
            x = s * Math.cos(th) * rr; y = u * rr * 0.6; z = s * Math.sin(th) * rr; t = rr / GALAXY_R;
          } else {
            const rad = Math.pow(r(), 1.4) * GALAXY_R;
            const branch = ((i % arms) / arms) * Math.PI * 2;
            const ang = branch + rad * 0.42;
            const spread = (0.25 + rad / GALAXY_R) * 0.9;
            x = Math.cos(ang) * rad + gauss(r) * spread;
            z = Math.sin(ang) * rad + gauss(r) * spread;
            y = gauss(r) * 0.35 * (1 - (rad / GALAXY_R) * 0.6);
            t = rad / GALAXY_R;
          }
          pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
          tmp.copy(c1).lerp(c2, Math.min(1, t * 1.5)).multiplyScalar(0.55 + r() * 0.45);
          col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
        }
      } else {
        n = 4500; pos = new Float32Array(n * 3); col = new Float32Array(n * 3);
        const blobs = [];
        for (let b = 0; b < 6; b++) blobs.push([gauss(r) * NEBULA_R * 0.45, gauss(r) * NEBULA_R * 0.3, gauss(r) * NEBULA_R * 0.45, 1.5 + r() * 3]);
        for (let i = 0; i < n; i++) {
          const b = blobs[i % blobs.length];
          pos[i * 3] = b[0] + gauss(r) * b[3];
          pos[i * 3 + 1] = b[1] + gauss(r) * b[3] * 0.7;
          pos[i * 3 + 2] = b[2] + gauss(r) * b[3];
          tmp.copy(c1).lerp(c2, r());
          if (r() < 0.03) tmp.setRGB(1, 1, 1);
          tmp.multiplyScalar(0.18 + r() * 0.2);
          col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      e.body.geometry.dispose();
      e.body.geometry = g;
    }

    _dispose(e) {
      clearTimeout(e.texTimer);
      this.scene.remove(e.root);
      this.scene.remove(e.orbitLine);
      if (e.texKey) C.textures.release(e.texKey);
      e.texKey = null;
      e.material.dispose();
      if (C.OBJECT_TYPES[e.type].particle) e.body.geometry.dispose();
      if (e.atmo) { e.atmo.inner.material.dispose(); e.atmo.halo.material.dispose(); }
      if (e.corona) e.corona.material.dispose();
      if (e.core) e.core.material.dispose();
      if (e.ring) e.ring.material.dispose();
      e.atmo = e.corona = e.core = e.ring = null;
    }

    _structure() { if (this.onStructure) this.onStructure(); }

    serialize() { return this.list().map((e) => JSON.parse(JSON.stringify(e.params))); }

    load(list) {
      this.clear();
      // add parents before children is not required: positions resolve lazily
      (list || []).forEach((p) => { if (C.OBJECT_TYPES[p.type]) this.add(p.type, p, true); });
      this.list().forEach((e) => { if (e.params.orbitParent && !this.map.has(e.params.orbitParent)) e.params.orbitParent = null; });
      this.updatePositions(false);
      this._structure();
    }
  }

  C.ObjectManager = ObjectManager;
})();
