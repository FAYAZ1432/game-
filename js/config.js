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
};

export const MONSTER = {
  SPAWN_DELAY: 2.0,   // alarm -> wall burst (s)
  ROAR_TIME: 0.9,     // burst -> starts moving (s)
  START_SPEED: 3.0,
  MAX_SPEED: 5.4,     // always below PLAYER.RUN so sprinting escapes
  RAMP: 0.8,          // m/s^2
  TURN: 2.4,          // rad/s, low enough to juke around pedestals
  CATCH: 1.3,         // head-to-player distance that kills (m)
  SEGMENTS: 14,
  SPACING: 0.46,
};

export const DOOR = {
  OPEN_TIME: 2.4,     // vault door slide duration (s)
  SEAL_TIME: 0.35,    // shutter slam duration (s)
};

export const QUIZ = {
  PER_ROOM: 3,
  FINAL: 5,
};

// Render quality presets. Switching is live (see engine.setQuality).
export const QUALITY = {
  low:    { pixelRatio: 1,   shadows: false, shadowSize: 512,  shadowSpots: 0, bloom: false, envIntensity: 0.22 },
  medium: { pixelRatio: 1.5, shadows: true,  shadowSize: 1024, shadowSpots: 1, bloom: false, envIntensity: 0.25 },
  high:   { pixelRatio: 2,   shadows: true,  shadowSize: 2048, shadowSpots: 3, bloom: true,  envIntensity: 0.28 },
};

export const STORAGE_KEY = 'arthropod-gallery-settings-v1';
