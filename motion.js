// PeerJS delivers ordered snapshots. Use the guest's monotonic clock for both
// arrival and rendering so the two devices never need synchronized clocks.
export function createMotionBuffer() {
  const frames = [];
  // Two snapshot intervals, so one late packet does not stall the pose.
  const delay = 100;
  const poses = Array.from({ length: 4 }, () => ({ x: 0, z: 0, a: 0 }));
  let left, right, blend;
  return {
    clear() {
      frames.length = 0;
      left = right = undefined;
    },
    receive(state, time) {
      const last = frames.at(-1);
      if (last && (state.round !== last.state.round || time - last.time > 250))
        frames.length = 0;
      else if (last && time === last.time) frames.pop();
      frames.push({ state, time });
      if (frames.length > 6) frames.shift();
    },
    sample(now) {
      const time = now - delay;
      while (frames.length > 1 && frames[1].time <= time) frames.shift();
      left = frames[0];
      right = frames[1];
      blend = right
        ? Math.max(
            0,
            Math.min(1, (time - left.time) / (right.time - left.time)),
          )
        : 0;
    },
    pose(current, i) {
      if (!left || !current || current.absent) return current;
      const a = i === 0 ? left.state.d : left.state.v[i - 1];
      const b = right ? (i === 0 ? right.state.d : right.state.v[i - 1]) : a;
      if (
        !a ||
        !b ||
        a.absent ||
        b.absent ||
        Boolean(a.down) !== Boolean(current.down) ||
        Boolean(b.down) !== Boolean(current.down)
      )
        return current;
      if (!right) return a;
      const out = poses[i],
        turn = b.a - a.a;
      out.x = a.x + (b.x - a.x) * blend;
      out.z = a.z + (b.z - a.z) * blend;
      out.a = a.a + Math.atan2(Math.sin(turn), Math.cos(turn)) * blend;
      return out;
    },
  };
}

// The stomp is a jump: crouch, push off, fly, land on the feet, settle.
// Nothing breaks until the feet touch down at JUMP_CONTACT (seconds after the
// press). arena.js and dinosaur.js read these instead of keeping copies.
export const JUMP_CROUCH = 0.16,
  JUMP_AIRTIME = 0.75,
  JUMP_CONTACT = JUMP_CROUCH + JUMP_AIRTIME,
  JUMP_END = JUMP_CONTACT + 0.36,
  JUMP_HEIGHT = 3.2,
  // The gravity that gives this arc: apex JUMP_HEIGHT over JUMP_AIRTIME.
  JUMP_GRAVITY = (8 * JUMP_HEIGHT) / (JUMP_AIRTIME * JUMP_AIRTIME),
  // A held button jumps again only after the last landing has settled.
  JUMP_COOLDOWN = JUMP_END + 0.05;
const jumpPose = { lift: 0, pitch: 0 };
// Body height and pitch (positive tips the head down) t seconds into a jump.
export function poseJump(t) {
  jumpPose.lift = jumpPose.pitch = 0;
  if (!(t >= 0) || t >= JUMP_END) return jumpPose;
  const smooth = (x) => x * x * (3 - 2 * x);
  if (t < JUMP_CROUCH) {
    // Anticipation: sink into the knees and lean in.
    const u = smooth(t / JUMP_CROUCH);
    jumpPose.lift = -0.6 * u;
    jumpPose.pitch = 0.12 * u;
  } else if (t < JUMP_CONTACT) {
    // A strong push-off out of the crouch, then a gravity arc. The nose
    // lifts on the way down so the feet reach the ground first.
    const s = (t - JUMP_CROUCH) / JUMP_AIRTIME;
    jumpPose.lift =
      4 * JUMP_HEIGHT * s * (1 - s) - 0.6 * Math.max(0, 1 - s / 0.12) ** 2;
    jumpPose.pitch = 0.12 - 0.24 * smooth(Math.min(1, s * 1.25));
  } else {
    // Landing: the knees take the weight, the head and tail follow through,
    // a small rebound, then stand.
    const u = (t - JUMP_CONTACT) / (JUMP_END - JUMP_CONTACT);
    jumpPose.lift =
      u < 0.5
        ? -0.75 * Math.sin((Math.PI * u) / 0.5)
        : 0.08 * Math.sin((Math.PI * (u - 0.5)) / 0.5);
    jumpPose.pitch =
      -0.12 * (1 - smooth(Math.min(1, u / 0.15))) +
      0.18 * Math.sin(Math.PI * Math.min(1, u / 0.7)) * (1 - u);
  }
  return jumpPose;
}
