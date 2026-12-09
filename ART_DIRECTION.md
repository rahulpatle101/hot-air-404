# Day 007 — HOT AIR: Art Direction & Scope

**Concept:** The 404 is three chrome foil balloons. Throw them through a glowing doorway, and the world warms up with each one.
**Status:** Draft for approval. No code yet.

---

## 1. Experience narrative (about 30–60 seconds)

| Beat | Time | What happens |
|---|---|---|
| **Broken** | 0–1.5s | A black screen. Monospace `ERROR 404 — PAGE NOT FOUND` flickers with RGB-split glitch and scanlines. A sharp static tick. |
| **Inflate** *(surprise)* | 1.5–3s | The text collapses into three flat foil shapes that **inflate** with a crinkly *fwoomp*, puffing up into big mirror-foil **4 · 0 · 4** that bob in a dark cobalt mist. Far away, a thin glowing doorway stands in shallow water. |
| **Play** | about 3–45s | Grab a digit and throw it. Balloons float, drift and bump each other. Each one that floats through the door makes the world beyond it warm up. |
| **Relief** | at 3/3 | Golden hour. The three balloons float back out of the door and drift home up the island's beam. *"There you are."* rises in, and the door itself is the way home: click it and you walk into its light. |

The way out is always there: a **Home ↗** link in the top-right from the first frame.

## 2. World states (one progress value from 0 to 1 drives everything)

| Progress | Sky / fog | Water | Door glow | Mood |
|---|---|---|---|---|
| 0/3 | near-black → cobalt `#0B1240` | black mirror | thin amber line `#FFB23F` | lost, night |
| 1/3 | lilac dusk `#1A1452` → `#A48FE0` (kept contrasty) | deep violet `#1B1442` | widening | something's waking up · the mist lifts, a lantern lights on the lone-tree island |
| 2/3 | mauve `#8E6AA8` → peach `#F6C3A1` | warm rose `#6E4763` | bright amber | dawn · the sun breaks the horizon behind the tree; a path of light draws itself from the island to the door |
| 3/3 | soft sky `#8CCAD6` → warm cream `#F3E3D0` (never white) | deep turquoise `#2FA3A6` | white-gold, still the brightest thing | calm, home · a soft beam rises from the island |

The balloons are **coloured holo foil** (Wave 1 decision, 2026-12-09): a cobalt-lilac **4**, a lilac **0** and a blush **4**, with a thin-film iridescent sheen. They still reflect the world, so they warm with it. *(This replaced neutral chrome.)*

