// @ts-check
import assert from "node:assert/strict";
import { createAeroBodyGridService, isBodyMetricsProfile } from "../src/index.js";

/** @param {number} timestampMs @param {{tpose?:boolean,oneHand?:boolean,full?:boolean,dx?:number,dy?:number,scale?:number,confidence?:number,sourceId?:string,mirrored?:boolean}} [options] */
function frame(timestampMs, options = {}) {
  const { tpose = false, oneHand = false, full = false, dx = 0, dy = 0, scale = 1, confidence = .95 } = options;
  const points = {
    nose: [.5, .3], left_shoulder: [.6, .4], right_shoulder: [.4, .4],
    left_elbow: [tpose ? .7 : .61, tpose ? .4 : .52],
    right_elbow: [tpose ? .3 : .39, tpose ? .4 : .52],
    left_wrist: [tpose ? .8 : .56, tpose ? .4 : .55],
    right_wrist: [tpose ? .2 : .44, tpose ? .4 : .55],
    ...(full ? { left_hip: [.6, .6], right_hip: [.4, .6], left_knee: [.6, .75], right_knee: [.4, .75], left_ankle: [.6, .95], right_ankle: [.4, .95] } : {})
  };
  return { sourceId: options.sourceId ?? "camera", timestampMs, mirrored: options.mirrored ?? true,
    landmarks: Object.entries(points).filter(([name]) => !oneHand || !["right_wrist", "right_elbow"].includes(name))
      .map(([name, [x, y]]) => ({ name, x: .5 + (x - .5) * scale + dx, y: .4 + (y - .4) * scale + dy, confidence })) };
}

/** @param {ReturnType<typeof createAeroBodyGridService>} service @param {boolean} [oneHand] */
function capture(service, oneHand = false) {
  if (oneHand) service.setActiveHand("left");
  for (let time = 0; time <= 2000; time += 250) service.processPoseSample(frame(time, { tpose: true, oneHand }));
  const profile = service.captureBodyMetrics();
  assert.ok(profile);
  assert.ok(isBodyMetricsProfile(profile));
  return profile;
}

const original = createAeroBodyGridService({ padding: { left: .1, right: .2, top: .05, bottom: .15 } });
assert.equal(original.captureBodyMetrics(), null);
const profile = capture(original);
assert.deepEqual(Object.keys(profile), ["version", "units", "shoulderWidthWorldUnits", "shoulderToWristWorldUnits", "padding"]);
assert.ok(Object.isFrozen(profile) && Object.isFrozen(profile.padding) && Object.isFrozen(profile.shoulderToWristWorldUnits));
assert.throws(() => { profile.padding.left = 4; }, TypeError);

const freshServicePadding = { left: .3, right: .4, top: .2, bottom: .25 };
const restored = createAeroBodyGridService({ padding: freshServicePadding });
assert.notDeepEqual(restored.getCalibrationModel().interpretation.padding, profile.padding);
const imported = JSON.parse(JSON.stringify(profile));
restored.restoreBodyMetrics(imported);
assert.deepEqual(restored.getCalibrationModel().interpretation.padding, freshServicePadding,
  "request alone does not replace committed interpretation");
