// Game orchestrator: boot, state machine (title -> play -> dead/win), room flow,
// alarm + monster chase, door sealing, final collapse, settings and render loop.
import * as THREE from 'three';
import { Engine } from './engine.js';
import { Gallery } from './gallery.js';
import { Monster } from './monster.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { FX } from './fx.js';
import { UI } from './ui.js';
import * as M from './materials.js';
import { ROOMS } from './content.js';
import { ROOM, MONSTER, PLAYER, QUIZ, STORAGE_KEY } from './config.js';
import { shuffle, toAr, clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const DEBUG = new URLSearchParams(location.search).has('debug');

// ---------- Settings ----------
const settings = Object.assign({ quality: 'high', sens: 1, vol: 0.8, fps: false, shake: true, muted: false }, JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
const saveSettings = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));

// ---------- Core systems ----------
const engine = new Engine($('scene'));
const audio = new Audio();
const input = new Input($('scene'));
const ui = new UI(audio);
const fx = new FX(engine.scene);
const gallery = new Gallery(engine);
const monster = new Monster(engine.scene);
const player = new Player(engine.camera, input, audio);
engine.onQuality = (q) => gallery.applyQuality(q);
engine.setQuality(settings.quality);
input.sensitivity = settings.sens;
audio.volume = settings.vol;
audio.muted = settings.muted;
player.shakeScale = settings.shake ? 1 : 0;
ui.setMuteIcon(settings.muted);
$('fps').classList.toggle('hidden', !settings.fps);

const S = {
  phase: 'boot',      // boot | title | play | dead | win
  room: 0,
  chase: null,        // { t, spawned, final, skitterT, beatT }
  escape: null,       // final collapse timer
  stats: { answered: 0, firstTry: 0, deaths: 0, start: 0 },
  paused: false,
};

// ---------- Helpers ----------
const curRoom = () => gallery.room(S.room);
const raycaster = new THREE.Raycaster();
raycaster.far = PLAYER.REACH;
const center = new THREE.Vector2(0, 0);
let hover = null;

function objectives() {
  if (S.room >= ROOM.COUNT) { ui.setObjectives([{ text: 'اهرب بعيداً عن المعرض المنهار!', state: 'active' }]); return; }
  const r = curRoom(); if (!r) return;
  const v = r.exhibits.filter((e) => e.viewed).length, n = r.exhibits.length;
  const solved = r.quizState === 'solved';
  ui.setObjectives([
    { text: `اطّلع على المعروضات (${toAr(v)}/${toAr(n)})`, state: v === n ? 'done' : 'active' },
    { text: 'أجب عن أسئلة لوحة الأسئلة', state: solved ? 'done' : v === n ? 'active' : '' },
    { text: r.last ? 'اخرج من المعرض قبل أن ينهار!' : 'اهرب عبر الباب إلى الغرفة التالية', state: solved ? 'active' : '' },
  ]);
}

function lockPointer() { if (S.phase === 'play') input.lock(); }

