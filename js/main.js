// Game orchestrator: boot, state machine (title -> play -> dead/win), opening chase through the night
// street, the tools from the emergency case, Professor Youssef guiding you over the CCTV, corridor flow
// (side-room dissection -> the hidden key -> hook up to the upper floor -> quiz -> alarm + chase), the
// final hall (scientific abilities awaken, the fight, the teacher's sacrifice that opens the way to the
// killing blow), the violent collapse, the escape and the cinematic, phone, PC database, settings and the
// main loop. The monster is never announced in text: sound, floor tremor, failing lights and the alarm.
// Also: the entry cinematic (a film camera through the gallery, never the player's body), the corridor
// prowl (stealth: crouch with Ctrl, torch off, hide while it walks the hall), Professor Youssef's Arabic
// voice (Web Speech), the search for the key by hints, and the columns it smashes in the final hall.
import * as THREE from 'three';
import { Engine } from './engine.js';
import { Gallery, LAYOUT, setRunPlan, setDecayQuality, ENTRANCES } from './gallery.js';
import { loadRun, freshRun, saveRun, clearRun, generate } from './runplan.js';
import { CURRICULUM, SOURCE as CURRICULUM_SOURCE } from './curriculum.js';
import { Puzzles } from './puzzles.js';
import { ZONES, zoneOf } from './industry.js';
import { Atmos } from './atmos.js';
import { Monster } from './monster.js';
import { Creature, creatureFor } from './creatures.js';
import { CHAPTERS, CHAPTER_BY_ID, chapter, chapterId, setChapter, roomsOf, chapterCount, isCampaign, CAMPAIGN } from './chapters.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { FX } from './fx.js';
import { UI } from './ui.js';
import { ViewModel } from './viewmodel.js';
import { Grapple, Reach } from './hook.js';
import { Teacher } from './teacher.js';
import { Preview } from './preview.js';
import { Feed } from './cctv.js';
import { ambientAt } from './ambient.js';
import * as M from './materials.js';
import { ROOMS, POWER_ORDER, ABILITY_BY_EXHIBIT, ORGAN_GROUP, ORGAN_TEXT, STORY, TEACHER, groupFacts } from './content.js';
import { ROOM, ARENA, MONSTER, PLAYER, QUIZ, STORAGE_KEY, APPROACH, POWERS, HOOK, KNIFE, FIGHT, STEALTH } from './config.js';
import { shuffle, toAr, clamp } from './util.js';
import { BRAND, applyBrand } from './brand.js';
import { Voice, VOICE_TEST_LINE } from './voice.js';
import { SaveSlot } from './core/SaveManager.js';
import { AREAS, MAIN, areaOfChapter, isFirstArea, isUnlocked, currentArea, nextArea, mainProgress } from './world/Facility.js';
import { TouchControls, isTouchDevice } from './touch.js';

const $ = (id) => document.getElementById(id);
if (/[?&]voicetest\b/.test(location.search)) location.replace('./voicetest.html');
const DEBUG = new URLSearchParams(location.search).has('debug');
const { MW, UP, COUNT } = ROOM;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

applyBrand();

// ---------- Settings ----------
// Versioned slot (checksum + backup copy): a corrupted or half-written value no longer stops the game at
// boot; the settings of older builds (raw JSON under STORAGE_KEY) are imported once.
const SETTINGS_DEFAULTS = { quality: 'high', sens: 1, vol: 0.8, fps: false, shake: true, muted: false, bright: 1.15, voiceOn: true, vvol: 0.9, subs: true };
const settingsSlot = new SaveSlot('settings', { version: 1, defaults: SETTINGS_DEFAULTS, legacyKey: STORAGE_KEY, validate: (d) => d && typeof d === 'object' && !Array.isArray(d) });
const { data: settings, status: settingsStatus } = settingsSlot.load();
const saveSettings = () => settingsSlot.save(settings);
// Phones start on the light preset (changeable in the settings); computers keep high.
if (isTouchDevice() && (settingsStatus === 'empty' || settingsStatus === 'reset')) { settings.quality = 'low'; settings.bright = 1.3; }   // small screens read darker
if (settingsStatus === 'restored' || settingsStatus === 'reset') console.warn('[save] settings were unreadable:', settingsStatus);

// ---------- Core systems ----------
const engine = new Engine($('scene'));
const audio = new Audio();
// Professor Youssef speaks Arabic (فصحى): pre-recorded natural clips (audio/voice, rendered offline with an
// open Piper voice), the browser's Arabic system voice for any sentence not recorded, else subtitles only.
// Never an English voice reading Arabic. Own volume, own mute, optional subtitles, lip sync (Teacher.levelFn).
const voice = new Voice();
Teacher.levelFn = () => voice.level();
const input = new Input($('scene'));
const touch = isTouchDevice() ? new TouchControls(input) : null;   // phones / tablets
const ui = new UI(audio);
const puzzles = new Puzzles(ui);
const fx = new FX(engine.scene);
// The run plan (seeded doors, locks, puzzles, clues) must exist before any section is built.
const RUN = loadRun();
setRunPlan(RUN.plan);
if (DEBUG) console.info('[run] seed', RUN.seed, RUN.plan.fallback ? '(fallback plan)' : `(tries ${RUN.plan.tries})`);
const gallery = new Gallery(engine);
const arthro = new Monster(engine.scene);           // chapter 8 (the original campaign)
let monster = arthro;                               // the creature of the chapter being played
Creature.camera = engine.camera;                    // the observer freezes while this camera looks at it
const player = new Player(engine.camera, input, audio);
const vm = new ViewModel();                       // first-person hands: dissection knife + hook launcher
engine.setOverlay(vm.scene, vm.camera);
const grapple = new Grapple(engine.scene, vm, audio);   // right gauntlet: the hand on its cable (rings, levers)
const reach = new Reach(engine.scene, vm, audio);       // left gauntlet: the hand that fetches what you click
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
  setDecayQuality(engine.qualityName);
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
engine.brightness = settings.bright;
input.sensitivity = settings.sens;
audio.volume = settings.vol;
audio.muted = settings.muted;
voice.setVolume(settings.vvol);
voice.setMuted(settings.muted || !settings.voiceOn);
player.shakeScale = settings.shake ? 1 : 0;
ui.setMuteIcon(settings.muted);
$('fps').classList.toggle('hidden', !settings.fps);

