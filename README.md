# Hot Air · 404

An interactive 404 page. Three foil balloons spell **404**: throw them through a glowing paper-lantern door standing in the sea, and the night warms into day until you're home.

Day 007 of *100 Days of Digital Craft*.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
```

Optional analytics: copy `.env.example` to `.env` and add a PostHog key. Without one, nothing is sent.

## Built with

React, TypeScript, Vite, Three.js via React Three Fiber, drei, Rapier physics and postprocessing. Sound is synthesized with the Web Audio API.

## Notes

- `ART_DIRECTION.md` covers the design decisions; `ANALYTICS.md` covers what the page measures.
- Fonts: Fraunces, DM Mono and B612 Mono (SIL OFL), Geist (OFL). Two impact sounds by Kenney (CC0). Credits are in `public/`.
