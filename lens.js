/* Aperture Story 3D lens.
   An ES module, so it only runs over http(s). story.js keeps working on its own
   when this module, WebGL2 or the vendored Three.js runtime is unavailable.
   One scene unit is 10 mm. The optical axis is +z, light travels toward -z. */
import * as THREE from './vendor/three/three.module.min.js';

const story = window.ApertureStory;
const canvas = document.getElementById('lens3d');
const cityImage = document.querySelector('.stage .city');
const labelEls = Array.from(document.querySelectorAll('.labels .label'));

const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// Hole radius in scene units: (50 mm ÷ N) ÷ 2 ÷ 10 mm.
const radiusFor = N => 2.5 / N;
const R_MAX = radiusFor(Math.SQRT2);
const R_MIN = radiusFor(16);
// A regular heptagon with circumradius R has area (7/2)R²sin(2π/7). This factor
// gives the seven-blade opening exactly the area of the circle of diameter 50/N.
const EQUAL_AREA = Math.sqrt(TAU / (7 * Math.sin(TAU / 7)));
const N_REF = Math.pow(2, 2.5); // ƒ/5.6

const SENSOR_W = 3.84;
const SENSOR_H = 2.16;
const FOCUS_ROW = 0.34; // the ferry's row in texture space (0 = bottom)

const LAYOUTS = {
  assembled: { front: 1.6, rear: -1.6, sensor: -4.4 },
  exploded: { front: 5.4, rear: -4.8, sensor: -9.2 },
  study: { front: 3.4, rear: -2.7, sensor: -5.4 }
};
const HERO_DIR = V3(0.62, 0.3, 1).normalize();
const EXPLODE_DIR = V3(1, 0.3, 0.08).normalize();
const STUDY_DIR = V3(0.9, 0.45, 0.8).normalize();
const Y_UP = V3(0, 1, 0);
const Z_UP = V3(0, 0, 1);

// Aperture ring: ƒ-numbers engraved at these texture columns, index mark fixed.
const RING_U0 = 0.375;
const RING_DU = 0.034;

if (story && canvas && cityImage && hasWebGL2()) {
  start().catch(error => {
    console.warn('Aperture Story: staying with the flat version.', error);
    story.disable3d();
  });
}

