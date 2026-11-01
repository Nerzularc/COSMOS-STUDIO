/* COSMOS STUDIO — controls.js
 * The user interface: object panel (add / hierarchy / duplicate / delete /
 * reset / save & load) and the tabbed inspector (Object, Material,
 * Environment, Animation, Camera). Every control writes straight to the
 * scene through the managers, so changes appear immediately.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});

  // ------------------------------------------------------------ helpers
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const fmt = (d) => (v) => Number(v).toFixed(d);
  const recent = (t) => performance.now() - t < 600;

  function Slider(o) {
    const row = el('div', 'ctl');
    const head = el('div', 'ctl-head');
    const val = el('span', 'ctl-val');
    head.append(el('label', null, o.label), val);
    const input = el('input');
    input.type = 'range';
    input.min = o.min; input.max = o.max; input.step = o.step != null ? o.step : 0.01;
    const f = o.fmt || fmt(input.step >= 1 ? 0 : 2);
    let last = 0;
    const paint = () => input.style.setProperty('--pct', ((input.value - o.min) / (o.max - o.min)) * 100 + '%');
    input.addEventListener('input', () => {
      last = performance.now();
      const v = parseFloat(input.value);
      o.set(v);
      val.textContent = f(v) + (o.unit || '');
      paint();
    });
    if (o.disabled) { input.disabled = true; row.classList.add('disabled'); }
    row.append(head, input);
    return {
      el: row,
      refresh() {
        if (recent(last)) return;
        const v = o.get();
        input.value = v;
        val.textContent = f(v) + (o.unit || '');
        paint();
      },
    };
  }

  function ColorField(o) {
    const row = el('div', 'ctl ctl-inline');
    const input = el('input');
    input.type = 'color';
    let last = 0;
    input.addEventListener('input', () => { last = performance.now(); o.set(input.value); });
    row.append(el('label', null, o.label), input);
    return { el: row, refresh() { if (!recent(last)) input.value = o.get(); } };
  }

  function SelectField(o) {
    const row = el('div', 'ctl ctl-inline');
    const sel = el('select');
    const fill = () => {
      sel.innerHTML = '';
      (typeof o.options === 'function' ? o.options() : o.options).forEach((opt) => {
        const op = el('option', null, opt.label);
        op.value = opt.value;
        sel.appendChild(op);
      });
    };
    fill();
    sel.addEventListener('change', () => o.set(sel.value));
    row.append(el('label', null, o.label), sel);
    return { el: row, refresh() { const v = o.get(); if (sel.value !== String(v)) sel.value = v; } };
  }

  function Toggle(o) {
    const row = el('label', 'ctl ctl-inline toggle');
    const input = el('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => o.set(input.checked));
    const sw = el('span', 'switch');
    row.append(el('span', 'toggle-label', o.label), input, sw);
    return { el: row, refresh() { input.checked = !!o.get(); } };
  }

  function TextField(o) {
    const row = el('div', 'ctl ctl-inline');
    const input = el('input');
    input.type = 'text';
    input.maxLength = 40;
    input.addEventListener('input', () => o.set(input.value));
    row.append(el('label', null, o.label), input);
    return { el: row, refresh() { if (document.activeElement !== input) input.value = o.get(); } };
  }

  function Buttons(list) {
    const row = el('div', 'btn-row');
    list.forEach((b) => {
      const btn = el('button', 'btn' + (b.cls ? ' ' + b.cls : ''), b.label);
      btn.type = 'button';
      if (b.title) btn.title = b.title;
      btn.addEventListener('click', b.onClick);
      row.appendChild(btn);
    });
    return { el: row, refresh() {} };
  }

  function Note(text) { return { el: el('p', 'note', text), refresh() {} }; }

  /** A titled group; returns refreshers of its children. */
  function Section(title, items) {
    const sec = el('section', 'group');
    const h = el('h4', null, title);
    h.addEventListener('click', () => sec.classList.toggle('collapsed'));
    const body = el('div', 'group-body');
    items.filter(Boolean).forEach((c) => body.appendChild(c.el));
    sec.append(h, body);
    return { el: sec, items: items.filter(Boolean) };
  }

  function mount(container, sections) {
    container.innerHTML = '';
    const refreshers = [];
    sections.filter(Boolean).forEach((s) => {
      if (s.items) { container.appendChild(s.el); s.items.forEach((i) => refreshers.push(i)); }
      else { container.appendChild(s.el); refreshers.push(s); }
    });
    refreshers.forEach((r) => r.refresh());
    return () => refreshers.forEach((r) => r.refresh());
  }

  // ------------------------------------------------------------ UI init
  C.initUI = function (app) {
    const $ = (id) => document.getElementById(id);
    const objects = app.objects, env = app.env, light = app.lighting, anim = app.animator, rig = app.rig;
    const tabBody = $('tab-body');
    let activeTab = 'object';
    let refreshTab = () => {};

    // ---- add buttons
    const grid = $('add-grid');
    Object.keys(C.OBJECT_TYPES).forEach((type) => {
      const t = C.OBJECT_TYPES[type];
      const b = el('button', 'add-btn');
      b.type = 'button';
      b.innerHTML = `<span class="ico">${t.icon}</span><span>${t.label}</span>`;
      b.addEventListener('click', () => app.addObject(type));
      grid.appendChild(b);
    });

    // ---- hierarchy
    function renderHierarchy() {
      const box = $('hierarchy');
      box.innerHTML = '';
      const list = objects.list();
      if (!list.length) { box.appendChild(el('p', 'note', 'No objects. Add one above.')); return; }
      const children = new Map();
      list.forEach((e) => {
        const pid = e.params.orbitParent && objects.get(e.params.orbitParent) ? e.params.orbitParent : null;
        if (!children.has(pid)) children.set(pid, []);
        children.get(pid).push(e);
      });
      const walk = (pid, depth) => {
        (children.get(pid) || []).forEach((e) => {
          const item = el('div', 'tree-item' + (e.params.id === app.selectedId ? ' selected' : ''));
          item.style.paddingLeft = 10 + depth * 16 + 'px';
          item.innerHTML = `<span class="ico">${C.OBJECT_TYPES[e.type].icon}</span><span class="nm"></span><span class="tp">${C.OBJECT_TYPES[e.type].label}</span>`;
          item.querySelector('.nm').textContent = e.params.name;
          item.addEventListener('click', () => app.select(e.params.id));
          item.addEventListener('dblclick', () => { app.select(e.params.id); app.focusSelected(); });
          box.appendChild(item);
          walk(e.params.id, depth + 1);
        });
      };
      walk(null, 0);
    }

    // ---- object actions
    $('btn-duplicate').addEventListener('click', () => app.duplicateSelected());
    $('btn-delete').addEventListener('click', () => app.deleteSelected());
    $('btn-reset-obj').addEventListener('click', () => app.resetSelected());
    function updateActionState() {
      ['btn-duplicate', 'btn-delete', 'btn-reset-obj'].forEach((id) => { $(id).disabled = !app.selectedId; });
    }

    // ---- configurations
    function renderConfigs() {
      const box = $('config-list');
      box.innerHTML = '';
      const list = C.storage.list();
      if (!list.length) { box.appendChild(el('p', 'note', 'No saved configurations yet.')); return; }
      list.forEach((c) => {
        const row = el('div', 'config-item');
        const name = el('div', 'cfg-name', c.name);
        const date = el('div', 'cfg-date', new Date(c.savedAt).toLocaleString());
        const info = el('div', 'cfg-info'); info.append(name, date);
        const load = el('button', 'btn small', 'Load');
        const del = el('button', 'btn small ghost', '✕');
        del.title = 'Delete saved configuration';
        load.addEventListener('click', () => {
          const cfg = C.storage.load(c.name);
          if (cfg) { app.applyConfig(cfg); app.toast(`Loaded “${c.name}”`); }
        });
        del.addEventListener('click', () => { C.storage.remove(c.name); renderConfigs(); });
        row.append(info, load, del);
        box.appendChild(row);
      });
    }
    $('save-btn').addEventListener('click', () => {
      const input = $('save-name');
      const name = input.value.trim() || 'Scene ' + new Date().toLocaleString();
      if (C.storage.save(name, app.getConfig())) { app.toast(`Saved “${name}”`); input.value = ''; }
      else app.toast('Could not save: browser storage is unavailable or full');
      renderConfigs();
    });
    $('save-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('save-btn').click(); });
    $('btn-new-scene').addEventListener('click', () => { app.loadDefaultScene(); app.toast('Default scene restored'); });
    $('btn-clear-scene').addEventListener('click', () => { app.clearScene(); app.toast('Scene cleared'); });

    // ---- top bar
    const playBtn = $('btn-play');
    playBtn.addEventListener('click', () => anim.toggle());
    const setPlayIcon = (playing) => {
      playBtn.innerHTML = playing ? '❚❚ <span>Pause</span>' : '▶ <span>Play</span>';
      playBtn.classList.toggle('paused', !playing);
    };
    $('btn-reset-cam').addEventListener('click', () => rig.reset());
    $('btn-left').addEventListener('click', () => { document.body.classList.toggle('show-left'); document.body.classList.remove('show-right'); });
    $('btn-right').addEventListener('click', () => { document.body.classList.toggle('show-right'); document.body.classList.remove('show-left'); });

    // ---- tabs
    document.querySelectorAll('#tabs button').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.tab;
        document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('active', x === b));
        renderTab();
      });
    });

    function renderTab() {
      const fn = { object: objectTab, material: materialTab, environment: environmentTab, animation: animationTab, camera: cameraTab }[activeTab];
      tabBody.scrollTop = 0;
      refreshTab = mount(tabBody, fn());
    }

    const sel = () => (app.selectedId ? objects.get(app.selectedId) : null);
    const setP = (key) => (v) => objects.set(app.selectedId, key, v);
    const getP = (key) => () => sel().params[key];
    const vecSlider = (key, i, label, min, max, step, unit) => Slider({
      label, min, max, step, unit,
      get: () => sel().params[key][i],
      set: (v) => { const a = sel().params[key].slice(); a[i] = v; objects.set(app.selectedId, key, a); },
    });
    const emptyState = () => [Note('Select an object in the viewport or the hierarchy to edit it.')];

    // ---------------------------------------------------- Object tab
    function objectTab() {
      const e = sel();
      if (!e) return emptyState();
      const p = e.params, info = C.OBJECT_TYPES[e.type];
      const orbiting = !!p.orbitParent;
      const parentOptions = () => [{ value: '', label: '— None (free) —' }].concat(
        objects.list().filter((o) => o !== e && objects.canOrbit(p.id, o.params.id)).map((o) => ({ value: o.params.id, label: o.params.name }))
      );
      const maxScale = info.particle ? 5 : 10;
      return [
        Section('Identity', [
          TextField({ label: 'Name', get: getP('name'), set: setP('name') }),
          Note(`Type: ${info.label}`),
        ]),
        Section('Position', orbiting
          ? [Note('Position is driven by the orbit below. Drag the object in the viewport to change its orbit radius.')]
          : [vecSlider('position', 0, 'X', -150, 150, 0.1), vecSlider('position', 1, 'Y', -150, 150, 0.1), vecSlider('position', 2, 'Z', -150, 150, 0.1)]),
        Section('Rotation & scale', [
          vecSlider('rotation', 0, 'Rotation X', -180, 180, 1, '°'),
          vecSlider('rotation', 1, 'Rotation Y', -180, 180, 1, '°'),
          vecSlider('rotation', 2, 'Rotation Z (axial tilt)', -180, 180, 1, '°'),
          Slider({ label: 'Scale', min: 0.1, max: maxScale, step: 0.01, get: getP('scale'), set: setP('scale') }),
          Slider({ label: 'Spin speed', min: -3, max: 3, step: 0.01, get: getP('spinSpeed'), set: setP('spinSpeed') }),
        ]),
        Section('Orbit', [
          SelectField({ label: 'Orbit around', options: parentOptions, get: () => p.orbitParent || '', set: (v) => {
            if (!objects.setOrbitParent(p.id, v || null)) app.toast('That orbit would create a loop');
            renderTab();
          } }),
          orbiting && Slider({ label: 'Orbit radius', min: 0.5, max: 150, step: 0.1, get: getP('orbitRadius'), set: setP('orbitRadius') }),
          orbiting && Slider({ label: 'Orbit speed', min: -3, max: 3, step: 0.01, get: getP('orbitSpeed'), set: setP('orbitSpeed') }),
          orbiting && Slider({ label: 'Orbit inclination', min: -90, max: 90, step: 1, unit: '°', get: getP('orbitTilt'), set: setP('orbitTilt') }),
          orbiting && Slider({ label: 'Orbit phase', min: 0, max: 360, step: 1, unit: '°', get: getP('orbitAngle'), set: setP('orbitAngle') }),
        ]),
        Section('Interaction', [
          Toggle({ label: 'Drag selected object to move', get: () => app.dragMove, set: (v) => { app.dragMove = v; } }),
          Buttons([{ label: 'Focus camera', onClick: () => app.focusSelected() }, { label: 'Deselect', cls: 'ghost', onClick: () => app.select(null) }]),
        ]),
      ];
    }

    // -------------------------------------------------- Material tab
    function materialTab() {
      const e = sel();
      if (!e) return emptyState();
      const info = C.OBJECT_TYPES[e.type];
      const isStar = e.type === 'star';
      const variation = { label: 'New variation', onClick: () => objects.set(app.selectedId, 'seed', Math.floor(Math.random() * 9999) + 1) };
      if (info.particle) {
        return [
          Section('Colour', [
            ColorField({ label: e.type === 'galaxy' ? 'Core colour' : 'Base colour', get: getP('baseColor'), set: setP('baseColor') }),
            ColorField({ label: e.type === 'galaxy' ? 'Arm colour' : 'Secondary colour', get: getP('secondaryColor'), set: setP('secondaryColor') }),
            Buttons([variation]),
          ]),
          Section('Appearance', [
            Slider({ label: 'Opacity', min: 0.05, max: 1, step: 0.01, get: getP('opacity'), set: setP('opacity') }),
            Slider({ label: 'Emissive intensity', min: 0, max: 3, step: 0.01, get: getP('emissive'), set: setP('emissive') }),
            Slider({ label: 'Particle size', min: 0.2, max: 4, step: 0.01, get: getP('particleSize'), set: setP('particleSize') }),
            e.type === 'galaxy' && Slider({ label: 'Spiral arms', min: 1, max: 8, step: 1, get: getP('arms'), set: setP('arms') }),
            Note('Particle objects are self-lit glowing clouds, so texture, roughness and metalness do not apply to them.'),
          ]),
        ];
      }
      return [
        Section('Colour & texture', [
          ColorField({ label: 'Base colour', get: getP('baseColor'), set: setP('baseColor') }),
          ColorField({ label: 'Secondary colour', get: getP('secondaryColor'), set: setP('secondaryColor') }),
          SelectField({ label: 'Texture', options: C.TEXTURES, get: getP('texture'), set: setP('texture') }),
          Buttons([variation]),
        ]),
        Section('Surface', [
          Slider({ label: 'Roughness', min: 0, max: 1, step: 0.01, get: getP('roughness'), set: setP('roughness') }),
          Slider({ label: 'Metalness', min: 0, max: 1, step: 0.01, get: getP('metalness'), set: setP('metalness') }),
          Slider({ label: 'Opacity', min: 0.05, max: 1, step: 0.01, get: getP('opacity'), set: setP('opacity') }),
          Slider({ label: 'Emissive intensity', min: 0, max: 5, step: 0.01, get: getP('emissive'), set: setP('emissive') }),
          Note('Low roughness + high metalness shows environment reflections (Environment → Reflections).'),
        ]),
        Section(isStar ? 'Corona glow' : 'Atmospheric glow', [
          Slider({ label: 'Glow intensity', min: 0, max: 3, step: 0.01, get: getP('atmosphere'), set: setP('atmosphere') }),
          ColorField({ label: 'Glow colour', get: getP('atmosphereColor'), set: setP('atmosphereColor') }),
        ]),
        !isStar && Section('Planetary rings', [
          Toggle({ label: 'Show rings', get: getP('rings'), set: (v) => { objects.set(app.selectedId, 'rings', v); renderTab(); } }),
          e.params.rings && ColorField({ label: 'Ring colour', get: getP('ringColor'), set: setP('ringColor') }),
          e.params.rings && Slider({ label: 'Ring opacity', min: 0, max: 1, step: 0.01, get: getP('ringOpacity'), set: setP('ringOpacity') }),
        ]),
      ];
    }

    // ----------------------------------------------- Environment tab
    function environmentTab() {
      const es = env.settings, ls = light.settings;
      const eSet = (k) => (v) => env.set(k, v), eGet = (k) => () => es[k];
      const lSet = (k) => (v) => light.set(k, v), lGet = (k) => () => ls[k];
      const presets = Object.keys(C.ENV_PRESETS).map((k) => ({ value: k, label: C.ENV_PRESETS[k].label }));
      const followOptions = () => [{ value: '', label: '— Fixed position —' }].concat(objects.list().map((o) => ({ value: o.params.id, label: o.params.name })));
      const pointVec = (i, label) => Slider({
        label, min: -150, max: 150, step: 0.1, get: () => ls.pointPosition[i],
        set: (v) => { const a = ls.pointPosition.slice(); a[i] = v; light.set('pointFollow', null); light.set('pointPosition', a); },
      });
      return [
        Section('Background', [
          SelectField({ label: 'Space preset', options: presets, get: eGet('preset'), set: (v) => { env.set('preset', v); refreshTab(); } }),
          ColorField({ label: 'Background colour', get: eGet('backgroundColor'), set: eSet('backgroundColor') }),
          Slider({ label: 'Nebula background', min: 0, max: 2, step: 0.01, get: eGet('nebulaOpacity'), set: eSet('nebulaOpacity') }),
          ColorField({ label: 'Nebula colour A', get: eGet('nebulaColorA'), set: eSet('nebulaColorA') }),
          ColorField({ label: 'Nebula colour B', get: eGet('nebulaColorB'), set: eSet('nebulaColorB') }),
          Slider({ label: 'Background glow', min: 0, max: 2, step: 0.01, get: eGet('glowIntensity'), set: eSet('glowIntensity') }),
          ColorField({ label: 'Glow colour', get: eGet('glowColor'), set: eSet('glowColor') }),
        ]),
        Section('Stars', [
          Slider({ label: 'Star density', min: 0, max: 20000, step: 100, get: eGet('starDensity'), set: eSet('starDensity') }),
          Slider({ label: 'Star brightness', min: 0, max: 2, step: 0.01, get: eGet('starBrightness'), set: eSet('starBrightness') }),
          Slider({ label: 'Star size', min: 0.3, max: 3, step: 0.01, get: eGet('starSize'), set: eSet('starSize') }),
        ]),
        Section('Atmosphere', [
          Toggle({ label: 'Atmospheric fog', get: eGet('fogEnabled'), set: eSet('fogEnabled') }),
          Slider({ label: 'Fog density', min: 0, max: 0.03, step: 0.0005, fmt: fmt(4), get: eGet('fogDensity'), set: eSet('fogDensity') }),
          ColorField({ label: 'Fog colour', get: eGet('fogColor'), set: eSet('fogColor') }),
        ]),
        Section('Ambient light', [
          ColorField({ label: 'Colour', get: lGet('ambientColor'), set: lSet('ambientColor') }),
          Slider({ label: 'Intensity', min: 0, max: 3, step: 0.01, get: lGet('ambientIntensity'), set: lSet('ambientIntensity') }),
        ]),
        Section('Directional light', [
          ColorField({ label: 'Colour', get: lGet('dirColor'), set: lSet('dirColor') }),
          Slider({ label: 'Intensity', min: 0, max: 6, step: 0.01, get: lGet('dirIntensity'), set: lSet('dirIntensity') }),
          Slider({ label: 'Azimuth', min: -180, max: 180, step: 1, unit: '°', get: lGet('dirAzimuth'), set: lSet('dirAzimuth') }),
          Slider({ label: 'Elevation', min: -89, max: 89, step: 1, unit: '°', get: lGet('dirElevation'), set: lSet('dirElevation') }),
        ]),
        Section('Point light (star light)', [
          ColorField({ label: 'Colour', get: lGet('pointColor'), set: lSet('pointColor') }),
          Slider({ label: 'Intensity', min: 0, max: 12, step: 0.01, get: lGet('pointIntensity'), set: lSet('pointIntensity') }),
          SelectField({ label: 'Attach to', options: followOptions, get: () => ls.pointFollow || '', set: (v) => light.set('pointFollow', v || null) }),
          pointVec(0, 'Position X'), pointVec(1, 'Position Y'), pointVec(2, 'Position Z'),
        ]),
        Section('Rim lighting', [
          ColorField({ label: 'Rim colour', get: lGet('rimColor'), set: lSet('rimColor') }),
          Slider({ label: 'Rim intensity', min: 0, max: 3, step: 0.01, get: lGet('rimIntensity'), set: lSet('rimIntensity') }),
          Slider({ label: 'Rim sharpness', min: 0.5, max: 8, step: 0.1, get: lGet('rimPower'), set: lSet('rimPower') }),
        ]),
        Section('Shadows & reflections', [
          Toggle({ label: 'Real-time shadows', get: lGet('shadows'), set: lSet('shadows') }),
          Slider({ label: 'Shadow intensity', min: 0, max: 1, step: 0.01, get: lGet('shadowIntensity'), set: lSet('shadowIntensity') }),
          Slider({ label: 'Environment reflections', min: 0, max: 3, step: 0.01, get: eGet('envIntensity'), set: eSet('envIntensity') }),
        ]),
      ];
    }

    // ------------------------------------------------- Animation tab
    function animationTab() {
      const s = anim.settings;
      const aSet = (k) => (v) => anim.set(k, v), aGet = (k) => () => s[k];
      return [
        Section('Playback', [
          Buttons([{ label: s.playing ? '❚❚  Pause' : '▶  Play', cls: 'primary', onClick: () => anim.toggle() }]),
          Slider({ label: 'Global speed', min: 0, max: 5, step: 0.01, unit: '×', get: aGet('speed'), set: aSet('speed') }),
        ]),
        Section('Motion', [
          Slider({ label: 'Planet rotation speed', min: 0, max: 5, step: 0.01, unit: '×', get: aGet('rotation'), set: aSet('rotation') }),
          Slider({ label: 'Orbit speed', min: 0, max: 5, step: 0.01, unit: '×', get: aGet('orbit'), set: aSet('orbit') }),
          Slider({ label: 'Ring rotation', min: 0, max: 5, step: 0.01, unit: '×', get: aGet('rings'), set: aSet('rings') }),
          Slider({ label: 'Galaxy rotation', min: 0, max: 5, step: 0.01, unit: '×', get: aGet('galaxy'), set: aSet('galaxy') }),
          Slider({ label: 'Nebula movement', min: 0, max: 5, step: 0.01, unit: '×', get: aGet('nebulaDrift'), set: aSet('nebulaDrift') }),
          Slider({ label: 'Star twinkling', min: 0, max: 1, step: 0.01, get: aGet('twinkle'), set: aSet('twinkle') }),
          Toggle({ label: 'Show orbit paths', get: aGet('showOrbits'), set: aSet('showOrbits') }),
          Note('Per-object spin and orbit speeds are in the Object tab.'),
        ]),
      ];
    }

    // ---------------------------------------------------- Camera tab
    function cameraTab() {
      const st = () => rig.getState();
      return [
        Section('Angle & distance', [
          Slider({ label: 'Azimuth (360°)', min: -180, max: 180, step: 1, unit: '°', get: () => st().azimuth, set: (v) => rig.setAzimuth(v) }),
          Slider({ label: 'Elevation', min: -85, max: 85, step: 1, unit: '°', get: () => st().elevation, set: (v) => rig.setElevation(v) }),
          Slider({ label: 'Distance', min: rig.minDistance, max: rig.maxDistance, step: 0.1, get: () => st().distance, set: (v) => rig.setDistance(v) }),
          Slider({ label: 'Field of view', min: 15, max: 110, step: 1, unit: '°', get: () => st().fov, set: (v) => rig.setFov(v) }),
        ]),
        Section('Movement (look-at point)', [
          Slider({ label: 'Horizontal X', min: -150, max: 150, step: 0.1, get: () => st().target[0], set: (v) => rig.setTarget(0, v) }),
          Slider({ label: 'Vertical Y', min: -150, max: 150, step: 0.1, get: () => st().target[1], set: (v) => rig.setTarget(1, v) }),
          Slider({ label: 'Depth Z', min: -150, max: 150, step: 0.1, get: () => st().target[2], set: (v) => rig.setTarget(2, v) }),
        ]),
        Section('Actions', [
          Buttons([{ label: 'Reset camera', cls: 'primary', onClick: () => rig.reset() }, { label: 'Focus selected', onClick: () => app.focusSelected() }]),
          Note('Mouse: drag to orbit · right-drag or Shift-drag to pan · scroll to zoom. Touch: one finger orbits, two fingers pinch-zoom and pan.'),
        ]),
      ];
    }

    // ---------------------------------------------------- wiring
    app.on('structure', () => {
      renderHierarchy();
      const typing = document.activeElement && document.activeElement.type === 'text' && tabBody.contains(document.activeElement);
      if (!typing && (activeTab === 'object' || activeTab === 'environment')) renderTab();
    });
    app.on('select', () => { renderHierarchy(); updateActionState(); if (activeTab === 'object' || activeTab === 'material') renderTab(); });
    app.on('settings', () => renderTab());
    app.on('playstate', (playing) => { setPlayIcon(playing); if (activeTab === 'animation') renderTab(); });

    // Keep displayed values in sync with animation, dragging and camera gestures.
    setInterval(() => { if (activeTab === 'object' || activeTab === 'camera' || activeTab === 'environment') refreshTab(); }, 150);

    renderHierarchy();
    renderConfigs();
    updateActionState();
    setPlayIcon(anim.settings.playing);
    renderTab();

    return { renderTab, renderHierarchy, showTab: (t) => document.querySelector(`#tabs button[data-tab="${t}"]`).click() };
  };
})();
