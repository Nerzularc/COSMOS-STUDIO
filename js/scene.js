/* COSMOS STUDIO — scene.js
 * Renderer + scene creation and the Environment: background colour, nebula
 * background, background glow, twinkling starfield, fog and the PMREM
 * environment map used for reflections.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const T = THREE;

  C.createScene = function (container) {
    const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.1, 3000);

    const resize = () => {
      const w = container.clientWidth, h = container.clientHeight;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize);
    return { renderer, scene, camera };
  };

  C.ENV_PRESETS = {
    deep: { label: 'Deep space', backgroundColor: '#02040b', nebulaOpacity: 0.35, nebulaColorA: '#3b2a8f', nebulaColorB: '#0b5f8a', glowColor: '#2a3cff', glowIntensity: 0.3, starDensity: 6000, starBrightness: 1 },
    violet: { label: 'Violet nebula', backgroundColor: '#05031a', nebulaOpacity: 0.95, nebulaColorA: '#7a2cff', nebulaColorB: '#2f6bff', glowColor: '#8a4dff', glowIntensity: 0.55, starDensity: 4500, starBrightness: 0.9 },
    cyan: { label: 'Cyan drift', backgroundColor: '#010a12', nebulaOpacity: 0.8, nebulaColorA: '#0fb5d6', nebulaColorB: '#3a3cff', glowColor: '#00d2ff', glowIntensity: 0.45, starDensity: 5000, starBrightness: 1 },
    void: { label: 'Silent void', backgroundColor: '#000000', nebulaOpacity: 0, nebulaColorA: '#3b2a8f', nebulaColorB: '#0b5f8a', glowColor: '#2a3cff', glowIntensity: 0, starDensity: 9000, starBrightness: 1.2 },
  };

  const BG_VERT = `
    varying vec3 vDir;
    void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const BG_FRAG = `
    uniform vec3 bgColor; uniform vec3 glowColor; uniform vec3 nebA; uniform vec3 nebB; uniform vec3 glowDir;
    uniform float glowIntensity; uniform float nebulaOpacity; uniform float nebulaOffset;
    uniform sampler2D nebulaMap;
    varying vec3 vDir;
    void main() {
      vec3 d = normalize(vDir);
      vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5 + nebulaOffset, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5);
      vec4 n = texture2D(nebulaMap, uv);
      float g = pow(max(dot(d, normalize(glowDir)), 0.0), 6.0) * 0.35 + 0.03 * (1.0 - abs(d.y));
      vec3 col = bgColor + (nebA * n.r + nebB * n.g) * nebulaOpacity + glowColor * g * glowIntensity;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  const STAR_VERT = `
    attribute float aPhase; attribute float aSize; attribute vec3 aColor;
    uniform float uTime; uniform float uTwinkle; uniform float uBrightness; uniform float uSize; uniform float uPixelRatio;
    varying vec3 vColor; varying float vAlpha;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 1.0 - uTwinkle * 0.5 * (1.0 + sin(uTime * (1.2 + aPhase * 2.5) + aPhase * 40.0));
      vAlpha = tw * uBrightness;
      vColor = aColor;
      gl_PointSize = aSize * uSize * uPixelRatio;
    }`;
  const STAR_FRAG = `
    varying vec3 vColor; varying float vAlpha;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d);
      gl_FragColor = vec4(vColor, a * a * clamp(vAlpha, 0.0, 2.0));
    }`;

  const STAR_TINTS = [[1, 1, 1], [0.75, 0.85, 1], [0.65, 0.75, 1], [1, 0.95, 0.8], [1, 0.8, 0.6]];

  class Environment {
    constructor(scene, renderer) {
      this.scene = scene;
      this.renderer = renderer;
      this.settings = baseSettings('deep');

      // Sky elements follow the camera so they read as infinitely far away.
      this.sky = new T.Group();
      scene.add(this.sky);

      this.bgUniforms = {
        bgColor: { value: new T.Color() }, glowColor: { value: new T.Color() },
        nebA: { value: new T.Color() }, nebB: { value: new T.Color() },
        glowDir: { value: new T.Vector3(-0.45, 0.15, -0.88) },
        glowIntensity: { value: 0 }, nebulaOpacity: { value: 0 }, nebulaOffset: { value: 0 },
        nebulaMap: { value: C.sharedTextures.nebula() },
      };
      const bgGeo = new T.SphereGeometry(1, 48, 24);
      this.bgMaterial = new T.ShaderMaterial({ uniforms: this.bgUniforms, vertexShader: BG_VERT, fragmentShader: BG_FRAG, side: T.BackSide, depthWrite: false, depthTest: false });
      const bg = new T.Mesh(bgGeo, this.bgMaterial);
      bg.scale.setScalar(1000);
      bg.renderOrder = -1000;
      bg.frustumCulled = false;
      this.sky.add(bg);

      this.starUniforms = {
        uTime: { value: 0 }, uTwinkle: { value: 0.6 }, uBrightness: { value: 1 }, uSize: { value: 1 },
        uPixelRatio: { value: renderer.getPixelRatio() },
      };
      this.starMaterial = new T.ShaderMaterial({ uniforms: this.starUniforms, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
      this.stars = new T.Points(new T.BufferGeometry(), this.starMaterial);
      this.stars.frustumCulled = false;
      this.sky.add(this.stars);
      this._starCount = -1;

      scene.fog = new T.FogExp2(0x000000, 0);

      // Environment map for reflections: the same background shader rendered by PMREM.
      this.pmrem = new T.PMREMGenerator(renderer);
      this.envScene = new T.Scene();
      const envBg = new T.Mesh(bgGeo, this.bgMaterial);
      envBg.scale.setScalar(50);
      this.envScene.add(envBg);
      this.envRT = null;
      this._envDirty = true;
      this._envTimer = 0;

      this.applyAll();
    }

    set(key, value) {
      if (key === 'preset') {
        this.settings.preset = value;
        Object.assign(this.settings, stripLabel(C.ENV_PRESETS[value] || C.ENV_PRESETS.deep));
        this.applyAll();
        return;
      }
      this.settings[key] = value;
      this.apply(key);
    }

    apply(key) {
      const s = this.settings, u = this.bgUniforms;
      switch (key) {
        case 'backgroundColor': u.bgColor.value.set(s.backgroundColor); this._envDirty = true; break;
        case 'nebulaOpacity': u.nebulaOpacity.value = s.nebulaOpacity; this._envDirty = true; break;
        case 'nebulaColorA': u.nebA.value.set(s.nebulaColorA); this._envDirty = true; break;
        case 'nebulaColorB': u.nebB.value.set(s.nebulaColorB); this._envDirty = true; break;
        case 'glowColor': u.glowColor.value.set(s.glowColor); this._envDirty = true; break;
        case 'glowIntensity': u.glowIntensity.value = s.glowIntensity; this._envDirty = true; break;
        case 'starDensity': this._buildStars(); break;
        case 'starBrightness': this.starUniforms.uBrightness.value = s.starBrightness; break;
        case 'starSize': this.starUniforms.uSize.value = s.starSize; break;
        case 'fogEnabled': case 'fogDensity': case 'fogColor':
          this.scene.fog.color.set(s.fogColor);
          this.scene.fog.density = s.fogEnabled ? s.fogDensity : 0;
          break;
        case 'envIntensity': this.scene.environmentIntensity = s.envIntensity; break;
      }
    }

    applyAll() {
      ['backgroundColor', 'nebulaOpacity', 'nebulaColorA', 'nebulaColorB', 'glowColor', 'glowIntensity',
        'starDensity', 'starBrightness', 'starSize', 'fogEnabled', 'envIntensity'].forEach((k) => this.apply(k));
    }

    _buildStars() {
      const n = Math.max(0, Math.round(this.settings.starDensity));
      if (n === this._starCount) return;
      this._starCount = n;
      const pos = new Float32Array(n * 3), phase = new Float32Array(n), size = new Float32Array(n), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        const r = 500 + Math.random() * 350;
        pos[i * 3] = s * Math.cos(th) * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = s * Math.sin(th) * r;
        phase[i] = Math.random();
        size[i] = 0.8 + Math.pow(Math.random(), 5) * 3.2;
        const t = STAR_TINTS[Math.floor(Math.pow(Math.random(), 1.8) * STAR_TINTS.length)];
        col[i * 3] = t[0]; col[i * 3 + 1] = t[1]; col[i * 3 + 2] = t[2];
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('aPhase', new T.BufferAttribute(phase, 1));
      g.setAttribute('aSize', new T.BufferAttribute(size, 1));
      g.setAttribute('aColor', new T.BufferAttribute(col, 3));
      this.stars.geometry.dispose();
      this.stars.geometry = g;
    }

    /** Called every frame by the animator. */
    update(camera, time, simDt, anim, dt) {
      this.sky.position.copy(camera.position);
      this.starUniforms.uTime.value = time;
      this.starUniforms.uTwinkle.value = anim.twinkle;
      this.starUniforms.uPixelRatio.value = this.renderer.getPixelRatio();
      this.bgUniforms.nebulaOffset.value = (this.bgUniforms.nebulaOffset.value + simDt * anim.nebulaDrift * 0.0015) % 1;
      // Rebuild the reflection map shortly after the environment stops changing.
      if (this._envDirty) {
        this._envTimer += dt;
        if (this._envTimer > 0.25 || !this.envRT) this._regenerateEnvMap();
      }
    }

    _regenerateEnvMap() {
      this._envDirty = false;
      this._envTimer = 0;
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.envScene, 0.02);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = this.settings.envIntensity;
      if (old) old.dispose();
    }

    serialize() { return Object.assign({}, this.settings); }
    /** Missing keys fall back to the chosen preset, then to base defaults. */
    load(s) {
      s = s || {};
      this.settings = Object.assign(baseSettings(s.preset), s);
      this.applyAll();
    }
  }

  function baseSettings(presetKey) {
    const key = C.ENV_PRESETS[presetKey] ? presetKey : 'deep';
    return Object.assign(
      { preset: key, starSize: 1, fogEnabled: false, fogDensity: 0.004, fogColor: '#0a1030', envIntensity: 0.45 },
      stripLabel(C.ENV_PRESETS[key])
    );
  }

  function stripLabel(preset) {
    const o = Object.assign({}, preset);
    delete o.label;
    return o;
  }

  C.Environment = Environment;
})();