imported.padding.left = 99;
assert.equal(restored.getSnapshot().calibration.calibrationId, null);
assert.equal(restored.getSnapshot().latestEvidence, null);
assert.equal(restored.getSnapshot().calibration.holdProgressMs, 0);
restored.advanceTime(100);
assert.equal(restored.getSnapshot().calibration.readiness, "calibration_required");
restored.processPoseSample(frame(110, { confidence: .2 }), { sourceAspectRatio: 4 / 3 });
assert.equal(restored.getSnapshot().calibration.calibrationId, null);
restored.processPoseSample({ ...frame(120), landmarks: [] }, { sourceAspectRatio: 4 / 3 });
assert.equal(restored.getSnapshot().calibration.calibrationId, null);
restored.processPoseSample(frame(130, { dx: .1, dy: .06, scale: .7 }), { sourceAspectRatio: 4 / 3 });
const model = restored.getCalibrationModel();
assert.equal(model.calibrationMethod, "restored_profile");
assert.equal(model.readiness, "countdown");
assert.equal(restored.getSnapshot().calibrationChecklist.qualified, false);
assert.equal(restored.getSnapshot().calibration.holdProgressMs, 0);
assert.ok(restored.getFreshEvidence(130));
assert.equal(restored.getEvidenceHistory().length, 1);
assert.ok(model.bounds && model.normalizedNoseBaseline);
const b = model.bounds;
assert.ok(Math.abs((b.right - b.left) - .14 * 4 / profile.shoulderWidthWorldUnits) < 1e-10);
assert.ok(Math.abs(model.normalizedNoseBaseline.x - (.4 - b.left) / (b.right - b.left)) < 1e-10);
assert.deepEqual(restored.captureBodyMetrics(), profile);
assert.deepEqual(model.interpretation.padding, profile.padding);
assert.ok(Object.isFrozen(model) && Object.isFrozen(model.normalizedNoseBaseline));
let notifications = 0;
const unsubscribe = restored.subscribe(() => { notifications += 1; });
const beforeRead = restored.getSnapshot();
const beforeHistory = restored.getEvidenceHistory();
restored.captureBodyMetrics();
restored.getFramingSnapshot();
assert.equal(restored.getSnapshot(), beforeRead);
assert.deepEqual(restored.getEvidenceHistory(), beforeHistory);
assert.equal(notifications, 1, "observation getters do not publish or advance clocks");
unsubscribe();

// Unknown keys, versions, nonfinite values and missing required arms reject atomically.
for (const invalid of [null, {}, { ...profile, version: 2 }, { ...profile, activeHand: "left" },
  { ...profile, shoulderWidthWorldUnits: Infinity }, { ...profile, shoulderWidthWorldUnits: 0 },
  { ...profile, padding: { ...profile.padding, rawBounds: 0 } },
  { ...profile, padding: { ...profile.padding, top: -1 } },
  { ...profile, shoulderToWristWorldUnits: { left: null, right: null } }]) {
  const before = restored.getSnapshot();
  assert.equal(isBodyMetricsProfile(invalid), false);
  assert.throws(() => restored.restoreBodyMetrics(invalid), TypeError);
  assert.equal(restored.getSnapshot(), before);
}
const single = capture(createAeroBodyGridService(), true);
assert.equal(single.shoulderToWristWorldUnits.right, null);
assert.throws(() => restored.restoreBodyMetrics(single), TypeError);
const one = createAeroBodyGridService();
one.setActiveHand("left");
one.restoreBodyMetrics(JSON.parse(JSON.stringify(single)));
one.processPoseSample(frame(0, { oneHand: true }));
assert.equal(one.getSnapshot().calibration.readiness, "countdown");
assert.equal(one.getSnapshot().anchors.some((anchor) => anchor.anchor === "right_wrist"), false);
assert.equal(one.captureBodyMetrics()?.shoulderToWristWorldUnits.right, null);
for (let time = 250; time <= 1000; time += 250) {
  const missing = frame(time, { oneHand: true });
  missing.landmarks = missing.landmarks.filter((point) => point.name !== "left_wrist");
  one.processPoseSample(missing);
}
assert.equal(one.getSnapshot().tracking.gameplayPaused, true);
assert.equal(one.captureBodyMetrics(), null);
one.processPoseSample(frame(1100, { oneHand: true }));
assert.equal(one.getSnapshot().tracking.freshCalibrationRequired, true);
one.setActiveHand("right");
assert.equal(one.captureBodyMetrics(), null);
assert.throws(() => one.restoreBodyMetrics(single), TypeError);

// Every invalid generation and expired measurement refuses capture.
for (const invalidate of [
  (service) => service.resetCalibration(),
  (service) => service.setActiveHand("left"),
  (service) => service.processPoseSample(frame(2250, { sourceId: "new" })),
  (service) => service.processPoseSample(frame(2250, { mirrored: false })),
  (service) => service.processPoseSample(frame(2250), { sourceAspectRatio: 1 }),
  (service) => service.advanceTime(2750),
  (service) => service.destroy()
]) {
  const service = createAeroBodyGridService();
  capture(service);
  invalidate(service);
  assert.equal(service.captureBodyMetrics(), null);
}

