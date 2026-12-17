// Optionally installs Meta's Immersive Web Emulation Runtime (IWER) in-page.
// This is the same runtime the "Immersive Web Emulator" browser extension injects,
// so it lets you test without the extension (and lets Playwright drive the device).
//
//   ?emulator=iwer          -> install IWER + DevUI overlay
//   ?emulator=iwer&devui=0  -> install IWER only (used by automated tests)
//   ?device=quest2|quest3|questpro
//
// Without ?emulator, the page uses whatever navigator.xr provides:
// the IWE extension if it's installed and enabled, or a real headset browser.

export async function maybeInstallEmulator() {
  const params = new URLSearchParams(location.search);
  if (params.get('emulator') !== 'iwer') {
    return { mode: navigator.xr ? 'native / extension' : 'none' };
  }

  const { XRDevice, metaQuest2, metaQuest3, metaQuestPro } = await import('iwer');
  const configs = { quest2: metaQuest2, quest3: metaQuest3, questpro: metaQuestPro };
  const config = configs[params.get('device')] ?? metaQuest3;

  const device = new XRDevice(config);
  // forceInstall so IWER overrides the extension or a native runtime if one is present.
  device.installRuntime({ forceInstall: true });

  if (params.get('devui') !== '0') {
    const { DevUI } = await import('@iwer/devui');
    device.installDevUI(DevUI);
  }

  // Exposed for tests and for poking at it from the console.
  window.__xrDevice = device;
  return { mode: `IWER (${device.name})`, device };
}
