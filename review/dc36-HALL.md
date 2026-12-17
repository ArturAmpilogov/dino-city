# DC36 HALL (london-bank.js only)

## Photos checked
| Photo | What it shows |
|---|---|
| 19162cb6 | The Eye ticket office arch |
| 4baf100d | The wing facade |
| 2e2c2a49 | The river front from the bridge |
| cf5a1b31 | The bridge-end steps |

Following the owner's correction, the **Ticket Office** is the arch bay at the **north end** (z -84..-71.4, near the Eye). The **south end** by the bridge (z 15.4..28) has a matching arch with a **café / restaurant** entrance.

## Changes
- **Arched end bays** (`ticketArch`, used for both ends): each bay stands 0.9 m proud of the wings and is banded rustication from ground to cornice.
  - **The giant arch** runs from the first floor to above 17 m. It is recessed 3 m in three stepped orders, with radiating voussoirs and a tall keystone.
  - **Inside the recess:**
    - tall gridded glazing in two tiers, with a mullioned fanlight and a bronze band;
    - a sculpture group on a pedestal: a standing figure lifting a child;
    - a pedimented keystone portal window below it.
  - **Ground storey:**
    - a segmental entrance ringed by wedge voussoirs, opening onto a lit glazed screen;
    - the sign band: a lit "TICKET OFFICE" at the north end, a dark red "CAFÉ · RESTAURANT" board with a red awning and bay trees at the south end;
    - five steps up to a landing with brass handrails.
  - **Top:** a layered cornice, a parapet with a balustrade, and a big chimney stack.
  - **Occlusion fix:** every rustication course is now split round the openings, including its backing slab. The building core behind each bay starts past the recess, so you see through to the glazing, the sculpture and the doors.
- **Wings:**
  - lit ground-floor shopfronts between rusticated piers, with transom and mullion bars;
  - a broad granite sitting ledge;
  - first-floor windows under segmental arched pediments on consoles;
  - framed upper windows with cast-iron grilles below;
  - a second string course, a dentil course and a layered main cornice;
  - cast-iron downpipes with hopper heads;
  - railings on the green dormers;
  - the chimney rows are kept, and the end bays carry their own stacks.
- **Floodlight wash:** the green/cyan wash is replaced by a faint warm-white uplight at 0.16 strength instead of 0.55, so the pale Portland stone reads.
- **Glass pavilion:** moved north to z -69.6..-57.6 so it no longer stands in front of the ticket office.
  - **LIFE note:** `london-life.js` still keeps pedestrians out of the old rectangle (z -82.4..-65.6). The new stretch z -65.6..-57.6 should be added to that exclusion.
- **STEPS:** `import { buildSteps } from "./london-steps.js"` is called once in `buildBank(scene, mobile)`, after the walk paving, inside a try/catch.
- **Promenade:** the arch steps reach at most 3.1 m into the 27 m walk at x ≥ 173.9, and the cafe's bay-tree tubs stand just in front of them. The walk stays open.

## Final correction (sign36.jpg)
- **Signs:** both signs now have dark, unlit boards: navy at the ticket office, deep red at the café. The lettering is bold and light-coloured: sans-serif, weight 800, drawn by a basic (unlit) material.
- **Shopfronts and entrance screens:** these are now dark blue plate glass (0x15233a) instead of glowing panes. Lit display details sit behind the glass on the lit shopfronts: a shelf line, a counter line, a few goods and a downlight strip. The entrances keep a lit counter and downlights.

## Cost (headless shell 1254)
| | Desktop | Phone |
|---|---|---|
| `london-bank` indices | 252k | 136k |
| Scene draws | 38–50 | 23–37 |
| Scene indices | 0.48–0.60M | 0.36–0.44M |

- The +2 draws are the two sign letterings, one tiny quad each. Everything else is batched into the existing buckets.
- On mobile the bays use fewer arch segments and voussoirs, simpler hoods and no dentils, grilles or dormer railings.

## Uncertain
- The sculpture is an original stylised group, not a copy of the real one.
- The sign wording is generic, with no operator branding.

## Renders
In /private/tmp/dc14/29-UI:
- hl-h2-sheet.jpg (desktop: north arch, north door, south arch, bridge view, Eye view, wing)
- hl-h3-sheet.jpg (phone)
