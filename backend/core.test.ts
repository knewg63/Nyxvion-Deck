import test from 'node:test';
import assert from 'node:assert/strict';

import { AuthError, SecurityManager } from './security.ts';
import {
  DeckNotFoundError,
  DeckValidationError,
  StreamDeckManager,
} from './deckManager.ts';
import { MediaController } from './mediaController.ts';
import { PowerManager, PowerPermissionError } from './powerManager.ts';
import { SystemMonitor } from './systemMonitor.ts';
import {
  VirtualDesktopController,
  unpackScreenFrameHeader,
} from './virtualDesktop.ts';
import {
  AgentBridge,
  buildAndroidApkZip,
  buildDesktopAppZip,
  generateAgentPythonScript,
  generateWindowsBatScript,
  sanitizeAgentTarget,
  validateExeDownloadUrl,
} from './agentBridge.ts';
import { AgentRoomRegistry } from './agentRooms.ts';

test('SecurityManager issues single-use PIN/token, rate limits brute-force, and verifies HS256 JWT sessions', () => {
  const sec = new SecurityManager(300, 3600, null, 3);
  const challenge = sec.issuePairingChallenge();
  assert.match(challenge.pin, /^\d{6}$/);
  assert.ok(challenge.token.length >= 24);

  const wrongPin = challenge.pin === '000000' ? '111111' : '000000';
  assert.throws(() => sec.consumePairing({ pin: wrongPin, ipAddress: '10.0.0.1' }), AuthError);
  assert.throws(() => sec.consumePairing({ pin: wrongPin, ipAddress: '10.0.0.1' }), AuthError);
  assert.throws(() => sec.consumePairing({ pin: wrongPin, ipAddress: '10.0.0.1' }), AuthError);

  // 4th attempt within 1 min triggers 429 rate limit
  assert.throws(
    () => sec.consumePairing({ pin: challenge.pin, ipAddress: '10.0.0.1' }),
    (err: unknown) => err instanceof AuthError && err.statusCode === 429
  );

  // Valid PIN from another IP succeeds
  const { accessToken, device } = sec.consumePairing({
    pin: challenge.pin,
    deviceName: 'Pixel Test',
    ipAddress: '127.0.0.1',
  });
  assert.equal(device.device_name, 'Pixel Test');
  assert.equal(accessToken.split('.').length, 3);

  // Re-using same PIN is rejected
  assert.throws(() => sec.consumePairing({ pin: challenge.pin, ipAddress: '127.0.0.1' }), AuthError);

  // Session token verifies and tracks device
  const verified = sec.verifySessionToken(accessToken);
  assert.equal(verified.device_id, device.device_id);
  assert.equal(sec.listDevices().length, 1);

  // Revocation invalidates JWT
  assert.equal(sec.revokeDevice(device.device_id), true);
  assert.throws(() => sec.verifySessionToken(accessToken), AuthError);
});

test('StreamDeckManager handles profile CRUD, deletion guard, slot move/swap, resize pruning, and macro validation', () => {
  const actions: string[] = [];
  const deck = new StreamDeckManager(null, {
    recordAction(summary) {
      actions.push(summary);
    },
  });

  const initial = deck.getStore();
  assert.equal(initial.active_profile, 'default');
  assert.equal(initial.profiles.default.buttons.length, 8);

  // Cannot delete last remaining profile
  assert.throws(() => deck.deleteProfile('default'), DeckValidationError);

  // Swap slots 0 and 1
  const swapped = deck.moveButton('default', 0, 1);
  assert.equal(swapped.buttons.find((b) => b.slot === 0)?.id, 'btn_copy');
  assert.equal(swapped.buttons.find((b) => b.slot === 1)?.id, 'btn_browser');

  // Execute existing hotkey macro
  const execRes = deck.executeButton('btn_copy', 'default');
  assert.equal(execRes.ok, true);
  assert.equal(actions.length, 1);

  // Create new profile and upsert a button
  const created = deck.createProfile('OBS Studio', 3, 4);
  assert.equal(deck.getStore().active_profile, created.id);

  const { button } = deck.upsertButton(created.id, {
    slot: 10,
    label: 'Canlı Sahne',
    icon: 'video',
    color: '#6EE7B7',
    action: { type: 'obs', scene_name: 'Main Cam' },
  });
  assert.equal(button.slot, 10);

  // Executing OBS macro succeeds
  const obsRes = deck.executeButton(button.id, created.id);
  assert.equal(obsRes.scene, 'Main Cam');

  // Resizing to 2x2 prunes slot 10
  const resized = deck.updateProfile(created.id, { rows: 2, cols: 2 });
  assert.equal(resized.buttons.length, 0);

  // Deleting the newly created profile switches active back to default
  const afterDelete = deck.deleteProfile(created.id);
  assert.equal(afterDelete.active_profile, 'default');
  assert.equal(Object.keys(afterDelete.profiles).length, 1);

  // Missing profile rejected
  assert.throws(() => deck.setActiveProfile('does-not-exist'), DeckNotFoundError);
});

