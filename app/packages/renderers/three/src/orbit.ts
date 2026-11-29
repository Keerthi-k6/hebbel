/** The player's drag, kept apart from three.js so it can be tested on its own. */
export interface Orbit {
  yaw: number;
  pitch: number;
}

export const MAX_PITCH = 0.9;
const TAU = Math.PI * 2;

export function newOrbit(): Orbit {
  return { yaw: 0, pitch: 0 };
}

/**
 * Turns a pointer movement into a rotation. A drag across the full width turns the case
 * about half a turn. Junk input (NaN, an empty view) changes nothing.
 */
export function applyDrag(
  orbit: Orbit,
  dx: number,
  dy: number,
  width: number,
  height: number,
): Orbit {
  if (
    ![dx, dy, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    return orbit;
  let yaw = orbit.yaw + (dx / width) * Math.PI;
  yaw -= Math.round(yaw / TAU) * TAU;
  const pitch = Math.max(
    -MAX_PITCH,
    Math.min(MAX_PITCH, orbit.pitch + (dy / height) * Math.PI),
  );
  return { yaw, pitch };
}

/** The drag plus the gentle sway. Under reduced motion the caller passes zero sway. */
export function orbitAngles(
  orbit: Orbit,
  swayYaw: number,
  swayPitch: number,
): Orbit {
  const finite = (v: number) => (Number.isFinite(v) ? v : 0);
  return {
    yaw: orbit.yaw + finite(swayYaw),
    pitch: Math.max(
      -MAX_PITCH,
      Math.min(MAX_PITCH, orbit.pitch + finite(swayPitch)),
    ),
  };
}
