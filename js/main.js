// Game orchestrator: boot, state machine (title -> play -> dead/win), opening chase through the night
// street, the tools from the emergency case, Professor Youssef guiding you over the CCTV, corridor flow
// (side-room dissection -> the hidden key -> hook up to the upper floor -> quiz -> alarm + chase), the
// final hall (scientific abilities awaken, the fight, the teacher's sacrifice that opens the way to the
// killing blow), the violent collapse, the escape and the cinematic, phone, PC database, settings and the
// main loop. The monster is never announced in text: sound, floor tremor, failing lights and the alarm.
import * as THREE from 'three';
import { Engine } from './engine.js';
import { Gallery, LAYOUT } from './gallery.js';
import { Atmos } from './atmos.js';
import { Monster } from './monster.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { FX } from './fx.js';
import { UI } from './ui.js';
import { ViewModel } from './viewmodel.js';
import { Grapple } from './hook.js';
import { Teacher } from './teacher.js';
import { Preview } from './preview.js';
import { Feed } from './cctv.js';
import { ambientAt } from './ambient.js';
import * as M from './materials.js';
import { ROOMS, POWER_ORDER, ABILITY_BY_EXHIBIT, ORGAN_GROUP, ORGAN_TEXT, STORY, TEACHER, groupFacts } from './content.js';
import { ROOM, ARENA, MONSTER, PLAYER, QUIZ, STORAGE_KEY, APPROACH, POWERS, HOOK, KNIFE, FIGHT } from './config.js';
import { shuffle, toAr, clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const DEBUG = new URLSearchParams(location.search).has('debug');
const { MW, UP, COUNT } = ROOM;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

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
const vm = new ViewModel();                       // first-person hands: dissection knife + hook launcher
engine.setOverlay(vm.scene, vm.camera);
const grapple = new Grapple(engine.scene, vm, audio);
const teacher = new Teacher(engine.scene, gallery.lantern);
let preview = null;                               // PC 3D viewer (second renderer, created on first use)
const feed = new Feed(engine.renderer);           // CCTV: the security room, drawn as a picture-in-picture
const pip = { scene: feed.scene, camera: feed.camera, rect: null, active: false };
engine.setPip(pip);
let ccOn = false, ccT = 0;
const BURST_D = LAYOUT.MZ + 1.4;                  // corridor chase: where it breaks through the upper-floor wall
// Night-vision view through one of the section's cameras (the teacher's hints about hidden entrances).
const irCam = new THREE.PerspectiveCamera(58, 300 / 170, 0.08, 80);
irCam.layers.mask = engine.camera.layers.mask;
let irI = -1;                                     // camera shown on the feed (-1 = the security room)
const groundAt = (x, z) => gallery.groundAt(x, z);
player.groundAt = groundAt;
player.surfaceAt = (x, z) => gallery.surfaceAt(x, z);
monster.groundAt = groundAt;
fx.groundAt = groundAt;
const atmos = new Atmos(engine, gallery, player);
engine.onQuality = (q) => {
  gallery.applyQuality(q);
  atmos.applyQuality(q);
  const fl = player.flash;
  fl.castShadow = !!q.shadows;
  fl.shadow.mapSize.set(q.bloom ? 1024 : 512, q.bloom ? 1024 : 512);
  fl.shadow.camera.near = 0.2; fl.shadow.camera.far = 22;
  fl.shadow.bias = -0.0005; fl.shadow.normalBias = 0.02; fl.shadow.radius = 4;
  if (fl.shadow.map) { fl.shadow.map.dispose(); fl.shadow.map = null; }
};
engine.setQuality(settings.quality);
input.sensitivity = settings.sens;
audio.volume = settings.vol;
audio.muted = settings.muted;
player.shakeScale = settings.shake ? 1 : 0;
ui.setMuteIcon(settings.muted);
$('fps').classList.toggle('hidden', !settings.fps);

// ---------- State ----------
const newStats = () => ({ answered: 0, firstTry: 0, deaths: 0, start: performance.now(), dissected: 0, hits: 0, parries: 0, hooks: 0 });
const noPowers = () => ({ shell: 0, sense: 0, dash: 0, grip: 0, eye: 0, tough: 0 });
const newCues = () => ({ growlT: 2, skitterT: 0, beatT: 0, ff: monster.footfalls, buzzT: 0 });
const S = {
  phase: 'boot',      // boot | title | play | dead | win
  room: 0,            // -1 street, 0..COUNT-1 corridors, COUNT final hall, COUNT+1 outside
  chase: null,        // corridor / street chase { t, spawned, opening, side, cracked }
  fight: null,        // final fight { hp, sinceHit, toughUsed, bit, tipT, retry }
  arena: null,        // final hall phase: intro | fight | death | escape
  cine: null,         // closing cinematic
  talk: null,         // dialogue runner (over the CCTV, or the teacher in person)
  talkQ: [],          // CCTV lines waiting behind the current one
  pending: null,      // knife cut playing before the dissection panel opens
  look: null,
  cue: newCues(),
  stats: newStats(),
  powers: noPowers(), // scientific abilities from dissection: stored silently, revealed in the final hall
  abilities: [],
  cd: { shell: 0, dash: 0 },
  xray: false, hasTools: false, hasKey: false, upper: false,
  introDone: false, awake: false,
  hunt: { t: 0, next: 1e9 }, // hidden-room search: time in this corridor, next hint
  slashCD: 0, parryCD: 0, slowT: 0, tipCD: 0, dreadT: 30, quakeT: 0, flickT: 0, lastShift: 0,
  msg: {},
  paused: false,
};
const cdMax = (type) => POWERS.CD[type] * Math.max(POWERS.CD_MIN, Math.pow(POWERS.CD_LEVEL, Math.max(0, (S.powers[type] || 1) - 1)));
const gripK = () => (S.powers.grip && S.awake ? POWERS.GRIP_KNOCK : 1);

// ---------- Helpers ----------
const curRoom = () => gallery.room(S.room);
const raycaster = new THREE.Raycaster();
const center = new THREE.Vector2(0, 0);
const _fwd = new THREE.Vector3(), _toM = new THREE.Vector3(), _right = new THREE.Vector3(), _pp = new THREE.Vector3();
let hover = null, aimAnchor = null;

function colliders() {
  const c = gallery.colliders();
  const tc = teacher.collider;
  if (tc) c.push({ ...tc, soft: true }); // the player walks around him; the monster ignores him
  return c;
}
function lockPointer() { if (S.phase === 'play') input.lock(); }
function tools() { ui.tools({ knife: S.hasTools, hook: S.hasTools, key: S.hasKey }); }

function objectives() {
  if (S.room < 0) { ui.setObjectives([{ text: 'اركض نحو مدخل المعرض!', state: 'active' }, { text: 'Shift للركض · تلفّت بالماوس', state: '' }]); return; }
  if (S.room > COUNT || S.cine) { ui.setObjectives([{ text: 'ابتعد عن المعرض المنهار!', state: 'active' }]); return; }
  if (S.room === COUNT) {
    if (S.fight?.sac && S.arena === 'fight') {
      ui.setObjectives([{ text: `${TEACHER} يشتّت الوحش!`, state: 'active' }, { text: 'اطعن صدره المكشوف بالسكين الآن', state: 'active' }]);
      return;
    }
    const list = {
      intro: [{ text: `استمع إلى ${TEACHER} عبر الكاميرات`, state: 'active' }],
      fight: [{ text: 'اهزم المفصلي العملاق', state: 'active' }, { text: 'اطعن الأغشية بين حلقاته بالسكين', state: '' }, { text: 'اضربه لحظة انقضاضه لتصدّه', state: '' }, { text: 'الخطاف نحو حلقات الأعمدة', state: '' }],
      death: [{ text: 'المعرض ينهار…', state: 'active' }],
      escape: [{ text: 'اخرج من باب المَخرج!', state: 'active' }],
    }[S.arena] || [];
    ui.setObjectives(list);
    return;
  }
  const r = curRoom(); if (!r) return;
  const v = r.viewedCount, n = r.exhibits.length, keyTaken = r.keyState === 'taken', solved = r.quizState === 'solved';
  const found = r.hidden.filter((h) => h.found).length, all = r.hidden.length;
  ui.setObjectives([
    { text: `🔦 ابحث عن الغرف المخفية في الممر (${toAr(found)}/${toAr(all)})`, state: found === all ? 'done' : S.upper ? '' : 'active' },
    { text: `شرّح العينات واقرأ شروحاتها (${toAr(v)}/${toAr(n)})`, state: v === n ? 'done' : 'active' },
    { text: r.keyState === 'hidden' ? 'ابحث عن المفتاح المخبأ في الغرف المخفية' : `خذ المفتاح من درج الخزانة في ${r.keyRoomName}`, state: keyTaken ? 'done' : v === n ? 'active' : '' },
    { text: 'صوّب الخطاف نحو الحلقة المعلقة وانقر', state: S.upper ? 'done' : keyTaken ? 'active' : '' },
    { text: 'أجب عن أسئلة لوحة الباب', state: solved ? 'done' : S.upper ? 'active' : '' },
    { text: r.last ? 'اعبر الباب إلى القاعة الكبرى' : 'اعبر الباب إلى الممر التالي', state: solved ? 'active' : '' },
  ]);
}

// ---------- Dialogue: over the CCTV (feed + radio voice) or the teacher in person ----------
// lines: string | { text, dur, urgent }. Left click on empty space skips a line when skip is allowed.
// cam: { i, target } = he turns that camera toward target and its night-vision picture is on the feed.
function talk(lines, { skip = true, onLine, onDone, urgent = false, via = 'cctv', cam = null } = {}) {
  if (via === 'cctv') cctvUp(); else cctvDown(0);
  if (cam && via === 'cctv') irOn(cam.i, cam.target); else irOff();
  S.talk = { lines, i: -1, t: 0, dur: 0, skip, onLine, onDone, urgent, via, cam };
  nextLine();
}
function nextLine() {
  const T = S.talk; if (!T) return;
  T.i++;
  if (T.i >= T.lines.length) {
    S.talk = null; ui.subtitle(null); ui.cctvTalk(false);
    if (T.cam) irOff();
    T.onDone?.();
    if (!S.talk) {
      const q = S.talkQ.shift();
      if (q && !S.chase) talk(q.lines, q.opts);
      else if (T.via === 'cctv') cctvDown(0.5);
    }
    return;
  }
  const raw = T.lines[T.i], line = typeof raw === 'string' ? { text: raw } : raw;
  T.dur = line.dur ?? clamp(1.4 + line.text.length * 0.06, 2.2, 7.5);
  T.t = 0;
  const urgent = line.urgent ?? T.urgent;
  if (T.via === 'cctv') {
    ui.subtitle(`📹 ${TEACHER} · عبر كاميرات المراقبة`, line.text, { skip: T.skip, urgent });
    ui.cctvTalk(true);
    feed.say(T.dur, urgent);
    audio.voice(Math.min(T.dur * 0.8, 6), urgent, true, camPan());
  } else {
    ui.subtitle(TEACHER, line.text, { skip: T.skip, urgent });
    if (teacher.visible && !teacher.dead) { teacher.say(T.dur * 0.85); audio.voice(Math.min(T.dur * 0.8, 6), urgent); }
  }
  T.onLine?.(T.i, line);
}
function updateTalk(dt) { const T = S.talk; if (!T) return; T.t += dt; if (T.t >= T.dur) nextLine(); }
function skipLine() { const T = S.talk; if (T && T.skip && T.t > 0.45) nextLine(); }
// A CCTV line queued behind whatever he is saying. During a chase he stays silent.
function say(lines, opts = {}) {
  if (S.chase || S.phase !== 'play') return;
  const o = { via: 'cctv', ...opts };
  if (S.talk) { S.talkQ.push({ lines, opts: o }); return; }
  talk(lines, o);
}
function stopTalk() { S.talk = null; S.talkQ.length = 0; ui.subtitle(null); ui.cctvTalk(false); irOff(); cctvDown(0); }
function tip(i) {
  if (S.talk || S.tipCD > 0 || S.fight?.sac) return;
  S.tipCD = 6.5;
  talk([{ text: STORY.tips[i], dur: 2.4 }], { via: 'cctv', skip: false, urgent: true });
}

// ---------- CCTV: the watching camera, the feed window, the speaker ----------
function camLabel() {
  const n = (irI >= 0 ? irI : gallery.rig()?.active ?? 0) + 1;
  return S.room >= COUNT ? `HALL · CAM ${n}` : `SEC ${String(Math.max(0, S.room) + 1).padStart(2, '0')} · CAM ${n}`;
}
function camPan() {
  const c = gallery.rig()?.activeCam; if (!c) return 0;
  const dx = c.x - player.pos.x, dz = c.z - player.pos.z, l = Math.hypot(dx, dz) || 1;
  return clamp((dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / l, -1, 1);
}
function cctvUp() {
  clearTimeout(ccT);
  if (ccOn) return;
  ccOn = true;
  const label = camLabel();
  ui.cctv(true, label);
  pip.rect = ui.cctvRect();
  feed.setAspect(pip.rect.w / Math.max(1, pip.rect.h));
  feed.setLabel(label);
  feed.show(true);
  pip.active = true;
  audio.cctvOn(camPan());
  audio.servo(camPan());
}
// Night vision: one of the section's cameras on the feed instead of the security room.
function irOn(i, target) {
  const rig = gallery.rig();
  if (!rig || i === undefined || i < 0) { irOff(); return; }
  irI = i;
  rig.focus(i, target);
  rig.viewFrom(i, irCam);
  pip.scene = engine.scene; pip.camera = irCam; pip.ir = true;
  if (pip.rect) { irCam.aspect = pip.rect.w / Math.max(1, pip.rect.h); irCam.updateProjectionMatrix(); }
  const L = camLabel();
  ui.cctvIR(true, `📹 ${L} · رؤية ليلية`);
  $('cc-cam').textContent = L;
  feed.setLabel(L);
  audio.servo(camPan());
}
function irOff() {
  if (irI < 0) return;
  irI = -1;
  gallery.rig()?.focus(-1);
  pip.scene = feed.scene; pip.camera = feed.camera; pip.ir = false;
  ui.cctvIR(false);
  if (ccOn) { const L = camLabel(); $('cc-cam').textContent = L; feed.setLabel(L); }
}
function cctvDown(delay = 0) {
  clearTimeout(ccT);
  if (!ccOn) return;
  ccT = setTimeout(() => {
    ccOn = false;
    ui.cctv(false);
    audio.cctvOff(camPan());
    setTimeout(() => { if (!ccOn) { pip.active = false; feed.show(false); } }, 230);
  }, delay * 1000);
}
window.addEventListener('resize', () => {
  if (!pip.active) return;
  pip.rect = ui.cctvRect();
  const a = pip.rect.w / Math.max(1, pip.rect.h);
  feed.setAspect(a);
  irCam.aspect = a; irCam.updateProjectionMatrix();
});

// ---------- Game flow ----------
async function boot() {
  try { await Promise.race([document.fonts.load('900 40px Cairo'), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* fallback font */ }
  gallery.ensure(-1); gallery.ensure(0); gallery.ensure(1); gallery.focus(0);
  gallery.updatePCs(0, ui.allExhibits.length);
  player.spawn(0, -2.5, 0);
  // Compile everything that appears later (sky, shafts, monster, teacher, hook, hands) now: no first-use hitches.
  const hidden = [atmos.sky, ...atmos.shafts, monster.root, teacher.root, grapple.rope, grapple.head].filter((o) => !o.visible);
  hidden.forEach((o) => { o.visible = true; });
  vm.root.visible = true; vm.scene.visible = true;
  try {
    await engine.renderer.compileAsync(engine.scene, engine.camera);
    await engine.renderer.compileAsync(vm.scene, vm.camera);
    await engine.renderer.compileAsync(feed.scene, feed.camera);
  } catch (e) { /* optional */ }
  hidden.forEach((o) => { o.visible = false; });
  vm.root.visible = false; vm.scene.visible = false;
  gallery.lantern.intensity = 0;
  S.phase = 'title';
  $('loading-note').textContent = 'جاهز. ارفع صوت السماعات قليلاً 🎧';
}

function resetWorld() {
  gallery.disposeAll({ keepFront: true });
  fx.clear();
  monster.hide();
  teacher.show(false);
  grapple.cancel(player);
  vm.hide();
  stopTalk();
  audio.alarmStop();
  audio.setProximity(0);
  audio.slowmo(false);
  ui.chase(false); ui.tension(0);
  ui.resetDiscoveries();
  if (ui.phoneOpen) ui.togglePhone(false);
  ui.fightHUD(false); ui.subtitle(null); ui.letterbox(false); ui.fade(0, 0.01);
  Object.assign(S, {
    chase: null, fight: null, arena: null, cine: null, talk: null, pending: null, look: null, cue: newCues(),
    stats: newStats(), powers: noPowers(), abilities: [], cd: { shell: 0, dash: 0 },
    hasTools: false, hasKey: false, upper: false, introDone: false, awake: false, hunt: { t: 0, next: 1e9 },
    slashCD: 0, parryCD: 0, slowT: 0, tipCD: 0, dreadT: 30, flickT: 0, msg: {},
  });
  tools();
  player.staminaMax = PLAYER.STAMINA; player.regenMul = 1; player.drainMul = 1; player.lockMove = false;
  gallery.alarm.color.setHex(0xff1010); gallery.alarm.intensity = 0; gallery.flicker = 0;
  if (!player.flashOn) player.toggleFlash();
  setXray(false, true);
  ui.chips(player.flashOn, S.xray);
}

function goOutdoor(town, instant = false) {
  gallery.setOutdoor(town);
  engine.setOutdoor(true, instant);
  atmos.setOutdoor(true);
  audio.setSpace('street');
}
function goIndoor(room) {
  gallery.setIndoor(room);
  engine.setOutdoor(false);
  atmos.setOutdoor(false);
  audio.setSpace('hall');
}

// Opening: night street in front of the gallery; something huge bursts out of the road behind you.
function startApproach() {
  monster.hide();
  fx.clear();
  S.room = -1; S.chase = null;
  gallery.ensure(-1); gallery.ensure(0); gallery.ensure(1); gallery.focus(0);
  gallery.updatePCs(ui.discovered.size, ui.allExhibits.length);
  gallery.front.clearCraters();
  const r0 = gallery.room(0);
  if (r0.sealed) { gallery.disposeRoom(0); gallery.ensure(0); gallery.focus(0); }
  gallery.alarm.intensity = 0;
  goOutdoor(gallery.front, true);
  player.spawn(0, APPROACH.START_Z, 0);
  player.lockMove = false;
  S.chase = { t: 0, spawned: false, opening: true, grace: true };
  S.cue = newCues();
  audio.setTension(0.6);
  ui.setRoom(-1);
  objectives();
}

function startGame() {
  audio.init();
  audio.setMuted(settings.muted);
  ['screen-title', 'screen-pause', 'screen-dead', 'screen-win', 'screen-settings', 'screen-pc'].forEach((id) => ui.hide(id));
  ui.modal = null;
  resetWorld();
  startApproach();
  S.phase = 'play';
  ui.show('hud');
  player.enabled = true;
  input.lock();
}

// Crossing the entrance: the shutter slams behind you. The emergency case pops open, the knife and the
// hook come into your hands, and the camera above turns toward you: Professor Youssef is watching.
function enterGallery() {
  const r0 = gallery.room(0);
  r0.seal();
  audio.slam(); audio.collapse(false); audio.alarmRing(1.2);
  audio.setTension(0); audio.setProximity(0);
  ui.tension(0); ui.chase(false);
  fx.rockfall(0, r0.z0 - 0.45, ROOM.DOOR_W + 1, 0.6, 26, { y: 4.5, big: 0.4 });
  player.addTrauma(0.7);
  player.drainMul = 1;
  ui.flash(0.2);
  if (monster.state !== 'hidden') { monster.pin(); audio.roar(0.6); }
  S.chase = null;
  S.room = 0;
  goIndoor(0);
  ui.setRoom(0);
  if (!S.introDone) {
    S.introDone = true;
    const live = () => S.phase === 'play' && S.room === 0;
    setTimeout(() => { if (live()) { r0.openCase(); audio.caseOpen(); } }, 650);
    setTimeout(() => { if (live()) { r0.emptyCase(); giveTools(); } }, 1450);
    setTimeout(() => { if (live() && !S.chase) startIntro(); }, 2500);
  }
  objectives();
  setTimeout(() => { monster.hide(); if (S.room >= 0) gallery.disposeFront(); }, 1200);
}

// ---------- Professor Youssef over the CCTV ----------
function startIntro() { talk(STORY.intro, { via: 'cctv', onDone: endIntro }); }
function giveTools() {
  if (S.hasTools) return;
  S.hasTools = true;
  vm.give();
  audio.knifeDraw();
  audio.metalHit(0.5, 0.12);
  tools();
}
function endIntro() {
  ui.message(STORY.messages.intro, true);
  S.hunt.next = S.hunt.t + 35;
  S.dreadT = 25 + Math.random() * 15;
  objectives();
}
function corridorLine(i) {
  const L = STORY.corridor, line = i === COUNT - 1 ? L[L.length - 1] : L[(i - 1) % (L.length - 1)];
  return line.replace('{t}', ROOMS[i].title);
}

// ---------- Dissection ----------
const LEGEND = {
  insect: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#ffe14d', 'أنابيب ملبيجي'], ['#f2f2f2', 'القصبات']],
  arachnid: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#ffe14d', 'أنابيب ملبيجي'], ['#ff9ad5', 'الرئات الكتابية']],
  crustacean: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#55d66b', 'الغدد الخضراء'], ['#ff9a8a', 'الخياشيم']],
  myriapod: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#ffe14d', 'أنابيب ملبيجي'], ['#f2f2f2', 'القصبات']],
};
function dissectSteps(ex) {
  const def = ex.def, group = ORGAN_GROUP[def.kind] || 'none';
  const points = `<ul>${def.points.map((p) => `<li>${p}</li>`).join('')}</ul>`;
  const facts = `<p class="muted"><b>صفات ${def.group}:</b> ${groupFacts(def.group).slice(0, 4).join('، ')}.</p>`;
  if (!ex.dissectable) return [{ title: 'الشرح', icon: '📋', html: points + facts }];
  const legend = LEGEND[group] ? `<div class="legend">${LEGEND[group].map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')}</div>` : '';
  const organs = `${legend}<ul>${ORGAN_TEXT[group].map((t) => `<li>${t}</li>`).join('')}</ul>`;
  if (group === 'none') {
    return [
      { title: 'الهيكل الخارجي', icon: '🦴', html: points, layer: 0 },
      { title: 'الشفافية والتركيب', icon: '🧬', html: organs + facts, layer: 1 },
    ];
  }
  return [
    { title: 'الهيكل الخارجي', icon: '🦴', html: points, layer: 0 },
    { title: 'تحت الكيوتكل', icon: '🔬', html: organs, layer: 1 },
    { title: 'الأجهزة الداخلية', icon: '🧬', html: `${legend}<p class="muted">أُزيل الهيكل الخارجي بالكامل لتظهر الأجهزة الداخلية وحدها.</p>${facts}`, layer: 2 },
  ];
}

// Abilities are earned silently: nothing is shown until the final hall awakens them.
function grantAbility(def) {
  const ab = ABILITY_BY_EXHIBIT[def.id];
  if (!ab || S.abilities.some((a) => a.id === def.id)) return;
  S.abilities.push({ ...ab, id: def.id, from: def.name });
  S.powers[ab.type] = (S.powers[ab.type] || 0) + 1;
}

function setXray(on, silent = false) {
  S.xray = on;
  gallery.rooms.forEach((r) => r.setXray?.(on));
  ui.chips(player.flashOn, on);
  if (!silent) { audio.xray(on); ui.toast(on ? '🩻 الأشعة السينية: تظهر الأعضاء الداخلية لكل العينات' : 'أُطفئت الأشعة السينية', 1800); }
}

// Smoothly turn the camera toward a specimen, offset so it sits left of the docked panel.
function aimAt(target) {
  const dx = target.x - player.pos.x, dz = target.z - player.pos.z;
  const yaw = Math.atan2(-dx, -dz) - (window.innerWidth > 700 ? 0.22 : 0);
  const pitch = Math.atan2(target.y - (player.gy + PLAYER.EYE), Math.hypot(dx, dz));
  S.look = { yaw: player.yaw + wrap(yaw - player.yaw), pitch: clamp(pitch, -1.2, 1.2) };
}
function updateLookAt(dt) {
  const L = S.look; if (!L) return;
  const k = 1 - Math.exp(-6 * dt);
  player.setLook(player.yaw + (L.yaw - player.yaw) * k, player.pitch + (L.pitch - player.pitch) * k);
  player.update(0, colliders());
  if (Math.abs(L.yaw - player.yaw) < 0.002 && Math.abs(L.pitch - player.pitch) < 0.002) S.look = null;
}

// Click on a specimen: the knife cuts first (hands + sound), then the layered dissection panel opens.
function startDissection(ex, r, board) {
  if (S.pending) return;
  audio.critter(ex.def.sound);
  aimAt(ex.target);
  const cut = !board && ex.dissectable;
  if (cut) { vm.cut(); audio.cut(); }
  S.pending = { t: cut ? 0.5 : 0.12, ex, r };
}
function openDissection(ex, r) {
  input.unlock();
  const steps = dissectSteps(ex);
  ex.spin = false;
  ui.openInfo(ex.def, {
    steps,
    onStep: (i) => { r.setLayer(ex, steps[i].layer ?? 0); vm.cut(); audio.cut(); player.addTrauma(0.04); },
    onClose: () => {
      S.look = null;
      r.setLayer(ex, S.xray ? 1 : 0);
      ex.spin = ex.def.kind !== 'board';
      const first = r.markViewed(ex);
      if (first && ex.dissectable) S.stats.dissected++;
      if (ui.discover(ex.def)) { audio.discover(); gallery.updatePCs(ui.discovered.size, ui.allExhibits.length); }
      grantAbility(ex.def);
      if (first && r.allViewed && r.keyState === 'hidden') revealKey(r);
      objectives();
      lockPointer();
    },
  });
}

// ---------- The search: hidden rooms, Professor Youssef's hints over the cameras ----------
// Walking into a hidden room marks it found. Now and then (never during a chase or while he is talking)
// he turns the camera that sees the entrance of the room you most need toward it, its night-vision picture
// comes up on the feed, and he says what he sees: there is never a code or a lock, only a clue to notice.
function needRoom(r) {
  const open = r.hidden.filter((h) => !h.found && h.secret);
  if (!open.length) return null;
  const unread = (h) => r.exhibits.some((e) => e.slot === h.k && !e.viewed);
  const keyWait = r.keyState === 'rising' || r.keyState === 'shown';
  return (keyWait && open.find((h) => h === r.keyRoom)) || open.find(unread) || open.find((h) => h === r.keyRoom) || open[0];
}
function hint(r, h) {
  const sec = h.secret;
  const text = STORY.hidden[sec.kind].replace('{p}', sec.place).replace('{c}', toAr(sec.cam + 1));
  say([{ text, dur: 7.5 }], { cam: { i: sec.cam, target: sec.look } });
  ui.message(text, true);
}
function foundRoom(r, h) {
  h.found = true;
  S.hunt.next = Math.max(S.hunt.next, S.hunt.t + 40);
  audio.secret();
  ui.toast(`🚪 وجدت غرفة مخفية: ${h.name} (${toAr(r.hidden.filter((x) => x.found).length)}/${toAr(r.hidden.length)})`, 3200);
  objectives();
}
function updateHunt(dt) {
  const r = curRoom(), H = S.hunt;
  if (!r?.hidden || S.room < 0 || S.room >= COUNT) return;
  H.t += dt;
  const here = r.roomAt(player.pos.x, player.pos.z);
  if (here && !here.found) foundRoom(r, here);
  if (S.upper || S.talk || S.chase || H.t < H.next) return;
  const need = needRoom(r);
  H.next = H.t + (need ? 55 : 30);
  if (need) hint(r, need);
}
// A disguised entrance clicked (flashlight on): the curtain is drawn aside, the painting swings in, the
// bookcase grinds along the wall.
function openSecret(r, sec) {
  if (!r.openSecret(sec)) return;
  const dx = sec.look.x - player.pos.x, dz = sec.look.z - player.pos.z, l = Math.hypot(dx, dz) || 1;
  const pan = clamp((dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / l, -1, 1);
  if (sec.kind === 'curtain') audio.curtain(pan);
  else if (sec.kind === 'painting') audio.hinge(pan);
  else audio.grind(pan);
  player.addTrauma(sec.kind === 'shelf' ? 0.12 : 0.04);
}

// ---------- Key, hook, quiz, PC ----------
// Every explanation read: the hidden lock in the cabinet clicks, the drawer slides out, lit.
function revealKey(r) {
  r.revealKey();
  gallery.aimKeySpot(r);
  const p = r.keyPos, dx = p.x - player.pos.x, dz = p.z - player.pos.z, l = Math.hypot(dx, dz) || 1;
  audio.drawerOpen(clamp((dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / l, -1, 1));
  setTimeout(() => audio.keyAppear(), 900);
  const line = STORY.keyFound.replace('{r}', r.keyRoomName);
  say([line]);
  ui.message(line, true);
  objectives();
}
function takeKey(r) {
  if (!r.takeKey()) return;
  audio.keyPickup();
  S.hasKey = true;
  tools();
  gallery.aimKeySpot(r);
  if (!S.msg.key) { S.msg.key = true; say([STORY.keyTaken]); ui.message(STORY.messages.key, true); }
  objectives();
}
function fireHook(hit) {
  const A = hit.userData.anchor;
  if (!A.ready() || !A.canFire(player.pos)) { audio.locked(); return; }
  if (!grapple.fire(A, player, engine.camera)) return;
  S.stats.hooks++;
  grapple.onLand = () => {
    if (A.room.arena) return;
    S.upper = true;
    S.hasKey = false;
    tools();
    if (!S.msg.door) { S.msg.door = true; say([S.room === 0 ? STORY.upperFirst : STORY.upper]); ui.message(STORY.messages.door, true); }
    objectives();
  };
}
function openQuiz(r) {
  if (r.quizState === 'solved') { ui.toast('تم حل أسئلة هذا الباب. اعبر الباب!'); return; }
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
}
function openPC() {
  audio.pcOn();
  input.unlock();
  try { if (!preview) preview = new Preview($('pc-canvas')); preview.start(); } catch (e) { preview = null; }
  ui.openPC(ui.discoveredDefs, {
    onSelect: (def) => (preview ? preview.show(def) : false),
    onInside: (on) => preview?.setInside(on),
    onClose: () => { preview?.stop(); lockPointer(); },
  });
}

function interact() {
  const it = hover.userData.interact, r = it.room;
  switch (it.type) {
    case 'exhibit': startDissection(it.exhibit, r, it.board); break;
    case 'key': if (r.keyState === 'shown') takeKey(r); else if (r.keyState === 'hidden') audio.locked(); break;
    case 'terminal': openQuiz(r); break;
    case 'door': if (!r.arena && r.doorState === 'locked') openQuiz(r); break;
    case 'pc': openPC(); break;
    case 'secret': openSecret(r, it.secret); break;
    default: break;
  }
}

// Quiz solved: the vault door grinds open, the alarm swells… and the building answers.
function solveRoom(r) {
  stopTalk();
  r.setSolved();
  r.openDoor();
  audio.doorOpen();
  audio.alarmStart(r.last ? 2 : 1);
  audio.setTension(1);
  ui.chase(true);
  S.chase = { t: 0, spawned: false, opening: false, side: player.pos.x > 0 ? -1 : 1, cracked: false, grace: true };
  S.cue = newCues();
  adrenaline();
  objectives();
}
// The alarm floods you with adrenaline: full stamina, sprinting costs less until you are through.
function adrenaline() { player.stamina = player.staminaMax; player.exhausted = false; player.drainMul = 0.8; }
// First bite of a chase: it catches your coat, you are thrown forward and it recoils. The next one kills.
function graceBite(c) {
  c.grace = false;
  audio.bite(); audio.hurt(); audio.growl(1, 0);
  ui.hurtFlash(0.9); vm.hit();
  player.addTrauma(0.9 * gripK());
  const dx = player.pos.x - monster.headPos.x, dz = player.pos.z - monster.headPos.z, l = Math.hypot(dx, dz) || 1;
  player.knock((dx / l) * MONSTER.GRACE_KNOCK, (dz / l) * MONSTER.GRACE_KNOCK);
  monster.stun(MONSTER.GRACE_STUN);
  player.stamina = Math.max(player.stamina, player.staminaMax * 0.6); player.exhausted = false;
}

function breach(group, x, y, z, rotY) {
  const hole = new THREE.CircleGeometry(1.6, 18);
  const hp = hole.attributes.position;
  for (let i = 1; i < hp.count; i++) { const f = 0.7 + Math.random() * 0.5; hp.setXY(i, hp.getX(i) * f, hp.getY(i) * f); }
  const hm = new THREE.Mesh(hole, M.basicGlow(0x010101));
  hm.position.set(x, y, z); hm.rotation.y = rotY;
  group.add(hm);
}

function spawnOpeningMonster() {
  const z = Math.min(APPROACH.MONSTER_Z - 2, player.pos.z + 20);
  const pos = new THREE.Vector3((Math.random() - 0.5) * 6, 0, z);
  monster.spawn(pos, new THREE.Vector3(0, 0, -1));
  monster.opening = true;
  gallery.front?.addCrater(pos.x, pos.z);
  fx.puff(pos.x, 1, pos.z, 70, 2.5);
  fx.rockfall(pos.x, pos.z, 3, 3, 24, { y: 0.5, burst: 4, dir: new THREE.Vector3(0, 0, -1) });
  audio.burst();
  setTimeout(() => audio.roar(), 200);
  player.addTrauma(0.5);
  ui.flash(0.2);
  ui.chase(true);
  adrenaline();
}

// Corridor: it bursts out of the side wall of the upper floor, on the side away from you.
function spawnMonster() {
  const r = curRoom(), s = S.chase.side;
  const z = r.Z(BURST_D), x = s * (MW / 2 - 0.4);
  const dir = new THREE.Vector3(-s, 0, 0);
  monster.spawn(new THREE.Vector3(x, 0, z), dir);
  breach(r.group, s * (MW / 2 - 0.01), UP + 1.9, z, -s * Math.PI / 2);
  fx.rockfall(x - s * 1.2, z, 2.5, 2.5, 30, { y: UP + 3, burst: 3, dir });
  fx.puff(x, UP + 1, z, 60, 1.5);
  audio.burst();
  setTimeout(() => audio.roar(), 250);
  player.addTrauma(0.55 * gripK());
  ui.flash(0.25);
}

// Through the open door into the next corridor's landing.
function enterNext() {
  const prevIdx = S.room, prev = curRoom();
  if (prevIdx === COUNT - 1) { enterArena(); return; }
  S.room++;
  const next = gallery.ensure(S.room);
  prev.slamDoor();
  next.seal();
  audio.slam(); audio.collapse(false); audio.alarmStop();
  audio.setTension(0); audio.setProximity(0);
  ui.tension(0); ui.chase(false);
  fx.rockfall(0, next.z0 - 0.45, ROOM.DOOR_W + 1, 0.6, 26, { y: UP + 4.5, big: 0.4 });
  player.addTrauma(0.7);
  ui.flash(0.2);
  if (monster.state !== 'hidden' && monster.headPos.z < prev.z1 + 4) { monster.pin(); audio.roar(0.5); }
  S.chase = null; S.upper = false; S.hasKey = false; S.msg = {};
  S.hunt = { t: 0, next: 50 };
  player.drainMul = 1;
  tools();
  gallery.alarm.intensity = 0; gallery.flicker = 0;
  gallery.focus(S.room);
  ui.setRoom(S.room);
  objectives();
  S.dreadT = 25 + Math.random() * 15;
  const idx = S.room;
  setTimeout(() => { if (S.phase === 'play' && S.room === idx && !S.chase) say([corridorLine(idx)]); }, 1700);
  atmos.setOutdoor(false);
  setTimeout(() => {
    monster.hide();
    gallery.disposeRoom(prevIdx);
    const nr = gallery.ensure(S.room + 1);
    if (S.xray) nr?.setXray?.(true);
    gallery.updatePCs(ui.discovered.size, ui.allExhibits.length);
  }, 900);
}

// ---------- Final hall ----------
function enterArena() {
  const prev = curRoom(), A = gallery.ensure(COUNT);
  S.room = COUNT;
  prev.slamDoor();
  A.seal();
  audio.slam(); audio.collapse(false); audio.alarmStop();
  audio.setTension(0.3); audio.setProximity(0);
  ui.tension(0); ui.chase(false);
  fx.rockfall(0, A.z0 - 0.45, ROOM.DOOR_W + 1, 0.6, 26, { y: UP + 4.5, big: 0.4 });
  player.addTrauma(0.7);
  ui.flash(0.2);
  if (monster.state !== 'hidden') { monster.pin(); audio.roar(0.5); }
  S.chase = null; S.upper = false; S.hasKey = false;
  tools();
  gallery.alarm.intensity = 0; gallery.flicker = 0;
  gallery.focus(COUNT);
  ui.setRoom(COUNT);
  setTimeout(() => { monster.hide(); gallery.disposeRoom(COUNT - 1); gallery.ensure(COUNT + 1); }, 900);
  player.drainMul = 1;
  teacher.show(false);
  S.arena = 'intro';
  objectives();
  setTimeout(arenaIntro, 1300);
}
function arenaIntro() {
  if (S.phase !== 'play' || S.arena !== 'intro') return;
  talk(STORY.arena.slice(0, 2), {
    via: 'cctv',
    onLine: (i) => { if (i === 1) awakenAbilities(); },
    onDone: () => startFight(false),
  });
}
// Everything learnt by dissection becomes a scientific ability, revealed now for the first time.
function awakenAbilities() {
  S.awake = true;
  ui.renderAbilities(S.powers);
  ui.fightHUD(true);
  ui.boss(1); ui.hp(1);
  audio.power();
  ui.flash(0.15);
  player.drainMul = S.powers.grip ? 0.6 : 1;
  POWER_ORDER.forEach((t, i) => setTimeout(() => ui.pulseAbility(t), 300 + i * 140));
}
function startFight(retry) {
  const A = gallery.arena;
  S.arena = 'fight';
  S.fight = { hp: PLAYER.HP, sinceHit: 9, toughUsed: false, bit: false, tipT: 8, retry, sac: null };
  S.cue = newCues();
  S.cd = { shell: 0, dash: 0 };
  // It smashes through the side wall of the hall, opposite you.
  const s = player.pos.x > 0 ? -1 : 1, z = A.Z(16);
  const pos = new THREE.Vector3(s * (ARENA.W / 2 - 0.6), 0, z), dir = new THREE.Vector3(-s, 0, 0);
  monster.spawn(pos, dir);
  breach(A.group, s * (ARENA.W / 2 - 0.01), 2.0, z, -s * Math.PI / 2);
  fx.rockfall(pos.x - s * 1.2, z, 3, 3, 34, { y: 4, burst: 3.5, dir });
  fx.puff(pos.x, 1, z, 70, 2);
  audio.burst();
  setTimeout(() => audio.roar(), 250);
  audio.alarmRing(1.6);
  audio.setTension(1);
  player.addTrauma(0.6 * gripK());
  ui.flash(0.25);
  ui.boss(1); ui.hp(1);
  teacher.show(false);
  A.openService(false);
  if (!retry) {
    ui.message(STORY.messages.arena, true);
    setTimeout(() => { if (S.fight && !S.fight.sac && S.phase === 'play' && !S.talk) talk(STORY.arena.slice(2), { via: 'cctv', skip: false, urgent: true }); }, 2600);
  }
  objectives();
}
function senseCue() {
  _toM.subVectors(monster.headPos, player.pos); _toM.y = 0;
  const f = Math.hypot(_toM.x, _toM.z) || 1;
  const ahead = (_toM.x * -Math.sin(player.yaw) + _toM.z * -Math.cos(player.yaw)) / f;
  const side = (_toM.x * Math.cos(player.yaw) + _toM.z * -Math.sin(player.yaw)) / f;
  ui.sense(Math.atan2(side, ahead) * 180 / Math.PI);
  audio.senseThrum(1, clamp(side, -1, 1));
  ui.pulseAbility('sense');
  player.addTrauma(0.1);
}
function onMonsterEvent(ev) {
  _toM.subVectors(monster.headPos, player.pos);
  const pan = clamp((_toM.x * Math.cos(player.yaw) - _toM.z * Math.sin(player.yaw)) / Math.max(1, _toM.length()), -1, 1);
  if (ev === 'windup') { audio.windup(pan); if (S.powers.sense) senseCue(); if (Math.random() < 0.35) tip(1); }
  else if (ev === 'lunge') audio.growl(1, pan);
  else if (ev === 'crash') {
    audio.collapseAt(0, 0.5); audio.monsterHurt(0.6);
    fx.puff(monster.headPos.x, 1.2, monster.headPos.z, 30, 0.8);
    player.addTrauma(0.3 * gripK());
    tip(3);
  } else if (ev === 'grab') {          // it seizes the teacher: his cane jammed in its jaws
    const F = S.fight; if (!F?.sac) return;
    F.sac.stage = 'hold'; F.sac.t = 0; F.sac.nag = 4.5;
    teacher.walk = null; teacher.hold = 'brace';
    audio.bite(); audio.cry();
    player.addTrauma(0.5 * gripK()); ui.flash(0.2);
    S.slowT = 0.8; audio.slowmo(true);
    S.talk = null; S.talkQ.length = 0;
    talk([STORY.sacrifice.grab], { via: 'live', skip: false, urgent: true });
    objectives();
  } else if (ev === 'dying') {
    S.slowT = 1.3; audio.slowmo(true); audio.monsterDie();
    ui.flash(0.3);
    ui.boss(0, true);
    if (S.fight?.sac) { S.fight.sac.stage = 'down'; setTimeout(crushTeacher, 900); }
  } else if (ev === 'dead') setTimeout(startDeathScene, 900);
}
function bitePlayer() {
  const F = S.fight;
  audio.bite();
  if (player.dashT > 0 || grapple.pulling) { audio.swish(-pan()); return; } // dodged through the charge
  if (S.powers.shell && S.cd.shell <= 0) {
    S.cd.shell = cdMax('shell');
    audio.shield(); ui.flash(0.35); ui.pulseAbility('shell');
    player.addTrauma(0.35 * gripK());
    knockFromMonster(4);
    return;
  }
  let dmg = FIGHT.BITE * (S.powers.tough ? POWERS.TOUGH_DMG : 1);
  if (F.hp - dmg <= 0 && S.powers.tough && !F.toughUsed) { F.toughUsed = true; dmg = F.hp - 1; ui.pulseAbility('tough'); }
  F.hp -= dmg; F.sinceHit = 0;
  audio.hurt(); ui.hurtFlash(0.85); vm.hit();
  player.addTrauma(0.8 * gripK());
  knockFromMonster(9);
  if (F.hp <= 0) { die(); return; }
  tip(4);
}
const pan = () => clamp(((monster.headPos.x - player.pos.x) * Math.cos(player.yaw) - (monster.headPos.z - player.pos.z) * Math.sin(player.yaw)) / 4, -1, 1);
function knockFromMonster(force) {
  const dx = player.pos.x - monster.headPos.x, dz = player.pos.z - monster.headPos.z, l = Math.hypot(dx, dz) || 1;
  player.knock((dx / l) * force * gripK(), (dz / l) * force * gripK());
}
function tryDash() {
  if (!S.powers.dash || S.cd.dash > 0 || grapple.active) return;
  S.cd.dash = cdMax('dash');
  player.dodge(POWERS.DASH_TIME);
  audio.dash(); ui.pulseAbility('dash'); ui.flash(0.06);
}

// ---------- Knife ----------
function sparks(p) { fx.puff(p.x, Math.max(0.2, p.y - 0.6), p.z, 8, 0.25); }
function knifeSlash() {
  if (!S.hasTools || S.slashCD > 0 || grapple.active) return;
  S.slashCD = KNIFE.CD;
  vm.slash(); audio.swish();
  if (!monster.alive) return;
  engine.camera.getWorldDirection(_fwd);
  const hit = monster.hitTest(engine.camera.position, _fwd, KNIFE.RANGE, KNIFE.ARC);
  if (!hit) return;
  if (S.fight) fightHit(hit); else chaseParry(hit);
}
// Corridor chase: a well-timed cut on the head makes it recoil (short stun, long recharge).
function chaseParry(hit) {
  if (monster.state !== 'chase' || S.parryCD > 0) { audio.hitShell(); vm.hit(); return; }
  S.parryCD = KNIFE.PARRY_CD;
  monster.stun(KNIFE.PARRY_STUN);
  audio.parry(); audio.monsterHurt(0.7); vm.hit();
  ui.flash(0.12); player.addTrauma(0.25);
  sparks(hit.point);
}
function fightHit(hit) {
  const F = S.fight;
  if (monster.state === 'lunge' && hit.seg === 0) { // parry: blade meets the head mid-charge
    monster.stun(FIGHT.PARRY_STUN);
    S.stats.parries++;
    F.bit = true;
    audio.parry(); audio.monsterHurt(0.8); vm.hit();
    ui.flash(0.18); player.addTrauma(0.3 * gripK());
    sparks(hit.point);
    tip(3);
    return;
  }
  const stunned = monster.state === 'stunned';
  let dmg = monster.state === 'grapple'
    ? FIGHT.HIT * FIGHT.SAC_MUL * (S.powers.eye ? POWERS.EYE_DMG : 1)
    : FIGHT.HIT * (hit.weak ? 1.25 : 0.35) * (stunned ? 1.6 : 1) * (hit.weak && S.powers.eye ? POWERS.EYE_DMG : 1);
  if (!F.sac) dmg = Math.min(dmg, Math.max(0, monster.hp - monster.maxHp * 0.15)); // it lives until he comes
  const hp = monster.hurt(dmg);
  S.stats.hits++;
  ui.boss(hp / monster.maxHp, true);
  if (hit.weak) { audio.stab(true); if (hp > 0) audio.monsterHurt(0.45); } else { audio.hitShell(); sparks(hit.point); }
  vm.hit();
  player.addTrauma(0.08);
}

// ---------- The teacher's sacrifice ----------
// Its health is low: Professor Youssef bursts in through the service door with his lantern and draws
// it onto himself. It charges him and seizes him; he jams his cane into its jaws and holds it there,
// rearing, its soft underside exposed: the opening for the killing blow.
function startSacrifice() {
  const A = gallery.arena, F = S.fight, sd = A.serviceDoor;
  F.sac = { stage: 'enter', t: 0, nag: 4.5, ni: 0 };
  stopTalk();
  A.openService(true);
  audio.metalHit(0, 0.4); audio.slam();
  teacher.show(true);
  teacher.place(sd.out.x, 0, sd.out.z, Math.PI / 2);
  teacher.hold = 'lantern';
  teacher.walkTo(sd.pos.x, sd.pos.z, 3.2, () => teacher.walkTo(sd.pos.x + 3.2, sd.pos.z, 3.6));
  setTimeout(() => { if (S.fight === F && F.sac.stage === 'enter') talk([STORY.sacrifice.enter], { via: 'live', skip: false, urgent: true }); }, 450);
  setTimeout(() => {
    if (S.fight !== F || F.sac.stage !== 'enter' || !monster.alive) return;
    F.sac.stage = 'lure';
    monster.lure(teacher.pos);
    audio.roar(0.9); player.addTrauma(0.3 * gripK());
  }, 1700);
  objectives();
}
function updateSacrifice(dt) {
  const sac = S.fight.sac;
  sac.t += dt;
  if (sac.stage !== 'hold') return;
  monster.weakGlow = 1;
  teacher.yaw = Math.atan2(monster.headPos.x - teacher.pos.x, monster.headPos.z - teacher.pos.z);
  sac.nag -= dt;
  if (sac.nag <= 0 && !S.talk) { sac.nag = 5; talk([{ text: STORY.sacrifice.nag[sac.ni++ % STORY.sacrifice.nag.length], dur: 2.2 }], { via: 'live', skip: false, urgent: true }); }
}
// The dying monster's head comes down on him.
function crushTeacher() {
  if (!teacher.visible || teacher.fallT >= 0) return;
  const side = Math.sign(teacher.pos.x - monster.headPos.x) || 1;
  teacher.fall(side);
  audio.bodyFall(); audio.collapseAt(0.1, 0.5);
  fx.puff(teacher.pos.x, 0.5, teacher.pos.z, 60, 1.6);
  player.addTrauma(0.6); ui.flash(0.25);
}
function startDeathScene() {
  const A = gallery.arena;
  if (!A || S.arena !== 'fight') return;
  S.arena = 'death';
  crushTeacher();
  ui.fightHUD(false);
  audio.setProximity(0); ui.tension(0);
  audio.rumble(0.8, 3); audio.collapseAt(0.2, 0.6);
  player.addTrauma(0.4);
  gallery.flicker = 0.7;
  fx.addZone({ rate: 4, w: 20, x: () => (Math.random() - 0.5) * 20, z: () => A.Z(10 + Math.random() * 20) });
  objectives();
  setTimeout(deathLines, 1800);
}
function deathLines() {
  if (S.arena !== 'death') return;
  const lines = STORY.death;
  talk(lines, {
    via: 'live',
    onLine: (i) => { if (i === lines.length - 1) teacher.dim(); },
    onDone: violentCollapse,
  });
}
// Then the building gives way: a violent collapse, the roof comes down where he lies, the exit opens.
function violentCollapse() {
  if (S.arena !== 'death') return;
  const A = gallery.arena, p = teacher.pos;
  audio.bigCollapse(5); audio.rumble(1, 4); audio.beamCrash();
  player.addTrauma(1); ui.flash(0.35); gallery.flicker = 1;
  A.dropBeam(p.x + 1.2, p.z - 0.8);
  fx.rockfall(p.x, p.z, 5, 5, 40, { y: 11, big: 0.6 });
  fx.puff(p.x, 1, p.z, 120, 3);
  setTimeout(openExit, 1300);
}
function openExit() {
  const A = gallery.arena;
  S.arena = 'escape';
  player.lockMove = false;
  A.openDoor(true);
  audio.doorOpen(); audio.alarmStart(2);
  fx.addZone({ rate: 12, w: 24, x: () => (Math.random() - 0.5) * 24, z: () => A.Z(4 + Math.random() * 26) });
  S.quakeT = 0.5;
  objectives();
}
function updateEscape(dt) {
  S.quakeT -= dt;
  if (S.quakeT <= 0) { S.quakeT = 1.5 + Math.random() * 1.2; audio.collapseAt(0, 0.6); player.addTrauma(0.35 * gripK()); gallery.flicker = 0.95; }
  else gallery.flicker = Math.max(0.3, gallery.flicker - dt * 0.8);
}

// ---------- Closing cinematic: out of the door, turn back, crane up over the collapsing gallery ----------
function startOutro() {
  const ext = gallery.ensure(COUNT + 1);
  S.arena = null;
  S.room = COUNT + 1;
  S.fight = null;
  gallery.current = COUNT + 1;
  goOutdoor(ext);
  ext.startCollapse();
  teacher.show(false);
  monster.hide();
  fx.collapseZones.length = 0;
  audio.alarmStop(); audio.bigCollapse(9.5); audio.setProximity(0);
  stopTalk();
  ui.letterbox(true); ui.subtitle(null); ui.hint(null); ui.chase(false);
  vm.hide();
  if (player.flashOn) { player.toggleFlash(); ui.chips(false, S.xray); }
  player.enabled = false;
  gallery.alarm.color.setHex(0xff7a2a);
  S.cine = { t: 0, from: player.pos.clone(), gy: player.gy, shake: 0.6, next: 0, cam: engine.camera.position.clone(), faded: false };
  ui.setRoom(COUNT + 1);
  objectives();
}
const CRASH_T = [0.5, 1.7, 3.0, 4.3, 5.4, 6.6, 7.7, 8.6];
const _cp = new THREE.Vector3(), _ct = new THREE.Vector3(), _ca = new THREE.Vector3(), _cb = new THREE.Vector3();
const ease = (x) => x * x * (3 - 2 * x);
function updateCine(dt) {
  const C = S.cine, ext = gallery.exterior, cam = engine.camera, z0 = ext.z, t = (C.t += dt);
  const F = _ct.set(0, 7.5, z0 + 1);                         // facade centre (look target)
  if (t < 2.4) {                                               // run out across the plaza
    const k = ease(t / 2.4);
    _cp.set(C.from.x * (1 - k), C.gy + PLAYER.EYE - k * 0.05 + Math.abs(Math.sin(t * 9)) * 0.05, C.from.z - k * 10);
    _ca.set(_cp.x * 0.5, _cp.y, _cp.z - 6);
    cam.position.copy(_cp); cam.lookAt(_ca);
  } else if (t < 4.0) {                                        // turn back toward the gallery
    const k = ease((t - 2.4) / 1.6);
    _cp.set(0, PLAYER.EYE + 0.1 + k * 0.3, z0 - 1.2 - 10 - k * 3);
    _ca.set(0, _cp.y, _cp.z - 6).lerp(F, k);
    cam.position.copy(_cp); cam.lookAt(_ca);
  } else {                                                     // crane up and away, slow orbit
    const k = ease(Math.min(1, (t - 4.0) / 6.2));
    _cp.set(Math.sin(k * 1.2) * 7, PLAYER.EYE + 0.4 + k * 7.5, z0 - 14.2 - k * 18);
    cam.position.copy(_cp); cam.lookAt(_cb.set(0, 7.5 - k * 2, z0 + 1));
  }
  // Shake + debris + dust + fire flicker on the beats of the collapse.
  if (C.next < CRASH_T.length && t >= CRASH_T[C.next]) {
    C.next++;
    const x = (Math.random() - 0.5) * 24;
    fx.rockfall(x, z0 - 1.5, 9, 2, 28, { y: 13 + Math.random() * 4, big: 0.8, burst: 2.5, dir: new THREE.Vector3(0, 0, -1) });
    fx.puff(x, 2, z0 - 2.5, 80, 5);
    C.shake = Math.min(1, C.shake + 0.55);
    if (C.next % 2) audio.collapseAt(0, 0.8);
  }
  C.shake = Math.max(0, C.shake - dt * 0.9);
  const sh = C.shake * C.shake * (settings.shake ? 0.22 : 0.05);
  cam.position.x += (Math.random() - 0.5) * sh; cam.position.y += (Math.random() - 0.5) * sh;
  cam.fov += (62 - cam.fov) * Math.min(1, dt * 1.5); cam.updateProjectionMatrix();
  const fl = 0.6 + 0.4 * Math.sin(t * 17) * Math.sin(t * 7.3 + 1);
  gallery.alarm.position.set(Math.sin(t * 0.7) * 3, 4, z0 - 2);
  gallery.alarm.intensity = (38 + 30 * fl) * Math.min(1, t / 0.8);
  player.pos.set(cam.position.x, 0, cam.position.z);         // street lamps follow the camera
  if (t > 9.4 && !C.faded) { C.faded = true; ui.fade(1, 1.4); }
  if (t > 11) { S.cine = null; win(); }
}

// ---------- Death / retry / win ----------
function die() {
  S.phase = 'dead';
  S.stats.deaths++;
  player.enabled = false;
  grapple.cancel(player);
  stopTalk(); S.pending = null;
  audio.alarmStop(); audio.roar(1); audio.setTension(0); audio.setProximity(0); audio.slowmo(false);
  ui.tension(0); ui.chase(false); ui.flash(0.8);
  input.unlock();
  $('dead-msg').textContent = S.room < 0
    ? 'أمسك بك قبل أن تبلغ البوابة! ستبدأ المطاردة من جديد.'
    : S.room === COUNT
      ? 'سقطت في المواجهة. ستبدأ القتال من جديد بصحة كاملة. تذكّر: الأغشية بين حلقاته، والصدّ لحظة الانقضاض، والخطاف نحو الأعمدة.'
      : 'ستعود إلى الطابق العلوي أمام الباب، وتُخلط أسئلته من جديد. كل ما شرّحته واكتشفته يبقى معك.';
  ui.show('screen-dead');
  ui.modal = 'dead';
}
function retry() {
  ui.hide('screen-dead');
  ui.modal = null;
  monster.hide();
  fx.clear();
  S.chase = null; S.parryCD = 0; S.slashCD = 0; S.slowT = 0;
  player.lockMove = false; player.drainMul = S.awake && S.powers.grip ? 0.6 : 1;
  if (S.room < 0) {
    startApproach();
    S.phase = 'play'; player.enabled = true; input.lock();
    return;
  }
  if (S.room === COUNT) {
    const A = gallery.arena;
    player.spawn(0, A.Z(8), 0);
    teacher.show(false);
    S.phase = 'play'; player.enabled = true; input.lock();
    ui.fightHUD(true); ui.renderAbilities(S.powers);
    startFight(true);
    return;
  }
  const r = curRoom();
  r.closeDoorInstant();
  r.resetQuiz();
  gallery.alarm.intensity = 0; gallery.flicker = 0;
  player.spawn(0, r.Z(LAYOUT.LANDING_D), 0);
  S.upper = true;
  S.phase = 'play';
  player.enabled = true;
  objectives();
  input.lock();
}
function win() {
  S.phase = 'win';
  player.enabled = false;
  input.unlock();
  ui.letterbox(false);
  ui.fade(0.55, 1.5);
  const secs = Math.round((performance.now() - S.stats.start) / 1000);
  const acc = S.stats.answered ? Math.round((S.stats.firstTry / S.stats.answered) * 100) : 100;
  ui.winSummary({
    time: `${toAr(Math.floor(secs / 60))}:${toAr(String(secs % 60).padStart(2, '0'))}`,
    acc, deaths: S.stats.deaths, answered: S.stats.answered,
    found: ui.discovered.size, total: ui.allExhibits.length,
    dissected: S.stats.dissected, abilities: S.abilities,
    fight: { hits: S.stats.hits, parries: S.stats.parries },
    memorial: STORY.memorial,
  });
  ui.show('screen-win');
  ui.modal = 'win';
}

// ---------- Per-frame ----------
function hintFor(it) {
  switch (it.type) {
    case 'exhibit': {
      const ex = it.exhibit, ok = ex.viewed ? ' ✓' : '';
      return it.board ? `📋 اقرأ الشرح: ${ex.def.name}${ok}` : `${ex.dissectable ? '🔪 شرّح' : '🖱️ افحص'}: ${ex.def.name}${ok}`;
    }
    case 'key': return it.room.keyState === 'shown' ? '🔑 خذ المفتاح' : null;
    case 'terminal': return it.room.quizState === 'solved' ? '✔ تم الحل' : '🖱️ لوحة أسئلة الباب';
    case 'door': return it.room.arena || it.room.doorState !== 'locked' ? null : '🖱️ أجب عن أسئلة اللوحة لفتح الباب';
    case 'pc': return '🖥️ قاعدة بيانات المفصليات';
    case 'secret': return {
      curtain: '🔦 الستارة تتحرك… خلفها فراغ. انقر لإزاحتها',
      painting: '🔦 اللوحة ليست مثبتة بالجدار… انقر لدفعها',
      shelf: '🔦 آثار جرّ على الأرض… انقر لدفع الخزانة',
    }[it.secret.kind] || null;
    default: return null;
  }
}
function updateHover() {
  hover = null; aimAnchor = null;
  if (!input.locked || ui.modal || S.room < 0 || S.cine || S.pending) { ui.hint(null); return; }
  raycaster.setFromCamera(center, engine.camera);
  raycaster.far = PLAYER.REACH;
  // A disguised entrance only gives itself away under the torch.
  const hit = raycaster.intersectObjects(gallery.hits(), false).find((h) => player.flashOn || h.object.userData.interact?.type !== 'secret');
  if (hit) { hover = hit.object; ui.hint(hintFor(hover.userData.interact)); return; }
  if (S.hasTools && !grapple.active) {
    raycaster.far = HOOK.RANGE;
    const ah = raycaster.intersectObjects(gallery.anchors(), false)[0];
    if (ah) {
      const A = ah.object.userData.anchor;
      if (!A.room.arena && S.upper) { ui.hint(null); return; }
      if (!A.ready()) ui.hint('🔒 المرساة مقفلة: خذ المفتاح أولاً');
      else if (!A.canFire(player.pos)) ui.hint('🪝 اقترب من الحلقة');
      else { aimAnchor = ah.object; ui.hint('🪝 انقر لإطلاق الخطاف'); }
      return;
    }
  }
  ui.hint(null);
}

// Spatial cues shared by chases and the fight: skitter, growls, heartbeat, footfall tremor, failing lights.
function cues(dt, dist) {
  const c = S.cue;
  _toM.subVectors(monster.headPos, player.pos); _toM.y = 0;
  _right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const p = clamp(_toM.dot(_right) / Math.max(1, dist), -1, 1);
  const tk = clamp(1 - (dist - MONSTER.CATCH) / 15, 0, 1);
  c.growlT -= dt;
  if (c.growlT <= 0 && dist < 16 && monster.alive) { c.growlT = 2.5 + Math.random() * 3.5; audio.growl(tk, p); }
  c.skitterT -= dt;
  if (c.skitterT <= 0) { c.skitterT = 0.09; audio.skitter(monster.speed, dist, p); }
  c.beatT -= dt;
  if (c.beatT <= 0 && dist < 14 && monster.alive) { c.beatT = clamp(dist / 14, 0.35, 1) * 0.95; audio.heartbeat(clamp(1.2 - dist / 14, 0.3, 1)); }
  const steps = monster.footfalls - c.ff;
  c.ff = monster.footfalls;
  if (steps > 0 && dist < 10) player.addTrauma(Math.min(0.05, steps * 0.01) * (1 - dist / 10) * gripK());
  if (dist < 6 && monster.alive) player.addTrauma(dt * 0.5 * gripK());
  c.buzzT -= dt;
  if (gallery.flicker > 0.45 && c.buzzT <= 0) { c.buzzT = 0.35 + Math.random() * 0.7; audio.lightBuzz(gallery.flicker); }
}

function updateChase(dt) {
  const c = S.chase;
  if (!c) return;
  c.t += dt;
  const delay = c.opening ? MONSTER.OPENING_DELAY : MONSTER.SPAWN_DELAY;
  if (!c.opening) {
    gallery.alarm.intensity = (Math.sin(c.t * 7) > 0 ? 26 : 3) * clamp(c.t / 1.2, 0.15, 1);
    if (!c.spawned) {
      // Before it breaks through: the wall cracks, dust trickles, the floor trembles, the lights stutter.
      gallery.flicker = clamp(c.t / delay, 0, 1) * 0.85;
      if (c.t > 0.25 && !c.cracked) {
        c.cracked = true;
        const r = curRoom();
        audio.crack(c.side * 0.8); audio.rumble(0.7, 1.4);
        fx.puff(c.side * (MW / 2 - 0.4), UP + 2.4, r.Z(BURST_D), 26, 0.6);
        player.addTrauma(0.22 * gripK());
      }
    }
  }
  if (!c.spawned && c.t > delay) { c.spawned = true; c.opening ? spawnOpeningMonster() : spawnMonster(); }
  if (!c.spawned) return;
  const dist = monster.update(dt, player.pos, colliders(), player.vel);
  if (monster.state === 'chase' && !monster.disabled && dist < MONSTER.CATCH) {
    if (c.grace) graceBite(c);
    else { die(); return; }
  }
  const tk = clamp(1 - (dist - MONSTER.CATCH) / 15, 0, 1);
  ui.tension(monster.disabled ? tk * 0.4 : tk);
  audio.setProximity(tk);
  audio.alarmLevel(0.4 + tk * 0.6);
  if (!c.opening) gallery.flicker = Math.max(0.15, tk);
  cues(dt, dist);
}

function updateFight(dt) {
  const F = S.fight;
  if (!F) return;
  if (monster.state === 'chase') monster.startFight(); // after the burst and the roar
  const dist = monster.update(dt, player.pos, colliders(), player.vel);
  for (const ev of monster.events.splice(0)) onMonsterEvent(ev);
  if (S.phase !== 'play' || S.fight !== F) return;
  monster.weakGlow = S.powers.eye ? 1 : 0;
  if (!F.sac && monster.alive && monster.hp <= monster.maxHp * FIGHT.SAC_AT && monster.state !== 'lunge' && monster.state !== 'windup') startSacrifice();
  if (F.sac) updateSacrifice(dt);
  if (monster.state === 'lunge') { if (!F.bit && dist < 1.75) { F.bit = true; bitePlayer(); if (S.phase !== 'play') return; } }
  else F.bit = false;
  F.sinceHit += dt;
  if (F.sinceHit > FIGHT.REGEN_DELAY && F.hp < PLAYER.HP) F.hp = Math.min(PLAYER.HP, F.hp + FIGHT.REGEN * dt);
  ui.hp(F.hp / PLAYER.HP);
  for (const k of ['shell', 'dash']) if (S.cd[k] > 0) { S.cd[k] = Math.max(0, S.cd[k] - dt); if (S.cd[k] === 0 && S.arena === 'fight') { audio.ready(); ui.pulseAbility(k); } }
  updateAbilityHUD();
  const alive = monster.alive, tk = alive ? clamp(1 - (dist - 1.5) / 12, 0, 1) : 0;
  ui.tension(tk * 0.8);
  audio.setProximity(tk);
  if (alive) {
    gallery.flicker = tk * 0.5;
    cues(dt, dist);
    F.tipT -= dt;
    if (F.tipT <= 0) { F.tipT = 10 + Math.random() * 6; tip(Math.random() < 0.55 ? 0 : 2); }
  }
}
function updateAbilityHUD() {
  const st = {};
  for (const type of POWER_ORDER) {
    const lv = S.powers[type];
    if (!lv) { st[type] = { k: 0, text: '—' }; continue; }
    if (type === 'shell' || type === 'dash') {
      const k = S.cd[type] > 0 ? Math.min(1, S.cd[type] / cdMax(type)) : 0;
      st[type] = { k, text: k > 0 ? `${toAr(Math.ceil(S.cd[type]))} ث` : type === 'dash' ? 'Shift ×٢' : 'جاهز' };
    } else if (type === 'tough') st[type] = { k: 0, text: S.fight?.toughUsed ? 'استُهلكت' : 'مفعّلة' };
    else st[type] = { k: 0, text: 'مفعّلة' };
  }
  ui.updateAbilities(st);
}

// Calm exploration still feels watched: distant thuds through the walls, a brief stutter of the lights.
function updateDread(dt) {
  S.dreadT -= dt;
  if (S.dreadT <= 0) {
    S.dreadT = 26 + Math.random() * 22;
    audio.distant((Math.random() - 0.5) * 1.6);
    player.addTrauma(0.06);
    S.flickT = 0.7;
  }
  if (S.flickT > 0) { S.flickT -= dt; gallery.flicker = S.flickT > 0 ? 0.55 : 0; }
}

function updatePlay(dt, t) {
  S.slashCD = Math.max(0, S.slashCD - dt);
  S.parryCD = Math.max(0, S.parryCD - dt);
  S.tipCD = Math.max(0, S.tipCD - dt);
  grapple.update(dt, player, engine.camera);
  if (S.cine) { updateCine(dt); return; }
  player.update(dt, colliders());
  ui.stamina(player.staminaK, player.exhausted, player.dashT > 0);
  updateHover();
  updateTalk(dt);
  if (S.pending) {
    S.pending.t -= dt;
    if (S.look) updateLookAt(dt * 1.5);
    if (S.pending.t <= 0) { const p = S.pending; S.pending = null; openDissection(p.ex, p.r); return; }
  }
  const r = curRoom();
  if (S.room < 0) { if (player.pos.z < -1.5) enterGallery(); }
  else if (S.room < COUNT) {
    if (r && (r.doorState === 'open' || r.doorState === 'opening') && player.pos.z < r.z1 - 1.2) enterNext();
    else {
      if (!S.chase) updateDread(dt);
      updateHunt(dt);
    }
  } else if (S.room === COUNT && S.arena === 'escape') {
    updateEscape(dt);
    if (player.pos.z < gallery.arena.z1 - 1.0) { startOutro(); return; }
  }
  updateChase(dt);
  updateFight(dt);
}

// Title backdrop: slow drift through the vestibule toward the first corridor.
function updateTitle(t) {
  const cam = engine.camera;
  cam.position.set(Math.sin(t * 0.12) * 2.2, 1.8, -2.6 + Math.cos(t * 0.09) * 1.2);
  cam.lookAt(Math.sin(t * 0.12 + 1.5) * 1.2, 1.7, -13);
}

const vmLight = { hemi: gallery.hemi, env: null, envIntensity: 1, flashOn: true, outdoor: false, amb: 1 };

// ---------- Loop ----------
const timer = new THREE.Timer();
timer.connect(document);
let fpsAcc = 0, fpsFrames = 0, lowFps = 0, suggested = false;
engine.renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.05);
  const t = timer.getElapsed();
  const simulate = S.phase === 'play' && !ui.modal;
  let sdt = dt;
  if (S.slowT > 0) { // slow motion on the killing blow
    if (simulate) S.slowT = Math.max(0, S.slowT - dt);
    sdt = dt * 0.3;
    if (S.slowT === 0) audio.slowmo(false);
  }
  if (S.phase === 'title' || S.phase === 'boot') updateTitle(t);
  if (simulate) updatePlay(sdt, t);
  else if (S.look && ui.modal === 'info') updateLookAt(dt);
  if (teacher.visible) {
    const sac = S.fight?.sac;
    teacher.lookAt(sac && sac.stage !== 'down' && monster.alive ? monster.head.position : engine.camera.position);
    teacher.update(simulate ? sdt : 0, t, groundAt);
  }
  // CCTV: the camera that sees you tracks you (its tally blinks while he talks); the feed animates.
  const rig = S.room <= COUNT ? gallery.rig() : null;
  if (rig) {
    rig.update(simulate || S.phase === 'title' ? sdt : 0, t, _pp.set(player.pos.x, player.gy, player.pos.z), !!(S.talk && S.talk.via === 'cctv'));
    if (rig.switched && ccOn) { const L = camLabel(); $('cc-cam').textContent = L; feed.setLabel(L); audio.servo(camPan()); }
  }
  if (pip.active) feed.update(dt, t);
  if (pip.ir && rig && irI >= 0) rig.viewFrom(irI, irCam);
  vm.lower(!!ui.modal && ui.modal !== 'info');
  vmLight.env = engine.scene.environment; vmLight.envIntensity = engine.scene.environmentIntensity;
  vmLight.flashOn = player.flashOn; vmLight.outdoor = !!engine.outdoor;
  vmLight.amb = engine.outdoor ? 1 : ambientAt(player.pos.x, player.pos.z);
  vm.update(dt, t, player, vmLight);
  gallery.casters = monster.state !== 'hidden' ? monster.segs : null;
  gallery.debris = fx.moving;
  gallery.update(simulate || S.phase === 'title' ? sdt : 0, t, player.pos);
  fx.update(simulate || S.phase === 'win' ? sdt : 0);
  engine.update(dt, t);
  atmos.update(dt, t);
  engine.render();
  fpsAcc += timer.getDelta() || dt; fpsFrames++;
  if (fpsAcc >= 1) {
    const fps = fpsFrames / fpsAcc;
    if (settings.fps) ui.fps(fps, engine.dpr);
    if (simulate) engine.adapt(fps);
    if (simulate && fps < 30 && settings.quality !== 'low') lowFps++; else lowFps = 0;
    if (lowFps >= 4 && !suggested) { suggested = true; ui.toast('الفريمات منخفضة: خفّض الجودة من ⚙️ الإعدادات', 4500); }
    fpsAcc = 0; fpsFrames = 0;
  }
});

// ---------- Input wiring (left click only: interact > hook > knife) ----------
input.on('click', () => {
  if (S.phase !== 'play') return;
  if (ui.modal === 'phone') { togglePhone(); return; }
  if (ui.modal) return;
  if (!input.locked) { lockPointer(); return; }
  if (S.cine) return;
  if (hover) { interact(); return; }
  if (S.talk?.skip && !aimAnchor) { skipLine(); return; }
  if (aimAnchor) { fireHook(aimAnchor); return; }
  knifeSlash();
});
function togglePhone() {
  if (S.phase !== 'play' || S.cine) return;
  if (ui.modal && ui.modal !== 'phone' && ui.modal !== 'pause') return;
  if (!ui.phoneOpen) {
    if (ui.modal === 'pause') ui.hide('screen-pause');
    ui.modal = 'phone';
    ui.togglePhone(true);
    input.unlock();
  } else {
    ui.togglePhone(false);
    ui.modal = null;
    lockPointer();
  }
}
input.on('key', (code) => {
  if (code === 'KeyM') toggleMute();
  if (code === 'KeyF') togglePhone();
  if (code === 'Escape' && ui.modal === 'phone') togglePhone();
  if (S.phase !== 'play' || ui.modal) return;
  if (code === 'KeyQ') { const on = player.toggleFlash(); audio.flashClick(on); ui.chips(on, S.xray); }
  if (code === 'KeyX' && S.room >= 0 && S.room < COUNT) setXray(!S.xray);
  if ((code === 'ShiftLeft' || code === 'ShiftRight') && S.arena === 'fight') { // double-tap Shift: dash
    const now = performance.now();
    if (now - S.lastShift < 300) { tryDash(); S.lastShift = 0; } else S.lastShift = now;
  }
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
$('btn-retry').onclick = retry;
$('btn-again').onclick = startGame;

if (DEBUG) {
  Object.assign(window, {
    __game: {
      engine, gallery, monster, player, teacher, vm, grapple, S, ui, fx, audio, LAYOUT, feed, pip,
      solveRoom, startGame, enterNext, enterGallery, enterArena, startFight, startDeathScene, startOutro, curRoom,
      startSacrifice, stopTalk, say, hint, needRoom, irOn, irOff, openSecret, irCam,
      grantAbility, setXray, revealKey, takeKey, giveTools, openPC, interactWith: (o) => { hover = o; interact(); },
    },
  });
}

boot();