function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch (error) {
    return false;
  }
}

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(renderer);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.03, 120);

  const key = new THREE.DirectionalLight(0xfff0dc, 2.4);
  key.position.set(6, 9, 8);
  const rim = new THREE.DirectionalLight(0x9cc0ff, 1.6);
  rim.position.set(-8, 2, -7);
  scene.add(key, rim);

  const rig = new THREE.Group();
  scene.add(rig);
  const lens = buildLens(rig);
  lens.sensorMaterial.uniforms.map.value = await cityTexture(renderer);

  let latest = story.getState();
  let dirty = true;
  let lastFrame = performance.now();
  let lastRender = 0;
  let width = 1;
  let height = 1;
  let rCurrent = radiusFor(latest.stop.N);
  let rBuilt = -1;
  let ringAngle = -TAU * latest.stop.k * RING_DU;
  let yaw = 0;
  let yawTarget = 0;
  let dragging = false;
  let lastX = 0;
  const tmp = new THREE.Vector3();

  function resize() {
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    const cap = Math.min(width, height) < 700 ? 1.25 : 1.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dirty = true;
  }

  function layoutAt(p) {
    const { assembled: A, exploded: X, study: S } = LAYOUTS;
    const e1 = smooth(0.15, 0.30, p);
    const e2 = smooth(0.34, 0.42, p);
    const pick = name => mix(mix(A[name], X[name], e1), S[name], e2);
    return { front: pick('front'), rear: pick('rear'), sensor: pick('sensor'), cut: smooth(0.12, 0.26, p) };
  }

  function placeCamera(p) {
    const aspect = width / height;
    const portrait = width <= 760 && aspect < 0.8;
    const off = 1 - smooth(0.62, 0.70, p);
    // Leave room for the text cards: a left column on wide screens, the bottom on phones.
    const uw = portrait ? 1 : mix(1, 0.62, off);
    const uh = portrait ? mix(1, 0.6, off) : 1;
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const fit = (hw, hh) => Math.max(hh / (t * uh), hw / (t * aspect * uw));
    const pose = (target, dir, dist, up) => ({ pos: target.clone().addScaledVector(dir, dist), target, up });
    const blend = (a, b, s) => ({
      pos: a.pos.clone().lerp(b.pos, s),
      target: a.target.clone().lerp(b.target, s),
      up: a.up.clone().lerp(b.up, s).normalize()
    });

    const X = LAYOUTS.exploded;
    const S = LAYOUTS.study;
    const xMid = (X.front + 0.45 + X.sensor) / 2;
    const sMid = (S.front + 0.45 + S.sensor) / 2;
    const sensorZ = S.sensor + 0.065;
    const cover = Math.min((SENSOR_W / 2) / (t * aspect), (SENSOR_H / 2) / t);

    const hero = pose(V3(0, 0, 0.45), HERO_DIR, fit(3.2, 3.2) * mix(1, 0.86, smooth(0, 0.16, p)), Y_UP);
    const exploded = portrait
      ? pose(V3(0, 0, xMid), EXPLODE_DIR, fit(3.6, 8.1), Z_UP)
      : pose(V3(0, 0, xMid), EXPLODE_DIR, fit(8.1, 3.6), Y_UP);
    const studyPose = portrait
      ? pose(V3(0, -0.1, sMid), STUDY_DIR, fit(3.0, 5.6), Z_UP)
      : pose(V3(0, -0.1, sMid), STUDY_DIR, fit(5.4, 3.4), Y_UP);
    const axis = { pos: V3(0, 0, S.front + 5.2), target: V3(0, 0, sensorZ), up: Y_UP };
    const filled = { pos: V3(0, 0, sensorZ + cover), target: V3(0, 0, sensorZ), up: Y_UP };

    let c;
    if (p < 0.15) c = hero;
    else if (p < 0.30) c = blend(hero, exploded, smooth(0.15, 0.30, p));
    else if (p < 0.34) c = exploded;
    else if (p < 0.42) c = blend(exploded, studyPose, smooth(0.34, 0.42, p));
    else if (p < 0.62) c = studyPose;
    else if (p < 0.69) c = blend(studyPose, axis, smooth(0.62, 0.69, p));
    else if (p < 0.84) c = blend(axis, filled, smooth(0.69, 0.84, p));
    else c = filled;

    camera.position.copy(c.pos);
    camera.up.copy(c.up);
    camera.lookAt(c.target);
    if (off > 0.001) {
      const x = portrait ? 0 : -0.19 * width * off;
      const y = portrait ? 0.2 * height * off : 0;
      camera.setViewOffset(width, height, x, y, width, height);
    } else {
      camera.clearViewOffset();
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    const s = latest;
    const p = s.poseP;
    const visible = 1 - smooth(0.86, 0.92, s.p) > 0.001;
    if (!visible) {
      if (dirty) {
        labelEls.forEach(el => { el.style.opacity = '0'; });
        dirty = false;
      }
      return;
    }

    // Tactile easing toward the chosen stop; reduced motion snaps.
    const rTarget = radiusFor(s.stop.N);
    const ringTarget = -TAU * s.stop.k * RING_DU;
    const ease = s.reduced ? 1 : 1 - Math.exp(-dt * 12);
    rCurrent += (rTarget - rCurrent) * ease;
    ringAngle += (ringTarget - ringAngle) * ease;
    if (Math.abs(rTarget - rCurrent) < 1e-4) rCurrent = rTarget;
    if (Math.abs(ringTarget - ringAngle) < 1e-4) ringAngle = ringTarget;

    if (!dragging) yawTarget *= Math.exp(-dt * 1.8);
    yaw += (yawTarget - yaw) * (1 - Math.exp(-dt * 10));
    if (!dragging && Math.abs(yawTarget) < 1e-4 && Math.abs(yaw) < 1e-4) yaw = yawTarget = 0;

    const settling = rCurrent !== rTarget || ringAngle !== ringTarget || yaw !== 0 || dragging;
    const idle = !s.reduced && p < 0.17 && !document.hidden;
    if (!dirty && !settling && !(idle && now - lastRender > 32)) return;
    dirty = false;
    lastRender = now;

    const layout = layoutAt(p);
    lens.front.position.z = layout.front;
    lens.rear.position.z = layout.rear;
    lens.sensor.position.z = layout.sensor;
    lens.clip.constant = mix(4.2, 0, layout.cut);

    const idleTurn = idle ? Math.sin(now * 0.0004) * 0.22 * (1 - smooth(0.1, 0.16, p)) : 0;
    rig.rotation.y = (yaw + idleTurn) * (1 - smooth(0.62, 0.68, p));
    if (idle) {
      const a = now * 0.00025;
      key.position.set(Math.cos(a) * 9, 8, Math.sin(a) * 9 + 3);
    }

    if (Math.abs(rCurrent - rBuilt) > 1e-5) {
      lens.setAperture(rCurrent);
      rBuilt = rCurrent;
    }
    lens.apertureRing.rotation.z = ringAngle;

    // Exposure follows the animated hole: light ∝ area ∝ r².
    const relLight = Math.pow(rCurrent / radiusFor(N_REF), 2);
    const openness = (rCurrent - R_MIN) / (R_MAX - R_MIN);
    const u = lens.sensorMaterial.uniforms;
    u.uScale.value = Math.pow(relLight, 1 / 2.2);
    u.uBlur.value = openness * (1 - smooth(0.74, 0.82, p));
    u.uTurn.value = Math.PI * (1 - smooth(0.74, 0.81, p));
    // Keep the coating legible from the outside, then let the chosen opening and city lead the fly-through.
    lens.glassMaterial.opacity = 1 - 0.96 * smooth(0.60, 0.75, p);
    lens.coverGlass.visible = p < 0.78;

    const beam = smooth(0.36, 0.44, p) * (1 - smooth(0.62, 0.68, p));
    const intensity = beam * (0.04 + 0.3 * Math.sqrt(relLight / 16));
    lens.beams.forEach(b => { b.visible = beam > 0.001; });
    lens.setBeam(lens.beams[0], layout.front + 0.6, Math.min(2.15, rCurrent * 1.22 + 0.05), 0.02, rCurrent, intensity);
    lens.setBeam(lens.beams[1], -0.02, rCurrent, layout.sensor + 0.07, 1.9, intensity);

    placeCamera(p);
    renderer.render(scene, camera);
    placeLabels(p, layout);
  }

  function placeLabels(p, layout) {
    const all = smooth(0.19, 0.28, p);
    const weights = {
      front: all * (1 - smooth(0.33, 0.38, p)),
      rear: all * (1 - smooth(0.33, 0.38, p)),
      iris: all * (1 - smooth(0.60, 0.66, p)),
      sensor: all * (1 - smooth(0.60, 0.66, p))
    };
    const anchors = {
      front: [0, 2.95, layout.front + 0.2],
      iris: [0, 2.62, 0],
      rear: [0, 2.45, layout.rear],
      sensor: [0, 1.95, layout.sensor]
    };
    rig.updateMatrixWorld();
    labelEls.forEach(el => {
      const part = el.dataset.part;
      const w = weights[part];
      tmp.fromArray(anchors[part]).applyMatrix4(rig.matrixWorld).project(camera);
      const show = w > 0.01 && tmp.z < 1;
      el.style.opacity = show ? w.toFixed(3) : '0';
      if (show) {
        const x = (tmp.x * 0.5 + 0.5) * width;
        const y = (-tmp.y * 0.5 + 0.5) * height;
        el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
      }
    });
  }

  // Drag sideways to turn the lens. touch-action: pan-y keeps vertical swipes scrolling.
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    story.cancelTour();
    dragging = true;
    lastX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    yawTarget = clamp(yawTarget + (e.clientX - lastX) * 0.008, -1, 1);
    lastX = e.clientX;
  });
  const release = e => {
    if (!dragging) return;
    dragging = false;
    canvas.classList.remove('dragging');
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    story.disable3d();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    story.enable3d();
    dirty = true;
  });

  window.addEventListener('resize', resize);
  resize();
  story.subscribe(s => {
    latest = s;
    dirty = true;
  });

  // Compile shaders before the canvas fades in, so the first frame does not stall.
  placeCamera(latest.poseP);
  await renderer.compileAsync(scene, camera);
  story.enable3d();
  requestAnimationFrame(frame);
}

