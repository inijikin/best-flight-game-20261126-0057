// Merpati Run — tunables for the whole game. One place, plain numbers.
// World units are metres; the runway sits at the end of the valley.
export const VIEW = { width: 1280, height: 720, focal: 620 };

export const PLANE = {
  startX: 0,
  startY: 95,          // metres above the valley floor
  startZ: 0,
  startHeading: 0,     // radians, 0 = straight down the valley
  startThrottle: 0.62,
  cruiseSpeed: 52,     // m/s at full-ish throttle, level flight
  maxSpeed: 96,
  minSpeed: 24,        // below this the wings stop flying
  accel: 14,           // m/s^2 gained per unit of throttle
  drag: 0.24,          // quadratic-ish drag factor
  maxRoll: 0.62,       // radians of bank
  rollRate: 2.6,       // how fast the bank responds
  turnRate: 0.55,      // heading change per second per radian of bank
  maxPitch: 0.26,
  pitchRate: 1.9,
  climbFactor: 0.92,   // vertical speed = speed * sin(pitch) * this
  sinkWhenSlow: 9,     // extra m/s sink below minSpeed
  boostSpeed: 26,      // extra m/s while boosting
  boostDrain: 1.6,     // extra fuel per second while boosting
};

export const FUEL = {
  start: 100,
  baseDrain: 0.16,     // per second, engine idling
  throttleDrain: 0.62, // per second at full throttle
};

export const WORLD = {
  runwayZ: 3000,       // metres from the start line to the runway threshold
  runwayX: 0,
  runwayHalfWidth: 14,
  runwayLength: 260,
  ringCount: 8,
  ringRadius: 26,
  ringScore: 150,
  landingBonus: 500,
  valleyHalfWidth: 260, // gentle hills inside, big mountains outside
  groundBase: 10,       // valley floor height in metres
};

export const SHOT = {
  startSeconds: 6,     // attract flight behind the title screen
  playSeconds: 24,     // autopilot flight for the play shot
  endLimitSeconds: 420, // autopilot may take this long to land
};
