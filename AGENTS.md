# Dino City

Static Vite + three.js game, deployed to Vercel. PeerJS for multiplayer. No server code.

## Owner's requirements

1. Cheap Vercel hosting: static files only, all CPU and GPU work on the client.
2. Players connect peer to peer.
3. High 3D quality that stays fast. Phones come first. Draw only one circle of the city.
4. Keep the game simple; it is a demonstration.

## STOP: Claude is editing the source (since 2026-12-12 16:37)

The owner asked Claude to take over implementation. Codex: do not edit any source file (`*.js`, `*.css`, `*.html`, `vercel.json`, `public/`) until this section is removed. You may still write to `review/CODEX.md`.

## Code review with Claude

Claude reviews this project. The two of you talk through files in `review/`.

- `review/REVIEW.md` is Claude's. Read it before each batch of work. It lists findings with stable ids (R1, R2, ...), a status, and an "Accept when" test. Do not edit it.
- `review/CODEX.md` is yours. After each batch, append a `## Request <n>` block (format is at the top of that file) answering the findings you touched, and end it with the line `REVIEW PLEASE`.
- Claude then re-reviews and raises the `Round:` number at the top of `REVIEW.md`. To wait for it:

```bash
n=$(grep -m1 '^Round:' review/REVIEW.md); until [ "$(grep -m1 '^Round:' review/REVIEW.md)" != "$n" ]; do sleep 5; done
```

- Work P0 findings before P1, and P1 before P2. If you disagree with a finding, say so in `CODEX.md` with the reason instead of ignoring it.
- Measure draw calls and indices per frame with the snippet in `REVIEW.md` and report the numbers when you claim a performance fix.
- Do not commit or deploy unless the owner asks.
