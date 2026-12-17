import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { ARButton } from 'three/addons/webxr/ARButton.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { maybeInstallEmulator } from './emulator.js';

// State the HUD shows and Playwright tests read.
const state = {
  emulator: 'none',
  sessionActive: false,
  sessionMode: null,
  inputSources: [],
  selectCount: 0,
  squeezeCount: 0,
  hits: {}, // cube name -> number of selects on it
  grabbed: {}, // handedness -> cube name
  playerOffset: { x: 0, z: 0 },
  floor: { source: null, offset: 0 }, // AR floor calibration
  events: [],
};
window.__xrTest = state;

const $ = (id) => document.getElementById(id);

function logEvent(msg) {
  state.events.push(msg);
  if (state.events.length > 40) state.events.shift();
  $('events').textContent = state.events.slice(-12).reverse().join('\n');
}

const { mode, device } = await maybeInstallEmulator();
state.emulator = mode;
$('emu').textContent = mode;

// ---------------------------------------------------------------- scene
// alpha: clear to transparent so AR passthrough shows through (VR sets an opaque background).
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x202530);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 100);
camera.position.set(0, 1.6, 1.5);
camera.lookAt(0, 1.2, -1);

// Player rig: moved by thumbstick locomotion; camera + controllers live inside it.
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

scene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(2, 4, 2);
scene.add(sun);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.MeshStandardMaterial({ color: 0x334455 }),
);
floor.rotation.x = -Math.PI / 2;
floor.name = 'floor';
scene.add(floor);
scene.add(new THREE.GridHelper(20, 20, 0x88aacc, 0x556677));

// Interactive cubes in front of the default headset pose.
const cubes = new THREE.Group();
scene.add(cubes);
const palette = [0xe76f51, 0xf4a261, 0xe9c46a, 0x2a9d8f, 0x8ab17d];
palette.forEach((color, i) => {
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.2, 0.2),
    new THREE.MeshStandardMaterial({ color }),
  );
  cube.name = `cube-${i}`;
  cube.position.set((i - 2) * 0.35, 1.3, -0.8);
  cube.userData.baseColor = color;
  cubes.add(cube);
  state.hits[cube.name] = 0;
});

// ---------------------------------------------------------------- controllers & hands
const handFactory = new XRHandModelFactory();
const raycaster = new THREE.Raycaster();
const tmpMatrix = new THREE.Matrix4();
const controllers = [];

function makeRay() {
  const geom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -1),
  ]);
  const line = new THREE.Line(geom, new THREE.LineBasicMaterial({ color: 0xffffff }));
  line.name = 'ray';
  line.scale.z = 5;
  return line;
}

function makeControllerMesh() {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.025, 0.12, 12),
    new THREE.MeshStandardMaterial({ color: 0x999999 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  controller.add(makeRay());
  rig.add(controller);

  const grip = renderer.xr.getControllerGrip(i);
  grip.add(makeControllerMesh());
  rig.add(grip);

  const hand = renderer.xr.getHand(i);
  hand.add(handFactory.createHandModel(hand, 'spheres'));
  rig.add(hand);

  const entry = { controller, grip, hand, inputSource: null, hovered: null };
  controllers.push(entry);

  controller.addEventListener('connected', (e) => {
    entry.inputSource = e.data;
    const kind = e.data.hand ? 'hand' : 'controller';
    logEvent(`connected ${e.data.handedness} ${kind}`);
    grip.visible = !e.data.hand;
  });
  controller.addEventListener('disconnected', () => {
    logEvent(`disconnected ${entry.inputSource?.handedness ?? i}`);
    release(entry);
    entry.inputSource = null;
  });

  controller.addEventListener('selectstart', () => {
    state.selectCount++;
    const target = entry.hovered;
    logEvent(`selectstart ${entry.inputSource?.handedness}${target ? ' → ' + target.name : ''}`);
    if (target) {
      state.hits[target.name]++;
      target.material.color.setHex(Math.random() * 0xffffff);
    }
  });
  controller.addEventListener('selectend', () => logEvent(`selectend ${entry.inputSource?.handedness}`));

  controller.addEventListener('squeezestart', () => {
    state.squeezeCount++;
    logEvent(`squeezestart ${entry.inputSource?.handedness}`);
    if (entry.hovered && !entry.held) grab(entry, entry.hovered);
  });
  controller.addEventListener('squeezeend', () => {
    logEvent(`squeezeend ${entry.inputSource?.handedness}`);
    release(entry);
  });
}

function grab(entry, cube) {
  entry.controller.attach(cube); // keeps world transform
  entry.held = cube;
  state.grabbed[entry.inputSource.handedness] = cube.name;
}

function release(entry) {
  if (!entry.held) return;
  cubes.attach(entry.held);
  if (entry.inputSource) delete state.grabbed[entry.inputSource.handedness];
  entry.held = null;
}

function updateHover(entry) {
  const ray = entry.controller.getObjectByName('ray');
  if (entry.hovered && entry.hovered !== entry.held) entry.hovered.material.emissive.setHex(0);
  entry.hovered = null;
  if (!entry.inputSource || entry.held) return;

  tmpMatrix.identity().extractRotation(entry.controller.matrixWorld);
  raycaster.ray.origin.setFromMatrixPosition(entry.controller.matrixWorld);
  raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpMatrix);
  const hit = raycaster.intersectObjects(cubes.children, false)[0];
  ray.scale.z = hit ? hit.distance : 5;
  if (hit) {
    entry.hovered = hit.object;
    hit.object.material.emissive.setHex(0x333333);
  }
}