// Framing is a fresh named-landmark proxy, never a lower-body scoring gate.
const framing = createAeroBodyGridService();
assert.equal(framing.getFramingSnapshot().fullBodyVisible, false);
framing.restoreBodyMetrics(profile);
framing.processPoseSample(frame(0));
assert.equal(framing.getSnapshot().calibration.readiness, "countdown");
assert.equal(framing.getFramingSnapshot().fullBodyVisible, false);
framing.processPoseSample(frame(100, { full: true }));
const full = framing.getFramingSnapshot();
assert.equal(full.requiredAnchorNames.length, 13);
assert.equal(full.fullBodyVisible, true);
assert.ok(Object.isFrozen(full.visible) && Object.isFrozen(full.confidence));
framing.advanceTime(849);
assert.equal(framing.getFramingSnapshot().fullBodyVisible, true);
framing.advanceTime(850);
assert.equal(framing.getFramingSnapshot().fresh, false);
assert.equal(framing.getFramingSnapshot().fullBodyVisible, false);
assert.equal(full.fullBodyVisible, true, "old observation is immutable");
framing.processPoseSample(frame(900, { full: true, confidence: .2 }));
assert.equal(framing.getFramingSnapshot().fullBodyVisible, false);
const out = frame(1000, { full: true });
out.landmarks.find((point) => point.name === "left_ankle").y = 1.01;
framing.processPoseSample(out);
assert.equal(framing.getFramingSnapshot().visible.left_ankle, false);
framing.processPoseSample({ ...frame(1100), landmarks: [] });
assert.equal(framing.getFramingSnapshot().fullBodyVisible, false);
framing.processPoseSample(frame(1200, { full: true }));
framing.resetCalibration();
assert.equal(framing.getFramingSnapshot().fresh, false);
framing.destroy();
assert.equal(framing.getFramingSnapshot().fullBodyVisible, false);

// Restore clears all temporal evidence and never consumes a cached/duplicate or
// stale frame. Missing either real default-mode wrist cannot make it ready.
const repeat = createAeroBodyGridService();
capture(repeat);
const priorId = repeat.getSnapshot().calibration.calibrationId;
repeat.restoreBodyMetrics(profile);
assert.equal(repeat.getEvidenceHistory().length, 0);
assert.equal(repeat.getFreshEvidence(2000), null);
repeat.processPoseSample(frame(2000));
assert.equal(repeat.getSnapshot().tracking.freshCalibrationRequired, true);
repeat.advanceTime(3000);
repeat.processPoseSample(frame(2250));
assert.equal(repeat.getSnapshot().tracking.freshCalibrationRequired, true, "stale measurement cannot place a restore");
const missingRight = frame(2550);
missingRight.landmarks = missingRight.landmarks.filter((point) => point.name !== "right_wrist");
repeat.processPoseSample(missingRight);
assert.equal(repeat.getSnapshot().tracking.freshCalibrationRequired, true);
repeat.processPoseSample(frame(2600));
assert.notEqual(repeat.getSnapshot().calibration.calibrationId, priorId);
assert.equal(repeat.getSnapshot().calibration.readiness, "countdown");
assert.equal(repeat.getEvidenceHistory().length, 1);
assert.ok(repeat.getSnapshot().straightQualifications.every((state) => !state.semanticQualified));

// Idle ticks can lead genuine asynchronous measurements without restamping them.
// Both cases use the real profile captured from the native 2000ms hold above.
for (const age of [100, 749]) {
  const service = createAeroBodyGridService();
  service.restoreBodyMetrics(profile);
  service.advanceTime(1000);
  const measuredAt = 1000 - age;
  const delayed = frame(measuredAt);
  const originalFrame = structuredClone(delayed);
  service.processPoseSample(delayed);
  const snapshot = service.getSnapshot();
  assert.equal(service.getCalibrationModel().calibrationMethod, "restored_profile", `${age}ms delayed restore`);
  assert.equal(snapshot.calibration.readiness, "countdown");
  assert.equal(snapshot.calibrationChecklist.qualified, false, "relaxed measurements do not require a T-pose");
  assert.equal(service.getCalibrationModel().timestampMs, 1000, "measurement does not rewind the service clock");
  assert.equal(snapshot.latestEvidence?.measurementTimestampMs, measuredAt);
  assert.equal(snapshot.latestEvidence?.measuredSourceFrameId, `measured-frame:camera:${measuredAt}`);
  assert.equal(service.getFramingSnapshot().measuredAt, measuredAt);
  assert.equal(service.getFramingSnapshot().fresh, true);
  assert.equal(service.getEvidenceHistory().length, 1);
  assert.deepEqual(delayed, originalFrame, "input frame and original timestamp remain unchanged");
}
for (const age of [750, 751, 1000]) {
  const service = createAeroBodyGridService();
  service.restoreBodyMetrics(profile);
  service.advanceTime(2000);
  service.processPoseSample(frame(2000 - age));
  assert.equal(service.getSnapshot().calibration.calibrationId, null, `${age}ms old measurement cannot restore`);
  assert.equal(service.getSnapshot().latestEvidence, null);
  assert.equal(service.getCalibrationModel().timestampMs, 2000);
  service.processPoseSample(frame(2001));
  assert.equal(service.getCalibrationModel().calibrationMethod, "restored_profile", "a rejected stale frame does not cancel the request");
}

