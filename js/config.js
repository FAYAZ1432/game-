// Global tuning constants shared by every module (single source of truth).

// Each of the 10 sections: a stair hall coming down from the previous upper floor, a wide nave with
// colonnaded aisles, a transept whose two end bays are unlit, two dark storage alcoves and four HIDDEN
// side rooms (exhibits, explanations, a PC, the key) whose entrances are disguised (velvet curtain,
// hinged painting, sliding bookcase, low passage behind a folding screen). At the far end an upper floor
// (mezzanine) reached only with the grappling hook holds the door and the quiz board.
export const ROOM = {
  W: 26,          // ground-floor width (x: -W/2 .. W/2): nave + aisles + hidden rooms / bays / alcoves
  MW: 14,         // stair hall + upper floor width (x: -MW/2 .. MW/2) = the aisles' outer walls
  D: 38.4,        // depth (section i spans z: -i*D .. -(i+1)*D)
  H: 9.0,         // nave ceiling height
  HG: 5.5,        // aisle / transept bay ceiling height (the colonnade carries the clerestory above it)
  WALL: 0.3,      // wall thickness (each section owns half on shared walls)
  DOOR_W: 2.6,
  DOOR_H: 3.4,
  COUNT: 10,
  UP: 4.2,        // upper floor (mezzanine) level: the door, quiz board and upper PC
  ST: 6.4,        // stair hall depth: 1.2 m landing at UP + a flight down to the nave
  CW: 8.0,        // nave width (between the two colonnades)
  HS: 4.0,        // hidden rooms / storage alcoves ceiling height
  MZ: 32.4,       // distance into the section of the mezzanine front wall
  HA: 16.5,       // section 0 (the central atrium): roof height over the nave and the high walkways
};

// Final hall (after section 10): the fight with the giant arthropod. Exit door leads to the street.
export const ARENA = { D: 34, W: 28, H: 12 };

export const PLAYER = {
  RADIUS: 0.35,
  EYE: 1.65,
  WALK: 3.4,
  RUN: 6.4,
  ACCEL: 14,
  FOV: 70,
  FOV_RUN: 78,
  REACH: 3.6,     // interaction ray length (m)
  HP: 100,        // health during the final fight
  BACK_RUN: 0.9,  // sprint speed factor when running backwards (look-back escape)
  STAMINA: 6.5,   // seconds of sprint at full bar (grows with passive abilities)
  STAMINA_REGEN: 0.85,
  STAMINA_DELAY: 0.6,
  DASH_SPEED: 9.5,
  DASH_TIME: 2.2,
  LOOK_SMOOTH: 28, // mouse smoothing (higher = snappier)
  JUMP_V: 4.9,     // Space: take-off speed (m/s) -> ~0.8 m of clearance
  GRAVITY: 15,     // m/s^2 (a little above real gravity: snappy, game-like arcs)
  STEP_UP: 0.3,    // ledges up to this high are stepped onto; low obstacles (colliders with a top) are jumped onto
  AIR_CONTROL: 0.35, // acceleration multiplier while airborne
  CROUCH_EYE: 0.98, // Ctrl (toggle): eye height while crouched
  CROUCH_SPEED: 0.45, // walk speed multiplier while crouched (no sprint, near-silent steps)
};

// Stealth: how the monster notices you while it prowls a corridor (and loses you in a chase).
export const STEALTH = {
  SIGHT: 17,        // max sight distance (m) when standing in light with the flashlight on
  FOV: 1.25,        // half-angle of its vision cone (rad); inside FEEL m it senses you anyway
  FEEL: 2.6,
  CROUCH_VIS: 0.32, // visibility multiplier while crouched
  DARK_VIS: 0.55,   // ...in a dark aisle / bay / alcove (scaled by the ambient occlusion there)
  FLASH_VIS: 1.7,   // ...with the flashlight on
  HEAR: 13,         // a sprint is heard this far (scaled by the player's noise 0..1)
  RISE: 1.15,       // awareness gain per second at full visibility
  FALL: 0.22,       // awareness loss per second when nothing is noticed
  SUSPECT: 0.45,    // awareness at which it stops and comes to look
  LOSE_T: 4.5,      // chase: out of sight this long (crouched / in a hidden room) -> it loses you
  CHASE_MAX: 26,    // a corridor prowl chase gives up after this long
  PROWL_SPEED: 1.75,
  SEARCH_SPEED: 2.7,
  AT: [55, 85],     // the prowl starts this long (s, random in range) after entering a corridor
};