// ---------- Game flow ----------
async function boot() {
  try { await Promise.race([document.fonts.load('900 40px Cairo'), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* fallback font */ }
  gallery.ensure(0); gallery.ensure(1); gallery.focus(0);
  player.spawn(0, -2.5, 0);
  try { await engine.renderer.compileAsync(engine.scene, engine.camera); } catch (e) { /* optional */ }
  S.phase = 'title';
  $('loading-note').textContent = 'جاهز. ارفع صوت السماعات قليلاً 🎧';
}

function resetWorld() {
  gallery.disposeAll();
  fx.clear();
  monster.hide();
  audio.alarmStop();
  ui.chase(false);
  ui.resetDiscoveries();
  ui.togglePhone(false);
  S.room = 0; S.chase = null; S.escape = null;
  S.stats = { answered: 0, firstTry: 0, deaths: 0, start: performance.now() };
  gallery.ensure(0); gallery.ensure(1); gallery.focus(0);
  gallery.alarm.intensity = 0; gallery.moon.intensity = 0;
  engine.scene.fog.density = 0.045;
  player.spawn(0, -2.5, 0);
}

function startGame() {
  audio.init();
  audio.setMuted(settings.muted);
  ['screen-title', 'screen-pause', 'screen-dead', 'screen-win', 'screen-settings'].forEach((id) => ui.hide(id));
  ui.modal = null;
  resetWorld();
  S.phase = 'play';
  ui.show('hud');
  ui.setRoom(0);
  objectives();
  player.enabled = true;
  input.lock();
  ui.toast('اطّلع على المعروضات ثم أجب عن الأسئلة لفتح الباب', 3800);
}

function interact() {
  if (!hover) return;
  const it = hover.userData.interact, r = it.room;
  if (it.type === 'exhibit') {
    const ex = it.exhibit;
    audio.critter(ex.def.sound);
    input.unlock();
    ui.openInfo(ex.def, () => {
      const first = r.markViewed(ex);
      if (ui.discover(ex.def)) audio.discover();
      if (first && r.allViewed) ui.toast('أحسنت! لوحة الأسئلة جاهزة الآن');
      objectives();
      lockPointer();
    });
  } else if (it.type === 'terminal') {
    if (r.quizState === 'solved') { ui.toast('تم حل أسئلة هذه الغرفة. اهرب عبر الباب!'); return; }
    if (!r.allViewed) {
      audio.locked();
      ui.toast(`اطّلع على جميع المعروضات أولاً (${toAr(r.exhibits.filter((e) => e.viewed).length)}/${toAr(r.exhibits.length)})`);
      return;
    }
    audio.click();
    input.unlock();
    const qs = r.last
      ? shuffle(ROOMS.flatMap((room) => room.questions)).slice(0, QUIZ.FINAL)
      : shuffle(r.def.questions).slice(0, QUIZ.PER_ROOM);
    ui.openQuiz(r.last ? 'المراجعة الشاملة' : r.def.title, qs, {
      stats: S.stats,
      onDone: () => { lockPointer(); solveRoom(r); },
      onClose: () => lockPointer(),
    });
  } else if (it.type === 'door') {
    if (r.doorState === 'locked') { audio.locked(); ui.toast('الباب مقفل. أجب عن أسئلة لوحة الأسئلة لفتحه'); }
  }
}

function solveRoom(r) {
  r.setSolved();
  r.openDoor();
  audio.doorOpen();
  audio.alarmStart();
  audio.setTension(1);
  ui.chase(true);
  ui.toast(r.last ? 'الإنذار! المعرض ينهار… اركض نحو المخرج!' : 'انطلق جرس الإنذار! شيء ضخم يستيقظ…', 3200);
  S.chase = { t: 0, spawned: false, final: r.last, skitterT: 0, beatT: 0, quakeT: 0 };
  objectives();
}

function spawnMonster() {
  const r = curRoom();
  const p = player.pos;
  const opts = [
    { pos: new THREE.Vector3(0, 0, r.z0 - 0.4), dir: new THREE.Vector3(0, 0, -1), wall: new THREE.Vector3(0, 2, r.z0 - 0.16), rotY: 0 },
    { pos: new THREE.Vector3(-ROOM.W / 2 + 0.4, 0, r.zc + 3), dir: new THREE.Vector3(1, 0, 0), wall: new THREE.Vector3(-ROOM.W / 2 + 0.01, 2, r.zc + 3), rotY: Math.PI / 2 },
    { pos: new THREE.Vector3(ROOM.W / 2 - 0.4, 0, r.zc + 3), dir: new THREE.Vector3(-1, 0, 0), wall: new THREE.Vector3(ROOM.W / 2 - 0.01, 2, r.zc + 3), rotY: -Math.PI / 2 },
  ];
  let pick = opts[0];
  if (p.distanceTo(pick.pos) < 7) pick = opts[1].pos.distanceTo(p) > opts[2].pos.distanceTo(p) ? opts[1] : opts[2];
  monster.spawn(pick.pos, pick.dir);
  // Breach: jagged dark hole + rubble burst.
  const hole = new THREE.CircleGeometry(1.6, 18);
  const hp = hole.attributes.position;
  for (let i = 1; i < hp.count; i++) { const f = 0.7 + Math.random() * 0.5; hp.setXY(i, hp.getX(i) * f, hp.getY(i) * f); }
  const hm = new THREE.Mesh(hole, M.basicGlow(0x010101));
  hm.position.copy(pick.wall); hm.rotation.y = pick.rotY;
  r.group.add(hm);
  fx.rockfall(pick.pos.x, pick.pos.z, 2.5, 2.5, 30, { y: 3, burst: 3, dir: pick.dir });
  fx.puff(pick.pos.x, 1, pick.pos.z, 60, 1.5);
  audio.burst();
  setTimeout(() => audio.roar(), 250);
  player.addTrauma(0.55);
  ui.flash(0.25);
  if (S.chase.final) {
    // Ceiling collapse band chasing the monster.
    fx.addZone({ rate: 16, w: ROOM.W - 1, x: () => (Math.random() - 0.5) * (ROOM.W - 1), z: () => Math.min(r.z0 - 1, monster.headPos.z + 3 + Math.random() * 4) });
  }
}

// Player crossed the open door into the next room.
function enterNext() {
  const prevIdx = S.room, prev = curRoom();
  S.room++;
  const final = prevIdx === ROOM.COUNT - 1;
  if (final) { finalCollapse(); return; }
  const next = curRoom();
  prev.slamDoor();
  next.seal();
  audio.slam();
  audio.collapse(false);
  audio.alarmStop();
  audio.setTension(0);
  ui.chase(false);
  fx.rockfall(0, next.z0 - 0.45, ROOM.DOOR_W + 1, 0.6, 26, { y: 4.5, big: 0.4 });
  player.addTrauma(0.7);
  ui.flash(0.2);
  const nearDoor = monster.state !== 'hidden' && monster.headPos.z < prev.z1 + 4;
  if (nearDoor) { monster.pin(); audio.roar(0.5); }
  S.chase = null;
  gallery.alarm.intensity = 0;
  gallery.focus(S.room);
  ui.setRoom(S.room);
  objectives();
  ui.toast(`نجوت! انهار الممر خلفك. ${next.def.title}`, 3200);
  setTimeout(() => {
    monster.hide();
    gallery.disposeRoom(prevIdx);
    gallery.ensure(S.room + 1);
  }, 900);
}

function finalCollapse() {
  const ext = gallery.exterior;
  gallery.current = ROOM.COUNT;
  ext.startCollapse();
  monster.pin();
  audio.alarmStop();
  audio.collapse(true);
  audio.roar(0.9);
  ui.chase(false);
  ui.setRoom(ROOM.COUNT);
  objectives();
  player.addTrauma(1);
  ui.flash(0.35);
  for (let i = 0; i < 5; i++) setTimeout(() => {
    fx.rockfall((Math.random() - 0.5) * 30, ext.z - 0.6, 10, 0.8, 30, { y: 10, big: 0.7, burst: 1 });
    fx.puff((Math.random() - 0.5) * 20, 2, ext.z - 2, 60, 6);
    player.addTrauma(0.5);
    if (i === 2) audio.collapse(true);
  }, 300 + i * 650);
  S.chase = null;
  S.escape = { t: 0 };
  ui.toast('خرجت! المعرض ينهار خلفك…', 4000);
}

function die() {
  S.phase = 'dead';
  S.stats.deaths++;
  player.enabled = false;
  audio.alarmStop();
  audio.roar(1);
  audio.setTension(0);
  ui.chase(false);
  ui.flash(0.8);
  input.unlock();
  ui.show('screen-dead');
  ui.modal = 'dead';
}

function retryRoom() {
  ui.hide('screen-dead');
  ui.modal = null;
  monster.hide();
  fx.clear();
  const r = curRoom();
  r.closeDoorInstant();
  r.resetQuiz();
  S.chase = null;
  gallery.alarm.intensity = 0;
  player.spawn(0, r.z0 - (S.room === 0 ? 2.5 : 2.2), 0);
  S.phase = 'play';
  player.enabled = true;
  objectives();
  input.lock();
  ui.toast('أجب عن أسئلة الغرفة من جديد لفتح الباب');
}

function win() {
  S.phase = 'win';
  player.enabled = false;
  input.unlock();
  const secs = Math.round((performance.now() - S.stats.start) / 1000);
  const acc = S.stats.answered ? Math.round((S.stats.firstTry / S.stats.answered) * 100) : 100;
  $('win-stats').innerHTML = `
    <div><b>${toAr(Math.floor(secs / 60))}:${toAr(String(secs % 60).padStart(2, '0'))}</b>الزمن</div>
    <div><b>${toAr(acc)}٪</b>دقة الإجابات</div>
    <div><b>${toAr(S.stats.deaths)}</b>مرات الإمساك بك</div>
    <div><b>${toAr(ui.discovered.size)}/${toAr(ui.allExhibits.length)}</b>المكتشفات</div>`;
  ui.show('screen-win');
  ui.modal = 'win';
}

// ---------- Per-frame ----------
function updateHover() {
  hover = null;
  if (!input.locked || ui.modal) { ui.hint(null); return; }
  raycaster.setFromCamera(center, engine.camera);
  const hit = raycaster.intersectObjects(gallery.hits(), false)[0];
  if (hit) {
    hover = hit.object;
    const it = hover.userData.interact;
    if (it.type === 'exhibit') ui.hint(`🖱️ ${it.exhibit.def.name}${it.exhibit.viewed ? ' ✓' : ''}`);
    else if (it.type === 'terminal') ui.hint(it.room.quizState === 'solved' ? '✔ تم الحل' : '🖱️ لوحة الأسئلة');
    else if (it.type === 'door') ui.hint(it.room.doorState === 'locked' ? '🔒 باب مقفل' : null);
  } else ui.hint(null);
}

const _toM = new THREE.Vector3(), _right = new THREE.Vector3();
function updateChase(dt) {
  const c = S.chase;
  if (!c) return;
  c.t += dt;
  gallery.alarm.intensity = Math.sin(c.t * 7) > 0 ? 26 : 3;
  if (!c.spawned && c.t > MONSTER.SPAWN_DELAY) { c.spawned = true; spawnMonster(); }
  if (!c.spawned) return;
  const dist = monster.update(dt, player.pos, gallery.colliders());
  if (monster.state === 'chase' && dist < MONSTER.CATCH) { die(); return; }
  // Positional cues
  _toM.subVectors(monster.headPos, player.pos); _toM.y = 0;
  _right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const pan = clamp(_toM.dot(_right) / Math.max(1, dist), -1, 1);
  c.skitterT -= dt;
  if (c.skitterT <= 0) { c.skitterT = 0.09; audio.skitter(monster.speed, dist, pan); }
  c.beatT -= dt;
  if (c.beatT <= 0 && dist < 14) { c.beatT = clamp(dist / 14, 0.35, 1) * 0.95; audio.heartbeat(clamp(1.2 - dist / 14, 0.3, 1)); }
  if (dist < 6) player.addTrauma(dt * 0.6);
  if (c.final) {
    c.quakeT -= dt;
    if (c.quakeT <= 0) { c.quakeT = 2.2; audio.collapse(false); player.addTrauma(0.35); }
  }
}

function updatePlay(dt, t) {
  const r = curRoom();
  player.update(dt, gallery.colliders());
  updateHover();
  if (r && (r.doorState === 'open' || r.doorState === 'opening') && player.pos.z < r.z1 - 1.2) enterNext();
  updateChase(dt);
  if (S.escape) {
    S.escape.t += dt;
    // Cinematic look-back at the collapsing gallery.
    if (S.escape.t > 1.0 && S.escape.t < 4.8) {
      player.enabled = false;
      const target = Math.PI, d = Math.atan2(Math.sin(target - player.yaw), Math.cos(target - player.yaw));
      player.yaw += d * Math.min(1, dt * 2.5);
      player.pitch += (0.18 - player.pitch) * Math.min(1, dt * 2.5);
    }
    gallery.moon.intensity = Math.min(1.2, S.escape.t * 0.5);
    engine.scene.fog.density = Math.max(0.018, engine.scene.fog.density - dt * 0.01);
    if (S.escape.t > 5.5) { S.escape = null; win(); }
  }
}

// Title backdrop: slow drift through the first room.
function updateTitle(t) {
  const cam = engine.camera;
  cam.position.set(Math.sin(t * 0.12) * 3, 1.9, -6 + Math.cos(t * 0.09) * 2.5);
  cam.lookAt(Math.sin(t * 0.12 + 1.5) * 4, 1.2, -11);
}

// ---------- Loop ----------
const timer = new THREE.Timer();
timer.connect(document);
let fpsAcc = 0, fpsFrames = 0, lowFps = 0, suggested = false;
engine.renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.05);
  const t = timer.getElapsed();
  const simulate = S.phase === 'play' && !ui.modal && !S.paused;
  if (S.phase === 'title' || S.phase === 'boot') updateTitle(t);
  if (simulate) updatePlay(dt, t);
  gallery.update(simulate || S.phase === 'title' ? dt : 0, t);
  fx.update(simulate || S.phase === 'win' ? dt : 0);
  engine.render();
  // FPS monitor + low-FPS suggestion.
  fpsAcc += timer.getDelta() || dt; fpsFrames++;
  if (fpsAcc >= 1) {
    const fps = fpsFrames / fpsAcc;
    if (settings.fps) ui.fps(fps);
    if (simulate && fps < 30 && settings.quality !== 'low') lowFps++; else lowFps = 0;
    if (lowFps >= 4 && !suggested) { suggested = true; ui.toast('الفريمات منخفضة: خفّض الجودة من ⚙️ الإعدادات', 4500); }
    fpsAcc = 0; fpsFrames = 0;
  }
});

