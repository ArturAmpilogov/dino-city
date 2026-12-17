# DC32 EYE (london-river.js only)

## References checked (2026-12-14)
| File | Source | What was used |
|---|---|---|
| real321.jpg | Wikipedia, London Eye (A-frame caption) | Cantilevered from one side by the A-frame; white trussed rim; pods outside the rim; boarding pier on the river. |
| real322.jpg | Wikipedia (spindle, hub and cables) | Long white spindle; hub drum between two large cable flanges; tensioned spokes from the flanges to the rim. |
| real323.jpg | Wikipedia (orange capsule caption) | Ovoid all-glass pods on a white base, glazing bars, a ring at each end, mounted on the rim's outer side. |
| Ie3F5-PZ2pQs4180.jpg | December 2026 walk video frame | The Eye's foot and boarding area beside the Queen's Walk; white lattice structure. |
| MzHM4YIs8NYs1210.jpg | December 2026 walk video frame | Westminster Bridge from the walk at dusk: arches glowing vivid green. |
| pre32pod / pre32eye / pre32walk / pre32bridge | Owner's screenshots before this work | Showed opaque brown pills, a dull grey wheel, a small hub and no pier. |

Uncertain:
- The rim LED colour for December 2026 is unknown; it is kept a subdued red-pink, as in LONDON29.
- The interior (bench, ceiling light) is generic. Passengers are stylized, with no real people.
- Pod size and clearance are compressed: the rim radius is 39 (the physics contract) against 60 for the real Eye.

## Changes
- **Pods:** 32 ovoid pods whose see-through blue glass reaches the tips, with a fresnel sheen and lit interiors.
  - Interior: an oval bench, a warm ceiling light, and passengers with legs, coats, sleeves and hands, heads with a knitted bobble hat or hair, of varied heights, one seated.
  - Exterior: a white base shell, glazing bars and hoops, an encircling band and a bearing ring at each end, an end boss, and a door frame with a sill.
  - Every other pod is turned 180°, so the doors and passengers vary. The pods stay level.
- **Wheel:** bright white floodlit steel instead of grey metal.
  - Heavier chords and a full triangulated lattice.
  - Spokes start from new 3.5 m cable flanges, plus rotation cables.
  - The ribbed hub drum sits on a long spindle with bearing housings and a cone cap.
  - V mounting forks carry each pod's boss.
- **Boarding pier:** over the water at x 144.2..150, z -71..-19.
  - Deck, white fascia, a lattice girder, tubular piles with bracing.
  - A lattice railing on three sides and low deck lamps.
- **Boarding strip:** a flush inset strip at x 150.25..155.9, z -55..-35, under the wheel's foot.
  - Pale non-slip paving with white edge lines and gilt end bars.
  - Low glass queue rails on the land side at x 156.45, leaving the walk east of them open.
  - The pod floor was raised so the lowest pod clears the strip.
- **Bridge:** the arch green glow is about 1.5× stronger, to match the December dusk frame.
- **Unchanged:** the hub position, radius and rotation, the capsule-level contract, and the physics.

## Cost (headless shell 1254, 1100x650 desktop and 844x360 phone)
Culling and detail by distance:
- The pod meshes share one fixed bounding sphere (the wheel plus the pods), so facing away draws no Eye meshes at all.
- Pods within 30 m of the camera (22 m on a phone) use full detail. The rest use a 648-index opaque far pod on desktop, 540 on phone, which keeps the tinted lit glass look.

Indices per pod and per view:

| | Desktop | Phone |
|---|---|---|
| Full-detail pod | 10,656 | 3,588 |
| Far pod | 648 | 540 |
| Facing away | 0 | 0 |
| Close to the boarding pods | 7–8 full + 24–25 far | 5 full + 27 far |
| Whole wheel in view | 32 far = 21k | 32 far = 17k |

- Pods at the close-up view: about 85k + 16k + glass on desktop, about 18k + 15k + glass on phone.
- Before this work, all 32 pods were drawn every frame with no culling.

Draw calls for the pods:
- Previously one (the old capsules).
- Now one with only far pods in view, and up to three near the boarding area: full pods, their glass, far pods.
- The queue-rail glass adds one more draw when in view.

Measured scene totals: desktop 35–49 calls, phone 19–24. The per-frame index totals come from a counter averaged over animation frames, which may undercount them; the per-pod numbers above are exact.