## 3. Composition
- The camera is fixed at about 3/4 eye level with gentle **mouse parallax** (±3°) so it feels alive without letting you get lost.
- **Foreground:** the three balloons hover in a loose row, at about 40% of screen height. Each trails a curling satin ribbon whose tip rests on the water.
- **Midground:** the doorway, a tall glowing rectangle in a thin frame, standing in shallow still water about 10 units away and slightly off-center (to the right, along the rule of thirds).
- **Background:** layered fog planes, a soft horizon and a few floating spheres of light (from the board's dreamscape pins).
- A lot of negative space; the scene carries the composition.

## 4. Materials and light
- **Foil:** MeshPhysicalMaterial (metalness 1, roughness about 0.16, iridescence 1), patched with the construction details from board pins 5, 6 and 8: a raised heat-seal seam, gathered pleats either side of it, satin grain and roughness variation, soft dents, and a crimped valve where the string ties on. See `src/scene/foil.ts`.
- **Character** (pins 2 and 4): the balloons lean toward the cursor, breathe out of sync, perk up on hover, jiggle like softbodies when grabbed or bumped, droop and re-inflate after a miss, turn to watch and bounce when a sibling scores, and shiver as they near the door. Reduced motion turns all of this off.
- **Inflated digit shapes:** modeled in **Blender** (cloth plus pressure inflate on a "4" and a "0", with seam lines) and exported as GLB. Fallback: heavily bevelled TextGeometry. *(Decision 1.)*
- **Score light (extra wave, 2026-12-09): light to stars, replacing the confetti.** The flat foil confetti and the rising embers are gone. On each score the door breathes out about 60 warm motes that spill low across the water toward you, doubled in its reflection, then rise slowly over about 6 seconds and settle into the sky as new twinkling stars, cooling from warm gold to starlight. It echoes the intro hand-off, where the 404's dots became the night sky. By dusk the original stars have faded, so the sky holds only the stars the balloons left. They fade with the rest as day comes. The bell rings and the four-point glints on the doorframe stay. Reduced motion keeps only the rings and glints. Rejected: Real mylar (bent, iridescent foil flakes) and The balloon's own foil (flakes in the scored balloon's colour, floating on the water). See `src/scene/Confetti.tsx` and `src/scene/Burst.tsx`.
- **Cursor (extra wave, 2026-12-09): touch light with blueprint brackets on hover** (C + B, the user's mix). Over the 3D scene the system cursor is replaced by a small warm light that floats just in front of the balloons. The foil really reflects it, so coming close makes the balloon glint. On hover, four signal-orange corner brackets spring out from the pointer and lock onto the balloon's outline, the same gesture as the aim locking onto the door. On grab the brackets let go: the light tightens onto the grab point and the foil dimples inward there (foil `uPress`). On release the light flares and the dimple pops back out past flat. It works on touch too (the light shows while a finger is down). Buttons, links and the HUD keep the normal pointer, and reduced motion drops the dimple. Rejected: Soft ring (a tinted ring that pinches to a dot) and the full blueprint pincer (crosshair, drag streak and leader). See `src/Cursor.tsx` and `src/scene/CursorLight.tsx`.
- **Strings (extra wave, 2026-12-09): curling ribbon that touches the water** (B + C, the user's mix). Each balloon trails a pearl satin ribbon, faintly tinted to its foil. The top run hangs straight and twists slowly, flashing as it turns to the light. The bottom third is scissor-curled: those segments are springs, so a yank stretches the coils out and letting go makes them recoil and bounce, and the curl radius follows the stretch (ribbon length² = chord² + loop²). The tip rests on the mirror water, where the coils pile up a little. At rest it sends out slow rings, dragging a balloon leaves a trail of rings, and a throw lifts the tip off with a ring, a synthesized plip, and a drip ring a beat later. A breeze builds from night to day. Rejected: Real string (a lit cord with kinks and a knot) and the original 1 px line. See `src/scene/BalloonString.tsx`.
- **Relief (Wave 3 decision, 2026-12-09): homecoming** (portal and light-beam pins, 89–99 and the "lost" cluster). The balloons get their ending: about a second after the relief screen arrives, they float back out of the door, line up as 404 above it, and drift slowly up the lone-tree island's beam of light. The headline rises in letter by letter, then *"The door is open. Step through ↗"*. **The door is the button.** Amber brackets breathe around it; on hover or focus they close in, the door brightens and a HOME ↗ tag appears. The exit walks the camera to the threshold while the door's light swells, then fades to warm amber before the page changes. Also: no party on the final score (only its light motes, see Score light), and a deeper 3/3 golden-hour grade (sky `#6AAFC8 / #EFCDAA`, water `#16808C`, glow `#FFC274`, lower ambient, dimmer orbs, softer sun). Rejected: Arrival (a centred headline with a pill button) and Postcard (a keepsake frame with run stats and a stamp CTA).
- **Intro (Wave 3 decision, 2026-12-09): keep the current "signal lost" intro.** The halftone 404 assembles out of scattered dots inside its bracket frame, with telemetry (*GET / · STATUS 404 · ROUTE → ∅ SIGNAL LOST*) and "This page drifted off.", then hands off as dots → world. Tried and rejected: Calmer signal (the blueprint sheet drawn in, no glitch), Drafting (the 404 plotted as a technical drawing and stamped NOT FOUND) and Drifted off (a floating, rippling 404). Wave 3 is done.
- **Intro hand-off (Wave 2 decision, 2026-12-09): dots → world.** Nothing dies. As the halftone 404 lets go, its backdrop dissolves into the live scene. Most of the dots drift up and become the night's stars, twinkle, and hand over to the real 3D stars. Three clusters fly to the exact points where the balloons inflate (a soft flash as each arrives; inflation starts 0.35s later). The reflected dots sink into the water. The HUD waits 1.3s. Reduced motion keeps the plain fade. Rejected: Match cut (digits collapse to three points, the world fades up layer by layer) and Power on (the CRT line becomes the horizon and the band opens on the door).
- **Progression (Wave 2 decision, 2026-12-09): milestones** (pins 8, 9, 1). Each score unlocks something in the world, not just a colour (see the §2 table). The visible sun lives behind the lone-tree island, and the key light is placed on the line from the balloons to the sun, so the rims and the glint on the water come from that side. Fixes that ship with it: dusk keeps its contrast, the day palette and exposure (1.08 → 0.68) stop 3/3 from blowing out, and the water bounce in the env map warms by day so the blush foil never turns green. Rejected: Sunrise (the sun alone, with a sequenced timing) and Dawn wave (a front of the next world sweeping out from the door).
- **Environment (Wave 2 decision, 2026-12-09): distance** (pins 1, 2, 10). Stars twinkle at night and fade out by dawn. The horizon is layered with cloud banks (moonlit and slightly lighter than the sky at night, warm-rimmed at dawn), far island silhouettes, and one lone-tree island just right of the door: home, seen in the distance. Two layers of low mist drift over the water and pick up the door's glow. The water is a still mirror (crisp, long, vertically smeared reflections of the door, moon, balloons and islands). Rejected: Living sea (bioluminescent plankton and wakes) and Above the clouds (a cloud sea with floating islands).
- **Door (Wave 2 decision, 2026-12-09): the volume.** The opening is a window into a deep room of glowing mist (pins 26, 30). A soft vertical slot of light hangs at the back and lights the walls and the drifting mist with smooth falloff, with gaussian edges, dithered marching, and a gentle roll-off to white so nothing bands or clips. The slot opens one decisive step per score, with a little overshoot. Dust drifts up through the light, a soft ring of light sits on the water at the base, and light spills gently into the air. A soft fill rises as it opens so the room never goes muddy against the dawn sky. Rejected: Lightdoor (hot panel and glitter path, pin 27) and Window home (a parallax view of the day world, pins 11 and 12). **Door base (extra wave, 2026-12-09): shallows.** The door stands planted in the water: slow rings lap out from both posts, a bright contact line runs where the lit floor meets the water, and the light spills forward over small waves; each score rolls a lap ring out from the threshold. This replaced a glowing rectangle that read as a slab. Rejected: Floating (the door hovering, light pouring down into a pool) and Rising (sunk a third into the sea, glowing up through caustics). **Door frame (extra wave, 2026-12-09): paper lantern.** The frame is a lantern standing in the sea: 0.3-deep posts and lintel of handmade washi on a kumiko lattice, lit from inside by the room and brighter with every score. Cloudy, fibrous paper; light pooling in each cell; a shoji half-bar in alternate cells; a few re-papered patches; sea water wicking up the posts to a wavy tide line; a slow, candle-like breath. It ignores scene fog like the opening does (at 20 units fog washed any frame to blue-grey), and the physics colliders match its size. Rejected: Black lacquer and Weathered cypress.
- **Water:** a reflective plane (MeshReflectorMaterial), lightly rippled; ripples ring out when a balloon passes over.
- **Post-processing:** bloom, light grain, vignette. Glitch and chromatic aberration only in the broken opening and on misses.

## 5. Interaction and motion

**Grab and throw (the signature moment)**
- Pointer-down on a balloon grabs it on a camera-facing plane through its position, and a spring pulls it toward the pointer.
- The balloon tilts toward the direction of drag and **squashes** slightly when grabbed.
- **Throw (Wave 1 decision, 2026-12-09):** an *elastic grab*: the balloon hangs from the point you grabbed, on a soft under-damped spring, so it trails your hand, stretches along the drag, overshoots, and snaps with a squash and jiggle on release (pin 24). Plus a *blueprint aim* (pins 23, 6, 37): while you flick, an honest predicted arc (the same flight model as the real throw, see `src/scene/throwModel.ts`) is drawn in signal orange with time ticks and an apex note (speed, angle, time). It reads **WIDE**, or goes solid gold with **IN · HOME** and corner brackets locked on the door.
- **Miss (Wave 1 decision, 2026-12-09): the sulk.** The balloon brakes in mid-air and looks back at the door it missed, with a soft thud and a two-note squeak "aw". Then it turns away, head down, and drifts home on a lazy, wandering path. The colour-split glitch is kept faint: a miss is a sulk, not an error.
- On release, the impulse comes from the pointer's velocity over the last ~80ms. The throw strength is clamped so you can't fling it off-screen.

**Balloon physics (Rapier)**
- Buoyancy almost cancels gravity, plus a soft spring back to a hover height. The result is slow, dreamy arcs that settle.
- High linear damping (about 2) and angular damping (about 1.5). A small random wind keeps them bobbing.
- Balloon-to-balloon collisions are soft bumps with a squash, a squeak and a little spin.
- Misses fade a little, then drift back to their starting spot.

**Door**
- A sensor collider sits in the door opening. When a balloon passes through, it gets pulled gently in, shrinks into the light and makes a soft chime. A warm wave then washes out across the fog and water.
- **Aim assist:** after two misses in a row, the door gets a slight magnetic pull. The point is relief, not difficulty.

**Feedback**
- The grab target is each digit's whole outline (an invisible padded box), so the 0's hole and the 4's notch count as the balloon.
- Hovering over a balloon brightens the foil where it catches the cursor light, and corner brackets lock onto it (see the cursor decision).
- Captions read like the board's blueprint and HUD labels:
  - `DIGIT_4 · BUOYANT · 0.92`
  - `0/3 CLEARED`

## 6. Typography and UI
- **HUD (Wave 3 decision, 2026-12-09): blueprint sheet** (Inside-the-machine pins 1–28, the same language as the throw aim). A thin drafting frame with tick marks runs around the screen. Bottom-right is an engineering title block: *Project Hot Air · Sheet 404 · Rev Night/Lilac/Dusk/Day · Cleared ●●○ n/3 · Sound (the toggle) · Series Day 007/100*. The balloons carry no captions (the DIGIT tags and live readouts were cut after QA as noise). "EXIT · HOME" has a leader that lands on the door's top-left corner (the live distance readout was cut after QA). The hint reads as a *NOTE — …*. Signal orange is the accent, darkened at dusk and by day so it stays readable; the ink flips dark at 3/3. The title block and frame stay out of the intro and the relief. Rejected: Legible (the old layout made readable) and World (progress on the door's lintel, the hint written beside the balloons).
- **Type (extra-wave decision, 2026-12-09): the inflated serif, with two partners.** The story speaks in **Fraunces** (OFL). The intro's *"This page drifted off."* is a thin, deflated italic; on relief, *"There you* are*."* rises letter by letter and inflates (weight 200 → 600, crisp, with *are* in italic). The subline, door hint, hints and Home link are Fraunces too. The drafting layer has two partners: **DM Mono** lowercase notes during play (title block, aim tags, the exit · home callout, *note —*, the intro's frame labels), round like the serif, and **B612 Mono** (the Airbus cockpit face) as crisp uppercase gauges on the success screen (the *SHEET 404 — RESOLVED* eyebrow, HOME → and the door's HOME tag). Geist stays as the UI fallback; Geist Mono only builds the intro's halftone 404. Rejected: Crafted Geist (weight contrast plus a signal full stop), Plotted (Hershey single-stroke pen lettering), and the single-partner pairings (Geist Mono, B612 throughout, DM Mono throughout, Barlow Condensed signage).
- **UI layer** (HTML over the canvas):
  - Top-left: `DAY 007 · 404`.
  - Top-right: `Home ↗`.
  - Bottom-left: a hint, `drag & throw the error out`.
  - Bottom-right: progress dots `● ○ ○`.
- UI text is small, light and quiet. The 3D scene is the hero.

## 7. Sound (opt-in)
- **Sound (Wave 3 decision, 2026-12-09): living world.** Everything is synthesized in one key (D), except two CC0 Kenney impacts. The ambience *is* the progression. Night is slow water lapping, a low drone, and a far bell buoy now and then on the left. The D major 9 pad breathes in once the first balloon is home, and sparse wind chimes drift from the island (right) by dusk, and go quiet once all three are home so the relief belongs to the bloom and the door hum. The door hums softly right of centre and swells as a balloon nears it, after each score, and when you hover it as the exit. Score bells (singing bowl) climb D → F# → A and resolve into a home-chord bloom on relief. The exit is a long breath in, then silence a beat before the page turns. Foley: grainy foil crinkle on grab, a whoosh pitched by throw speed, a low "fwoomp" inflate, one capped squeak per bump, the two-note "aw" on a miss. Levels are measured, not guessed: score bell ≈ -20 dBFS RMS, night bed ≈ -38, loudest moment in a full run -17. Audio starts on the first gesture, so the intro is silent by design. Rejected: Tuned (the same palette with no living layers) and Balloons sing (each digit's note: hover hums, throw glides, held notes in the door).
- A sound toggle sits in the corner.

## 8. Accessibility and resilience
- The Home link is always visible and focusable.
- Keyboard: Tab moves between digits; Enter or Space makes an assisted throw that always scores.
- `prefers-reduced-motion`: skip the glitch, use gentle inflation, and offer "Clear all".
- Touch: drag-to-throw works the same way. Mobile caps DPR at 1.5 and turns off the reflector.
- If WebGL is missing, fall back to a static, styled 404 with the Home link.

---

## Scope

### MVP (must ship)
- [ ] R3F scene: fog, water plane, glowing door, three foil digits
- [ ] Rapier balloon physics: buoyancy, damping, hover spring, soft collisions
- [ ] Grab, drag and throw with pointer velocity; door sensor scoring and aim assist
- [ ] Progress-driven world palette with 4 states and smooth transitions
- [ ] Final relief state: headline, "Take me home" button, camera move through the door
- [ ] HTML UI layer: Home link, hint, progress, keyboard fallback

### Signature craft
- [ ] The inflate intro: glitch text → flat foil → puffed digits
- [ ] A warm wave rippling across fog and water on each score
- [ ] Squash-and-stretch and tilt toward the drag direction

### Stretch
- [x] Verlet strings under the balloons (curling ribbon to the water)
- [ ] Sound design and an ambient pad
- [ ] Water ripples where balloons pass
- [ ] Shareable "cleared in 12s" moment, GIF and demo recording

## Stack
Vite, React, TypeScript, `@react-three/fiber`, `@react-three/drei` (Environment, MeshReflectorMaterial, Text/Html), `@react-three/rapier`, `@react-three/postprocessing`. Plain CSS for the UI layer.

## Open decisions
1. **Digit models:** Blender inflate to GLB (best look, about 30–45 minutes) or procedural bevelled text (fast, less convincing).
2. **Sound:** CC0 samples, synthesized with Web Audio, or left until stretch.
3. **The page "home" points to:** the series index, or `/` as a placeholder.
