// Live 3D view of both lifts. Drag sideways to rotate. Needs three.js (global THREE).
window.lift3d = (() => {
  if (!window.THREE) return null;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return null; }
  const H = 1, TOP = 20;
  const y = floor => (floor - 1) * H;
  const scene = new THREE.Scene(), tower = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
  camera.position.set(0, 13, 36);
  camera.lookAt(0, 10, 0);
  scene.add(tower, new THREE.AmbientLight(0xffffff, 0.7));
  const sun = new THREE.DirectionalLight(0xffffff, 0.6);
  sun.position.set(5, 20, 15);
  scene.add(sun);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  canvas.style.cssText = 'width:100%;height:420px;display:block;touch-action:pan-y;cursor:grab';

  const box = (w, h, d, color, opacity = 1) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color, opacity, transparent: opacity < 1 }));
  const place = (mesh, x, py, z, parent = tower) => { mesh.position.set(x, py, z); parent.add(mesh); return mesh; };

  function label(text) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    g.font = '600 40px sans-serif'; g.textAlign = 'center'; g.fillStyle = '#54678c';
    g.fillText(text, 64, 46);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
    s.scale.set(1.8, 0.9, 1);
    return s;
  }

  // Building: floor slabs, numbers and shaft rails
  for (let f = 1; f <= TOP; f++) {
    place(box(8, 0.06, 2.4, 0x9fb0d0, 0.6), 0, y(f), 0);
    place(label(f), -5, y(f) + 0.45, 1);
  }
  [-3.4, -0.6, 0.6, 3.4].forEach(x => place(box(0.08, TOP, 0.08, 0x00245d), x, TOP / 2, -1.1));
  const mine = place(box(8.2, 0.12, 2.6, 0xffb020), 0, 0, 0);
  mine.visible = false;

  const cars = [-2, 2].map((x, i) => {
    const group = place(new THREE.Group(), x, 0, 0);
    place(box(2.2, 0.9, 0.1, 0x0a3fbf), 0, 0.48, -0.8, group);
    [-1.1, 1.1].forEach(px => place(box(0.08, 0.9, 1.6, 0x0a3fbf, 0.5), px, 0.48, 0, group));
    [0.05, 0.93].forEach(py => place(box(2.3, 0.08, 1.7, 0x00245d), 0, py, 0, group));
    const doors = [-0.52, 0.52].map(px => place(box(1.04, 0.82, 0.06, 0xdfe7f7, 0.85), px, 0.48, 0.82, group));
    const cable = place(box(0.04, 1, 0.04, 0x54678c), x, 0, 0);
    place(label(i ? 'B' : 'A'), x, TOP + 0.7, 0);
    return { group, doors, cable, target: null, still: 0, open: 0 };
  });

  let drag = null, angle = 0.35;
  canvas.addEventListener('pointerdown', e => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (drag === null) return;
    angle = Math.max(-1.2, Math.min(1.2, angle + (e.clientX - drag) * 0.01));
    drag = e.clientX;
  });
  ['pointerup', 'pointercancel'].forEach(t => canvas.addEventListener(t, () => drag = null));

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w) return; // screen is hidden
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    tower.rotation.y = angle;
    cars.forEach(c => {
      if (c.target === null) return;
      const gap = c.target - c.group.position.y;
      // Server moves one floor per second; glide a little faster so the view keeps up.
      c.group.position.y += Math.sign(gap) * Math.min(Math.abs(gap), dt * 1.2);
      c.still = Math.abs(gap) < 0.01 ? c.still + dt : 0;
      const want = c.still > 0.3 && c.still < 2.5 ? 1 : 0;
      c.open += (want - c.open) * Math.min(1, dt * 6);
      c.doors.forEach((d, i) => d.position.x = (i ? 1 : -1) * (0.52 + c.open * 0.5));
      const bottom = c.group.position.y + 0.97;
      c.cable.scale.y = Math.max(0.01, TOP - bottom);
      c.cable.position.y = (TOP + bottom) / 2;
    });
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  return {
    update(state) {
      const slot = document.querySelector(`#${state.role} .view3d`);
      if (canvas.parentNode !== slot) slot.appendChild(canvas);
      mine.visible = state.role === 'resident';
      if (mine.visible) mine.position.y = y(state.floor);
      state.cars.forEach((car, i) => {
        const c = cars[i];
        if (!c) return;
        if (c.target === null || Math.abs(y(car.floor) - c.group.position.y) > 3) c.group.position.y = y(car.floor);
        c.target = y(car.floor);
      });
    },
  };
})();
