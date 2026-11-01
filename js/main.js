/* COSMOS STUDIO — main.js
 * Application bootstrap: wires renderer, environment, camera, lighting,
 * objects, animation loop and UI together; handles raycast selection,
 * drag-to-move, keyboard shortcuts, the default scene and configs.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const T = THREE;

  C.start = function () {
    const container = document.getElementById('viewport');
    let core;
    try {
      core = C.createScene(container);
    } catch (err) {
      C.fatal('WebGL is not available in this browser or device. Please try a recent version of Chrome, Edge, Firefox or Safari.');
      return;
    }
    const { renderer, scene, camera } = core;
    const canvas = renderer.domElement;

    const listeners = {};
    const app = {
      renderer, scene, camera,
      selectedId: null,
      dragMove: true,
      on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
      emit(evt, data) { (listeners[evt] || []).forEach((fn) => fn(data)); },
    };

    app.env = new C.Environment(scene, renderer);
    app.rig = new C.CameraRig(camera, canvas);
    // Portrait screens see less horizontally: start further back so the system fits.
    if (camera.aspect < 1.2) app.rig.defaults.distance = Math.round(48 * Math.min(3, 1.2 / camera.aspect));
    app.lighting = new C.Lighting(scene);
    app.objects = new C.ObjectManager(scene, app.lighting.rim);
    app.objects.onStructure = () => app.emit('structure');
    app.animator = new C.Animator(app);

    // ------------------------------------------------------- selection
    const ringPts = [];
    for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; ringPts.push(new T.Vector3(Math.cos(a), Math.sin(a), 0)); }
    const selRing = new T.LineLoop(
      new T.BufferGeometry().setFromPoints(ringPts),
      new T.LineBasicMaterial({ color: 0x5ee7ff, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false })
    );
    selRing.renderOrder = 999;
    selRing.visible = false;
    scene.add(selRing);

    let ringPulse = 0;
    app.onFrame = (dt) => {
      const e = app.selectedId && app.objects.get(app.selectedId);
      selRing.visible = !!e;
      if (!e) return;
      ringPulse += dt;
      selRing.position.copy(e.root.position);
      selRing.quaternion.copy(camera.quaternion);
      selRing.scale.setScalar(app.objects.boundingRadius(app.selectedId) * (1.25 + Math.sin(ringPulse * 3) * 0.025));
    };

    app.select = (id) => {
      app.selectedId = id && app.objects.get(id) ? id : null;
      app.emit('select', app.selectedId);
    };

    app.focusSelected = () => {
      const e = app.selectedId && app.objects.get(app.selectedId);
      if (e) app.rig.focusOn(e.root.position, app.objects.boundingRadius(app.selectedId));
    };

    app.addObject = (type) => {
      const overrides = {};
      const sel = app.selectedId && app.objects.get(app.selectedId);
      if (type === 'moon' && sel && sel.type !== 'galaxy' && sel.type !== 'nebula') {
        // A new moon orbits the selected body.
        overrides.orbitParent = sel.params.id;
        overrides.orbitRadius = app.objects.boundingRadius(sel.params.id) + 2 + Math.random() * 2;
        overrides.orbitAngle = Math.random() * 360;
      } else {
        // Place beside the current look-at point, offset to the camera's right.
        camera.updateMatrixWorld();
        const right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const dist = type === 'galaxy' || type === 'nebula' ? 30 : 8 + Math.random() * 6;
        const pos = app.rig.goal.target.clone().addScaledVector(right, dist);
        overrides.position = pos.toArray().map((v) => Math.round(v * 10) / 10);
      }
      const t = C.OBJECT_TYPES[type];
      const count = app.objects.list().filter((o) => o.type === type).length;
      overrides.name = (count ? `${C.defaultParams(type).name} ${count + 1}` : C.defaultParams(type).name);
      overrides.seed = Math.floor(Math.random() * 9999) + 1;
      const id = app.objects.add(type, overrides);
      app.select(id);
      app.toast(`${t.label} added`);
    };

    app.deleteSelected = () => {
      if (!app.selectedId) return;
      if (app.lighting.settings.pointFollow === app.selectedId) app.lighting.settings.pointFollow = null;
      app.objects.remove(app.selectedId);
      app.select(null);
    };
    app.duplicateSelected = () => {
      if (!app.selectedId) return;
      const id = app.objects.duplicate(app.selectedId);
      if (id) app.select(id);
    };
    app.resetSelected = () => {
      if (!app.selectedId) return;
      app.objects.reset(app.selectedId);
      app.emit('select', app.selectedId);
      app.toast('Object reset to defaults');
    };

    // ---------------------------------------------------- configurations
    app.getConfig = () => ({
      app: 'cosmos-studio', version: 1,
      objects: app.objects.serialize(),
      environment: app.env.serialize(),
      lighting: app.lighting.serialize(),
      animation: app.animator.serialize(),
      camera: app.rig.serialize(),
    });

    app.applyConfig = (cfg, immediateCamera) => {
      app.select(null);
      app.objects.load(cfg.objects);
      app.env.load(cfg.environment);
      app.lighting.load(cfg.lighting);
      app.animator.load(cfg.animation);
      app.rig.load(cfg.camera, !!immediateCamera);
      app.emit('settings');
    };

    app.clearScene = () => {
      app.select(null);
      app.objects.load([]);
      app.lighting.set('pointFollow', null);
    };

    app.loadDefaultScene = (immediate) => {
      // Partial params: anything omitted falls back to the type defaults.
      const objects = [
        { id: 'obj1', type: 'star', position: [0, 0, 0] },
        { id: 'obj2', type: 'terrestrial', orbitParent: 'obj1', orbitRadius: 15, orbitSpeed: 0.3, orbitAngle: 335 },
        { id: 'obj3', type: 'moon', orbitParent: 'obj2', orbitRadius: 3.2, orbitAngle: 200, orbitTilt: 8 },
        { id: 'obj4', type: 'terrestrial', name: 'Ember', texture: 'volcanic', baseColor: '#5a4a48', secondaryColor: '#ff5a1a', emissive: 0.9, atmosphere: 0.5, atmosphereColor: '#ff7a3a', scale: 0.8, orbitParent: 'obj1', orbitRadius: 8, orbitSpeed: 0.55, orbitAngle: 150, seed: 7 },
        { id: 'obj5', type: 'gas', orbitParent: 'obj1', orbitRadius: 27, orbitAngle: 300, orbitTilt: 3 },
        { id: 'obj6', type: 'moon', name: 'Glacia', texture: 'ice', baseColor: '#dff1ff', secondaryColor: '#5fa8d8', scale: 0.5, orbitParent: 'obj5', orbitRadius: 7.2, orbitSpeed: 0.7, orbitAngle: 20, seed: 3 },
        { id: 'obj7', type: 'galaxy', position: [-90, 30, -150], scale: 2.4 },
        { id: 'obj8', type: 'nebula', position: [120, -20, -140], scale: 2 },
      ];
      app.applyConfig({
        objects,
        environment: { preset: 'deep' },
        lighting: { pointFollow: 'obj1' },
        animation: {},
        camera: app.rig.defaults,
      }, immediate);
    };

    // ------------------------------------------------ pointer selection
    const raycaster = new T.Raycaster();
    const ndc = new T.Vector2();
    const plane = new T.Plane();
    const hitPoint = new T.Vector3();
    const camDir = new T.Vector3();
    let down = null, drag = null;

    function setRay(e) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
    }
    function pick(e) {
      setRay(e);
      const hits = raycaster.intersectObjects(app.objects.getPickables(), false);
      return hits.length ? hits[0].object.userData.objectId : null;
    }

    // Runs before the camera rig sees the pointer; returning true claims it.
    app.rig.interceptor = (e) => {
      if (e.button !== 0) { down = null; return false; }
      const id = pick(e);
      down = { x: e.clientX, y: e.clientY, id, pointerId: e.pointerId };
      if (id && id === app.selectedId && app.dragMove && !e.shiftKey) {
        const obj = app.objects.get(id);
        camera.getWorldDirection(camDir);
        plane.setFromNormalAndCoplanarPoint(camDir, obj.root.position);
        if (raycaster.ray.intersectPlane(plane, hitPoint)) {
          drag = { id, offset: obj.root.position.clone().sub(hitPoint), pointerId: e.pointerId, moved: false };
          canvas.setPointerCapture(e.pointerId);
          canvas.classList.add('dragging');
          return true;
        }
      }
      return false;
    };

    canvas.addEventListener('pointermove', (e) => {
      if (drag && e.pointerId === drag.pointerId) {
        setRay(e);
        if (raycaster.ray.intersectPlane(plane, hitPoint)) {
          drag.moved = true;
          app.objects.moveTo(drag.id, hitPoint.add(drag.offset));
        }
        return;
      }
      if (!down && e.pointerType === 'mouse' && !e.buttons) {
        canvas.style.cursor = pick(e) ? 'pointer' : '';
      }
    });

    const endPointer = (e) => {
      if (drag && e.pointerId === drag.pointerId) {
        drag = null;
        canvas.classList.remove('dragging');
      }
      if (down && e.pointerId === down.pointerId) {
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        if (moved < 6 && e.type === 'pointerup') app.select(down.id);
        down = null;
      }
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('dblclick', (e) => {
      const id = pick(e);
      if (id) { app.select(id); app.focusSelected(); }
    });

    // ----------------------------------------------------- keyboard
    window.addEventListener('keydown', (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (e.code === 'Space') { e.preventDefault(); app.animator.toggle(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') app.deleteSelected();
      else if (e.key === 'f' || e.key === 'F') app.focusSelected();
      else if (e.key === 'r' || e.key === 'R') app.rig.reset();
      else if (e.key === 'Escape') app.select(null);
    });

    // ----------------------------------------------------- toast
    let toastTimer = 0;
    app.toast = (msg) => {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    };

    // ----------------------------------------------------- go
    app.ui = C.initUI(app);
    app.loadDefaultScene(true);
    app.animator.start();
    document.body.classList.add('ready');
    C.app = app; // handy for debugging from the console
  };

  C.fatal = function (msg) {
    const box = document.getElementById('fatal');
    if (box) { box.querySelector('p').textContent = msg; box.hidden = false; }
    document.body.classList.add('ready');
  };
})();
