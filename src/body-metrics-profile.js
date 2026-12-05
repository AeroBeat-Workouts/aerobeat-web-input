// @ts-check

/**
 * Portable projected scene proportions, never physical metres or camera placement.
 * @typedef {Readonly<{version:1,units:"projected_world",shoulderWidthWorldUnits:number,shoulderToWristWorldUnits:Readonly<{left:number|null,right:number|null}>,padding:Readonly<{left:number,right:number,top:number,bottom:number}>}>} AeroBodyMetricsProfile
 */

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/** @param {Record<string, unknown>} value @param {string[]} keys */
function exactKeys(value, keys) {
  return Reflect.ownKeys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** @param {unknown} value @returns {value is number} */
function positive(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Closed JSON profile validation shared by capture and restore. @param {unknown} value @returns {value is AeroBodyMetricsProfile} */
export function isBodyMetricsProfile(value) {
  try {
    if (!record(value) || !exactKeys(value, ["version", "units", "shoulderWidthWorldUnits", "shoulderToWristWorldUnits", "padding"]) ||
        value.version !== 1 || value.units !== "projected_world" || !positive(value.shoulderWidthWorldUnits)) return false;
    const arms = value.shoulderToWristWorldUnits;
    const padding = value.padding;
    return record(arms) && exactKeys(arms, ["left", "right"]) &&
      [arms.left, arms.right].every((span) => span === null || positive(span)) &&
      (arms.left !== null || arms.right !== null) &&
      record(padding) && exactKeys(padding, ["left", "right", "top", "bottom"]) &&
      Object.values(padding).every((amount) => typeof amount === "number" && Number.isFinite(amount) && amount >= 0);
  } catch {
    return false;
  }
}

/** Validate then detach and deeply freeze caller-owned input. @param {unknown} value @returns {AeroBodyMetricsProfile} */
export function copyBodyMetricsProfile(value) {
  if (!isBodyMetricsProfile(value)) throw new TypeError("Invalid webcam body metrics profile");
  return Object.freeze({
    version: 1,
    units: "projected_world",
    shoulderWidthWorldUnits: value.shoulderWidthWorldUnits,
    shoulderToWristWorldUnits: Object.freeze({ ...value.shoulderToWristWorldUnits }),
    padding: Object.freeze({ ...value.padding })
  });
}