// Each required real anchor must pass individually, even within the async window.
for (const name of ["nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist"]) {
  for (const failure of ["missing", "low-confidence"]) {
    const service = createAeroBodyGridService();
    service.restoreBodyMetrics(profile);
    service.advanceTime(1000);
    const incomplete = frame(900);
    if (failure === "missing") incomplete.landmarks = incomplete.landmarks.filter((point) => point.name !== name);
    else incomplete.landmarks.find((point) => point.name === name).confidence = .49;
    service.processPoseSample(incomplete);
    assert.equal(service.getSnapshot().calibration.calibrationId, null, `${failure} ${name} cannot restore`);
    assert.equal(service.getSnapshot().latestEvidence, null);
    service.processPoseSample(frame(901));
    assert.equal(service.getCalibrationModel().calibrationMethod, "restored_profile");
  }
}

// Public measured routing samples let timestamp and source-frame identity filters
// be exercised independently; every sample still contains the real fixture joints.
/** @param {number} time @param {string} id */
function measuredSample(time, id) {
  const measured = frame(time);
  return { schema: "aerobeat/pose_routing_sample", version: 1, sourceId: measured.sourceId,
    routeEpoch: "profile-regression", measuredSourceFrameId: id, targetTimestampMs: time,
    measurementTimestampMs: time, predictionHorizonMs: 0, provenance: "measured",
    landmarks: measured.landmarks, mirrored: measured.mirrored };
}
for (const rejected of [
  measuredSample(800, "different-frame-same-time"),
  measuredSample(900, "original-frame"),
  measuredSample(799, "out-of-order-frame")
]) {
  const service = createAeroBodyGridService();
  service.processPoseSample(measuredSample(800, "original-frame"));
  service.restoreBodyMetrics(profile);
  service.advanceTime(1000);
  service.processPoseSample(rejected);
  assert.equal(service.getSnapshot().calibration.calibrationId, null, `reject ${rejected.measuredSourceFrameId}`);
  assert.equal(service.getSnapshot().latestEvidence, null);
  assert.equal(service.getFramingSnapshot().measuredAt, null, "rejected samples do not repopulate framing cleared by restore");
  service.processPoseSample(measuredSample(901, "next-real-frame"));
  assert.equal(service.getCalibrationModel().calibrationMethod, "restored_profile");
  assert.equal(service.getSnapshot().latestEvidence?.measurementTimestampMs, 901);
}

// A source/media/mirror/aspect or hand change voids an outstanding request.
for (const change of [
  (service, time) => service.processPoseSample(frame(time, { sourceId: "new" })),
  (service, time) => service.processPoseSample(frame(time), { sourceChangeId: "new-media" }),
  (service, time) => service.processPoseSample(frame(time, { mirrored: false })),
  (service, time) => service.processPoseSample(frame(time), { sourceAspectRatio: 1 }),
  (service, time) => { service.setActiveHand("left"); service.processPoseSample(frame(time)); }
]) {
  const service = createAeroBodyGridService();
  service.processPoseSample(frame(0));
  service.restoreBodyMetrics(profile);
  change(service, 20);
  change(service, 30);
  assert.equal(service.getSnapshot().tracking.freshCalibrationRequired, true);
  assert.equal(service.getCalibrationModel().calibrationMethod, null, "later stable-context frames cannot revive the cancelled request");
  service.restoreBodyMetrics(profile);
  change(service, 40);
  assert.equal(service.getCalibrationModel().calibrationMethod, "restored_profile", "explicit re-request works in the new context");
}