// ---------- Input wiring ----------
input.on('click', () => {
  if (S.phase !== 'play' || ui.modal) return;
  if (!input.locked) { lockPointer(); return; }
  interact();
});
input.on('key', (code) => {
  if (code === 'KeyM') toggleMute();
  if (code === 'KeyF' && S.phase === 'play' && (!ui.modal || ui.modal === 'pause')) ui.togglePhone();
});
input.on('lock', (locked) => {
  if (locked) { if (ui.modal === 'pause') { ui.hide('screen-pause'); ui.modal = null; } return; }
  if (S.phase === 'play' && !ui.modal) { ui.modal = 'pause'; ui.show('screen-pause'); }
});

function toggleMute() {
  settings.muted = !settings.muted;
  audio.setMuted(settings.muted);
  ui.setMuteIcon(settings.muted);
  saveSettings();
}

// ---------- Menus ----------
let settingsReturn = null;
function openSettings(from) {
  settingsReturn = from;
  if (from) ui.hide(from);
  input.unlock();
  ui.modal = 'settings';
  [...$('quality-seg').children].forEach((b) => b.classList.toggle('on', b.dataset.q === settings.quality));
  $('sens').value = settings.sens; $('sens-val').textContent = settings.sens.toFixed(1);
  $('vol').value = settings.vol; $('vol-val').textContent = Math.round(settings.vol * 100) + '٪';
  $('chk-fps').checked = settings.fps; $('chk-shake').checked = settings.shake;
  ui.show('screen-settings');
}
$('quality-seg').addEventListener('click', (e) => {
  const q = e.target.dataset?.q; if (!q) return;
  settings.quality = q; saveSettings();
  engine.setQuality(q);
  [...$('quality-seg').children].forEach((b) => b.classList.toggle('on', b.dataset.q === q));
});
$('sens').addEventListener('input', (e) => { settings.sens = +e.target.value; input.sensitivity = settings.sens; $('sens-val').textContent = settings.sens.toFixed(1); saveSettings(); });
$('vol').addEventListener('input', (e) => { settings.vol = +e.target.value; audio.setVolume(settings.vol); $('vol-val').textContent = Math.round(settings.vol * 100) + '٪'; saveSettings(); });
$('chk-fps').addEventListener('change', (e) => { settings.fps = e.target.checked; $('fps').classList.toggle('hidden', !settings.fps); saveSettings(); });
$('chk-shake').addEventListener('change', (e) => { settings.shake = e.target.checked; player.shakeScale = settings.shake ? 1 : 0; saveSettings(); });
$('btn-settings-close').onclick = () => {
  audio.click();
  ui.hide('screen-settings');
  ui.modal = null;
  if (settingsReturn) { ui.show(settingsReturn); ui.modal = settingsReturn === 'screen-pause' ? 'pause' : settingsReturn === 'screen-title' ? 'title' : null; }
  else if (S.phase === 'play') input.lock();
};
$('btn-start').onclick = () => { if (S.phase === 'title' || S.phase === 'win') startGame(); };
$('btn-title-settings').onclick = () => openSettings('screen-title');
$('btn-settings').onclick = () => { if (S.phase === 'play' && (!ui.modal || ui.modal === 'pause')) openSettings(ui.modal === 'pause' ? 'screen-pause' : null); };
$('btn-mute').onclick = toggleMute;
$('btn-pause-mute').onclick = toggleMute;
$('btn-pause-settings').onclick = () => openSettings('screen-pause');
$('btn-resume').onclick = () => { ui.hide('screen-pause'); ui.modal = null; input.lock(); };
$('btn-restart').onclick = () => startGame();
$('btn-retry').onclick = retryRoom;
$('btn-again').onclick = startGame;

if (DEBUG) Object.assign(window, { __game: { engine, gallery, monster, player, S, ui, fx, solveRoom, startGame, enterNext, curRoom } });

boot();
