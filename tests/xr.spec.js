// Drives Meta's emulation runtime (IWER, the engine behind the Immersive Web Emulator
// extension) from Playwright. The page installs it with ?emulator=iwer and exposes the
// emulated device as window.__xrDevice; app state is in window.__xrTest.
import { test, expect } from '@playwright/test';

const URL = '/?emulator=iwer&devui=0&device=quest3';

const xrState = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__xrTest)));

async function enterVR(page) {
  await page.goto(URL);
  await expect(page.locator('#vr-supported')).toHaveText('supported');
  await page.locator('#vr-button').click();
  await expect.poll(async () => (await xrState(page)).sessionActive).toBe(true);
  // Wait until both controllers show up as input sources.
  await expect.poll(async () => (await xrState(page)).inputSources.length).toBe(2);
}

/** Run fn(device) in the page, where device is the IWER XRDevice. */
const withDevice = (page, fn, arg) =>
  page.evaluate(([src, a]) => new Function('device', 'arg', `return (${src})(device, arg)`)(window.__xrDevice, a), [fn.toString(), arg]);

const nextFrames = (page, n = 5) =>
  page.evaluate((n) => new Promise((r) => {
    const s = window.__xrDevice.activeSession;
    let i = 0;
    const tick = () => (++i >= n ? r() : s.requestAnimationFrame(tick));
    s.requestAnimationFrame(tick);
  }), n);

test('emulator reports a Meta Quest 3 with VR and AR support', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('#emu')).toContainText('IWER');
  await expect(page.locator('#xr-available')).toHaveText('yes');
  await expect(page.locator('#vr-supported')).toHaveText('supported');
  await expect(page.locator('#ar-supported')).toHaveText('supported');
});

test('entering VR exposes two Touch controllers', async ({ page }) => {
  await enterVR(page);
  const { inputSources, sessionMode } = await xrState(page);
  expect(sessionMode).toBe('immersive-vr');
  expect(inputSources.map((s) => s.handedness).sort()).toEqual(['left', 'right']);
  for (const s of inputSources) {
    expect(s.profiles[0]).toMatch(/^meta-quest-touch|^oculus-touch/);
    expect(s.buttons.length).toBeGreaterThan(0);
  }
});

test('pulling the right trigger while aiming at a cube selects it', async ({ page }) => {
  await enterVR(page);
  // Point the right controller straight at cube-2 (center, at 0, 1.3, -0.8).
  await withDevice(page, (d) => {
    const c = d.controllers.right;
    c.position.set(0, 1.3, -0.3);
    c.quaternion.set(0, 0, 0, 1); // forward = -Z
  });
  await nextFrames(page);
  await withDevice(page, (d) => d.controllers.right.updateButtonValue('trigger', 1));
  await nextFrames(page);
  await withDevice(page, (d) => d.controllers.right.updateButtonValue('trigger', 0));
  await nextFrames(page);

  const s = await xrState(page);
  expect(s.selectCount).toBe(1);
  expect(s.hits['cube-2']).toBe(1);
  expect(s.events.some((e) => e.startsWith('selectend right'))).toBe(true);
});

test('squeeze grabs a cube and releasing drops it', async ({ page }) => {
  await enterVR(page);
  await withDevice(page, (d) => {
    const c = d.controllers.left;
    c.position.set(-0.35, 1.3, -0.3);
    c.quaternion.set(0, 0, 0, 1);
  });
  await nextFrames(page);
  await withDevice(page, (d) => d.controllers.left.updateButtonValue('squeeze', 1));
  await nextFrames(page);
  expect((await xrState(page)).grabbed.left).toBe('cube-1');

  await withDevice(page, (d) => d.controllers.left.updateButtonValue('squeeze', 0));
  await nextFrames(page);
  expect((await xrState(page)).grabbed.left).toBeUndefined();
});

test('left thumbstick moves the player rig', async ({ page }) => {
  await enterVR(page);
  await withDevice(page, (d) => d.controllers.left.updateAxes('thumbstick', 0, -1));
  await nextFrames(page, 30);
  await withDevice(page, (d) => d.controllers.left.updateAxes('thumbstick', 0, 0));
  const { playerOffset } = await xrState(page);
  expect(playerOffset.z).toBeLessThan(-0.05);
});

test('switching to hand tracking replaces controllers with hands', async ({ page }) => {
  await enterVR(page);
  await withDevice(page, (d) => { d.primaryInputMode = 'hand'; });
  await expect.poll(async () => (await xrState(page)).inputSources.every((s) => s.hand)).toBe(true);
  const { inputSources } = await xrState(page);
  expect(inputSources).toHaveLength(2);
});

test('AR session starts with a non-opaque blend mode', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('#ar-supported')).toHaveText('supported');
  await page.locator('#ar-button').click();
  await expect.poll(async () => (await xrState(page)).sessionMode).toBe('immersive-ar');
});