export const MONSTER = {
  SPAWN_DELAY: 1.3,   // alarm -> wall burst (s)
  ROAR_TIME: 0.8,     // burst -> starts moving (s)
  OPENING_DELAY: 2.5, // opening chase: start -> monster appears
  START_SPEED: 3.0,
  MAX_SPEED: 5.4,     // always below PLAYER.RUN so sprinting escapes
  CATCHUP: 6.0,       // far behind (> FAR m): closes the gap to keep the pressure on, still below RUN
  CLOSE_SPEED: 4.8,   // on your heels (< NEAR m): eases off a little so a sprint always opens a gap
  FAR: 14, NEAR: 3.2,
  LEAD: 0.35,         // aims this far (s) ahead of your motion: juking around pedestals pays off
  RAMP: 0.8,          // m/s^2
  TURN: 2.4,          // rad/s, low enough to juke around pedestals
  CATCH: 1.3,         // head-to-player distance of a bite (m)
  GRACE_KNOCK: 8,     // first bite of a chase only knocks you forward (the second one kills)
  GRACE_STUN: 1.3,    // ...while it recoils for this long
  SEGMENTS: 14,
  SPACING: 0.46,
  LOOK: 4.6,          // context steering: look-ahead of each candidate heading (m)
  BODY_R: 0.78,       // obstacle clearance kept by the head (m)
  CLIMB: 1.25,        // low obstacles up to this high (benches, crates, desks, cars) are climbed over
};

export const DOOR = {
  OPEN_TIME: 4.4,     // vault door slide duration (s) - jams open slowly while the monster comes
  PASS_AT: 0.5,       // fraction of the slide after which the gap (~2.3 m) lets you through
  SEAL_TIME: 0.35,    // shutter slam duration (s)
};

export const QUIZ = {
  PER_ROOM: 3,
  FINAL: 5,
};

// Render quality presets. Switching is live (see engine.setQuality). pixelRatio is further capped by
// Math.min(window.devicePixelRatio, 2) and adapted at runtime from the measured frame rate.
export const QUALITY = {
  low:    { pixelRatio: 1,   shadows: false, shadowSize: 512,  shadowSpots: 0, bloom: false, envIntensity: 0.22, envOut: 0.55, dust: 0,    shafts: false, grain: false, moonShadow: false },
  medium: { pixelRatio: 1.5, shadows: true,  shadowSize: 1024, shadowSpots: 1, bloom: false, envIntensity: 0.25, envOut: 0.6,  dust: 700,  shafts: true,  grain: false, moonShadow: false },
  high:   { pixelRatio: 2,   shadows: true,  shadowSize: 2048, shadowSpots: 3, bloom: true,  envIntensity: 0.28, envOut: 0.65, dust: 1500, shafts: true,  grain: true,  moonShadow: true },
};

// Atmosphere: indoor/outdoor fog + exposure targets (engine lerps between them), night sky, dust.
export const ATMOS = {
  FOG_IN: 0x030506, DENSITY_IN: 0.034, EXPOSURE_IN: 1.05,
  FOG_OUT: 0x0e121b, DENSITY_OUT: 0.021, EXPOSURE_OUT: 1.22,
  SKY_ZENITH: 0x02040a, SKY_HORIZON: 0x161a24, SKY_GLOW: 0x3c2612,
  MOON_DIR: [-0.36, 0.42, -0.83],   // toward the moon (above the museum seen from the approach)
  CLOUD_COVER: 0.52,
  DUST_BOX: [16, 7, 16], DUST_SIZE: 0.009, DUST_GAIN: 0.1,
  SHAFT_GAIN: 0.1,
  GALLERY_ENV_GAIN: 10,             // indoor PMREM radiance scale (reflections); diffuse fill comes from the hemisphere light
  LAMP_SPOTS: 5,                    // pooled spotlights given to the nearest street lamps outdoors
  LAMP_INTENSITY: 120,
};

