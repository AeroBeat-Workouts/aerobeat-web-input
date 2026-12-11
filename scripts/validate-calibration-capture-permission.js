// @ts-check
import assert from "node:assert/strict";
import { createAeroBodyGridService } from "../src/index.js";

/** @param {number} timestampMs @param {{tpose?:boolean,narrow?:boolean}} [options] */
function frame(timestampMs, { tpose = true, narrow = false } = {}) {
  const points = { nose: [.5, .3], left_shoulder: [narrow ? .58 : .6, .4], right_shoulder: [narrow ? .42 : .4, .4],
    left_elbow: [narrow ? .68 : .7, tpose ? .4 : .52], right_elbow: [narrow ? .32 : .3, tpose ? .4 : .52],
    left_wrist: [narrow ? .78 : .8, tpose ? .4 : .55], right_wrist: [narrow ? .22 : .2, tpose ? .4 : .55] };
  return { sourceId: "camera", timestampMs, mirrored: true,
    landmarks: Object.entries(points).map(([name, [x, y]]) => ({ name, x, y, confidence: .95 })) };
}
/** @param {ReturnType<typeof createAeroBodyGridService>} service @param {number} start @param {number} end @param {{tpose?:boolean,narrow?:boolean}} [options] */
function feed(service, start, end, options = {}) {
  for (let time = start; time <= end; time += 250) service.processPoseSample(frame(time, options));
}

// The default remains the existing automatic measured calibration behavior.
const original = createAeroBodyGridService();
feed(original, 0, 2000);
const profile = original.captureBodyMetrics();
assert.ok(profile);assert.equal(original.getCalibrationModel().calibrationMethod, "measured_t_pose");
const explicit = createAeroBodyGridService();explicit.setCalibrationCaptureEnabled(true);feed(explicit, 0, 2000);
assert.deepEqual(explicit.captureBodyMetrics(), profile);

// Off rejects even INITIAL measurement, but preserves the actual measured checklist.
const initial = createAeroBodyGridService();initial.setCalibrationCaptureEnabled(false);feed(initial, 0, 3000);
assert.equal(initial.captureBodyMetrics(), null);assert.equal(initial.getCalibrationModel().calibrationId, null);
assert.equal(initial.getSnapshot().calibrationChecklist.qualified, true, "raw genuine T-pose remains observable for Pause");
initial.setCalibrationCaptureEnabled(true);feed(initial, 3250, 5000);
assert.equal(initial.captureBodyMetrics(), null, "disabled time cannot count toward a new measurement");
initial.setCalibrationCaptureEnabled(true);initial.processPoseSample(frame(5250));
assert.deepEqual(initial.captureBodyMetrics(), profile, "idempotent permission does not restart a genuine enabled hold");

// Off/on between samples also discards an unfinished measurement accumulator.
const partial = createAeroBodyGridService();feed(partial, 0, 1000);
partial.setCalibrationCaptureEnabled(false);partial.setCalibrationCaptureEnabled(true);feed(partial, 1250, 3000);
assert.equal(partial.captureBodyMetrics(), null);partial.processPoseSample(frame(3250));assert.ok(partial.captureBodyMetrics());

// Off rejects healthy re-fire without changing real committed metrics/live tracking.
const healthy = createAeroBodyGridService();feed(healthy, 0, 2000);feed(healthy, 2250, 4000, { tpose: false });
const id = healthy.getCalibrationModel().calibrationId;
healthy.setCalibrationCaptureEnabled(false);feed(healthy, 4250, 7000, { narrow: true });
assert.equal(healthy.getCalibrationModel().calibrationId, id);assert.deepEqual(healthy.captureBodyMetrics(), profile);
assert.equal(healthy.getSnapshot().calibrationChecklist.qualified, true);
assert.equal(healthy.getSnapshot().tracking.freshCalibrationRequired, false);assert.ok(healthy.getFreshEvidence(7000));
healthy.setCalibrationCaptureEnabled(true);feed(healthy, 7250, 9000, { narrow: true });
assert.equal(healthy.getCalibrationModel().calibrationId, id);
healthy.processPoseSample(frame(9250, { narrow: true }));
assert.notEqual(healthy.getCalibrationModel().calibrationId, id);assert.equal(healthy.getCalibrationModel().calibrationMethod, "measured_t_pose");
assert.ok(healthy.captureBodyMetrics());assert.notDeepEqual(healthy.captureBodyMetrics(), profile);
healthy.setCalibrationCaptureEnabled(false);healthy.processPoseSample(frame(9500, { narrow: true }));
assert.equal(healthy.getSnapshot().calibration.releaseRequired, true, "permission off must not invent a physical pose release");

// Fresh-required/recovery measurement is blocked, not just healthy re-fire.
const recovery = createAeroBodyGridService();feed(recovery, 0, 2000);
const recoveryId = recovery.getCalibrationModel().calibrationId;
recovery.resetCalibration("explicit_reset");recovery.setCalibrationCaptureEnabled(false);feed(recovery, 2250, 6000, { narrow: true });
assert.equal(recovery.getCalibrationModel().freshCalibrationRequired, true);
assert.equal(recovery.getCalibrationModel().calibrationId, recoveryId);assert.equal(recovery.captureBodyMetrics(), null);
// Saved restoration is NOT a new T-pose measurement and works with permission off.
recovery.restoreBodyMetrics(profile);recovery.processPoseSample(frame(6250, { tpose: false }));
assert.equal(recovery.getCalibrationModel().calibrationMethod, "restored_profile");assert.deepEqual(recovery.captureBodyMetrics(), profile);
assert.equal(recovery.getSnapshot().tracking.freshCalibrationRequired, false);assert.ok(recovery.getFreshEvidence(6250));
feed(recovery, 6500, 9000, { tpose: false });assert.deepEqual(recovery.captureBodyMetrics(), profile);

// Actual tracking-loss recovery can reuse retained geometry, never newly measure it.
const lost = createAeroBodyGridService();feed(lost, 0, 2000);lost.setCalibrationCaptureEnabled(false);
const lostId = lost.getCalibrationModel().calibrationId;lost.advanceTime(3000);feed(lost, 3250, 6000, { narrow: true });
assert.equal(lost.getCalibrationModel().calibrationId, lostId);
const recovered = lost.captureBodyMetrics();if (recovered !== null) assert.deepEqual(recovered, profile);
assert.equal(lost.getSnapshot().calibrationChecklist.qualified, true);

// Existing gameplay-only recalibration suppression is unchanged and independent.
const gameplay = createAeroBodyGridService();feed(gameplay, 0, 2000);feed(gameplay, 2250, 4000, { tpose: false });
const gameplayId = gameplay.getCalibrationModel().calibrationId;gameplay.setMidGameRecalibrationEnabled(false);
feed(gameplay, 4250, 7000, { narrow: true });assert.equal(gameplay.getCalibrationModel().calibrationId, gameplayId);
assert.equal(gameplay.getSnapshot().calibrationChecklist.qualified, true);

for (const service of [original, explicit, initial, partial, healthy, recovery, lost, gameplay]) service.destroy();
console.log("Native capture permission: default/on/off, initial/recovery/healthy holds, saved restore, live tracking and raw Pause checklist passed.");
