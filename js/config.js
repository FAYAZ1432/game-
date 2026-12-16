// Global tuning constants shared by every module (single source of truth).

export const ROOM = {
  W: 14,          // width  (x: -W/2 .. W/2)
  D: 18,          // depth  (room i spans z: -i*D .. -(i+1)*D)
  H: 6,           // ceiling height
  WALL: 0.3,      // wall thickness (each room owns half on shared walls)
  DOOR_W: 2.6,
  DOOR_H: 3.4,
  COUNT: 10,
};

export const PLAYER = {
  RADIUS: 0.35,
  EYE: 1.65,
  WALK: 3.4,
  RUN: 6.4,
  ACCEL: 14,
  FOV: 70,
  FOV_RUN: 78,
  REACH: 3.6,     // interaction ray length (m)
  BACK_RUN: 0.9,  // sprint speed factor when running backwards (look-back escape)
  STAMINA: 6.5,   // seconds of sprint at full bar (grows with passive abilities)
  STAMINA_REGEN: 0.85,
  STAMINA_DELAY: 0.6,
  DASH_SPEED: 9.5,
  DASH_TIME: 2.2,
  LOOK_SMOOTH: 28, // mouse smoothing (higher = snappier)
};

export const MONSTER = {
  SPAWN_DELAY: 1.3,   // alarm -> wall burst (s)
  ROAR_TIME: 0.8,     // burst -> starts moving (s)
  OPENING_DELAY: 2.5, // opening chase: start -> monster appears
  START_SPEED: 3.0,
  MAX_SPEED: 5.4,     // always below PLAYER.RUN so sprinting escapes
  RAMP: 0.8,          // m/s^2
  TURN: 2.4,          // rad/s, low enough to juke around pedestals
  CATCH: 1.3,         // head-to-player distance that kills (m)
  SEGMENTS: 14,
  SPACING: 0.46,
};

export const DOOR = {
  OPEN_TIME: 4.0,     // vault door slide duration (s) - jams open slowly while the monster comes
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
  FOG_IN: 0x030506, DENSITY_IN: 0.045, EXPOSURE_IN: 1.05,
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

// Abilities are permanent once gained: actives (1-4) and the shell recharge after use instead of being
// consumed. Each extra source of the same ability levels it up: shorter cooldown, stronger effect.
export const POWERS = {
  WEB_TIME: 4.5, WEB_SLOW: 0.3,
  STING_TIME: 3.0,
  CLOUD_TIME: 3.5,
  SHELL_STUN: 2.5,
  CD: { dash: 9, web: 13, sting: 15, cloud: 12, shell: 20 },  // seconds at level 1
  CD_LEVEL: 0.82,   // cooldown multiplier per extra level
  CD_MIN: 0.45,     // cooldown never drops below 45 % of the base
  EFFECT_LEVEL: 0.15, // +15 % duration/strength per extra level
};

export const STORAGE_KEY = 'arthropod-gallery-settings-v1';
