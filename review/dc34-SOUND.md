# DC34 SOUND — runaway Eye audio

File: `sound.js` only.

## API
`audio.eyeEscape(distance = 0)` → `true` when it sounded. SIM calls `audio.eyeEscape?.()` once per peer on the eyeLaunch event. Optional `distance` (m) quietens it (`1/(1+d/90)`) and lowers the snap a touch past 60 m.

- Guarded by `ready("eyeEscape", 4)`, so a replayed event in the same launch doesn't double it. `reset()` (stage change) clears the guard, so the next round sounds again.
- Muted, locked or hidden tab: silent, nothing queued. Muting or hiding mid-roll stops it (`stop()`).
- Pause: the roll fades out and resumes from the same offset on Resume, so it stays in step with `eyeElapsed`.
- Ducks the music for ~3.2 s; the snap and roll get the square's reverb send.

## Cues (original synthesis, 24 kHz mono, warmed last in the idle WARM queue)
- `eyesnap` 1.6 s: shear crack, four detuned girder clanks (62–171 Hz), bolt pings, sub boom, spark fizz.
- `eyeroll` 6.2 s:
  - groan falling from 150 to 38 Hz
  - rolling rumble whose spoke beat speeds up (1.2 → 7.4 Hz)
  - kerb/bollard thump+clank impacts every 0.3–0.9 s
  - from 1 s it recedes: level ÷(1+5f²), lowpass 6 kHz → 330 Hz, and a growing street echo
- `secret` 1.5 s: rising celesta arpeggio + chime shimmer, played at +0.85 s at full level regardless of distance.

## Checks
- Node: no NaN. Render times are eyesnap 41 ms, eyeroll 61 ms, secret 13 ms; they are done in background steps.
- eyeroll RMS per 0.5 s: 0.17 0.35 0.21 0.31 0.27 0.26 0.15 0.18 0.12 0.07 0.10 0.05 0.01. It peaks and then recedes over ~5 s.
- Browser (`/private/tmp/dc14/dc34-sound.cjs`, London):
  - first call starts the snap (1.6 s), the chime at +0.85 s and the roll (6.2 s)
  - a second call is ignored
  - pausing at 1.5 s resumes the roll from 1.51 s
  - after `reset()`, no resume
  - muted: no sources, returns false
  - no page errors
- Preview mix: `/private/tmp/dc14/dc34-eye-escape.wav`.
- Vite build OK.
