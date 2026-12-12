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