/* ---------- Scene construction ---------- */

function studioEnvironment(renderer) {
  // A tiny HDR studio rendered once into a prefiltered environment map: metal and
  // glass need something to reflect. Warm key strip, cool rim, overhead softbox.
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.BoxGeometry(24, 24, 24), new THREE.MeshBasicMaterial({ color: 0x0c0d11, side: THREE.BackSide })));
  const panel = (w, h, color, power, position) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })
    );
    m.position.set(...position);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  panel(9, 3, 0xfff1dc, 6, [0, 9, 2]);
  panel(3, 9, 0xffb35c, 4, [-9, 1, 4]);
  panel(3, 7, 0x7fb2ff, 3, [9, 2, -4]);
  panel(12, 0.8, 0xffffff, 8, [0, -2, 10]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(env, 0.035).texture;
  pmrem.dispose();
  env.traverse(o => {
    if (o.isMesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
  return texture;
}

function lathe(points, segments = 96) {
  const g = new THREE.LatheGeometry(points.map(([r, z]) => new THREE.Vector2(r, z)), segments);
  g.rotateX(Math.PI / 2); // lathe axis y → optical axis z
  return g;
}

// Spherical surfaces: r1 > 0 bulges forward (+z), r2 > 0 bulges backward (-z).
function lensElement(radius, r1, r2, thickness) {
  const sag = (R, h) => (Number.isFinite(R) ? Math.sign(R) * (Math.abs(R) - Math.sqrt(R * R - h * h)) : 0);
  const steps = 28;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const h = (radius * i) / steps;
    pts.push([h, thickness / 2 - sag(r1, h)]);
  }
  for (let i = steps; i >= 0; i--) {
    const h = (radius * i) / steps;
    pts.push([h, -thickness / 2 + sag(r2, h)]);
  }
  return lathe(pts, 72);
}

function cylinderBand(radius, length, segments = 128) {
  const g = new THREE.CylinderGeometry(radius, radius, length, segments, 1, true);
  g.rotateX(Math.PI / 2);
  return g;
}

function engravingTexture() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#141519';
  g.fillRect(0, 0, size, size);
  g.translate(size / 2, size / 2);
  const scale = size / 2 / 2.72;
  const radius = 2.5 * scale;
  g.strokeStyle = 'rgba(214,206,190,.35)';
  g.lineWidth = 2;
  for (let i = 0; i < 2; i++) {
    g.beginPath();
    g.arc(0, 0, (2.34 + i * 0.32) * scale, 0, TAU);
    g.stroke();
  }
  g.font = '600 30px system-ui, -apple-system, "Segoe UI", sans-serif';
  g.fillStyle = '#d6cebd';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = 'APERTURE STORY  ·  50 mm  1:1.4  ·  Ø 58  ·  HASAN ÇELIK  ·  ';
  const chars = Array.from(text);
  const widths = chars.map(ch => g.measureText(ch).width + 3);
  const total = widths.reduce((a, b) => a + b, 0);
  let angle = -total / radius / 2;
  chars.forEach((ch, i) => {
    const half = widths[i] / radius / 2;
    g.save();
    g.rotate(angle + half);
    g.translate(0, -radius);
    g.fillText(ch, 0, 0);
    g.restore();
    angle += half * 2;
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function apertureScaleTexture() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#17181b';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ddd6c7';
  g.strokeStyle = '#ddd6c7';
  g.lineWidth = 3;
  g.font = '600 58px system-ui, -apple-system, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  ['1.4', '2', '2.8', '4', '5.6', '8', '11', '16'].forEach((label, k) => {
    const x = (RING_U0 + k * RING_DU) * c.width;
    g.fillText(label, x, 98);
    g.beginPath();
    g.moveTo(x, 18);
    g.lineTo(x, 44);
    g.stroke();
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

async function cityTexture(renderer) {
  if (!cityImage.complete || !cityImage.naturalWidth) {
    await new Promise((resolve, reject) => {
      cityImage.addEventListener('load', resolve, { once: true });
      cityImage.addEventListener('error', reject, { once: true });
    });
  }
  try {
    await cityImage.decode();
  } catch (error) {
    /* already decoded */
  }
  // Reuse the page's own image: no second download. NoColorSpace keeps the raw
  // display values, so the shader's scaling matches CSS brightness() exactly.
  const texture = new THREE.Texture(cityImage);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

function buildLens(rig) {
  const clip = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 4.2);
  const cut = [clip];

  const m = {
    body: new THREE.MeshStandardMaterial({ color: 0x1b1c20, metalness: 1, roughness: 0.36 }),
    shell: new THREE.MeshStandardMaterial({ color: 0x1b1c20, metalness: 1, roughness: 0.38, side: THREE.DoubleSide, clippingPlanes: cut }),
    knurl: new THREE.MeshStandardMaterial({ color: 0x121315, metalness: 0.35, roughness: 0.7, clippingPlanes: cut }),
    satin: new THREE.MeshStandardMaterial({ color: 0xb7b2a8, metalness: 1, roughness: 0.24 }),
    satinCut: new THREE.MeshStandardMaterial({ color: 0xb7b2a8, metalness: 1, roughness: 0.24, clippingPlanes: cut }),
    accent: new THREE.MeshStandardMaterial({ color: 0xffa63d, emissive: 0x4a2200, metalness: 0.3, roughness: 0.35, clippingPlanes: cut }),
    blade: new THREE.MeshStandardMaterial({ color: 0x2a2c31, metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide }),
    // Glass contributes only reflections (additive), with thin-film iridescence
    // standing in for the coating. Cheap, order-independent and no transmission pass.
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x000000, metalness: 0, roughness: 0.05, ior: 1.75,
      iridescence: 1, iridescenceIOR: 1.32, iridescenceThicknessRange: [180, 420],
      envMapIntensity: 2.4, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide
    }),
    board: new THREE.MeshStandardMaterial({ color: 0x0f1714, metalness: 0.25, roughness: 0.5 }),
    die: new THREE.MeshStandardMaterial({ color: 0x2b2722, metalness: 0.1, roughness: 0.35 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd4a24c, metalness: 1, roughness: 0.25 })
  };
  const mesh = (geometry, material) => new THREE.Mesh(geometry, material);

  /* Barrel shell: fixed in place, sliced open by the clipping plane. */
  const shell = new THREE.Group();
  shell.add(mesh(lathe([
    [2.30, -2.42], [2.62, -2.42], [2.62, -2.30], [2.70, -2.30], [2.78, -1.70], [2.86, -1.62],
    [2.86, 0.36], [2.90, 0.40], [2.90, 0.50], [2.86, 0.54], [2.86, 1.02], [2.70, 1.10],
    [2.45, 1.10], [2.45, 0.95], [2.40, 0.95], [2.40, -2.20], [2.30, -2.30], [2.30, -2.42]
  ], 128), m.shell));

  const ribCount = 110;
  const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.07, 1.7), m.knurl, ribCount);
  const placer = new THREE.Object3D();
  for (let i = 0; i < ribCount; i++) {
    const a = (i / ribCount) * TAU;
    placer.position.set(Math.cos(a) * 2.92, Math.sin(a) * 2.92, -0.55);
    placer.rotation.set(0, 0, a);
    placer.updateMatrix();
    ribs.setMatrixAt(i, placer.matrix);
  }
  shell.add(ribs);

  const apertureRing = mesh(cylinderBand(2.93, 0.42), new THREE.MeshStandardMaterial({
    map: apertureScaleTexture(), metalness: 0.6, roughness: 0.42, side: THREE.DoubleSide, clippingPlanes: cut
  }));
  apertureRing.position.z = 0.78;
  shell.add(apertureRing);

  const accentBand = mesh(cylinderBand(2.915, 0.06), m.accent);
  accentBand.position.z = 0.45;
  shell.add(accentBand);
  const theta0 = RING_U0 * TAU;
  const notch = mesh(new THREE.SphereGeometry(0.05, 12, 8), m.accent);
  notch.position.set(Math.sin(theta0) * 2.95, -Math.cos(theta0) * 2.95, 0.45);
  shell.add(notch);

  shell.add(mesh(lathe([[2.30, -2.62], [2.58, -2.62], [2.58, -2.42], [2.30, -2.42], [2.30, -2.62]], 96), m.satinCut));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    const tab = mesh(new THREE.BoxGeometry(0.22, 0.9, 0.1), m.satinCut);
    tab.position.set(Math.cos(a) * 2.66, Math.sin(a) * 2.66, -2.56);
    tab.rotation.z = a;
    shell.add(tab);
  }
  rig.add(shell);

  /* Front group: engraved ring, meniscus and biconvex elements. */
  const front = new THREE.Group();
  front.add(mesh(lathe([
    [2.26, -1.05], [2.38, -1.05], [2.38, -0.50], [2.72, -0.50], [2.76, -0.44],
    [2.76, 0.40], [2.70, 0.45], [2.30, 0.45], [2.26, 0.40], [2.26, -1.05]
  ], 128), m.body));
  const face = mesh(new THREE.RingGeometry(2.3, 2.72, 128, 1), new THREE.MeshStandardMaterial({
    map: engravingTexture(), metalness: 0.55, roughness: 0.45
  }));
  face.position.z = 0.452;
  front.add(face);
  front.add(mesh(lathe([[2.0, -1.0], [2.26, -1.0], [2.26, -0.5], [2.0, -0.5], [2.0, -1.0]], 96), m.body));
  const f1 = mesh(lensElement(2.25, 5.5, -14, 0.55), m.glass);
  const f2 = mesh(lensElement(2.0, 7, 9, 0.7), m.glass);
  f2.position.z = -0.75;
  front.add(f1, f2);
  rig.add(front);

  /* Iris: housing, pivot pins and seven sawtooth blades rebuilt per aperture. */
  const iris = new THREE.Group();
  iris.add(mesh(lathe([[2.0, -0.09], [2.38, -0.09], [2.38, 0.09], [2.0, 0.09], [2.0, -0.09]], 128), m.body));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    const pin = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 16), m.satin);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(Math.cos(a) * 2.2, Math.sin(a) * 2.2, 0.11);
    iris.add(pin);
  }
  const blades = createBlades(m.blade);
  iris.add(blades.mesh);
  rig.add(iris);

  /* Rear group */
  const rear = new THREE.Group();
  rear.add(mesh(lathe([[1.62, -0.6], [2.30, -0.6], [2.30, 0.6], [1.62, 0.6], [1.62, -0.6]], 96), m.body));
  const r1 = mesh(lensElement(1.55, -5, -6, 0.18), m.glass);
  r1.position.z = 0.3;
  const r2 = mesh(lensElement(1.6, 5, 4, 0.75), m.glass);
  r2.position.z = -0.3;
  rear.add(r1, r2);
  rig.add(rear);

  /* Sensor: board, ceramic package, gold contacts, the image and its cover glass. */
  const sensor = new THREE.Group();
  const board = mesh(new THREE.BoxGeometry(5.2, 3.5, 0.14), m.board);
  board.position.z = -0.07;
  const die = mesh(new THREE.BoxGeometry(4.3, 2.62, 0.06), m.die);
  die.position.z = 0.03;
  sensor.add(board, die);
  const contacts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.16, 0.02), m.gold, 56);
  for (let i = 0; i < 56; i++) {
    const row = i < 28 ? 1 : -1;
    placer.position.set(-1.95 + ((i % 28) / 27) * 3.9, row * 1.2, 0.07);
    placer.rotation.set(0, 0, 0);
    placer.updateMatrix();
    contacts.setMatrixAt(i, placer.matrix);
  }
  sensor.add(contacts);

  const sensorMaterial = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: null },
      uScale: { value: 1 },
      uBlur: { value: 0 },
      uFocus: { value: FOCUS_ROW },
      uTurn: { value: Math.PI },
      uAspect: { value: SENSOR_W / SENSOR_H }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float uScale, uBlur, uFocus, uTurn, uAspect;
      varying vec2 vUv;
      void main() {
        // A lens projects the scene rotated by 180°; uTurn undoes it in flight.
        vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
        float c = cos(uTurn), s = sin(uTurn);
        q = mat2(c, s, -s, c) * q;
        vec2 uv = q / vec2(uAspect, 1.0) + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        // Depth-of-field approximation: one flat frame has no depth, so blur grows
        // with distance from the ferry's row (a mip bias) and with the hole's width.
        float away = smoothstep(0.03, 0.5, abs(uv.y - uFocus));
        vec3 color = texture2D(map, uv, uBlur * away * 4.5).rgb;
        gl_FragColor = vec4(min(color * uScale, vec3(1.0)), 1.0);
      }`,
    toneMapped: false
  });
  const image = mesh(new THREE.PlaneGeometry(SENSOR_W, SENSOR_H), sensorMaterial);
  image.position.z = 0.065;
  const coverGlass = mesh(new THREE.PlaneGeometry(4.0, 2.3), m.glass);
  coverGlass.position.z = 0.1;
  sensor.add(image, coverGlass);
  rig.add(sensor);

  /* Light beams: front group → iris, iris → sensor. Radii follow the hole. */
  const beamGeometry = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true);
  beamGeometry.rotateX(Math.PI / 2);
  beamGeometry.translate(0, 0, 0.5);
  const beams = [0, 1].map(() => {
    const b = mesh(beamGeometry, new THREE.ShaderMaterial({
      uniforms: {
        uR0: { value: 1 }, uR1: { value: 1 }, uZ0: { value: 0 }, uZ1: { value: 1 },
        uIntensity: { value: 0 }, uColor: { value: new THREE.Color(0xffb347) }
      },
      vertexShader: /* glsl */ `
        uniform float uR0, uR1, uZ0, uZ1;
        varying float vAlong;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          float t = position.z;
          vec3 p = vec3(position.xy * mix(uR0, uR1, t), mix(uZ0, uZ1, t));
          vAlong = t;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vViewPos = mv.xyz;
          vNormalV = normalize(normalMatrix * vec3(position.xy, 0.0));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uIntensity;
        uniform vec3 uColor;
        varying float vAlong;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          float facing = abs(dot(normalize(vNormalV), normalize(-vViewPos)));
          float ends = smoothstep(0.0, 0.08, vAlong) * (1.0 - smoothstep(0.9, 1.0, vAlong));
          gl_FragColor = vec4(uColor, uIntensity * pow(facing, 1.6) * ends);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false
    }));
    b.frustumCulled = false;
    b.renderOrder = 2;
    b.visible = false;
    rig.add(b);
    return b;
  });

  function setBeam(b, z0, r0, z1, r1, intensity) {
    const u = b.material.uniforms;
    u.uZ0.value = z0;
    u.uR0.value = r0;
    u.uZ1.value = z1;
    u.uR1.value = r1;
    u.uIntensity.value = intensity;
  }

  return {
    front, iris, rear, sensor, shell, apertureRing, clip, beams, setBeam,
    sensorMaterial, glassMaterial: m.glass, coverGlass, setAperture: blades.setRadius
  };
}