// Opening approach (outside the entrance, +Z side of room 0).
export const APPROACH = { START_Z: 40, MONSTER_Z: 60 };

// Grappling hook: fired with the left mouse button at an anchor ring (upper floor, arena columns).
export const HOOK = {
  RANGE: 18,        // max distance to an anchor (m)
  SPEED: 46,        // grapple head flight speed (m/s)
  PULL: 11,         // reel-in speed (m/s along the path)
  MIN_T: 0.75, MAX_T: 1.7,
  TUG_T: 0.6,       // right hand dragging a lever down its arc (s)
  REACH_SPEED: 24,  // left hand flying out on its cable to what you clicked (m/s)
  HAND_SCALE: 1.2,  // size of a hand flying in the world (slightly larger than life, to read at range)
};

// Dissection knife: also the melee weapon (slash, parry).
export const KNIFE = {
  RANGE: 2.9,       // reach of a slash (m)
  CD: 0.42,         // time between slashes (s)
  ARC: 0.62,        // half-angle of the slash cone (rad)
  PARRY_STUN: 1.0,  // corridor chase: a well-timed slash stuns the monster (s)
  PARRY_CD: 3.5,
};

// Final fight tuning.
export const FIGHT = {
  HP: 100,          // monster health
  HIT: 8,           // knife damage (x seam / stun / ability multipliers)
  BITE: 34,         // lunge damage to the player
  REGEN: 4,         // player HP/s after REGEN_DELAY without damage
  REGEN_DELAY: 5,
  LUNGE_SPEED: 12, LUNGE_TIME: 0.55, WINDUP: 1.05, RECOVER: 1.25,
  PARRY_WINDOW: 0.34, PARRY_STUN: 1.8,
  SAC_AT: 0.4,      // monster health fraction at which the teacher comes in to sacrifice himself
  SAC_MUL: 3.2,     // knife damage multiplier on the exposed underside while it holds the teacher
  COL_R: 2.6,       // a lunge that crashes within this distance of an arena column damages it
  COL_HITS: 2,      // crashes that break a column (the hook ring on it is lost)
};

// Scientific abilities: earned silently by dissection, hidden until the final fight, where they all
// activate at once. Extra sources of the same ability raise its level (stronger / faster recharge).
export const POWERS = {
  CD: { shell: 14, dash: 3.2, glow: 12 },  // recharge at level 1 (s)
  CD_LEVEL: 0.82,   // recharge multiplier per extra level
  CD_MIN: 0.45,
  DASH_TIME: 0.42,
  GRIP_KNOCK: 0.4,  // knockback / shake multiplier with the stability ability
  TOUGH_DMG: 0.65,  // damage multiplier with shock tolerance
  EYE_DMG: 1.5,     // weak-point damage multiplier
  SENSE_LEAD: 0.55, // early warning before a lunge (s)
  SILK_SLOW: 0.45,  // silk: a parry webs its legs (speed multiplier)...
  SILK_T: 3.2,      // ...for this long (s)
  ACID_DPS: 2.4,    // acid: membrane hits leave formic acid burning (damage per second)...
  ACID_T: 4,        // ...for this long (s, refreshed by every hit)
  CAMO_HIT: 2.2,    // camouflage: knife damage multiplier on a monster that lost track of you
  GLOW_RANGE: 9,    // bioluminescence: Q (flashlight on) facing its head within this range...
  GLOW_STUN: 1.6,   // ...dazzles it this long (s)
  REGEN_MUL: 2.2,   // regeneration: health regen multiplier...
  REGEN_DELAY: 2.4, // ...and the shorter delay after a hit (s)
};

export const STORAGE_KEY = 'arthropod-gallery-settings-v1';