test('MediaController clamps volume, toggles mute, and cycles media transport', () => {
  const media = new MediaController(50);
  assert.equal(media.setVolume(140).volume, 100);
  assert.equal(media.setVolume(-10).volume, 0);
  assert.equal(media.setMute().muted, true);
  assert.equal(media.setVolume(45).muted, false);

  const firstTitle = media.getNowPlaying().title;
  const nextRes = media.mediaAction('next');
  assert.equal(nextRes.ok, true);
  assert.notEqual(nextRes.now_playing.title, firstTitle);
});

test('PowerManager rejects unconfirmed destructive actions and allows abort', () => {
  const power = new PowerManager(true);
  assert.throws(() => power.execute('shutdown', false, 5), PowerPermissionError);

  const lockRes = power.execute('lock', true);
  assert.equal(lockRes.executed, true);
  assert.equal(lockRes.dry_run, true);

  const abortRes = power.execute('abort', false);
  assert.equal(abortRes.executed, true);
});

test('SystemMonitor and VirtualDesktopController produce valid telemetry history and NX JPEG frames', () => {
  const monitor = new SystemMonitor();
  const snap1 = monitor.collectSnapshot();
  const snap2 = monitor.collectSnapshot();
  assert.ok(snap1.cpu.cores_logical >= 1);
  assert.ok(snap1.memory.total_gb > 0);
  assert.equal(snap2.cpu.history.length, 2);
  assert.equal(snap2.memory.history.length, 2);

  const desktop = new VirtualDesktopController();
  assert.equal(desktop.listMonitors().length, 2);

  desktop.touchClick(0.25, 0.75, 'left', 1);
  assert.equal(desktop.getState().cursorX, 0.25);

  const { packet, width, height } = desktop.encodeFrame({
    monitorIndex: 1,
    frameId: 42,
    quality: 60,
    maxWidth: 1024,
  });

  const decoded = unpackScreenFrameHeader(packet);
  assert.equal(decoded.frameId, 42);
  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  assert.equal(decoded.jpegData[0], 0xff);
  assert.equal(decoded.jpegData[1], 0xd8);
});

test('VirtualDesktopController tracks typed buffer, backspace edits, and bounded event log', () => {
  const desktop = new VirtualDesktopController();
  desktop.typeText('Merhaba', 'Tarayıcı');
  desktop.tapKey('Space', 'Tarayıcı');
  desktop.typeText('Test!', 'Tarayıcı');
  desktop.tapKey('Backspace', 'Tarayıcı');
  assert.equal(desktop.getState().typedBuffer, 'Merhaba Test');

  for (let i = 0; i < 50; i++) {
    desktop.recordEvent('Tarayıcı', 'mouse.click', `Tık #${i}`);
  }
  const state = desktop.getState();
  assert.equal(state.recentEvents.length, 40);
  assert.equal(state.recentEvents[0].summary, 'Tık #49');

  desktop.clearEvents();
  const cleared = desktop.getState();
  assert.equal(cleared.recentEvents.length, 0);
  assert.equal(cleared.typedBuffer, '');
});

test('AgentBridge manages high-entropy keys, timing-safe auth, rotation, and monitor state', () => {
  const bridge = new AgentBridge();
  const initialKey = bridge.getKey();
  assert.ok(initialKey.length >= 24);
  assert.equal(bridge.verifyKey(initialKey), true);
  assert.equal(bridge.verifyKey('wrong-key'), false);
  assert.equal(bridge.verifyKey(''), false);

  const connected = bridge.markConnected({
    hostname: 'NYX-WORKSTATION',
    platform: 'Windows 11',
    agent_version: '1.0.0',
    monitors: [
      { index: 1, width: 2560, height: 1440, left: 0, top: 0, label: 'Ana Ekran' },
      { index: 2, width: 1920, height: 1080, left: 2560, top: 0, label: 'Yan Ekran' },
    ],
  });
  assert.equal(connected.connected, true);
  assert.equal(connected.hostname, 'NYX-WORKSTATION');
  assert.equal(bridge.getMonitors()?.length, 2);

  bridge.markFrameReceived();
  assert.equal(bridge.hasFreshFrames(5000), true);

  const rotatedKey = bridge.rotateKey();
  assert.notEqual(rotatedKey, initialKey);
  assert.equal(bridge.verifyKey(initialKey), false);
  assert.equal(bridge.verifyKey(rotatedKey), true);
  assert.equal(bridge.getPublicStatus().connected, false);
});