// Explicit Recalibrate cancels a queued restore and retains the original measured
// 2000ms T-pose path, including real 100ms inference lag between ticks and frames.
const recalibrated = createAeroBodyGridService();
recalibrated.processPoseSample(frame(0));
recalibrated.restoreBodyMetrics(profile);
recalibrated.resetCalibration();
recalibrated.advanceTime(200);
recalibrated.processPoseSample(frame(100));
assert.equal(recalibrated.getSnapshot().calibration.calibrationId, null, "reset cancels pending restore on a relaxed frame");
for (let time = 250; time <= 2250; time += 250) {
  recalibrated.advanceTime(time + 100);
  recalibrated.processPoseSample(frame(time, { tpose: true }));
  if (time < 2250) assert.equal(recalibrated.getSnapshot().calibration.calibrationId, null, "the full measured 2000ms hold is required");
}
assert.equal(recalibrated.getCalibrationModel().calibrationMethod, "measured_t_pose");
assert.equal(recalibrated.getSnapshot().calibration.readiness, "countdown");
assert.equal(recalibrated.getCalibrationModel().timestampMs, 2350);
assert.equal(recalibrated.getSnapshot().latestEvidence?.measurementTimestampMs, 2250);

// An accepted but 750ms-old qualified sample cannot restore, yet must start the
// ordinary hold. No new freshness gate belongs on ordinary measured calibration.
const fallback = createAeroBodyGridService();
fallback.restoreBodyMetrics(profile);
fallback.advanceTime(750);
fallback.processPoseSample(frame(0, { tpose: true }));
assert.equal(fallback.getSnapshot().calibrationChecklist.qualified, true);
assert.equal(fallback.getSnapshot().calibration.state, "holding");
assert.equal(fallback.getSnapshot().calibration.calibrationId, null);

// Keep all accepted samples too old to restore while completing a genuine hold.
// A measured commit must consume the request, not let the next relaxed frame
// overwrite the measured generation with saved proportions.
const measuredFallback = createAeroBodyGridService();
measuredFallback.restoreBodyMetrics(profile);
measuredFallback.advanceTime(2750);
for (let time = 0; time <= 2000; time += 250) measuredFallback.processPoseSample(frame(time, { tpose: true }));
assert.equal(measuredFallback.getCalibrationModel().calibrationMethod, "measured_t_pose");
const measuredId = measuredFallback.getSnapshot().calibration.calibrationId;
assert.ok(measuredId);
measuredFallback.processPoseSample(frame(2800));
assert.equal(measuredFallback.getCalibrationModel().calibrationMethod, "measured_t_pose");
assert.equal(measuredFallback.getSnapshot().calibration.calibrationId, measuredId, "measured commit clears pending restore");

// No frame/tick may invent a T-pose hold or commit a requested restore.
const silent = createAeroBodyGridService();
silent.restoreBodyMetrics(profile);
for (let time = 0; time <= 3000; time += 250) silent.advanceTime(time);
assert.equal(silent.getSnapshot().calibration.calibrationId, null);
assert.equal(silent.getSnapshot().calibration.holdProgressMs, 0);
silent.processPoseSample(frame(3100));
assert.equal(silent.getSnapshot().calibration.readiness, "countdown");

// A tilted measured torso still inverts the same padded/aspect-aware projection.
const tilted = createAeroBodyGridService();
tilted.restoreBodyMetrics(profile);
const tiltedFrame = frame(0);
tiltedFrame.landmarks.find((point) => point.name === "left_shoulder").y += .03;
tilted.processPoseSample(tiltedFrame, { sourceAspectRatio: 1 });
const tiltedBounds = tilted.getCalibrationModel().bounds;
assert.ok(tiltedBounds);
const projectedShoulder = Math.hypot(4 * .2 / (tiltedBounds.right - tiltedBounds.left),
  3 * .03 / (tiltedBounds.bottom - tiltedBounds.top));
assert.ok(Math.abs(projectedShoulder - profile.shoulderWidthWorldUnits) < 1e-10);

console.log("body metrics capture/restore and full-body framing public API regressions passed");