// ---------------------------------------------------------------- locomotion (thumbstick)
const timer = new THREE.Timer();
function updateLocomotion(dt) {
  for (const { inputSource } of controllers) {
    const gp = inputSource?.gamepad;
    if (!gp || inputSource.handedness !== 'left') continue;
    // xr-standard mapping: axes[2], axes[3] are the thumbstick.
    const x = gp.axes[2] ?? 0;
    const y = gp.axes[3] ?? 0;
    if (Math.abs(x) < 0.15 && Math.abs(y) < 0.15) continue;
    rig.position.x += x * dt * 1.5;
    rig.position.z += y * dt * 1.5;
    state.playerOffset = { x: +rig.position.x.toFixed(3), z: +rig.position.z.toFixed(3) };
  }
}

// ---------------------------------------------------------------- AR floor calibration
// three's ARButton switches the renderer to the 'local' reference space, whose origin is
// the head position at session start: left alone, y=0 (the grid) sits at eye height.
// We measure where the real floor is in that space and shift the rig so world y=0 lands
// on it. Sources, best first:
//   1. a detected horizontal floor plane ('plane-detection', needs Quest Space Setup)
//   2. the origin of the 'local-floor' space (the browser's floor estimate)
//   3. an assumed standing eye height, if the floor is unknown (reported at eye level)
const ASSUMED_EYE_HEIGHT = 1.6;
let floorCalibration = null; // { floorSpace, startedAt, done }

function setFloor(floorY, source) {
  rig.position.y = -floorY;
  state.floor = { source, offset: +(-floorY).toFixed(3) };
  logEvent(`floor: ${source} (rig y ${state.floor.offset})`);
}

function calibrateFloor(frame, time) {
  if (!floorCalibration || floorCalibration.done || !frame) return;
  const refSpace = renderer.xr.getReferenceSpace();
  floorCalibration.startedAt ??= time;

  for (const plane of frame.detectedPlanes ?? []) {
    if (plane.orientation !== 'horizontal') continue;
    if (plane.semanticLabel && plane.semanticLabel !== 'floor') continue;
    const pose = frame.getPose(plane.planeSpace, refSpace);
    if (!pose) continue;
    setFloor(pose.transform.position.y, plane.semanticLabel ? 'floor plane' : 'horizontal plane');
    floorCalibration.done = true;
    return;
  }

  if (state.floor.source === null) {
    const { floorSpace } = floorCalibration; // XRReferenceSpace, or false if not granted
    let floorY;
    if (floorSpace) {
      const pose = frame.getPose(floorSpace, refSpace);
      if (!pose) return; // not tracking yet
      floorY = pose.transform.position.y;
    }
    // A floor within 0.5 m of the eyes means the headset doesn't actually know it.
    if (floorY !== undefined && floorY < -0.5) setFloor(floorY, 'local-floor');
    else setFloor(-ASSUMED_EYE_HEIGHT, 'assumed standing height');
  }
  // Keep watching for a floor plane for a few seconds; planes arrive after session start.
  if (time - floorCalibration.startedAt > 5000) floorCalibration.done = true;
}