test('sanitizeAgentTarget and agent script generators block injection and avoid leaking keys on public scripts', () => {
  const safe = sanitizeAgentTarget('https', 'deck.nyxvion.com');
  assert.equal(safe.wsUrl, 'wss://deck.nyxvion.com/ws/agent');
  assert.equal(safe.httpBaseUrl, 'https://deck.nyxvion.com');

  // Host header injection falls back cleanly to localhost:3000
  const injected = sanitizeAgentTarget('https', 'evil.com&calc.exe');
  assert.equal(injected.wsUrl, 'wss://localhost:3000/ws/agent');

  // Public python script has NO embedded key
  const publicPy = generateAgentPythonScript({ wsUrl: safe.wsUrl });
  assert.ok(publicPy.includes('DEFAULT_AGENT_KEY = ""'));
  assert.ok(publicPy.includes('shell=False'));
  assert.equal(publicPy.includes('shell=True'), false);

  // Authenticated bat launcher contains sanitized wsUrl and key
  const key = new AgentBridge().getKey();
  const bat = generateWindowsBatScript({
    wsUrl: safe.wsUrl,
    httpBaseUrl: safe.httpBaseUrl,
    agentKey: key,
  });
  assert.ok(bat.includes(`--url "${safe.wsUrl}" --key "${key}"`));
  assert.ok(bat.includes('https://deck.nyxvion.com/api/agent/public/nyxvion_agent.py'));
});

test('validateExeDownloadUrl enforces HTTPS and buildDesktopAppZip produces a valid PKZIP bundle', () => {
  assert.equal(
    validateExeDownloadUrl('https://github.com/nyxvion/decks/releases/latest/download/NyxvionDecks.exe'),
    'https://github.com/nyxvion/decks/releases/latest/download/NyxvionDecks.exe'
  );
  assert.equal(validateExeDownloadUrl('http://insecure.example/app.exe'), null);
  assert.equal(validateExeDownloadUrl('javascript:alert(1)'), null);
  assert.equal(validateExeDownloadUrl(''), null);

  const key = new AgentBridge().getKey();
  const zip = buildDesktopAppZip({
    desktopDir: './desktop-app',
    wsUrl: 'wss://deck.nyxvion.com/ws/agent',
    agentKey: key,
  });
  // PKZIP local file header signature (PK\x03\x04) and EOCD signature present
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.ok(zip.includes(Buffer.from('NyxvionDecks-Desktop/nyxvion_desktop.py')));
  assert.ok(zip.includes(Buffer.from('NyxvionDecks-Desktop/build_exe.bat')));
  assert.ok(zip.includes(Buffer.from('NyxvionDecks-Desktop/config.json')));
  assert.ok(zip.includes(Buffer.from(key)));
});

test('AgentRoomRegistry isolates PCs with private secrets, distinct PINs, single-use rotation, and device scoping', () => {
  const rooms = new AgentRoomRegistry(600);
  const pcA = rooms.registerOrReconnect({
    machineId: 'pc_alpha_0001',
    machineSecret: 'secret_alpha_1234567890abcdef',
    hostname: 'ALI-PC',
    platform: 'Windows 11',
    monitors: [{ index: 1, width: 1920, height: 1080, left: 0, top: 0 }],
  });
  const pcB = rooms.registerOrReconnect({
    machineId: 'pc_beta_0002',
    machineSecret: 'secret_beta_abcdef1234567890',
    hostname: 'VELI-PC',
    platform: 'Windows 11',
    monitors: [{ index: 1, width: 2560, height: 1440, left: 0, top: 0 }],
  });
  assert.ok(pcA && pcB);
  assert.notEqual(pcA.pin, pcB.pin);
  assert.notEqual(pcA.pairToken, pcB.pairToken);

  // Hijack attempt with wrong secret is rejected
  const hijack = rooms.registerOrReconnect({
    machineId: 'pc_alpha_0001',
    machineSecret: 'wrong_secret_0000000000000000',
    hostname: 'EVIL',
  });
  assert.equal(hijack, null);

  // Pairing with PC A's PIN matches ONLY PC A and rotates immediately
  const oldPinA = pcA.pin;
  const matched = rooms.consumePairing({ pin: oldPinA });
  assert.ok(matched);
  assert.equal(matched.room.agentId, 'pc_alpha_0001');
  assert.notEqual(matched.nextPairing.pin, oldPinA);

  // Re-using consumed PIN fails
  assert.equal(rooms.consumePairing({ pin: oldPinA }), null);

  // SecurityManager isolates device lists per PC room
  const sec = new SecurityManager(300, 3600, null, 10);
  const devA = sec.issueDeviceSession({ deviceName: 'Ali Tel', targetAgentId: 'pc_alpha_0001' }).device;
  const devB = sec.issueDeviceSession({ deviceName: 'Veli Tel', targetAgentId: 'pc_beta_0002' }).device;
  const devDemo = sec.issueDeviceSession({ deviceName: 'Demo', targetAgentId: null }).device;

  assert.deepEqual(
    sec.listDevices('pc_alpha_0001', devA.device_id).map((d) => d.device_id),
    [devA.device_id]
  );
  assert.deepEqual(
    sec.listDevices('pc_beta_0002', devB.device_id).map((d) => d.device_id),
    [devB.device_id]
  );
  assert.deepEqual(
    sec.listDevices(null, devDemo.device_id).map((d) => d.device_id),
    [devDemo.device_id]
  );
});