// ---------- State ----------
const newStats = () => ({ answered: 0, firstTry: 0, deaths: 0, start: performance.now(), dissected: 0, hits: 0, parries: 0, hooks: 0 });
const noPowers = () => ({ shell: 0, sense: 0, dash: 0, grip: 0, eye: 0, tough: 0, silk: 0, acid: 0, camo: 0, glow: 0, regen: 0 });
const newCD = () => ({ shell: 0, dash: 0, glow: 0 });
const newCues = () => ({ growlT: 2, skitterT: 0, beatT: 0, ff: monster.footfalls, buzzT: 0 });
const S = {
  phase: 'boot',      // boot | title | play | dead | win
  room: 0,            // -1 street, 0..COUNT-1 corridors, COUNT final hall, COUNT+1 outside
  chase: null,        // corridor / street chase { t, spawned, opening, side, cracked }
  fight: null,        // final fight { hp, sinceHit, toughUsed, bit, tipT, retry }
  arena: null,        // final hall phase: intro | fight | death | escape
  cine: null,         // closing cinematic
  intro: null,        // entry cinematic (film camera through the gallery)
  prowl: null,        // corridor stealth: it walks the hall { mode, aware, lostT, chaseT, ... }
  prowlAt: 1e9,       // corridor time (S.hunt.t) at which it comes out
  prowlDone: true,    // already happened in this corridor (or not planned here)
  prowlDeath: false,  // caught during the prowl: retry from the start of the corridor
  keyHint: { i: 0, t: 0 }, // progressive hints once the drawer is open
  talk: null,         // dialogue runner (over the CCTV, or the teacher in person)
  talkQ: [],          // CCTV lines waiting behind the current one
  pending: null,      // knife cut playing before the dissection panel opens
  look: null,
  cue: newCues(),
  stats: newStats(),
  powers: noPowers(), // scientific abilities from dissection: stored silently, revealed in the final hall
  abilities: [],
  cd: newCD(),
  acidT: 0,           // formic acid in its wounds (s left)
  camo: false, camoT: 9, // camouflaged now / time since (ambush window)
  colsBroken: 0,
  crouchUI: false,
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
let hover = null, aimAnchor = null, aimLever = null;
const hoverPoint = new THREE.Vector3();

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
      ui.setObjectives([{ text: `${TEACHER} يشتّت الوحش!`, state: 'active' }, { text: 'اطعن صدره المكشوف بالمشرط الآن', state: 'active' }]);
      return;
    }
    const list = {
      intro: [{ text: `استمع إلى ${TEACHER} عبر الكاميرات`, state: 'active' }],
      fight: [{ text: 'اهزم المفصلي العملاق', state: 'active' }, { text: 'اطعن الأغشية بين حلقاته بالمشرط', state: '' }, { text: 'اضربه لحظة انقضاضه لتصدّه', state: '' }, gallery.arena?.anchors?.length ? { text: 'الزر الأيمن: الخطاف نحو حلقات الأعمدة', state: '' } : { text: 'الأعمدة المساعدة تتحطم: أنهِ القتال', state: '' }],
      death: [{ text: 'المعرض ينهار…', state: 'active' }],
      escape: [{ text: 'اخرج من باب المَخرج!', state: 'active' }],
    }[S.arena] || [];
    ui.setObjectives(list);
    return;
  }
  const r = curRoom(); if (!r) return;
  const v = r.viewedCount, n = r.exhibits.length, keyTaken = r.keyState === 'taken', solved = r.quizState === 'solved';
  const found = r.hidden.filter((h) => h.found).length, all = r.hidden.length;
  const gate = r.gate && (r.gateClosed || S.msg.gate) ? [{ text: 'افتح بوابة القاعة: اسحب رافعتها العالية باليد اليمنى (الزر الأيمن)', state: r.gateClosed ? 'active' : 'done' }] : [];
  ui.setObjectives([
    ...gate,
    { text: `🔦 ابحث عن الغرف المخفية في ${r.first ? 'القاعة' : 'الممر'} (${toAr(found)}/${toAr(all)})`, state: found === all ? 'done' : S.upper || r.gateClosed ? '' : 'active' },
    { text: `شرّح العينات واقرأ شروحاتها (${toAr(v)}/${toAr(n)})`, state: v === n ? 'done' : 'active' },
    { text: r.keyState === 'hidden' ? 'اقرأ كل الشروح ليتحرر قفل المفتاح' : 'ابحث بنفسك عن الدرج المفتوح في خزائن الغرف وخذ المفتاح', state: keyTaken ? 'done' : v === n ? 'active' : '' },
    { text: 'أطلق يدك اليمنى نحو الحلقة المعلقة (الزر الأيمن)', state: S.upper ? 'done' : keyTaken ? 'active' : '' },
    ...lockObjectives(r),
    { text: 'أجب عن أسئلة لوحة الباب', state: solved ? 'done' : S.upper && r.locksDone ? 'active' : '' },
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
    voice.stop();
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
  T.dur = line.dur ?? clamp(1.6 + line.text.length * 0.065, 2.6, 8.5);   // reading time (text only)
  T.t = 0; T.ended = false; T.endT = 0;
  const urgent = line.urgent ?? T.urgent;
  // Spoken in his Arabic voice when possible (the line then moves on when the voice ends); otherwise the
  // subtitle stays for its reading time with a short radio crackle over the CCTV.
  const idx = T.i;
  T.spoken = voice.speak(line.text, { urgent, onEnd: () => { if (S.talk === T && T.i === idx) { T.ended = true; T.endT = T.t; } } });
  const shown = T.spoken && !settings.subs ? '' : line.text;   // subtitles can be turned off while he speaks
  if (T.via === 'cctv') {
    ui.subtitle(`📹 ${TEACHER} · عبر كاميرات المراقبة`, shown, { skip: T.skip, urgent });
    ui.cctvTalk(true);
    feed.say(T.dur, urgent);
    if (!T.spoken) audio.radioTick(camPan());
  } else {
    ui.subtitle(TEACHER, shown, { skip: T.skip, urgent });
    if (teacher.visible && !teacher.dead) teacher.say(T.dur * 0.85);
  }
  T.onLine?.(T.i, line);
}
// A spoken line moves on a short beat after the voice finishes (capped, in case the speech engine never
// reports the end); a silent one after its reading time.
function updateTalk(dt) {
  const T = S.talk; if (!T) return;
  T.t += dt;
  if (T.spoken) { if ((T.ended && T.t > 0.8 && T.t - T.endT > 0.35) || T.t > T.dur * 2.2 + 2) nextLine(); }
  else if (T.t >= T.dur) nextLine();
}
function skipLine() { const T = S.talk; if (T && T.skip && T.t > 0.45) nextLine(); }
// A CCTV line queued behind whatever he is saying. During a chase he stays silent.
function say(lines, opts = {}) {
  if (S.chase || S.phase !== 'play') return;
  const o = { via: 'cctv', ...opts };
  if (S.talk) { S.talkQ.push({ lines, opts: o }); return; }
  talk(lines, o);
}
function stopTalk() { S.talk = null; S.talkQ.length = 0; voice.stop(); ui.subtitle(null); ui.cctvTalk(false); irOff(); cctvDown(0); }
function tip(i) {
  if (S.talk || S.tipCD > 0 || S.fight?.sac) return;
  S.tipCD = 6.5;
  talk([{ text: STORY.tips[i], dur: 2.4 }], { via: 'cctv', skip: false, urgent: true });
}

// ---------- CCTV: the watching camera, the feed window, the speaker ----------
function camLabel() {
  const n = toAr((irI >= 0 ? irI : gallery.rig()?.active ?? 0) + 1);
  if (S.room >= COUNT) return `القاعة الكبرى · كاميرا ${n}`;
  return S.room <= 0 ? `القاعة المركزية · كاميرا ${n}` : `الممر ${toAr(String(S.room + 1).padStart(2, '0'))} · كاميرا ${n}`;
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
  const hidden = [atmos.sky, ...atmos.shafts, monster.root, teacher.root, grapple.rope, grapple.head, reach.cable.mesh, reach.head].filter((o) => !o.visible);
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
  reach.snap();
  vm.hide();
  stopTalk();
  audio.alarmStop();
  audio.setProximity(0);
  audio.slowmo(false);
  ui.chase(false); ui.tension(0);
  ui.resetDiscoveries();
  if (ui.phoneOpen) ui.togglePhone(false);
  ui.fightHUD(false); ui.subtitle(null); ui.letterbox(false); ui.caption(null); ui.fade(0, 0.01);
  ui.stealth(0, null); ui.crouch(false);
  monster.groundAt = groundAt;
  Object.assign(S, {
    chase: null, fight: null, arena: null, cine: null, talk: null, pending: null, look: null, cue: newCues(),
    stats: newStats(), powers: noPowers(), abilities: [], cd: newCD(),
    hasTools: false, hasKey: false, upper: false, introDone: false, awake: false, hunt: { t: 0, next: 1e9 },
    slashCD: 0, parryCD: 0, slowT: 0, tipCD: 0, dreadT: 30, flickT: 0, msg: {},
    intro: null, prowl: null, prowlAt: 1e9, prowlDone: true, prowlDeath: false, keyHint: { i: 0, t: 0 },
    acidT: 0, camo: false, camoT: 9, colsBroken: 0, crouchUI: false,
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
  engine.prewarm(gallery.room(0)?.group);
  engine.prewarm(gallery.room(1)?.group);
  player.spawn(0, APPROACH.START_Z, 0);
  player.lockMove = false;
  S.chase = { t: 0, spawned: false, opening: true, grace: true };
  S.cue = newCues();
  audio.setTension(0.6);
  ui.setRoom(-1);
  objectives();
}

function startGame(entrance = S.entrance || 'front') {
  document.activeElement?.blur?.();   // Space must never press the focused start button again
  audio.init();
  audio.setMuted(settings.muted);
  ['screen-title', 'screen-pause', 'screen-dead', 'screen-win', 'screen-settings', 'screen-pc', 'screen-zones', 'screen-chapter-done'].forEach((id) => ui.hide(id));
  ui.modal = null;
  resetWorld();
  S.sideEntry = null;
  S.entrance = entrance;
  chProg().entrance = entrance; RUN.progress.entrance = entrance; saveRun(RUN);
  if (entrance === 'front') startApproach();
  else startSide(ENTRANCES[entrance].s);
  S.phase = 'play';
  ui.show('hud');
  player.enabled = true;
  input.lock();
}

// Side entrances (loading dock / maintenance tunnel): you start inside the facility, in the room beyond
// the vestibule wall; the street door is already sealed. Stepping into the vestibule starts the entry film.
function startSide(s) {
  monster.hide();
  fx.clear();
  S.chase = null;
  gallery.ensure(0); gallery.ensure(1); gallery.focus(0);
  gallery.updatePCs(ui.discovered.size, ui.allExhibits.length);
  const r0 = gallery.room(0);
  if (r0.sealed) { gallery.disposeRoom(0); gallery.ensure(0); gallery.focus(0); }
  gallery.room(0).seal();
  gallery.alarm.intensity = 0;
  S.room = 0;
  goIndoor(0);
  const sp = gallery.room(0).sideSpawn[s];
  player.spawn(sp.x, sp.z, sp.yaw);
  player.lockMove = false;
  S.sideEntry = { s };
  audio.setTension(0.25);
  ui.setRoom(0);
  objectives();
  engine.prewarm(gallery.room(0)?.group);
  engine.prewarm(gallery.room(1)?.group);
  setTimeout(() => { if (S.room >= 0) gallery.disposeFront(); }, 1200);
}
function updateSideEntry() {
  const r = gallery.room(0);
  if (!r) return;
  r.updateSideDoors?.(timerDt, player.pos.x, player.pos.z, audio);
  if (!S.sideEntry || S.introDone) return;
  if (Math.abs(player.pos.x) < LAYOUT.GX - 0.6) {
    S.introDone = true;
    audio.slam(); player.addTrauma(0.3); audio.alarmRing(1.0);
    setTimeout(() => { if (S.phase === 'play' && S.room === 0 && !S.intro) startEntryCine(); }, 750);
  }
}
let timerDt = 0;
// Progress of this run (saved with its seed): finished corridors, the last one reached, earned abilities.
// Per-chapter progress: RUN.progress.ch[id] = { done, last, complete, entrance, powers, abilities }.
function chProg(id = chapterId()) {
  const R = RUN.progress;
  R.ch = R.ch || {};
  if (!R.ch[CAMPAIGN] && (R.done || R.last)) R.ch[CAMPAIGN] = { done: R.done || [], last: R.last || 0, powers: R.powers, abilities: R.abilities, entrance: R.entrance };
  return (R.ch[id] = R.ch[id] || {});
}
// Each chapter has its own seeded layout of doors / locks / clues, derived from the run seed.
function planFor(id) { return id === CAMPAIGN ? RUN.plan : generate((RUN.seed + id * 2654435761) >>> 0); }
function useChapter(id) {
  const prev = monster;
  setChapter(id);
  setRunPlan(planFor(id));
  RUN.progress.chapter = id; saveRun(RUN);
  ui.setChapter();
  const C = chapter();
  monster = C.campaign ? arthro : (creatureFor(C.creature.type, engine.scene) || arthro);
  if (prev !== monster) prev.hide();
  monster.groundAt = groundAt;
  gallery.disposeAll({ keepFront: true });
  // Compile the creature's materials now (its first appearance must not hitch the chase).
  if (!monster._warm) { monster._warm = true; const v = monster.root.visible; monster.root.visible = true; engine.prewarm(monster.root).finally?.(() => { if (monster.state === 'hidden') monster.root.visible = false; }); if (!v && monster.state === 'hidden') setTimeout(() => { if (monster.state === 'hidden') monster.root.visible = false; }, 0); }
  return C;
}
function saveProgress(extra = {}) {
  const P = chProg();
  Object.assign(P, extra);
  P.powers = { ...S.powers };
  P.abilities = S.abilities.map((a) => a.id);
  saveRun(RUN);
}
function markDone(i) {
  const P = chProg();
  P.done = [...new Set([...(P.done || []), i])];
  P.last = Math.max(P.last || 0, Math.min(i + 1, chapterCount() - 1));
  saveProgress();
  refreshTitle();
}
function restoreAbilities() {
  const P = chProg();
  if (P.powers) Object.assign(S.powers, P.powers);
  if (P.abilities) {
    const all = roomsOf().flatMap((room) => room.exhibits);
    for (const id of P.abilities) { const def = all.find((e) => e.id === id); const ab = def && ABILITY_BY_EXHIBIT[id]; if (ab && !S.abilities.some((a) => a.id === id)) S.abilities.push({ ...ab, id, from: def.name }); }
  }
}
// Start (or come back to) any corridor directly: same run layout, its own locks and puzzles, earned
// abilities kept. Corridor 0 is the atrium: it goes through an entrance instead.
function startAtSection(i, { arrival = false } = {}) {
  if (i <= 0 && !arrival) { showEntrances(); return; }
  document.activeElement?.blur?.();
  audio.init(); audio.setMuted(settings.muted);
  ['screen-title', 'screen-pause', 'screen-dead', 'screen-win', 'screen-settings', 'screen-pc', 'screen-zones', 'screen-chapter-done'].forEach((id) => ui.hide(id));
  ui.modal = null;
  resetWorld();
  S.sideEntry = null;
  restoreAbilities();
  S.introDone = true; S.room = i; S.chase = null;
  const r = gallery.ensure(i); gallery.focus(i);
  r.seal();
  goIndoor(i);
  giveTools();
  S.upper = false; S.hasKey = false; S.msg = {}; S.hunt = { t: 0, next: 50 };
  S.prowlDone = !(zoneOf(i) === 3 || i % 2 === 1);
  S.prowlAt = STEALTH.AT[0] + Math.random() * (STEALTH.AT[1] - STEALTH.AT[0]);
  S.keyHint = { i: 0, t: 0 };
  player.spawn(0, r.Z(LAYOUT.ST + 1.2), 0);
  player.lockMove = false;
  gallery.alarm.intensity = 0; gallery.flicker = 0;
  ui.setRoom(i);
  gallery.updatePCs(ui.discovered.size, ui.allExhibits.length);
  objectives();
  S.phase = 'play';
  ui.show('hud');
  player.enabled = true;
  input.lock();
  engine.prewarm(r.group);
  saveProgress({ last: Math.max(chProg().last || 0, i) });
  setTimeout(() => { if (S.room >= 0) gallery.disposeFront(); }, 1200);
  if (arrival) { setTimeout(() => { if (S.phase === 'play' && S.room === i) arrivalTalk(); }, 900); return; }
  setTimeout(() => { if (S.phase === 'play' && S.room === i) zoneIntro(i); }, 600);
  setTimeout(() => { if (S.phase === 'play' && S.room === i && !S.chase) say([corridorLine(i)]); }, 4200);
}

// ---------- The facility: one world, areas in story order (world/Facility.js) ----------
// The street chase and the entry film happen once, at the first area; every later area is reached by the
// freight lift and starts in its own hall with the tools already in your hands.
const doneSet = () => new Set(CHAPTERS.filter((c) => chProg(c.id).complete).map((c) => c.id));
const curArea = () => areaOfChapter(chapterId()) || MAIN[0];
function arrivalTalk() {
  const C = chapter(), A = curArea();
  ui.caption(`${A.name} · ${A.place}`);
  setTimeout(() => ui.caption(null), 3200);
  talk([A.arrive, ...(C.campaign ? [] : C.intro || []), `في هذه المنطقة «${C.creature.name}». ${C.creature.hint}`], { via: 'cctv' });
}
function startArrival() { startAtSection(0, { arrival: true }); }
// Enter an area from the menus: the first area through an entrance (street or side door), the others by lift.
function enterArea(ch) {
  useChapter(ch);
  refreshTitle();
  if (isFirstArea(curArea())) showEntrances(); else startArrival();
}
// New game: a fresh layout and empty progress; the story starts at the first area.
function newGame() {
  freshRun(RUN);
  RUN.progress = {};
  saveRun(RUN);
  enterArea(MAIN[0].ch);
}
// ---------- Title menu: continue, new game (entrance), zones & chapters ----------
// The title collapses its controls help while the entrances are shown, so the cards fit on a 720 px screen.
function showEntrances() { $('entrance-pick').classList.remove('hidden'); $('screen-title').classList.add('picking'); ui.hide('screen-zones'); ui.show('screen-title'); }
// Where "continue" goes: the area being played if it is not finished, else the story's current area.
function resumeTarget() {
  const D = doneSet(), saved = areaOfChapter(RUN.progress.chapter);
  const A = saved && !D.has(saved.ch) && isUnlocked(saved, D) ? saved : currentArea(D);
  return { A, last: chProg(A.ch).last || 0, any: D.size > 0 || CHAPTERS.some((c) => (chProg(c.id).last || 0) > 0) };
}
function refreshTitle() {
  const { A, last, any } = resumeTarget();
  const b = $('btn-continue');
  if (b) { b.classList.toggle('hidden', !any); b.textContent = `متابعة · ${A.name}${last >= 1 ? ` · الممر ${toAr(last + 1)}` : ''}`; }
}
const SRC_TAG = { book: 'الكتاب الرسمي', outside: 'إثراء من خارج الكتاب' };
// Chapters screen: every chapter of the book, its wing, creature, lessons (with their source), progress;
// start a chapter (then pick an entrance) or jump to any of its corridors.
// Facility map: every area in story order, locked until the one before it is complete; open areas can be
// replayed, and their corridors entered directly. The science of each area is listed as its topics.
function openZones() {
  const D = doneSet(), pct = Math.round(mainProgress(D) * 100);
  $('zones-title').textContent = `خريطة المنشأة · ${toAr(pct)}٪`;
  $('zones-list').innerHTML = AREAS.map((A) => {
    const C = CHAPTER_BY_ID[A.ch]; if (!C) return '';
    const open = isUnlocked(A, D), P = chProg(C.id), done = new Set(P.done || []), n = C.rooms.length;
    if (A.secret && !open) return '';
    const rpct = Math.round(Math.min(n, done.size) / n * 100);
    const rooms = C.rooms.map((r, i) => `<button class="room-chip ${done.has(i) ? 'done' : ''}" data-ch="${C.id}" data-room="${i}" title="${r.title}">${toAr(i + 1)}</button>`).join('');
    return `<div class="chapter-card ${P.complete ? 'complete' : ''} ${open ? '' : 'locked'}" style="--acc:#${C.accent.toString(16).padStart(6, '0')}">
      <div class="cc-head"><small>${A.secret ? 'منطقة سرية' : `المنطقة ${toAr(MAIN.indexOf(A) + 1)}`} · ${A.place}</small><b>${open ? A.name : '🔒 ' + A.name}</b>${open ? `<span class="cc-creature">المخلوق: ${C.creature.name}</span>` : ''}</div>
      ${open ? `<ul class="cc-lessons">${C.lessons.map((l) => `<li>${l.title}<i>${SRC_TAG[l.src] || ''}</i></li>`).join('')}</ul>` : '<p class="muted cc-locked">تُفتح بعد إكمال المنطقة السابقة.</p>'}
      <div class="cc-prog"><span style="width:${rpct}%"></span></div>
      <div class="cc-foot"><span>${P.complete ? '✔ مكتملة' : done.size ? `${toAr(done.size)} من ${toAr(n)} ممرات` : open ? 'لم تبدأ' : ''}</span>
        ${open ? `<button class="btn primary small cc-start" data-ch="${C.id}">${P.complete || done.size ? 'من البداية' : 'ادخل'}</button>` : ''}</div>
      ${open && done.size ? `<div class="cc-rooms">${rooms}</div>` : ''}</div>`;
  }).join('');
  $('chapters-list').innerHTML = `<small class="muted">موضوعات كل منطقة من كتاب الأحياء ١ الرسمي (${CURRICULUM_SOURCE.edition}). ${CURRICULUM_SOURCE.verified ? 'المحتوى العلمي مُطابق مع الكتاب.' : 'مطابقة المحتوى العلمي داخل الغرف مع صفحات الكتاب جارية.'}</small>`;
  $('zones-list').querySelectorAll('.cc-start').forEach((b) => b.addEventListener('click', () => { audio.init(); audio.click(); pickChapter(+b.dataset.ch); }));
  $('zones-list').querySelectorAll('.room-chip').forEach((b) => b.addEventListener('click', () => { audio.init(); useChapter(+b.dataset.ch); startAtSection(+b.dataset.room); }));
  ui.show('screen-zones');
}
// A chapter chosen to start from its beginning: fresh layout for it (other chapters keep their progress).
function pickChapter(id) {
  const keep = RUN.progress;
  if ((chProg(id).done || []).length || chProg(id).complete) { freshRun(RUN); RUN.progress = keep; RUN.progress.ch = RUN.progress.ch || {}; RUN.progress.ch[id] = {}; saveRun(RUN); }
  enterArea(id);
}
// End of a chapter (not the campaign): the freight lift takes you back up; its story file is unlocked.
function chapterComplete() {
  const C = chapter(), P = chProg();
  P.complete = true; saveProgress();
  S.phase = 'chapter';
  player.enabled = false;
  input.unlock();
  monster.hide();
  stopTalk();
  audio.alarmStop(); audio.setTension(0); audio.setProximity(0); ui.chase(false); ui.tension(0);
  audio.machineStart?.();
  ui.letterbox(true);
  ui.caption(`${C.wing} · مصعد الشحن`);
  ui.fade(1, 1.6);
  setTimeout(() => {
    ui.letterbox(false); ui.caption(null);
    const A = curArea(), nextA = nextArea(doneSet(), C.id);
    $('chapter-done-num').textContent = A.secret ? 'اكتملت المنطقة السرية' : `اكتملت المنطقة ${toAr(MAIN.indexOf(A) + 1)} من ${toAr(MAIN.length)}`;
    $('chapter-done-title').textContent = A.name;
    $('chapter-done-file').textContent = C.outro;
    const secs = Math.round((performance.now() - S.stats.start) / 1000);
    $('chapter-done-stats').textContent = `الوقت ${toAr(Math.floor(secs / 60))}:${toAr(String(secs % 60).padStart(2, '0'))} · الأسئلة ${toAr(S.stats.answered)} · المكتشفات ${toAr(ui.discovered.size)} من ${toAr(ui.allExhibits.length)} · نجوتَ من «${C.creature.name}»`;
    const nb = $('btn-chapter-next');
    nb.classList.toggle('hidden', !nextA);
    if (nextA) { nb.textContent = `مصعد الشحن ← ${nextA.name}`; nb.onclick = () => { ui.hide('screen-chapter-done'); enterArea(nextA.ch); }; }
    ui.show('screen-chapter-done'); ui.modal = 'win';
    S.phase = 'win';
    refreshTitle();
  }, 1900);
}
// Area complete: a card over the HUD when a corridor's door is passed.
function areaDone(i) {
  const el = $('area-done');
  $('area-done-title').textContent = roomsOf()[i].title;
  const r = gallery.room(i);
  $('area-done-sub').textContent = `${ZONES[zoneOf(i)].name} · ${r?.locks?.length ? `${toAr(r.locks.length)} آلية + أسئلة الباب` : 'أسئلة الباب'}`;
  el.classList.add('hidden'); void el.offsetWidth; el.classList.remove('hidden');
  clearTimeout(areaDone.t); areaDone.t = setTimeout(() => el.classList.add('hidden'), 3300);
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
    // The dust settles, then the entry cinematic; the emergency case and his voice come after it.
    setTimeout(() => { if (S.phase === 'play' && S.room === 0 && !S.intro) startEntryCine(); }, 750);
  }
  objectives();
  setTimeout(() => { monster.hide(); if (S.room >= 0) gallery.disposeFront(); }, 1200);
}

// ---------- Professor Youssef over the CCTV ----------
function startIntro() {
  const lines = STORY.intro.slice();
  const C = chapter();
  if (!isCampaign()) lines.splice(2, 3, ...C.intro, `في هذا الجناح «${C.creature.name}». ${C.creature.hint}`);
  talk(lines, { via: 'cctv', onDone: endIntro });
}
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
  ui.message(STORY.messages.prowl, true);
  S.hunt.next = S.hunt.t + 35;
  S.dreadT = 25 + Math.random() * 15;
  objectives();
}

// ---------- Entry cinematic ----------
// The first time you are inside, a film camera (never the player's body: no hands, no shadow, no model)
// drifts through the central atrium in five shots: the hall opening up, a crane from the bronze statue up
// past the walkways to the suspended fossil and the skylight, a dark aisle where the hidden rooms are, the
// way up to the only door, and then the danger: the lights fail and something enormous crawls along the
// high walkway past the sealed wing doors. As the film fades out, the tremor drops the atrium gate.
// Left click skips it (after 1 s).
const _cl = new THREE.Vector3();
function startEntryCine() {
  const r = gallery.room(0); if (!r || S.intro) return;
  const Z = (d) => r.Z(d), C = r.L.CROSS_D, MZ = LAYOUT.MZ, ST = LAYOUT.ST, A = LAYOUT.ANCHOR;
  const shots = [
    { dur: 3.4, cap: `${BRAND.title} · منتصف الليل`, p0: V3(0, 1.65, Z(1.4)), p1: V3(0, 2.5, Z(ST + 2.2)), l0: V3(0, 1.8, Z(14)), l1: V3(0, 3.0, Z(C)), f0: 60, f1: 54 },
    { dur: 4.2, cap: 'القاعة المركزية', p0: V3(-2.4, 1.8, Z(C - 6.5)), p1: V3(1.6, 8.6, Z(C - 3.2)), l0: V3(0, 2.0, Z(C)), l1: V3(0, 11.2, Z(C + 1.5)), f0: 52, f1: 62 },
    { dur: 3.6, cap: 'الأروقة الجانبية… حيث تختبئ الغرف', p0: V3(-5.5, 1.55, Z(C + 3.4)), p1: V3(-5.5, 1.7, Z(MZ - 4.6)), l0: V3(-5.4, 1.45, Z(C + 10)), l1: V3(-5.6, 1.5, Z(MZ + 2)), f0: 56, f1: 52,
      tick: (t) => { gallery.flicker = t > 2.3 && t < 3.0 ? 0.55 : 0; } },
    { dur: 3.2, cap: 'الطابق العلوي: الباب الوحيد إلى الأجنحة', p0: V3(0.9, 1.5, Z(MZ - 7.8)), p1: V3(0.3, 2.1, Z(MZ - 3.8)), l0: V3(0, 5.2, Z(MZ)), l1: V3(0, A.y, Z(A.d)), f0: 58, f1: 48 },
    { dur: 4.2, cap: '…ولستَ وحدك هنا', p0: V3(1.6, 1.5, Z(C + 3.0)), p1: V3(1.2, 1.4, Z(C + 1.8)), l0: V3(-5.4, LAYOUT.WK + 1.5, Z(C + 8)), l1: V3(-5.4, LAYOUT.WK + 1.3, Z(C + 1.5)), f0: 52, f1: 44,
      start: () => cineMonster(r), tick: (t, dt) => cineDanger(t, dt) },
  ];
  S.intro = {
    t: 0, shot: -1, shots, total: shots.reduce((a, sh) => a + sh.dur, 0), ending: false, roar: false,
    home: { x: player.pos.x, z: player.pos.z, yaw: player.yaw }, flash: player.flashOn,
  };
  player.enabled = false;
  grapple.cancel(player);
  reach.snap();
  vm.hide();
  stopTalk();
  ui.letterbox(true); ui.hint(null); ui.subtitle(null);
  player.flash.intensity = player.flashOn ? player.flashBase * 0.5 : 0;   // a soft film light, not a torch
  audio.setTension(0.15);
}
function updateEntryCine(dt) {
  const I = S.intro, cam = engine.camera;
  input.consumeLook();                     // the mouse does not steer the film camera
  I.t += dt;
  let acc = 0, i = 0;
  while (i < I.shots.length - 1 && I.t >= acc + I.shots[i].dur) { acc += I.shots[i].dur; i++; }
  const sh = I.shots[i], lt = I.t - acc, e = ease(clamp(lt / sh.dur, 0, 1));
  if (i !== I.shot) { I.shot = i; ui.dip(i ? 0.45 : 0.9); ui.caption(sh.cap); gallery.flicker = 0; sh.start?.(); }
  cam.position.lerpVectors(sh.p0, sh.p1, e);
  cam.position.y += Math.sin(I.t * 0.9) * 0.012;                  // a hint of a handheld rig
  _cl.lerpVectors(sh.l0, sh.l1, e);
  cam.lookAt(_cl);
  cam.fov = sh.f0 + (sh.f1 - sh.f0) * e; cam.updateProjectionMatrix();
  player.pos.set(cam.position.x, 0, cam.position.z);              // lights, culling and dust follow the camera
  sh.tick?.(lt, dt);
  if (I.t >= I.total - 0.35) endEntryCine();
}
// Last shot: it crawls along the left walkway high above the hall, unaware, while the lights fail.
function cineMonster(r) {
  const x = -(LAYOUT.CX + LAYOUT.GX) / 2 - 0.15, y = LAYOUT.WK;
  const C = r.L.CROSS_D, from = V3(x, y, r.Z(C + 8.5)), to = V3(x, y, r.Z(LAYOUT.ST + 3));
  monster.groundAt = () => y;
  monster.spawn(from, V3(0, 0, 1));
  monster.prowl([to], to, 0);
  S.cue = newCues();
}
function cineDanger(t, dt) {
  const I = S.intro;
  gallery.flicker = t < 0.5 ? 0 : t < 1.2 ? 0.85 : 0.62 + 0.3 * Math.sin(t * 13);
  if (!I.roar && t > 1.0) { I.roar = true; audio.rumble(0.6, 1.6); setTimeout(() => { if (S.intro === I) audio.roar(0.7); }, 300); }
  if (monster.state !== 'hidden') {
    const dist = monster.update(dt, player.pos, [], null);   // up on the walkway: nothing to steer around
    monster.events.length = 0;
    cues(dt, dist);
  }
}
function endEntryCine() {
  const I = S.intro; if (!I || I.ending) return;
  I.ending = true;
  ui.fade(1, 0.35);
  setTimeout(() => {
    if (S.intro !== I) return;
    S.intro = null;
    monster.hide();
    monster.groundAt = groundAt;
    gallery.flicker = 0;
    // The tremor shakes the atrium gate loose: it falls in its grooves while the screen is black.
    const r0 = gallery.room(0);
    if (r0?.dropGate()) {
      audio.gateDrop();
      fx.puff(0, 0.3, r0.Z(LAYOUT.ST) + 0.2, 40, 1.6);
      setTimeout(() => { if (S.phase === 'play') player.addTrauma(0.4); }, 420);
      objectives();
    }
    const hz = r0 ? Math.max(I.home.z, r0.Z(LAYOUT.ST - 1.4)) : I.home.z;   // always on the vestibule side
    player.pos.set(I.home.x, 0, hz);
    player.placeFeet(groundAt(I.home.x, hz));
    player.setLook(I.home.yaw, 0);
    player.trauma = 0;
    player.enabled = S.phase === 'play';
    engine.camera.fov = PLAYER.FOV; engine.camera.updateProjectionMatrix();
    if (player.flashOn !== I.flash) player.toggleFlash();
    player.flash.intensity = player.flashOn ? player.flashBase : 0;
    ui.chips(player.flashOn, S.xray);
    ui.letterbox(false); ui.caption(null);
    ui.fade(0, 0.7);
    audio.setTension(0); audio.setProximity(0); ui.tension(0);
    afterEntryCine();
  }, 380);
}
// Back in your own eyes: the emergency case pops open, the tools come into your hands, he speaks.
function afterEntryCine() {
  const r0 = gallery.room(0), live = () => S.phase === 'play' && S.room === 0;
  setTimeout(() => { if (live()) { r0.openCase(); audio.caseOpen(); } }, 500);
  setTimeout(() => { if (live()) { r0.emptyCase(); giveTools(); } }, 1300);
  setTimeout(() => { if (live() && !S.chase) startIntro(); }, 2300);
}
function corridorLine(i) {
  const L = STORY.corridor, last = i === chapterCount() - 1;
  const line = last ? (isCampaign() ? L[L.length - 1] : 'الممر الأخير في هذا الجناح: {t}. بعد بابه مصعد الشحن… ولن يتركك المخلوق تصل إليه بسهولة.') : L[(i - 1) % (L.length - 1)];
  return line.replace('{t}', roomsOf()[i].title);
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
  const unread = (h) => r.exhibits.some((e) => e.room === h.k && !e.viewed);
  return open.find(unread) || open[0];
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
  updateKeySearch(r, here, dt);
  if (S.upper || S.talk || S.chase || S.prowl || H.t < H.next) return;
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
  // The click is heard from wherever the cabinet is (softened), the camera never points at it.
  const p = r.keyPos, dx = p.x - player.pos.x, dz = p.z - player.pos.z, l = Math.hypot(dx, dz) || 1;
  audio.drawerOpen(clamp((dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / l, -1, 1) * 0.5);
  setTimeout(() => audio.keyAppear(), 900);
  say([STORY.keyFound]);
  ui.message(STORY.messages.keyFound, true);
  S.keyHint = { i: 0, t: 0 };
  objectives();
}
// While the drawer is open: the brass key gleams only when your torch beam falls on it, and now and then
// he remembers a little more (the general tip, then the side, then front / back, then the camera that sees
// that room's entrance), never while you are already in the right room.
const KEY_HINT_AT = [40, 80, 125, 175];
function updateKeySearch(r, here, dt) {
  if (r.keyState !== 'rising' && r.keyState !== 'shown') { r.keyGlint = 0; return; }
  const kp = r.keyPos, cam = engine.camera;
  let g = 0;
  if (player.flashOn && kp) {
    _toM.set(kp.x - cam.position.x, kp.y - cam.position.y, kp.z - cam.position.z);
    const d = _toM.length();
    if (d < 6.5 && d > 0.05) {
      cam.getWorldDirection(_fwd);
      const ang = Math.acos(clamp(_fwd.dot(_toM) / d, -1, 1));
      if (ang < 0.38) g = (1 - ang / 0.38) * clamp(1.4 - d / 6.5, 0.3, 1);
    }
  }
  r.keyGlint += (g - r.keyGlint) * (1 - Math.exp(-7 * dt));
  const K = S.keyHint, h = r.keyRoom;
  K.t += dt;
  if (!h || here === h || K.i >= KEY_HINT_AT.length || K.t < KEY_HINT_AT[K.i]) return;
  if (S.talk || S.chase || S.prowl || S.upper || S.pending) return;
  const text = STORY.keyHints[K.i]
    .replace('{side}', h.s < 0 ? 'الجهة اليسرى' : 'الجهة اليمنى')
    .replace('{row}', h.row === 0 ? 'الأمامية (القريبة من مدخل الممر)' : 'الخلفية (القريبة من نهاية الممر)')
    .replace('{c}', toAr((h.secret?.cam ?? 0) + 1));
  const camHint = K.i === KEY_HINT_AT.length - 1 && h.secret;
  K.i++;
  say([{ text, dur: 5.8 }], camHint ? { cam: { i: h.secret.cam, target: h.secret.look } } : {});
  ui.message(text, true);
}
function takeKey(r) {
  if (!r.takeKey()) return;
  r.keyGlint = 0;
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
// Left hand: it flies out on its cable to what you clicked (a key, a drawer, a curtain, a terminal, a PC,
// a door), the action happens as its fingers close, then it reels back onto the bracer. A dissection stays
// in the hand: the scalpel slides out of the bracer instead.
function useLeftHand() {
  const obj = hover, it = obj.userData.interact;
  if (!S.hasTools || it.type === 'exhibit') { interact(); return; }
  if (reach.active) return;
  const carry = it.type === 'key' && it.room.keyState === 'shown';
  reach.go(hoverPoint, engine.camera, () => {
    if (S.phase !== 'play' || ui.modal) return;
    hover = obj;
    interact();
    if (ui.modal) reach.snap();        // a panel opened: the hand is already back behind it
  }, { carry });
}
// Right hand on the atrium lever: the claw flies to the handle, the cable snaps taut and drags it down;
// the counterweights drop and the gate grinds up into the ceiling.
function pullLever(obj) {
  const L = obj.userData.lever;
  if (L.done) return;
  grapple.tug(L, engine.camera, () => (L.winch ? winchPulled(L) : leverPulled(L)));
}
function leverPulled(L) {
  const r = L.room;
  if (!r.openGate()) return;
  audio.gateRise(); audio.rumble(0.35, 2.6);
  player.addTrauma(0.14);
  fx.puff(0, 0.4, r.Z(LAYOUT.ST) + 0.2, 26, 1.4);
  if (!S.msg.gate) { S.msg.gate = true; say([STORY.gateOpen]); }
  objectives();
}
// ---------- Run-plan locks (runplan.js / puzzles.js) ----------
function lockObjectives(r) {
  if (!r.locks?.length) return [];
  const G = STORY.locks.goal;
  return r.locks.map((L, i) => {
    const done = r.lockDone[i], prev = i === 0 || r.lockDone[i - 1];
    let text;
    if (L.type === 'code') text = G.code(toAr(r.cluesOf(L).length), toAr(L.clues.length));
    else if (L.type === 'levers') text = G.levers(toAr(r.cluesOf(L).length));
    else if (L.type === 'symbols') text = G.symbols(r.cluesOf(L).length > 0);
    else text = G[L.type](r.items.has(L.items[0]?.kind));
    if (i > 0 && !prev) text += ` (${STORY.locks.chained})`;
    return { text, state: done ? 'done' : prev ? 'active' : '' };
  });
}
// Door clicked with a pending lock: open its puzzle (the winch is pulled in the world instead).
function openLock(r) {
  const n = r.nextLock; if (!n) return;
  const L = n.lock;
  if (L.type === 'winch') { audio.locked(); ui.toast(STORY.locks.goal.winch(r.items.has('crank')), 3000); return; }
  if (!S.upper) { audio.locked(); ui.toast(STORY.locks.locked, 2600); return; }
  audio.click();
  input.unlock();
  puzzles.open(L, {
    title: r.first ? 'القاعة المركزية' : r.def.title,
    clues: r.cluesOf(L),
    hasItem: (k) => r.items.has(k),
    audio,
    onSolved: () => { lockPointer(); lockSolved(r, n.i); },
    onClose: () => lockPointer(),
  });
  setTimeout(warmNext, 60);
}
function lockSolved(r, i) {
  r.lockDone[i] = true;
  r.updateLockLamps();
  audio.machineStart();
  gallery.flicker = 0.4; setTimeout(() => { gallery.flicker = 0; }, 500);
  r.lockHintT = 0; r.lockHintLvl = 0;
  audio.metalHit?.(0, 0.3);
  player.addTrauma(0.05);
  if (r.locksDone) { say([STORY.locks.solved]); ui.message(STORY.locks.solved, true); }
  objectives();
}
function readClue(r, c) {
  const first = !r.foundClues.has(c);
  r.foundClues.add(c);
  audio.message();
  ui.toast(STORY.locks.clue[c.kind](c), 3200);
  if (first) objectives();
}
function pickUp(r, it) {
  if (r.items.has(it.item.kind)) return;
  r.items.add(it.item.kind);
  it.mesh.visible = false;
  const i = r.hits.indexOf(hover); if (i >= 0) r.hits.splice(i, 1);
  audio.keyClick(); audio.message();
  ui.toast(STORY.locks.picked[it.item.kind], 3200);
  objectives();
}
// Right hand on the winch lever: with the crank it drives the shutter (the lock is solved); without it the
// lever spins free and springs back.
function winchPulled(L) {
  const r = L.room, n = r.nextLock;
  if (!n || n.lock.type !== 'winch' || !r.items.has('crank')) {
    audio.locked();
    ui.toast(n && n.lock.type === 'winch' ? STORY.locks.winchNoCrank : STORY.locks.needFirst, 2800);
    L.done = false; L.set(0);
    return;
  }
  L.done = true;
  lockSolved(r, n.i);
}
// Story documents: read in the exhibit panel (Youssef can read them aloud), kept in the phone.
function readNote(r, note) {
  S.notesRead = S.notesRead || new Set();
  const first = !S.notesRead.has(note);
  S.notesRead.add(note);
  audio.click();
  input.unlock();
  ui.openInfo({ group: '📄 وثيقة من أرشيف المنشأة', name: note.title, sci: '' }, {
    steps: [{ icon: '📄', title: note.title, html: `<p class="note-text">${note.text}</p>` }],
    onClose: () => lockPointer(),
  });
  if (first) ui.message(`📄 ${note.title}: ${note.text}`, true);
}
// Entering a new zone of the facility: letterbox, its name, a machine sting and a tremor.
function zoneIntro(i) {
  const z = ZONES[zoneOf(i)];
  ui.letterbox(true);
  ui.caption(`المنطقة ${toAr(zoneOf(i))} · ${z.name}`);
  audio.machineStart(); audio.rumble(0.3, 2.2);
  player.addTrauma(0.15);
  gallery.flicker = 0.6;
  setTimeout(() => { gallery.flicker = 0; }, 900);
  setTimeout(() => { if (!S.cine && !S.intro) { ui.letterbox(false); ui.caption(null); } }, 3400);
}
// Gradual hints while a lock is pending on the upper floor (never during a chase or a prowl; never the answer).
const HINT_AT = [60, 120, 200];
function updateLockHints(dt, r) {
  if (!r || !r.locks?.length || r.locksDone || !S.upper || S.chase || S.prowl || S.talk || ui.modal) return;
  r.lockHintT += dt;
  if (r.lockHintLvl >= HINT_AT.length || r.lockHintT < HINT_AT[r.lockHintLvl]) return;
  const L = r.nextLock.lock, room = r.missingRoomOf(L);
  let lvl = r.lockHintLvl++;
  if (lvl === 1 && !room) lvl = 2;                 // nothing left to find: skip to the method hint
  say([STORY.locks.hints[L.type][lvl].replace('{room}', room ? room.name : 'إحدى الغرف')]);
}
function openQuiz(r) {
  if (r.quizState === 'solved') { ui.toast('تم حل أسئلة هذا الباب. اعبر الباب!'); return; }
  audio.click();
  input.unlock();
  const qs = r.last
    ? shuffle(roomsOf().flatMap((room) => room.questions)).slice(0, QUIZ.FINAL)
    : shuffle(r.def.questions).slice(0, QUIZ.PER_ROOM);
  ui.openQuiz(r.last ? 'المراجعة الشاملة' : r.def.title, qs, {
    stats: S.stats,
    onDone: () => { lockPointer(); solveRoom(r); },
    onClose: () => lockPointer(),
  });
  // Behind the panel (the game is paused): the next section exists, its shaders are compiled and its
  // textures uploaded, so nothing builds or uploads when the door opens and the alarm goes off.
  setTimeout(warmNext, 60);
}
function warmNext() {
  if (S.room < 0 || S.room >= COUNT) return;
  const nx = gallery.ensure(S.room + 1);
  if (!nx?.group || nx._warm) return;
  nx._warm = true;
  if (S.xray) nx.setXray?.(true);
  engine.prewarm(nx.group, true);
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
    case 'key':
      if (r.keyState === 'shown') takeKey(r);
      else if (r.keyState === 'hidden') { audio.locked(); ui.toast(STORY.cabinetLocked, 2600); }
      break;
    case 'cabinet':                       // an identical cabinet: its drawers stay locked
      audio.locked();
      ui.toast(r.keyState === 'hidden' ? STORY.cabinetLocked : STORY.cabinetEmpty, 2600);
      break;
    case 'terminal': if (!r.locksDone) { audio.locked(); ui.toast(STORY.locks.quizFirst, 2600); } else openQuiz(r); break;
    case 'door': if (!r.arena && r.doorState === 'locked') { if (r.locksDone) openQuiz(r); else openLock(r); } break;
    case 'clue': readClue(r, it.clue); break;
    case 'pickup': pickUp(r, it); break;
    case 'note': readNote(r, it.note); break;
    case 'pc': openPC(); break;
    case 'secret': openSecret(r, it.secret); break;
    default: break;
  }
}

// Quiz solved: the vault door grinds open, the alarm swells… and the building answers.
function solveRoom(r) {
  stopTalk();
  if (S.prowl) endProwl(true);
  if (!gallery.room(S.room + 1)) warmNext();   // normally built when the quiz panel opened
  r.setSolved();
  if (r.doorState === 'locked') r.openDoor();
  audio.doorOpen(r.doorKind);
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

// ---------- Stealth: it prowls the corridor ----------
// In some corridors, while you search the ground floor, it squeezes out of the wall at the end of the nave
// and walks the hall unaware of you. It notices you by sight (a cone in front of its head, blocked by walls,
// columns and tall furniture; crouched, you also hide behind low cover) and by sound (your noise: a sprint
// or a landing carries far, walking less, crouched and still nothing). Light counts: in the dark aisles or
// crouched it barely makes you out, a lit torch gives you away. Its awareness rises while it notices you:
// at SUSPECT it comes over to look, at 1 (and you in sight) it hunts. Out of its sight long enough (crouched
// in a corner, in a hidden room, up on the mezzanine) it loses you, searches there, and in the end goes back
// into its hole. Crouch (Ctrl) and watch it pass: that is the way through.
const _sp = new THREE.Vector3();
function maybeProwl() {
  if (S.prowl || S.prowlDone || S.chase || S.upper || S.room < 1 || S.room >= COUNT) return;
  if (S.hunt.t < S.prowlAt || S.talk || S.pending || grapple.active || player.air) return;
  const r = curRoom();
  if (!r || r.quizState === 'solved') return;
  // Never right in front of the hole it comes out of.
  if (Math.abs(player.pos.x) < LAYOUT.CX + 0.5 && player.pos.z < r.Z(LAYOUT.MZ - 8)) { S.prowlAt = S.hunt.t + 6; return; }
  startProwl(r);
}
function startProwl(r) {
  S.prowlDone = true;
  S.prowl = {
    mode: 'warn', t: 0, aware: 0, lostT: 0, chaseT: 0, hunts: 0, grace: true, said: 0, spawned: false,
    side: player.pos.x > 0 ? -1 : 1, last: new THREE.Vector3(), room: S.room,
  };
  stopTalk();
  audio.rumble(0.45, 2.4); audio.crack(0);
  player.addTrauma(0.12);
  gallery.flicker = 0.5;
  talk(STORY.prowl.warn, { via: 'cctv', skip: false, onLine: (i) => { if (i === 1) spawnProwler(); } });
  objectives();
}
function spawnProwler() {
  const P = S.prowl, r = curRoom();
  if (!P || P.spawned || !r || S.phase !== 'play') return;
  P.spawned = true; P.mode = 'calm';
  const Z = (d) => r.Z(d), MZ = LAYOUT.MZ, s = P.side, C = r.L.CROSS_D, wallZ = Z(MZ);
  const at = (x, d) => V3(x, 0, Z(d));
  // Behind the wall the floor is the hall's (its body is still in the hole), not the mezzanine above.
  monster.groundAt = (x, z) => (z < wallZ ? 0 : groundAt(x, z));
  breach(r.group, 0, 1.3, wallZ + 0.03, 0);
  monster.spawn(at(0, MZ - 0.9), V3(0, 0, 1));
  monster.prowl([
    at(0, MZ - 2.4), at(s * 2.7, C + 3.2), at(s * 2.7, C - 3.2), at(0, Math.max(LAYOUT.ST + 2.6, C - 7.5)),
    at(-s * 2.7, C - 3.2), at(-s * 2.7, C + 3.2), at(0, MZ - 2.4),
  ], at(0, MZ - 1.4), Math.PI);
  fx.puff(0, 1.2, wallZ + 0.6, 50, 1.4);
  fx.rockfall(0, wallZ + 0.8, 2.2, 1, 16, { y: 2.6, burst: 2, dir: V3(0, 0, 1) });
  audio.crack(0); audio.rumble(0.6, 1.6);
  S.cue = newCues();
  ui.stealth(0, 'calm');
}
const prowlPan = () => clamp(((monster.headPos.x - player.pos.x) * Math.cos(player.yaw) - (monster.headPos.z - player.pos.z) * Math.sin(player.yaw)) / 6, -1, 1);
function updateProwl(dt) {
  const P = S.prowl;
  if (!P) return;
  P.t += dt;
  if (!P.spawned) return;
  const cols = colliders();
  const dist = monster.update(dt, player.pos, cols, player.vel);
  for (const ev of monster.events.splice(0)) {
    if (ev === 'gone') { endProwl(false); return; }
    if (ev === 'smash') smashFx();
  }
  if (monster.state === 'hidden') { endProwl(false); return; }
  const head = monster.headPos, r = curRoom();
  const dx = player.pos.x - head.x, dz = player.pos.z - head.z, d = Math.hypot(dx, dz);
  const inRoom = !!r?.roomAt(player.pos.x, player.pos.z);
  const away = S.upper;                       // up on the mezzanine: out of its reach and sight
  _sp.set(player.pos.x, player.y, player.pos.z);
  const los = !away && monster.sees(_sp, cols, player.crouched);
  if (monster.state === 'chase') {
    // Hunting: it keeps you while it sees you; break the line (a wall, a hidden room, cover) to lose it.
    P.chaseT += dt;
    const seen = los && d < STEALTH.SIGHT * 1.4 && !(inRoom && player.crouched);
    if (seen) { P.lostT = 0; P.last.copy(player.pos); } else P.lostT += dt;
    if (!away && !monster.disabled && dist < MONSTER.CATCH) {
      if (P.grace) graceBite(P);
      else { die(); return; }
    }
    if (P.lostT > STEALTH.LOSE_T || P.chaseT > STEALTH.CHASE_MAX) {
      P.hunts++;
      if (P.hunts >= 2 || P.chaseT > STEALTH.CHASE_MAX) monster.leave();
      else monster.lose(P.last);
      P.mode = 'lost'; P.aware = 0.4; P.lostT = 0; P.chaseT = 0;
      audio.setTension(0.3); ui.chase(false);
      player.drainMul = 1;
      if (!S.talk) talk([STORY.prowl.lost], { via: 'cctv', skip: false });
      objectives();
    }
  } else if (monster.state === 'prowl' || monster.state === 'search') {
    // Sight: in its cone (or right beside it), in line of sight, scaled by light, crouch and distance.
    const ang = Math.abs(wrap(Math.atan2(dx, dz) - monster.heading - monster.headYaw));
    let vis = 0;
    if (los && d < STEALTH.SIGHT && (ang < STEALTH.FOV || d < STEALTH.FEEL)) {
      const light = player.flashOn ? STEALTH.FLASH_VIS : clamp(0.35 + 0.65 * ambientAt(player.pos.x, player.pos.z), 0.2, 1) * (inRoom ? STEALTH.DARK_VIS : 1);
      vis = light * (player.crouched ? STEALTH.CROUCH_VIS : 1) * clamp(1.15 - d / STEALTH.SIGHT, 0, 1);
    }
    // Hearing: how far your noise carries.
    const reach = STEALTH.HEAR * player.noise;
    const hear = !away && player.noise > 0.1 && d < reach ? (1 - d / reach) * player.noise * 0.8 : 0;
    const stim = Math.max(vis, hear);
    if (stim > 0.04) { P.aware = Math.min(1, P.aware + stim * STEALTH.RISE * dt); P.last.copy(player.pos); }
    else P.aware = Math.max(0, P.aware - STEALTH.FALL * dt);
    if (P.aware >= 1 && (vis > 0.02 || d < STEALTH.FEEL)) huntPlayer(P);
    else if (P.aware >= STEALTH.SUSPECT && stim > 0.04) {
      if (P.mode !== 'suspect') {
        P.mode = 'suspect';
        audio.growl(0.45, prowlPan());
        if (!S.talk) talk([{ text: STORY.prowl.suspect[P.said++ % STORY.prowl.suspect.length], dur: 1.8 }], { via: 'cctv', skip: false });
      }
      monster.investigate(P.last);
    } else if (P.mode === 'suspect' && P.aware < STEALTH.SUSPECT * 0.6) P.mode = 'calm';
    if (P.mode === 'lost' && P.aware < 0.2) P.mode = 'calm';
  }
  // Tension, spatial cues and the meter.
  const hunting = monster.state === 'chase', leaving = monster.state === 'leave' || monster.state === 'burrow';
  const tk = clamp(1 - (dist - MONSTER.CATCH) / 15, 0, 1);
  ui.tension(hunting ? tk : tk * 0.55);
  audio.setProximity(hunting ? tk : tk * 0.6);
  gallery.flicker = hunting ? Math.max(0.15, tk * 0.8) : tk * 0.25;
  cues(dt, dist);
  ui.stealth(hunting ? 1 : P.aware, hunting ? 'hunt' : leaving ? 'lost' : P.mode === 'warn' ? 'calm' : P.mode);
}
function huntPlayer(P) {
  P.mode = 'hunt'; P.lostT = 0; P.chaseT = 0;
  monster.hunt();
  audio.roar(0.85); audio.setTension(1);
  player.addTrauma(0.3);
  ui.chase(true); ui.flash(0.12);
  adrenaline();
  stopTalk();
  objectives();
}
// The prowl is over: it went back into its hole (or the corridor moved on).
function endProwl(silent) {
  const P = S.prowl; if (!P) return;
  S.prowl = null;
  monster.groundAt = groundAt;
  if (monster.state !== 'hidden') monster.hide();
  ui.stealth(0, null); ui.chase(false); ui.tension(0);
  audio.setProximity(0); audio.setTension(0);
  gallery.flicker = 0;
  player.drainMul = 1;
  S.hunt.next = Math.max(S.hunt.next, S.hunt.t + 25);
  if (!silent && S.phase === 'play') say([STORY.prowl.gone]);
  objectives();
}
// It plowed through furniture that had it stuck: dust, a crash, a tremor.
function smashFx() {
  const h = monster.headPos;
  fx.puff(h.x, 0.8, h.z, 30, 1);
  audio.collapseAt(prowlPan(), 0.4);
  player.addTrauma(0.12 * gripK());
}

// Through the open door into the next corridor's landing.
function enterNext() {
  const prevIdx = S.room, prev = curRoom();
  if (prevIdx === COUNT - 1 && isCampaign()) { markDone(prevIdx); enterArena(); return; }
  if (prevIdx === chapterCount() - 1 && !isCampaign()) { markDone(prevIdx); chapterComplete(); return; }
  S.room++;
  const idx0 = S.room;
  markDone(prevIdx);
  areaDone(prevIdx);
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
  // It comes out to prowl in every odd corridor and sometimes in the others, at a random moment.
  if (S.prowl) endProwl(true);
  // How often it prowls depends on the zone: rarely in the archives, more in the labs, always among the machines.
  const zq = zoneOf(S.room);
  S.prowlDone = !(zq === 3 || S.room % 2 === 1 || Math.random() < (zq === 2 ? 0.55 : 0.35));
  S.prowlAt = STEALTH.AT[0] + Math.random() * (STEALTH.AT[1] - STEALTH.AT[0]);
  S.keyHint = { i: 0, t: 0 };
  player.drainMul = 1;
  tools();
  gallery.alarm.intensity = 0; gallery.flicker = 0;
  gallery.focus(S.room);
  ui.setRoom(S.room);
  if (zoneOf(S.room) !== zoneOf(prevIdx)) setTimeout(() => { if (S.phase === 'play' && S.room === idx0) zoneIntro(idx0); }, 1100);
  objectives();
  S.dreadT = 25 + Math.random() * 15;
  const idx = S.room;
  setTimeout(() => { if (S.phase === 'play' && S.room === idx && !S.chase) say([corridorLine(idx)]); }, 1700);
  atmos.setOutdoor(false);
  // The section after this one is no longer built here (building a section takes a few hundred ms: it
  // was the freeze right after the door): it is built behind the quiz panel of this corridor (warmNext).
  setTimeout(() => {
    monster.hide();
    gallery.disposeRoom(prevIdx);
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
  setTimeout(() => { monster.hide(); gallery.disposeRoom(COUNT - 1); const ext = gallery.ensure(COUNT + 1); if (ext?.group) engine.prewarm(ext.group); }, 900);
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
  S.cd = newCD();
  S.acidT = 0; S.camo = false; S.camoT = 9;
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
  if (ev === 'windup') {
    audio.windup(pan);
    if (S.powers.sense) senseCue();
    if (Math.random() < 0.35) tip(S.powers.glow && S.cd.glow <= 0 && Math.random() < 0.5 ? 5 : S.powers.silk && Math.random() < 0.4 ? 7 : 1);
  }
  else if (ev === 'lunge') audio.growl(1, pan);
  else if (ev === 'crash') {
    audio.collapseAt(0, 0.5); audio.monsterHurt(0.6);
    fx.puff(monster.headPos.x, 1.2, monster.headPos.z, 30, 0.8);
    player.addTrauma(0.3 * gripK());
    if (!damageColumn()) tip(3);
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
// ---------- Load-bearing columns ----------
// A charge that slams into one of the hall's columns cracks it (it leans, dust pours); a second brings it
// down, its hook ring with it. He sees it on the cameras: if they all fall, the roof will not hold.
function damageColumn() {
  const A = gallery.arena;
  if (!A?.columnNear) return false;
  const c = A.columnNear(monster.headPos.x, monster.headPos.z, FIGHT.COL_R);
  if (!c) return false;
  columnFx(c, A.hitColumn(c));
  return true;
}
function columnFx(c, res) {
  if (!res) return;
  const p = clamp(((c.x - player.pos.x) * Math.cos(player.yaw) - (c.z - player.pos.z) * Math.sin(player.yaw)) / 6, -1, 1);
  const inFight = S.arena === 'fight' && !S.fight?.sac;
  if (res === 'cracked') {
    audio.crack(p); audio.rumble(0.5, 1.2);
    fx.rockfall(c.x, c.z, 1.6, 1.6, 14, { y: ARENA.H - 1.5, big: 0.25 });
    player.addTrauma(0.2 * gripK());
    if (inFight && !S.talk) { S.tipCD = 6; talk([STORY.columns.crack], { via: 'cctv', skip: false, urgent: true }); }
    return;
  }
  S.colsBroken++;
  audio.crack(p); audio.beamCrash(); audio.collapseAt(p, 0.8);
  fx.rockfall(c.x, c.z, 3, 3, 30, { y: ARENA.H - 0.6, big: 0.5 });
  fx.puff(c.x, 3, c.z, 60, 1.6);
  gallery.flicker = 0.95;
  player.addTrauma(0.3 * gripK());
  setTimeout(() => {                         // the shaft hits the floor
    if (!S.arena) return;
    audio.collapseAt(p, 1);
    fx.puff(c.x, 0.8, c.z, 80, 2.4);
    player.addTrauma(0.45 * gripK());
  }, 1000);
  if (inFight) { stopTalk(); S.tipCD = 6; talk([STORY.columns.broken], { via: 'cctv', skip: false, urgent: true }); objectives(); }
}
// The death scene: the columns it weakened give way one after another.
function collapseColumns() {
  const A = gallery.arena;
  if (!A?.columns) return;
  audio.rumble(1, 3); player.addTrauma(0.4);
  A.columns.filter((c) => c.state === 'ok' || c.state === 'cracked').forEach((c, i) => {
    setTimeout(() => { if (S.arena === 'death' || S.arena === 'escape') columnFx(c, A.hitColumn(c, 1)); }, 300 + i * 850);
  });
}

// ---------- Scientific abilities in the fight ----------
// Bioluminescent flash: switching the torch on in its face (in range, roughly facing it) dazzles it.
function tryGlow() {
  const F = S.fight;
  if (!F || F.sac || S.arena !== 'fight' || !S.powers.glow || S.cd.glow > 0) return;
  if (!['stalk', 'windup', 'recover', 'lunge'].includes(monster.state)) return;
  const dx = monster.headPos.x - player.pos.x, dz = monster.headPos.z - player.pos.z, d = Math.hypot(dx, dz);
  if (d > POWERS.GLOW_RANGE || Math.abs(wrap(Math.atan2(-dx, -dz) - player.yaw)) > 0.55) return;
  S.cd.glow = cdMax('glow');
  if (monster.state === 'windup' || monster.state === 'lunge') S.stats.parries++;
  monster.stun(POWERS.GLOW_STUN * (1 + 0.2 * (S.powers.glow - 1)));
  audio.xray(true); audio.monsterHurt(0.55);
  ui.flash(0.3); ui.pulseAbility('glow');
  player.addTrauma(0.1);
}
// Camouflage: crouched, moving no faster than a crouched walk, out of reach of its jaws, while it circles:
// it loses you and circles the spot where it last saw you. Your first stab within 1.2 s is an ambush.
function updateCamo(dt, dist) {
  const F = S.fight;
  const can = !!S.powers.camo && monster.alive && !F.sac && player.crouched && dist > STEALTH.FEEL
    && player.speed < PLAYER.WALK * PLAYER.CROUCH_SPEED + 0.15 && (monster.state === 'stalk' || monster.state === 'recover');
  if (can) {
    if (!S.camo) { S.camo = true; monster.searchPt.set(player.pos.x, 0, player.pos.z); ui.pulseAbility('camo'); }
    monster.blindT = 0.3;
    S.camoT = 0;
  } else {
    S.camo = false;
    S.camoT += dt;
  }
  ui.stealth(S.camo ? 1 : 0, S.camo ? 'camo' : null);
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
  // Striking it while it prowls: the blade rings on its armour and it turns on you.
  if (S.prowl && monster.prowling && (monster.state === 'prowl' || monster.state === 'search')) {
    audio.hitShell(); vm.hit(); sparks(hit.point);
    S.prowl.aware = 1; S.prowl.last.copy(player.pos);
    huntPlayer(S.prowl);
    return;
  }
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
    // Spider silk: the parry wraps its legs, slowing it for a few seconds.
    if (S.powers.silk) { monster.web(POWERS.SILK_T * (1 + 0.25 * (S.powers.silk - 1)), POWERS.SILK_SLOW); ui.pulseAbility('silk'); audio.swish(); }
    tip(3);
    return;
  }
  const stunned = monster.state === 'stunned';
  let dmg = monster.state === 'grapple'
    ? FIGHT.HIT * FIGHT.SAC_MUL * (S.powers.eye ? POWERS.EYE_DMG : 1)
    : FIGHT.HIT * (hit.weak ? 1.25 : 0.35) * (stunned ? 1.6 : 1) * (hit.weak && S.powers.eye ? POWERS.EYE_DMG : 1);
  // Camouflage ambush: the first stab right after it lost you.
  const ambush = S.powers.camo && S.camoT < 1.2 && hit.weak && monster.state !== 'grapple';
  if (ambush) { dmg *= POWERS.CAMO_HIT; S.camoT = 9; ui.pulseAbility('camo'); audio.monsterHurt(0.9); }
  if (!F.sac) dmg = Math.min(dmg, Math.max(0, monster.hp - monster.maxHp * 0.15)); // it lives until he comes
  const hp = monster.hurt(dmg);
  // Formic acid: a stab in a membrane keeps burning for a few seconds.
  if (hit.weak && S.powers.acid && hp > 0) { if (S.acidT <= 0) ui.pulseAbility('acid'); S.acidT = POWERS.ACID_T; }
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
    onLine: (i, line) => { if (line.columns) collapseColumns(); if (i === lines.length - 1) teacher.dim(); },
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
  audio.doorOpen(A.doorKind); audio.alarmStart(2);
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
  grapple.cancel(player); reach.snap();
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
  S.prowlDeath = !!S.prowl;
  S.phase = 'dead';
  S.stats.deaths++;
  player.enabled = false;
  grapple.cancel(player);
  reach.snap();
  stopTalk(); S.pending = null;
  audio.alarmStop(); audio.roar(1); audio.setTension(0); audio.setProximity(0); audio.slowmo(false);
  ui.tension(0); ui.chase(false); ui.flash(0.8);
  input.unlock();
  S.camo = false; ui.stealth(0, null);
  $('dead-msg').textContent = S.room < 0
    ? 'أمسك بك قبل أن تبلغ البوابة! ستبدأ المطاردة من جديد.'
    : S.prowlDeath
      ? 'أمسك بك وهو يجوب الممر. ستعود إلى أول الممر وكل ما شرّحته يبقى معك. حين يخرج: انخفض بـ Ctrl، وأطفئ الكشاف بـ Q، ولا تركض.'
      : S.room === COUNT
        ? 'سقطت في المواجهة. ستبدأ القتال من جديد بصحة كاملة. تذكّر: الأغشية بين حلقاته، والصدّ لحظة الانقضاض، والخطاف بالزر الأيمن نحو حلقات الأعمدة، وقدراتك العلمية.'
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
  if (S.prowlDeath) {                      // caught while it prowled: back to the foot of the stairs
    S.prowlDeath = false;
    endProwl(true);
    const r = curRoom();
    gallery.alarm.intensity = 0; gallery.flicker = 0;
    player.spawn(0, r.Z(LAYOUT.ST + 1.2), 0);
    S.upper = false;
    S.phase = 'play';
    player.enabled = true;
    objectives();
    input.lock();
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
  { const keep = RUN.progress; freshRun(RUN); RUN.progress = keep; chProg(CAMPAIGN).complete = true; chProg(CAMPAIGN).done = []; chProg(CAMPAIGN).last = 0; saveRun(RUN); setRunPlan(planFor(chapterId())); }   // next playthrough: new layout, other chapters kept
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
      return it.board ? `📋 اقرأ الشرح: ${ex.def.name}${ok}` : `${ex.dissectable ? '🔪 شرّح بمشرط اليد اليسرى' : '🖐️ افحص'}: ${ex.def.name}${ok}`;
    }
    case 'key': return it.room.keyState === 'shown' ? '🖐️ مدّ يدك اليسرى وخذ المفتاح' : it.room.keyState === 'taken' ? null : '🗄️ خزانة عينات · أدراجها مقفلة';
    case 'cabinet': return '🗄️ خزانة عينات · أدراجها مقفلة';
    case 'terminal': return it.room.quizState === 'solved' ? '✔ تم الحل' : '🖐️ لوحة أسئلة الباب';
    case 'door': return it.room.arena || it.room.doorState !== 'locked' ? null : it.room.locksDone ? '🖐️ أجب عن أسئلة اللوحة لفتح الباب' : it.room.nextLock.lock.type === 'winch' ? '🪝 الباب يُفتح برافعة الونش (الزر الأيمن)' : '🖐️ افحص آلية الباب';
    case 'pc': return '🖥️ قاعدة بيانات المفصليات';
    case 'clue': return it.room.foundClues.has(it.clue) ? '📝 مدوَّنة في دفتر الأدلة' : '🖐️ اقرأ اللوحة ودوّنها';
    case 'pickup': return it.item.kind === 'fuse' ? '🖐️ خذ المصهر' : '🖐️ خذ مقبض الونش';
    case 'note': return S.notesRead?.has(it.note) ? '📄 وثيقة مقروءة' : '📄 اقرأ الوثيقة';
    case 'secret': return {
      curtain: '🔦 الستارة تتحرك… خلفها فراغ. أزِحها بيدك اليسرى',
      painting: '🔦 اللوحة ليست مثبتة بالجدار… ادفعها بيدك اليسرى',
      shelf: '🔦 آثار جرّ على الأرض… اسحب الخزانة بيدك اليسرى',
    }[it.secret.kind] || null;
    default: return null;
  }
}
function updateHover() {
  hover = null; aimAnchor = null; aimLever = null;
  if (!input.locked || ui.modal || S.room < 0 || S.cine || S.pending) { ui.hint(null); return; }
  raycaster.setFromCamera(center, engine.camera);
  raycaster.far = PLAYER.REACH;
  // A disguised entrance only gives itself away under the torch.
  const hit = raycaster.intersectObjects(gallery.hits(), false).find((h) => player.flashOn || h.object.userData.interact?.type !== 'secret');
  if (hit) { hover = hit.object; hoverPoint.copy(hit.point); ui.hint(hintFor(hover.userData.interact)); return; }
  if (S.hasTools && !grapple.active) {
    raycaster.far = HOOK.RANGE;
    // Right hand: a lever out of reach (the atrium gate).
    const lh = raycaster.intersectObjects(gallery.levers(), false)[0];
    if (lh && !lh.object.userData.lever.done) { aimLever = lh.object; ui.hint(lh.object.userData.lever.winch ? '🪝 الزر الأيمن: اسحب رافعة الونش' : '🖐️ الزر الأيمن: اسحب الرافعة باليد اليمنى'); return; }
    const ah = raycaster.intersectObjects(gallery.anchors(), false)[0];
    if (ah) {
      const A = ah.object.userData.anchor;
      if (!A.room.arena && S.upper) { ui.hint(null); return; }
      if (!A.ready()) ui.hint('🔒 المرساة مقفلة: خذ المفتاح أولاً');
      else if (!A.canFire(player.pos)) ui.hint('🪝 اقترب من الحلقة');
      else { aimAnchor = ah.object; ui.hint('🪝 الزر الأيمن: أطلق اليد اليمنى نحو الحلقة'); }
      return;
    }
  }
  ui.hint(null);
}

// A lever in the crosshair (right button: the right hand drags it down).
function leverInSight() {
  if (!S.hasTools || grapple.active) return null;
  raycaster.setFromCamera(center, engine.camera);
  raycaster.far = HOOK.RANGE;
  const lh = raycaster.intersectObjects(gallery.levers(), false)[0];
  return lh && !lh.object.userData.lever.done ? lh.object : null;
}
// A hook ring in the crosshair, whatever else is closer (right button fires the hook).
function anchorInSight() {
  if (!S.hasTools || grapple.active) return null;
  raycaster.setFromCamera(center, engine.camera);
  raycaster.far = HOOK.RANGE;
  const ah = raycaster.intersectObjects(gallery.anchors(), false)[0];
  if (!ah) return null;
  const A = ah.object.userData.anchor;
  return !A.room.arena && S.upper ? null : ah.object;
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
  for (const ev of monster.events.splice(0)) if (ev === 'smash') smashFx();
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
  // Moult renewal: wounds close faster and sooner.
  const regenK = S.powers.regen ? POWERS.REGEN_MUL * (1 + 0.25 * (S.powers.regen - 1)) : 1;
  const regenDelay = S.powers.regen ? POWERS.REGEN_DELAY : FIGHT.REGEN_DELAY;
  if (F.sinceHit > regenDelay && F.hp < PLAYER.HP) F.hp = Math.min(PLAYER.HP, F.hp + FIGHT.REGEN * regenK * dt);
  ui.hp(F.hp / PLAYER.HP);
  // Formic acid burning in its wounds (it never steals the killing blow before he comes).
  if (S.acidT > 0) {
    S.acidT = Math.max(0, S.acidT - dt);
    if (monster.alive) {
      let dmg = POWERS.ACID_DPS * (1 + 0.3 * (S.powers.acid - 1)) * dt;
      if (monster.state !== 'grapple') dmg = Math.min(dmg, Math.max(0, monster.hp - monster.maxHp * 0.15));
      if (dmg > 0) ui.boss(monster.hurt(dmg, true) / monster.maxHp);
    }
  }
  updateCamo(dt, dist);
  for (const k of ['shell', 'dash', 'glow']) if (S.cd[k] > 0) { S.cd[k] = Math.max(0, S.cd[k] - dt); if (S.cd[k] === 0 && S.arena === 'fight') { audio.ready(); ui.pulseAbility(k); } }
  updateAbilityHUD();
  const alive = monster.alive, tk = alive ? clamp(1 - (dist - 1.5) / 12, 0, 1) : 0;
  ui.tension(tk * 0.8);
  audio.setProximity(tk);
  if (alive) {
    gallery.flicker = tk * 0.5;
    cues(dt, dist);
    F.tipT -= dt;
    if (F.tipT <= 0) {
      F.tipT = 10 + Math.random() * 6;
      const pool = [0, 0, 4];
      if (gallery.arena?.anchors?.length) pool.push(2);
      if (S.powers.camo) pool.push(6);
      if (S.powers.glow) pool.push(5);
      tip(pool[Math.floor(Math.random() * pool.length)]);
    }
  }
}
function updateAbilityHUD() {
  const st = {};
  for (const type of POWER_ORDER) {
    const lv = S.powers[type];
    if (!lv) { st[type] = { k: 0, text: '—' }; continue; }
    if (type === 'shell' || type === 'dash' || type === 'glow') {
      const k = S.cd[type] > 0 ? Math.min(1, S.cd[type] / cdMax(type)) : 0;
      st[type] = { k, text: k > 0 ? `${toAr(Math.ceil(S.cd[type]))} ث` : type === 'dash' ? 'Shift ×٢' : type === 'glow' ? 'Q نحوه' : 'جاهز' };
    } else if (type === 'tough') st[type] = { k: 0, text: S.fight?.toughUsed ? 'استُهلكت' : 'مفعّلة' };
    else if (type === 'silk') st[type] = { k: 0, text: monster.webT > 0 ? 'أرجله مقيّدة' : 'مع الصدّ' };
    else if (type === 'acid') st[type] = { k: 0, text: S.acidT > 0 ? 'يسري الحمض' : 'مع الطعن' };
    else if (type === 'camo') st[type] = { k: 0, text: S.camo ? 'مُموَّه' : 'Ctrl + بطء' };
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

// Chapter creatures: their own cues (the phage injecting, the worm erupting from the floor).
function creatureEvent(ev) {
  const h = monster.headPos;
  if (ev === 'erupt') { audio.roar(0.45); audio.collapse(false); fx.rockfall(h.x, h.z, 2.2, 1.6, 22, { y: 0.4, big: 0.3 }); player.addTrauma(0.35); }
  else if (ev === 'inject') audio.critter('whine');
}
function updatePlay(dt, t) {
  monster.noise = player.noise;
  if (monster !== arthro && monster.events.length) for (const ev of monster.events.splice(0)) creatureEvent(ev);
  S.slashCD = Math.max(0, S.slashCD - dt);
  S.parryCD = Math.max(0, S.parryCD - dt);
  S.tipCD = Math.max(0, S.tipCD - dt);
  grapple.update(dt, player, engine.camera);
  reach.update(dt, engine.camera);
  if (S.cine) { updateCine(dt); return; }
  if (S.intro) { updateEntryCine(dt); return; }
  player.update(dt, colliders());
  ui.stamina(player.staminaK, player.exhausted, player.dashT > 0);
  if (player.crouched !== S.crouchUI) { S.crouchUI = player.crouched; ui.crouch(player.crouched); audio.crouch?.(player.crouched); }
  updateHover();
  updateTalk(dt);
  if (S.pending) {
    S.pending.t -= dt;
    if (S.look) updateLookAt(dt * 1.5);
    if (S.pending.t <= 0) { const p = S.pending; S.pending = null; openDissection(p.ex, p.r); return; }
  }
  const r = curRoom();
  timerDt = dt;
  if (S.room === 0) updateSideEntry();
  if (S.room < 0) { if (player.pos.z < -1.5) enterGallery(); }
  else if (S.room < COUNT) {
    if (r && (r.doorState === 'open' || r.doorState === 'opening') && player.pos.z < r.z1 - 1.2) enterNext();
    else {
      if (!S.chase && !S.prowl) updateDread(dt);
      updateHunt(dt);
      updateLockHints(dt, r);
      maybeProwl();
    }
  } else if (S.room === COUNT && S.arena === 'escape') {
    updateEscape(dt);
    if (player.pos.z < gallery.arena.z1 - 1.0) { startOutro(); return; }
  }
  updateProwl(dt);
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
  voice.pause(S.phase === 'play' && !!ui.modal && !S.explaining);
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
  grapple.sync(engine.camera); reach.sync(engine.camera);   // cables leave exactly from the drawn nozzles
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

// ---------- Input wiring ----------
// Left button = the left hand: what is in the crosshair (it flies out on its cable) > skip a line > the
// scalpel strike. Right button = the right hand: a lever, else an anchor ring.
// Space: jump. Ctrl: crouch (a toggle). Q torch, X X-ray, F phone, M mute, double Shift: dash (fight).
input.on('click', () => {
  if (S.phase !== 'play') return;
  if (ui.modal === 'phone') { togglePhone(); return; }
  if (ui.modal) return;
  if (!input.locked) { lockPointer(); return; }
  if (S.cine) return;
  if (S.intro) { if (S.intro.t > 1) endEntryCine(); return; }
  if (hover) { useLeftHand(); return; }
  if (S.talk?.skip) { skipLine(); return; }
  knifeSlash();
});
let rclickToast = 0;
input.on('rclick', () => {
  if (S.phase !== 'play' || ui.modal || S.cine || S.intro) return;
  if (!input.locked) { lockPointer(); return; }
  const lv = aimLever || leverInSight();
  if (lv) { pullLever(lv); return; }
  const a = aimAnchor || anchorInSight();
  if (a) { fireHook(a); return; }
  if (S.hasTools && !grapple.active) {
    audio.locked();
    const now = performance.now();
    if (now - rclickToast > 2500) { rclickToast = now; ui.toast('🪝 لا شيء تمسكه اليد اليمنى في مرمى التصويب', 1500); }
  }
});
function togglePhone() {
  if (S.phase !== 'play' || S.cine || S.intro) return;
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
  if (S.phase !== 'play' || ui.modal || S.cine || S.intro) return;
  if (code === 'KeyQ') { const on = player.toggleFlash(); audio.flashClick(on); ui.chips(on, S.xray); if (on) tryGlow(); }
  if (code === 'KeyX' && S.room >= 0 && S.room < COUNT) setXray(!S.xray);
  if (code === 'Space') player.jump();
  if (code === 'ControlLeft' || code === 'ControlRight') player.toggleCrouch();
  if ((code === 'ShiftLeft' || code === 'ShiftRight') && S.arena === 'fight') { // double-tap Shift: dash
    const now = performance.now();
    if (now - S.lastShift < 300) { tryDash(); S.lastShift = 0; } else S.lastShift = now;
  }
});
input.on('lock', (locked) => {
  if (locked) { if (ui.modal === 'pause') { ui.hide('screen-pause'); ui.modal = null; } return; }
  if (S.phase === 'play' && !ui.modal) { ui.modal = 'pause'; ui.show('screen-pause'); }
});

window.addEventListener('beforeunload', (e) => {
  if (S.phase === 'play' && !DEBUG) { e.preventDefault(); e.returnValue = ''; }
});

function toggleMute() {
  settings.muted = !settings.muted;
  audio.setMuted(settings.muted);
  voice.setMuted(settings.muted || !settings.voiceOn);
  if (S.talk) S.talk.spoken = false;     // the line goes on at reading pace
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
  $('chk-voice').checked = settings.voiceOn; $('chk-subs').checked = settings.subs; $('vvol').value = settings.vvol; $('vvol-val').textContent = Math.round(settings.vvol * 100) + '٪'; showVoiceStatus();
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
ui.explain = null;   // text only: no read-aloud
$('btn-title-settings')?.addEventListener('click', () => { $('run-seed').textContent = RUN.seed; });
$('btn-settings')?.addEventListener('click', () => { $('run-seed').textContent = RUN.seed; });
$('btn-pause-settings')?.addEventListener('click', () => { $('run-seed').textContent = RUN.seed; });
$('bright').value = settings.bright; $('bright-val').textContent = Math.round(settings.bright * 100) + '٪';
$('bright').addEventListener('input', (e) => { settings.bright = +e.target.value; engine.brightness = settings.bright; $('bright-val').textContent = Math.round(settings.bright * 100) + '٪'; saveSettings(); });
function showVoiceStatus() {
  const st = voice.status();
  const txt = { ok: `جاهز: ${voice.voiceName}`, loading: 'جارٍ تحميل الصوت…', none: 'لا يوجد صوت عربي: الترجمة فقط', failed: 'تعذّر النطق مراراً: الترجمة فقط في هذه الجلسة', unsupported: 'المتصفح لا يدعم تشغيل الصوت' }[st];
  $('voice-status').textContent = txt || st;
  $('btn-voice-test').disabled = st !== 'ok';
}
voice.ready.then(showVoiceStatus);
$('chk-voice').addEventListener('change', (e) => { settings.voiceOn = e.target.checked; voice.setMuted(settings.muted || !settings.voiceOn); saveSettings(); });
$('chk-subs').addEventListener('change', (e) => { settings.subs = e.target.checked; saveSettings(); });
$('vvol').addEventListener('input', (e) => { settings.vvol = +e.target.value; voice.setVolume(settings.vvol); $('vvol-val').textContent = Math.round(settings.vvol * 100) + '٪'; saveSettings(); });
$('btn-voice-test').addEventListener('click', () => { audio.init(); voice.setMuted(false); voice.speak(VOICE_TEST_LINE, { onEnd: () => voice.setMuted(settings.muted || !settings.voiceOn) }); });
$('vol').addEventListener('input', (e) => { settings.vol = +e.target.value; audio.setVolume(settings.vol); $('vol-val').textContent = Math.round(settings.vol * 100) + '٪'; saveSettings(); });
$('chk-fps').addEventListener('change', (e) => { settings.fps = e.target.checked; $('fps').classList.toggle('hidden', !settings.fps); saveSettings(); });
$('chk-shake').addEventListener('change', (e) => { settings.shake = e.target.checked; player.shakeScale = settings.shake ? 1 : 0; saveSettings(); });
// Reset progress (settings are kept): two presses within 4 s, no browser dialog (it would freeze the game).
const SAVE_NOTE = { restored: '(استُعيدت نسخة احتياطية سليمة)', reset: '(كانت البيانات تالفة فبدأت من جديد)', legacy: '(نُقلت من إصدار سابق)', migrated: '(حُدّثت إلى الإصدار الحالي)' };
$('save-status').textContent = SAVE_NOTE[RUN.saveStatus] || '';
let resetArm = 0;
$('btn-reset-progress').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (performance.now() - resetArm > 4000) {
    resetArm = performance.now(); b.textContent = 'اضغط مجدداً للتأكيد';
    setTimeout(() => { if (performance.now() - resetArm >= 4000) b.textContent = 'مسح التقدم'; }, 4100);
    return;
  }
  clearRun();
  location.reload();
});
$('btn-settings-close').onclick = () => {
  audio.click();
  ui.hide('screen-settings');
  ui.modal = null;
  if (settingsReturn) { ui.show(settingsReturn); ui.modal = settingsReturn === 'screen-pause' ? 'pause' : settingsReturn === 'screen-title' ? 'title' : null; }
  else if (S.phase === 'play') input.lock();
};
// Title menu. New game: a fresh seeded layout and progress (if there was any), then pick an entrance.
$('btn-start').onclick = () => { if (S.phase === 'title' || S.phase === 'win') newGame(); };
$('btn-chapter-menu').onclick = () => { ui.hide('screen-chapter-done'); ui.modal = 'title'; S.phase = 'title'; ui.hide('hud'); ui.fade(0, 0.6); ui.show('screen-title'); refreshTitle(); };
document.querySelectorAll('.ent-card').forEach((b) => b.addEventListener('click', () => { if (S.phase === 'title' || S.phase === 'win') startGame(b.dataset.ent); }));
$('btn-continue').onclick = () => {
  if (S.phase !== 'title' && S.phase !== 'win') return;
  const { A, last } = resumeTarget();
  useChapter(A.ch);
  if (last >= 1) startAtSection(last);
  else if (isFirstArea(A) && !doneSet().size) showEntrances();
  else startArrival();
};
$('btn-zones').onclick = () => { if (S.phase === 'title' || S.phase === 'win') openZones(); };
$('btn-zones-close').onclick = () => ui.hide('screen-zones');
refreshTitle();
$('btn-title-settings').onclick = () => openSettings('screen-title');
$('btn-settings').onclick = () => { if (S.phase === 'play' && (!ui.modal || ui.modal === 'pause')) openSettings(ui.modal === 'pause' ? 'screen-pause' : null); };
$('btn-mute').onclick = toggleMute;
$('btn-pause-mute').onclick = toggleMute;
$('btn-pause-settings').onclick = () => openSettings('screen-pause');
$('btn-resume').onclick = () => { ui.hide('screen-pause'); ui.modal = null; input.lock(); };
// A restart from the pause menu is a new playthrough: a new seeded layout (a death retry keeps the layout).
$('btn-restart').onclick = () => { pickChapter(chapterId()); };
$('btn-retry').onclick = retry;
$('btn-again').onclick = () => newGame();

if (DEBUG) {
  Object.assign(window, {
    __game: {
      engine, gallery, get monster() { return monster; }, player, useChapter, chapterComplete, chProg, pickChapter, spawnMonster, teacher, vm, grapple, S, ui, fx, audio, LAYOUT, feed, pip,
      solveRoom, startGame, newGame, enterArea, startArrival, doneSet, chapterId, chapterComplete, enterNext, enterGallery, enterArena, startFight, startDeathScene, startOutro, curRoom,
      startSacrifice, stopTalk, say, hint, needRoom, irOn, irOff, openSecret, irCam,
      grantAbility, setXray, revealKey, takeKey, giveTools, openPC, interactWith: (o) => { hover = o; interact(); },
      voice, RUN, puzzles, readNote, zoneIntro, startSide, startAtSection, openZones, markDone, openLock, readClue, pickUp, winchPulled, lockSolved, startEntryCine, endEntryCine, startProwl, spawnProwler, endProwl, damageColumn, collapseColumns, warmNext,
      reach, pullLever, leverPulled, useLeftHand, setHover: (o, pt) => { hover = o; if (pt) hoverPoint.copy(pt); },
    },
  });
}

boot();