// ---------------------------------------------------------------- HUD
function describeInputs(session) {
  if (!session) return [];
  return Array.from(session.inputSources).map((src) => ({
    handedness: src.handedness,
    targetRayMode: src.targetRayMode,
    profiles: src.profiles,
    hand: !!src.hand,
    // The xr-standard layout can leave empty (null) slots in buttons/axes.
    buttons: src.gamepad ? src.gamepad.buttons.map((b) => (b ? +b.value.toFixed(2) : null)) : [],
    axes: src.gamepad ? src.gamepad.axes.map((a) => (a == null ? null : +a.toFixed(2))) : [],
  }));
}

function renderHud() {
  $('session').textContent = state.sessionActive ? state.sessionMode : 'none';
  $('inputs').textContent = state.inputSources.length
    ? state.inputSources
        .map(
          (s) =>
            `${s.handedness} ${s.hand ? 'hand' : s.profiles[0] ?? ''}\n` +
            (s.buttons.length ? `  buttons ${s.buttons.map((v) => v ?? '·').join(' ')}\n  axes    ${s.axes.map((v) => v ?? '·').join(' ')}` : ''),
        )
        .join('\n')
    : '–';
}

// ---------------------------------------------------------------- XR support & session lifecycle
$('xr-available').textContent = navigator.xr ? 'yes' : 'no';
if (navigator.xr) {
  for (const [m, el] of [['immersive-vr', 'vr-supported'], ['immersive-ar', 'ar-supported']]) {
    navigator.xr.isSessionSupported(m).then(
      (ok) => ($(el).textContent = ok ? 'supported' : 'not supported'),
      () => ($(el).textContent = 'error'),
    );
  }
}

const vrButton = VRButton.createButton(renderer, {
  optionalFeatures: ['hand-tracking', 'local-floor', 'bounded-floor'],
});
vrButton.id = 'vr-button';

const arButton = ARButton.createButton(renderer, {
  optionalFeatures: ['hand-tracking', 'hit-test', 'plane-detection', 'local-floor'],
});
arButton.id = 'ar-button';
// Both buttons position themselves at the same spot, so lay them out side by side.
const xrButtons = document.createElement('div');
xrButtons.id = 'xr-buttons';
xrButtons.append(vrButton, arButton);
document.body.appendChild(xrButtons);

renderer.xr.addEventListener('sessionstart', () => {
  const session = renderer.xr.getSession();
  state.sessionActive = true;
  state.sessionMode = session.environmentBlendMode === 'opaque' ? 'immersive-vr' : 'immersive-ar';
  scene.background = state.sessionMode === 'immersive-ar' ? null : new THREE.Color(0x202530);
  floor.visible = state.sessionMode !== 'immersive-ar';
  rig.position.y = 0;
  state.floor = { source: null, offset: 0 };
  floorCalibration = null;
  if (state.sessionMode === 'immersive-ar') {
    const calibration = { floorSpace: null, startedAt: null, done: false };
    session.requestReferenceSpace('local-floor').then(
      (space) => (calibration.floorSpace = space),
      () => (calibration.floorSpace = false), // not granted: fall back to assumed height
    ).finally(() => (floorCalibration = calibration));
  }
  logEvent(`sessionstart (${state.sessionMode}, blend=${session.environmentBlendMode})`);
  session.addEventListener('inputsourceschange', (e) => {
    logEvent(`inputsourceschange +${e.added.length} -${e.removed.length}`);
  });
});
renderer.xr.addEventListener('sessionend', () => {
  state.sessionActive = false;
  state.sessionMode = null;
  state.inputSources = [];
  scene.background = new THREE.Color(0x202530);
  floor.visible = true;
  rig.position.y = 0;
  floorCalibration = null;
  logEvent('sessionend');
});

// ---------------------------------------------------------------- loop
let hudTimer = 0;
renderer.setAnimationLoop((time, frame) => {
  timer.update();
  const dt = timer.getDelta();
  if (state.sessionActive) {
    calibrateFloor(frame, time);
    for (const entry of controllers) updateHover(entry);
    updateLocomotion(dt);
    state.inputSources = describeInputs(renderer.xr.getSession());
  }
  // Idle spin for cubes not held, so it's obvious frames are running.
  for (const cube of cubes.children) cube.rotation.y += dt * 0.5;

  hudTimer += dt;
  if (hudTimer > 0.1) {
    hudTimer = 0;
    renderHud();
  }
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

logEvent(`ready (${mode})`);
if (device) console.info('IWER device available as window.__xrDevice', device);
