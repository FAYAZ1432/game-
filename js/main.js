// Game orchestrator: boot, state machine (title -> play -> dead/win), opening chase through the night
// street to the entrance, room flow, alarm + monster chase, door sealing, final collapse, layered
// dissection, PERMANENT abilities (powers 1-4 and the automatic shell recharge after use and level up
// with extra sources; passive lungs stack), flashlight / X-ray, tension, atmosphere, settings, loop.
import * as THREE from 'three';
import { Engine } from './engine.js';
import { Gallery } from './gallery.js';
import { Atmos } from './atmos.js';
import { Monster } from './monster.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { FX } from './fx.js';
import { UI } from './ui.js';
import * as M from './materials.js';
import { ROOMS, POWERS_INFO, ABILITY_BY_EXHIBIT, ORGAN_GROUP, ORGAN_TEXT } from './content.js';
import { ROOM, MONSTER, PLAYER, QUIZ, STORAGE_KEY, APPROACH, POWERS } from './config.js';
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
player.groundAt = (x, z) => gallery.groundAt(x, z);
player.surfaceAt = (x, z) => gallery.surfaceAt(x, z);
monster.groundAt = (x, z) => gallery.groundAt(x, z);
const atmos = new Atmos(engine, gallery, player);
engine.onQuality = (q) => {
  gallery.applyQuality(q);
  atmos.applyQuality(q);
  // Medium/high: the hand-held flashlight casts real soft shadows (pedestals/specimens throw silhouettes).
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

const POWER_KEYS = { Digit1: 'dash', Digit2: 'web', Digit3: 'sting', Digit4: 'cloud' };
const newStats = () => ({ answered: 0, firstTry: 0, deaths: 0, start: performance.now(), dissected: 0, powersUsed: 0 });
const ACTIVE = ['dash', 'web', 'sting', 'cloud', 'shell'];
const noPowers = () => ({ dash: 0, web: 0, sting: 0, cloud: 0, shell: 0, lung: 0 });
const noCooldowns = () => ({ dash: 0, web: 0, sting: 0, cloud: 0, shell: 0 });
// Level scaling for permanent abilities.
const cdMax = (type) => POWERS.CD[type] * Math.max(POWERS.CD_MIN, Math.pow(POWERS.CD_LEVEL, Math.max(0, (S.powers[type] || 1) - 1)));
const power = (type) => 1 + POWERS.EFFECT_LEVEL * Math.max(0, (S.powers[type] || 1) - 1);
const S = {
  phase: 'boot',      // boot | title | play | dead | win
  room: 0,            // -1 = opening approach outside the entrance
  chase: null,        // { t, spawned, final, opening, skitterT, beatT, growlT, quakeT }
  escape: null,       // final collapse timer
  stats: newStats(),
  powers: noPowers(), // permanent ability levels (0 = not owned); never lost on death
  cd: noCooldowns(),  // remaining recharge time (s) per active ability
  abilities: [],      // [{ type, name, why, from, id }]
  invulnT: 0,         // grace time after the shell blocks a catch
  xray: false,
  paused: false,
};

// ---------- Helpers ----------
const curRoom = () => gallery.room(S.room);
const raycaster = new THREE.Raycaster();
raycaster.far = PLAYER.REACH;
const center = new THREE.Vector2(0, 0);
let hover = null;

function objectives() {
  if (S.room < 0) { ui.setObjectives([{ text: 'اهرب نحو مدخل المعرض!', state: 'active' }, { text: 'Shift للركض · تلفّت بالماوس لترى مطاردك', state: '' }]); return; }
  if (S.room >= ROOM.COUNT) { ui.setObjectives([{ text: 'اهرب بعيداً عن المعرض المنهار!', state: 'active' }]); return; }
  const r = curRoom(); if (!r) return;
  const v = r.exhibits.filter((e) => e.viewed).length, n = r.exhibits.length;
  const solved = r.quizState === 'solved';
  ui.setObjectives([
    { text: `شرّح المعروضات (${toAr(v)}/${toAr(n)})`, state: v === n ? 'done' : 'active' },
    { text: 'أجب عن أسئلة لوحة الباب', state: solved ? 'done' : v === n ? 'active' : '' },
    { text: r.last ? 'اخرج من المعرض قبل أن ينهار!' : 'اهرب عبر الباب إلى الغرفة التالية', state: solved ? 'active' : '' },
  ]);
}

function lockPointer() { if (S.phase === 'play') input.lock(); }

// ---------- Game flow ----------
async function boot() {
  try { await Promise.race([document.fonts.load('900 40px Cairo'), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* fallback font */ }
  gallery.ensure(-1); gallery.ensure(0); gallery.ensure(1); gallery.focus(0);
  player.spawn(0, -2.5, 0);
  // Compile everything (including the hidden sky dome / shafts) now, so the first street frame never hitches.
  const hidden = [atmos.sky, ...atmos.shafts].filter((o) => !o.visible);
  hidden.forEach((o) => { o.visible = true; });
  try { await engine.renderer.compileAsync(engine.scene, engine.camera); } catch (e) { /* optional */ }
  hidden.forEach((o) => { o.visible = false; });
  S.phase = 'title';
  $('loading-note').textContent = 'جاهز. ارفع صوت السماعات قليلاً 🎧';
}

function resetWorld() {
  gallery.disposeAll({ keepFront: true }); // the approach street is static: reuse it between runs
  fx.clear();
  monster.hide();
  audio.alarmStop();
  audio.setProximity(0);
  ui.chase(false);
  ui.tension(0);
  ui.resetDiscoveries();
  ui.togglePhone(false);
  S.chase = null; S.escape = null; S.invulnT = 0;
  S.stats = newStats();
  S.powers = noPowers();
  S.cd = noCooldowns();
  S.abilities = [];
  player.staminaMax = PLAYER.STAMINA; player.regenMul = 1;
  if (!player.flashOn) player.toggleFlash();
  setXray(false, true);
  ui.renderPowers(S.powers, S.abilities);
  ui.chips(player.flashOn, S.xray);
}

// Night street <-> gallery interior: lighting rig, IBL, fog/exposure glide, sky, reverb + ambience.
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

// Opening: night street in front of the gallery, a giant arthropod bursts out of the road behind the player.
function startApproach() {
  monster.hide();
  fx.clear();
  S.room = -1; S.chase = null; S.escape = null;
  gallery.ensure(-1); gallery.ensure(0); gallery.ensure(1); gallery.focus(0);
  gallery.front.clearCraters();
  const r0 = gallery.room(0);
  if (r0.sealed) { gallery.disposeRoom(0); gallery.ensure(0); gallery.focus(0); }
  gallery.alarm.intensity = 0;
  goOutdoor(gallery.front, true);
  player.spawn(0, APPROACH.START_Z, 0);
  S.chase = { t: 0, spawned: false, final: false, opening: true, skitterT: 0, beatT: 0, growlT: 2, quakeT: 0 };
  audio.setTension(0.6);
  ui.setRoom(-1);
  objectives();
}

function startGame() {
  audio.init();
  audio.setMuted(settings.muted);
  ['screen-title', 'screen-pause', 'screen-dead', 'screen-win', 'screen-settings'].forEach((id) => ui.hide(id));
  ui.modal = null;
  resetWorld();
  startApproach();
  S.phase = 'play';
  ui.show('hud');
  player.enabled = true;
  input.lock();
  ui.toast('شيء ضخم يتحرك في الظلام خلفك… اركض نحو مدخل المعرض!', 3800);
}

// Player crossed the entrance: the shutter slams behind, the 10-room gallery begins.
function enterGallery() {
  const r0 = gallery.room(0);
  r0.seal();
  audio.slam();
  audio.collapse(false);
  audio.setTension(0);
  audio.setProximity(0);
  ui.tension(0);
  ui.chase(false);
  fx.rockfall(0, r0.z0 - 0.45, ROOM.DOOR_W + 1, 0.6, 26, { y: 4.5, big: 0.4 });
  player.addTrauma(0.7);
  ui.flash(0.2);
  if (monster.state !== 'hidden') { monster.pin(); audio.roar(0.6); }
  S.chase = null;
  S.room = 0;
  goIndoor(0);
  ui.setRoom(0);
  objectives();
  ui.toast('نجوت! أُغلقت البوابة خلفك. انقر على المعروضات لتشريحها واكتساب قدراتها', 4200);
  setTimeout(() => { monster.hide(); if (S.room >= 0) gallery.disposeFront(); }, 1200);
}

// ---------- Dissection & abilities ----------
const LEGEND = {
  insect: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#ffe14d', 'أنابيب ملبيجي'], ['#f2f2f2', 'القصبات']],
  arachnid: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#ffe14d', 'أنابيب ملبيجي'], ['#ff9ad5', 'الرئات الكتابية']],
  crustacean: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#55d66b', 'الغدد الخضراء'], ['#ff9a8a', 'الخياشيم']],
  myriapod: [['#ff8a3d', 'القناة الهضمية'], ['#ff3344', 'القلب الظهري'], ['#4aa8ff', 'الحبل العصبي'], ['#ffe14d', 'أنابيب ملبيجي'], ['#f2f2f2', 'القصبات']],
};

function dissectSteps(ex) {
  const def = ex.def, group = ORGAN_GROUP[def.kind] || 'none';
  const ab = ABILITY_BY_EXHIBIT[def.id];
  const owned = S.abilities.some((a) => a.id === def.id);
  const points = `<ul>${def.points.map((p) => `<li>${p}</li>`).join('')}</ul>`;
  const info = ab && POWERS_INFO[ab.type];
  const lv = ab ? S.powers[ab.type] || 0 : 0;
  const upgrade = !owned && lv > 0;
  const perm = ab && ab.type === 'lung' ? 'تعمل تلقائياً طوال اللعبة وتتراكم مع كل مصدر جديد.'
    : ab && ab.type === 'shell' ? `تبقى معك حتى النهاية: تصدّ الإمساكة تلقائياً ثم تُعاد شحنها خلال ${toAr(POWERS.CD.shell)} ث.`
    : ab ? `تبقى معك في كل الغرف والمواجهة الأخيرة: استخدمها متى شئت، وتُعاد شحنها خلال ${toAr(POWERS.CD[ab.type])} ث.` : '';
  const abilityHtml = ab ? `<div class="ability-card"><span class="ai">${info.icon}</span>
      <h3>${owned ? 'قدرة دائمة مكتسبة' : upgrade ? 'ترقية قدرة دائمة!' : 'قدرة دائمة جديدة!'} ${ab.name}</h3>
      <p><b>الأصل الحيوي:</b> ${ab.why}</p>
      <p><b>${info.name}</b> (${/^\d$/.test(info.key) ? `المفتاح ${info.key}` : info.key}): ${info.desc}</p>
      <p class="perm">♾️ ${perm}</p>
      ${owned ? '<p class="owned">مفعّلة دائماً في جوالك (F) وعلى الشاشة.</p>' : upgrade ? `<p class="owned">ترتفع إلى المستوى ${toAr(lv + 1)}: شحن أسرع وتأثير أقوى.</p>` : '<p class="owned">ستُفعَّل دائماً في جوالك (F) وعلى الشاشة.</p>'}</div>` : '';
  if (!ex.dissectable) return [{ title: 'المعلومات', icon: '📋', html: points + abilityHtml }];
  const legend = LEGEND[group] ? `<div class="legend">${LEGEND[group].map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')}</div>` : '';
  const organs = `${legend}<ul>${ORGAN_TEXT[group].map((t) => `<li>${t}</li>`).join('')}</ul>`;
  if (group === 'none') {
    return [
      { title: 'الهيكل الخارجي', icon: '🦴', html: points, layer: 0 },
      { title: 'الشفافية والقدرة', icon: '🧬', html: organs + abilityHtml, layer: 1 },
    ];
  }
  return [
    { title: 'الهيكل الخارجي', icon: '🦴', html: points, layer: 0 },
    { title: 'تحت الكيوتكل', icon: '🔬', html: organs, layer: 1 },
    { title: 'الأعضاء والقدرة', icon: '🧬', html: `${legend}<p class="muted">أُزيل الهيكل الخارجي بالكامل لتظهر الأجهزة الداخلية وحدها.</p>${abilityHtml}`, layer: 2 },
  ];
}

function grantAbility(def) {
  const ab = ABILITY_BY_EXHIBIT[def.id];
  if (!ab || S.abilities.some((a) => a.id === def.id)) return;
  S.abilities.push({ ...ab, id: def.id, from: def.name });
  S.powers[ab.type] = (S.powers[ab.type] || 0) + 1;
  if (ab.type === 'lung') player.addLungs();
  if (ACTIVE.includes(ab.type)) S.cd[ab.type] = 0; // a fresh (or upgraded) ability is ready at once
  ui.renderPowers(S.powers, S.abilities);
  ui.pulsePower(ab.type);
  audio.power();
  const lv = S.powers[ab.type];
  ui.toast(`${POWERS_INFO[ab.type].icon} ${lv > 1 ? `ارتقت «${POWERS_INFO[ab.type].name}» إلى المستوى ${toAr(lv)}` : `قدرة دائمة: «${ab.name}»`}: ${POWERS_INFO[ab.type].desc}`, 3400);
}

function setXray(on, silent = false) {
  S.xray = on;
  gallery.rooms.forEach((r) => r.setXray(on));
  ui.chips(player.flashOn, on);
  if (!silent) { audio.xray(on); ui.toast(on ? '🩻 الأشعة السينية: تظهر الأعضاء الداخلية لكل العينات' : 'أُطفئت الأشعة السينية', 1800); }
}

// Smoothly turn the camera toward a specimen, offset so it sits left of the docked panel.
function aimAt(target) {
  const dx = target.x - player.pos.x, dz = target.z - player.pos.z;
  const yaw = Math.atan2(-dx, -dz) - (window.innerWidth > 700 ? 0.22 : 0);
  const pitch = Math.atan2(target.y - PLAYER.EYE, Math.hypot(dx, dz));
  S.look = { yaw: player.yaw + Math.atan2(Math.sin(yaw - player.yaw), Math.cos(yaw - player.yaw)), pitch: clamp(pitch, -1.2, 1.2) };
}
function updateLookAt(dt) {
  const L = S.look; if (!L) return;
  const k = 1 - Math.exp(-6 * dt);
  player.setLook(player.yaw + (L.yaw - player.yaw) * k, player.pitch + (L.pitch - player.pitch) * k);
  player.update(0, gallery.colliders()); // refresh camera transform only (dt = 0: no movement)
  if (Math.abs(L.yaw - player.yaw) < 0.002 && Math.abs(L.pitch - player.pitch) < 0.002) S.look = null;
}

function monsterActive() { return monster.state === 'chase' || monster.state === 'emerge'; }

// Permanent abilities: never consumed. Each use starts a recharge (shorter at higher levels).
function usePower(type) {
  if (S.phase !== 'play' || ui.modal) return;
  const info = POWERS_INFO[type];
  if (!S.powers[type]) { audio.locked(); ui.toast(`لا تملك «${info.name}». شرّح عينات تمنحك هذه القدرة الدائمة.`, 2200); return; }
  if (S.cd[type] > 0) { audio.locked(); ui.toast(`${info.icon} «${info.name}» تُشحن… ${toAr(Math.ceil(S.cd[type]))} ث`, 1200); return; }
  const near = monsterActive() && monster.headPos.distanceTo(player.pos) < 18;
  if (type !== 'dash' && !near) { audio.locked(); ui.toast('لا يوجد وحش قريب لاستخدام هذه القدرة عليه', 1800); return; }
  const k = power(type);
  S.cd[type] = cdMax(type);
  S.stats.powersUsed++;
  if (type === 'dash') { player.dash(k); audio.dash(); ui.flash(0.08); }
  else if (type === 'web') {
    monster.slow(POWERS.WEB_TIME * k, POWERS.WEB_SLOW / k); audio.web();
    fx.puff(monster.headPos.x, 0.8, monster.headPos.z, 50, 1.6);
  } else if (type === 'sting') {
    monster.stun(POWERS.STING_TIME * k); audio.sting(); audio.roar(0.5); ui.flash(0.15);
  } else if (type === 'cloud') {
    monster.confuse(POWERS.CLOUD_TIME * k); audio.cloud();
    fx.puff(player.pos.x, 1.2, player.pos.z, 90, 2.5);
  }
  ui.updateCooldowns(S.powers, S.cd, cdMax, true);
  ui.pulsePower(type);
  ui.toast(`${info.icon} ${info.name}!`, 1200);
}

// Recharge timers tick every frame; a short chime when an ability is ready again.
function tickCooldowns(dt) {
  for (const type of ACTIVE) {
    if (S.cd[type] <= 0) continue;
    S.cd[type] = Math.max(0, S.cd[type] - dt);
    if (S.cd[type] === 0) { ui.pulsePower(type); audio.ready(); }
  }
  ui.updateCooldowns(S.powers, S.cd, cdMax);
}

function interact() {
  if (!hover) return;
  const it = hover.userData.interact, r = it.room;
  if (it.type === 'exhibit') {
    const ex = it.exhibit;
    audio.critter(ex.def.sound);
    input.unlock();
    const steps = dissectSteps(ex);
    aimAt(ex.target);
    ex.spin = false; // hold the specimen still while it is being dissected
    ui.openInfo(ex.def, {
      steps,
      onStep: (i) => { r.setLayer(ex, steps[i].layer ?? 0); player.addTrauma(0.05); },
      onClose: () => {
        S.look = null;
        r.setLayer(ex, S.xray ? 1 : 0);
        ex.spin = ex.def.kind !== 'board';
        const first = r.markViewed(ex);
        if (first && ex.dissectable) S.stats.dissected++;
        if (ui.discover(ex.def)) audio.discover();
        grantAbility(ex.def);
        if (first && r.allViewed) setTimeout(() => ui.toast('أحسنت! لوحة أسئلة الباب جاهزة الآن'), 1500);
        objectives();
        lockPointer();
      },
    });
  } else if (it.type === 'terminal' || (it.type === 'door' && r.doorState === 'locked' && r.allViewed && r.quizState !== 'solved')) {
    if (r.quizState === 'solved') { ui.toast('تم حل أسئلة هذه الغرفة. اهرب عبر الباب!'); return; }
    if (!r.allViewed) {
      audio.locked();
      ui.toast(`شرّح جميع المعروضات أولاً (${toAr(r.exhibits.filter((e) => e.viewed).length)}/${toAr(r.exhibits.length)})`);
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
    if (r.doorState === 'locked') { audio.locked(); ui.toast(`الباب مقفل. شرّح المعروضات (${toAr(r.exhibits.filter((e) => e.viewed).length)}/${toAr(r.exhibits.length)}) ثم أجب عن أسئلته`); }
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
  S.chase = { t: 0, spawned: false, final: r.last, opening: false, skitterT: 0, beatT: 0, growlT: 3, quakeT: 0 };
  objectives();
  if (r.last) setTimeout(() => { if (S.chase?.final) ui.toast('المطاردة الأخيرة! قدراتك الدائمة 1-4 تُشحن ذاتياً: استخدمها مراراً لصد الوحش', 3600); }, 3400);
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
  ui.toast('انفجرت الأرض خلفك! اركض!', 2200);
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
  audio.setProximity(0);
  ui.tension(0);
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
  atmos.setOutdoor(false);
  setTimeout(() => {
    monster.hide();
    gallery.disposeRoom(prevIdx);
    const nr = gallery.ensure(S.room + 1);
    if (S.xray && nr && nr.setXray) nr.setXray(true);
  }, 900);
}

function finalCollapse() {
  const ext = gallery.exterior;
  gallery.current = ROOM.COUNT;
  goOutdoor(ext);
  ext.startCollapse();
  monster.pin();
  audio.alarmStop();
  audio.collapse(true);
  audio.roar(0.9);
  ui.chase(false);
  audio.setProximity(0);
  ui.tension(0);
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
  audio.setProximity(0);
  ui.tension(0);
  ui.chase(false);
  ui.flash(0.8);
  input.unlock();
  $('dead-msg').textContent = S.room < 0
    ? 'أمسك بك قبل أن تبلغ البوابة! ستبدأ المطاردة من جديد.'
    : 'ستعود إلى بداية الغرفة الحالية وتُخلط أسئلتها من جديد. قدراتك دائمة: تبقى كلها معك مشحونة بالكامل.';
  ui.show('screen-dead');
  ui.modal = 'dead';
}

function retryRoom() {
  ui.hide('screen-dead');
  ui.modal = null;
  monster.hide();
  fx.clear();
  S.invulnT = 0;
  S.cd = noCooldowns(); // permanent abilities are kept and come back fully charged
  ui.renderPowers(S.powers, S.abilities);
  if (S.room < 0) {
    startApproach();
    S.phase = 'play';
    player.enabled = true;
    input.lock();
    ui.toast('اركض نحو البوابة! استخدم Shift بحكمة: الطاقة محدودة');
    return;
  }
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
  ui.winSummary({
    time: `${toAr(Math.floor(secs / 60))}:${toAr(String(secs % 60).padStart(2, '0'))}`,
    acc, deaths: S.stats.deaths, answered: S.stats.answered,
    found: ui.discovered.size, total: ui.allExhibits.length,
    dissected: S.stats.dissected, powersUsed: S.stats.powersUsed, abilities: S.abilities,
  });
  ui.show('screen-win');
  ui.modal = 'win';
}

// ---------- Per-frame ----------
function updateHover() {
  hover = null;
  if (!input.locked || ui.modal || S.room < 0) { ui.hint(null); return; }
  raycaster.setFromCamera(center, engine.camera);
  const hit = raycaster.intersectObjects(gallery.hits(), false)[0];
  if (hit) {
    hover = hit.object;
    const it = hover.userData.interact;
    if (it.type === 'exhibit') ui.hint(`${it.exhibit.dissectable ? '🔪 شرّح' : '🖱️ اقرأ'}: ${it.exhibit.def.name}${it.exhibit.viewed ? ' ✓' : ''}`);
    else if (it.type === 'terminal') ui.hint(it.room.quizState === 'solved' ? '✔ تم الحل' : '🖱️ لوحة أسئلة الباب');
    else if (it.type === 'door') ui.hint(it.room.doorState !== 'locked' ? null : it.room.allViewed ? '🖱️ أجب عن أسئلة الباب لفتحه' : '🔒 باب مقفل: شرّح المعروضات أولاً');
  } else ui.hint(null);
}

const _toM = new THREE.Vector3(), _right = new THREE.Vector3();
function updateChase(dt) {
  const c = S.chase;
  if (!c) return;
  c.t += dt;
  if (!c.opening) gallery.alarm.intensity = Math.sin(c.t * 7) > 0 ? 26 : 3;
  const delay = c.opening ? MONSTER.OPENING_DELAY : MONSTER.SPAWN_DELAY;
  if (!c.spawned && c.t > delay) { c.spawned = true; c.opening ? spawnOpeningMonster() : spawnMonster(); }
  if (!c.spawned) return;
  const dist = monster.update(dt, player.pos, gallery.colliders());
  S.invulnT = Math.max(0, S.invulnT - dt);
  if (monster.state === 'chase' && !monster.disabled && dist < MONSTER.CATCH && S.invulnT <= 0) {
    if (S.powers.shell > 0 && S.cd.shell <= 0) {
      // Permanent chitin shield: absorbs the catch, stuns the monster, then recharges.
      const k = power('shell');
      S.cd.shell = cdMax('shell');
      S.stats.powersUsed++;
      S.invulnT = POWERS.SHELL_STUN * k + 0.6;
      monster.stun(POWERS.SHELL_STUN * k);
      audio.shield();
      ui.flash(0.45);
      player.addTrauma(0.6);
      ui.updateCooldowns(S.powers, S.cd, cdMax, true);
      ui.pulsePower('shell');
      ui.toast(`🛡️ صدّ الدرع الكايتيني الإمساكة! اهرب الآن! (يُعاد شحنه خلال ${toAr(Math.ceil(S.cd.shell))} ث)`, 2200);
    } else { die(); return; }
  }
  // Tension: overlay + proximity drone scale with distance.
  const tk = clamp(1 - (dist - MONSTER.CATCH) / 15, 0, 1);
  ui.tension(monster.disabled ? tk * 0.4 : tk);
  audio.setProximity(tk);
  c.growlT -= dt;
  if (c.growlT <= 0 && dist < 16) { c.growlT = 2.5 + Math.random() * 3.5; audio.growl(tk, clamp(_toM.dot(_right) / Math.max(1, dist), -1, 1)); }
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
  ui.stamina(player.staminaK, player.exhausted, player.dashT > 0);
  updateHover();
  tickCooldowns(dt);
  if (S.room < 0) { if (player.pos.z < -1.5) enterGallery(); }
  else if (r && (r.doorState === 'open' || r.doorState === 'opening') && player.pos.z < r.z1 - 1.2) enterNext();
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
  else if (S.look && ui.modal === 'info') updateLookAt(dt);
  gallery.casters = monster.state !== 'hidden' ? monster.segs : null;
  gallery.debris = fx.moving;
  gallery.update(simulate || S.phase === 'title' ? dt : 0, t, player.pos);
  fx.update(simulate || S.phase === 'win' ? dt : 0);
  engine.update(dt, t);
  atmos.update(dt, t);
  engine.render();
  // FPS monitor + low-FPS suggestion.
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
input.on('click', () => {
  if (S.phase !== 'play' || ui.modal) return;
  if (!input.locked) { lockPointer(); return; }
  interact();
});
input.on('key', (code) => {
  if (code === 'KeyM') toggleMute();
  if (code === 'KeyF' && S.phase === 'play' && (!ui.modal || ui.modal === 'pause')) ui.togglePhone();
  if (S.phase !== 'play' || ui.modal) return;
  if (POWER_KEYS[code]) usePower(POWER_KEYS[code]);
  if (code === 'KeyQ') { const on = player.toggleFlash(); audio.flashClick(on); ui.chips(on, S.xray); }
  if (code === 'KeyX' && S.room >= 0 && S.room < ROOM.COUNT) setXray(!S.xray);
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

if (DEBUG) Object.assign(window, { __game: { engine, gallery, monster, player, S, ui, fx, audio, solveRoom, startGame, enterNext, enterGallery, curRoom, usePower, grantAbility, setXray, interactWith: (o) => { hover = o; interact(); } } });

boot();