test('buildAndroidApkZip produces a valid PKZIP containing native Android project and launcher icon', () => {
  const zip = buildAndroidApkZip({
    mobileDir: './mobile-apk',
    httpBaseUrl: 'https://deck.nyxvion.com',
  });
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.ok(zip.includes(Buffer.from('NyxvionDecks-Android-APK/app/src/main/AndroidManifest.xml')));
  assert.ok(
    zip.includes(Buffer.from('NyxvionDecks-Android-APK/app/src/main/java/com/nyxvion/decks/MainActivity.java'))
  );
  assert.ok(
    zip.includes(Buffer.from('NyxvionDecks-Android-APK/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png'))
  );
  assert.ok(zip.includes(Buffer.from('NyxvionDecks-Android-APK/KURULUM.txt')));
});


test('AgentRoomRegistry isolates PCs with private secrets, distinct PINs, single-use rotation, and device scoping', () => {
  const rooms = new AgentRoomRegistry(600);
  const pcA = rooms.registerOrReconnect({
    machineId: 'pc_alpha_0001',
    machineSecret: 'secret_alpha_1234567890abcdef',
    hostname: 'ALI-PC',
    platform: 'Windows 11',
    monitors: [{ index: 1, width: 1920, height: 1080, left: 0, top: 0 }],
  });
  const pcB = rooms.registerOrReconnect({
    machineId: 'pc_beta_0002',
    machineSecret: 'secret_beta_abcdef1234567890',
    hostname: 'VELI-PC',
    platform: 'Windows 11',
    monitors: [{ index: 1, width: 2560, height: 1440, left: 0, top: 0 }],
  });
  assert.ok(pcA && pcB);
  assert.notEqual(pcA.pin, pcB.pin);
  assert.notEqual(pcA.pairToken, pcB.pairToken);

  // Hijack attempt with wrong secret is rejected
  const hijack = rooms.registerOrReconnect({
    machineId: 'pc_alpha_0001',
    machineSecret: 'wrong_secret_0000000000000000',
    hostname: 'EVIL',
  });
  assert.equal(hijack, null);

  // Pairing with PC A's PIN matches ONLY PC A and rotates immediately
  const oldPinA = pcA.pin;
  const matched = rooms.consumePairing({ pin: oldPinA });
  assert.ok(matched);
  assert.equal(matched.room.agentId, 'pc_alpha_0001');
  assert.notEqual(matched.nextPairing.pin, oldPinA);

  // Re-using consumed PIN fails
  assert.equal(rooms.consumePairing({ pin: oldPinA }), null);

  // SecurityManager isolates device lists per PC room
  const sec = new SecurityManager(300, 3600, null, 10);
  const devA = sec.issueDeviceSession({ deviceName: 'Ali Tel', targetAgentId: 'pc_alpha_0001' }).device;
  const devB = sec.issueDeviceSession({ deviceName: 'Veli Tel', targetAgentId: 'pc_beta_0002' }).device;
  const devDemo = sec.issueDeviceSession({ deviceName: 'Demo', targetAgentId: null }).device;

  assert.deepEqual(
    sec.listDevices('pc_alpha_0001', devA.device_id).map((d) => d.device_id),
    [devA.device_id]
  );
  assert.deepEqual(
    sec.listDevices('pc_beta_0002', devB.device_id).map((d) => d.device_id),
    [devB.device_id]
  );
  assert.deepEqual(
    sec.listDevices(null, devDemo.device_id).map((d) => d.device_id),
    [devDemo.device_id]
  );
});

test('buildAndroidApkZip produces a valid PKZIP containing native Android project and launcher icon', () => {
  const zip = buildAndroidApkZip({
    mobileDir: './mobile-apk',
    httpBaseUrl: 'https://deck.nyxvion.com',
  });
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.ok(zip.includes(Buffer.from('NyxvionDecks-Android-APK/app/src/main/AndroidManifest.xml')));
  assert.ok(
    zip.includes(Buffer.from('NyxvionDecks-Android-APK/app/src/main/java/com/nyxvion/decks/MainActivity.java'))
  );
  assert.ok(
    zip.includes(Buffer.from('NyxvionDecks-Android-APK/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png'))
  );
  assert.ok(zip.includes(Buffer.from('NyxvionDecks-Android-APK/KURULUM.txt')));
});