/* Seven blades tile the ring between a heptagonal opening and the housing.
   Each blade rises slightly from its leading to its trailing edge, so the
   neighbours read as overlapping leaves. Rebuilt in place when the stop moves. */
function createBlades(material) {
  const SIDES = 7;
  const M = 10; // samples along each blade
  const S = 2; // columns across each blade
  const THICK = 0.016;
  const RISE = 0.034;
  const RIM = 2.16;
  const QUADS = (M - 1) * S * 2 + (M - 1) * 2 + S * 2;
  const positions = new Float32Array(SIDES * QUADS * 6 * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.5);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const A = Array.from({ length: M }, () => new THREE.Vector2());
  const B = Array.from({ length: M }, () => new THREE.Vector2());
  let o = 0;
  const v = (x, y, z) => {
    positions[o++] = x;
    positions[o++] = y;
    positions[o++] = z;
  };
  const quad = (a, b, c, d) => {
    v(...a); v(...b); v(...c);
    v(...a); v(...c); v(...d);
  };

  function curve(angle, inner, mid, twist, t, out) {
    // Quadratic Bézier from the opening's vertex out to the housing rim.
    const c = angle + twist / 2 - 0.17;
    const e = angle + twist;
    const u = 1 - t;
    out.set(
      u * u * inner * Math.cos(angle) + 2 * u * t * mid * Math.cos(c) + t * t * RIM * Math.cos(e),
      u * u * inner * Math.sin(angle) + 2 * u * t * mid * Math.sin(c) + t * t * RIM * Math.sin(e)
    );
  }

  function setRadius(r) {
    const open = clamp((r - R_MIN) / (R_MAX - R_MIN));
    const inner = r * EQUAL_AREA;
    const sweep = TAU / SIDES;
    const twist = 1.18 - 0.33 * open;
    const yaw = -0.62 + 0.33 * open;
    const mid = inner + (RIM - inner) * 0.5;
    o = 0;
    for (let b = 0; b < SIDES; b++) {
      const a0 = yaw + b * sweep;
      for (let i = 0; i < M; i++) {
        curve(a0, inner, mid, twist, i / (M - 1), A[i]);
        curve(a0 + sweep, inner, mid, twist, i / (M - 1), B[i]);
      }
      const at = (i, j, top) => {
        const s = j / S;
        return [
          A[i].x + (B[i].x - A[i].x) * s,
          A[i].y + (B[i].y - A[i].y) * s,
          top ? THICK + RISE * s : 0
        ];
      };
      for (let i = 0; i < M - 1; i++) {
        for (let j = 0; j < S; j++) {
          quad(at(i, j, true), at(i + 1, j, true), at(i + 1, j + 1, true), at(i, j + 1, true));
          quad(at(i, j, false), at(i, j + 1, false), at(i + 1, j + 1, false), at(i + 1, j, false));
        }
        quad(at(i, 0, false), at(i + 1, 0, false), at(i + 1, 0, true), at(i, 0, true));
        quad(at(i, S, true), at(i + 1, S, true), at(i + 1, S, false), at(i, S, false));
      }
      for (let j = 0; j < S; j++) {
        quad(at(0, j, false), at(0, j + 1, false), at(0, j + 1, true), at(0, j, true));
        quad(at(M - 1, j, true), at(M - 1, j + 1, true), at(M - 1, j + 1, false), at(M - 1, j, false));
      }
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  return { mesh, setRadius };
}
