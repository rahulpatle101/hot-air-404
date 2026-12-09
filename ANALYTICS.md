# Day 007 — Hot Air: Success Metrics & Analytics

**Status:** Instrumented (2026-12-09). PostHog, memory-only persistence, hosted on Vercel.
**Frameworks:** HEART (what to measure) × Goals → Signals → Metrics (how to measure it).

---

## 1. What is this page for?

A 404 has a job before it has a vibe. Two different people land here:

| Audience | How they arrive | Success for them |
|---|---|---|
| **organic**: the lost visitor | A broken link or a mistyped URL on the domain | Gets where they were going, fast and without frustration |
| **campaign**: the curious visitor | The X post, the portfolio, a social referrer, a `utm_source` | Plays, finishes, enjoys it, shares it, looks at more of the series |
| **demo**: the direct visitor | Opens `/` or `/404` with no referrer | Treated like campaign: someone looking at the piece on purpose |

The risk is a game that traps the lost visitor. **So the main metric is recovery, not time on page.** Engagement only counts if it doesn't hurt recovery.

## 2. Main metric

**Recovery rate** = sessions with `page_exited` ÷ sessions with `page_404_viewed`.

Every way out counts: the door on the relief screen, the HUD Home link at any point, or the no-WebGL fallback link. If the game fails, it should fail into Home, not into a closed tab.

## 3. HEART × GSM

| HEART | Goal | Signal | Metric | Events |
|---|---|---|---|---|
| **Happiness** | It feels delightful, not annoying | People finish it, share it, come from the post | Completion rate (campaign), clicks from X (`utm_source=x`) | `relief_shown`, `page_404_viewed.source` |
| **Engagement** | The throw is fun | Grabs, throws, retrying after a miss | % who grab within 10s, throws per session, retries after a miss | `balloon_grabbed`, `balloon_thrown`, `throw_resolved` |
| **Adoption** | People understand it without help | First grab, a real flick rather than a limp release | Time to first grab, time to first score, drop rate (releases that didn't launch) | `balloon_grabbed.is_first`, `balloon_dropped`, `digit_cleared.n=1` |
| **Retention** | The series pulls people onward | The next click after relief | % who exit through the door after relief | `page_exited.via=door` |
| **Task success** | The lost visitor gets out | Any exit to a real page | **Recovery rate**, median time to exit (organic), abandon rate by phase | `page_exited`, `page_abandoned` |

### Guardrails (must not get worse)
- **Frustration:** sessions with 3 or more misses that end in `page_abandoned`; misses in a row before `assist_used{kind:magnet}`.
- **Performance:** `scene_ready.ms`, `perf_sampled.fps_p10` (the slowest 10% of frames), and the `page_404_viewed.webgl=false` rate. A churn caused by 15 fps is an engineering problem, not a design one.
- **Speed for organic visitors:** median `page_exited.elapsed_ms` where `audience=organic` and `via=hud_home` stays in seconds. The game must never stand in the way.

## 4. Funnel

```
page_404_viewed → intro_finished → balloon_grabbed(first) → balloon_thrown → digit_cleared n=1 → n=2 → n=3 → relief_shown → page_exited(door)
              ↘ page_exited(hud_home) at any step = a recovery, not a failure
              ↘ page_abandoned{phase, cleared} = where we lost them
```

| Drop-off | Design question it answers |
|---|---|
| intro → first grab | Is "Drag a number. Flick it toward the light." enough? Is the intro too long? (`intro_finished.skipped`) |
| grab → throw | Do people get the flick? (`balloon_dropped` = released without launching) |
| throw → score | Is the aim too hard? Is the two-miss magnet tuned right? (`throw_resolved.assist`) |
| 2/3 → 3/3 | Does anyone give up on the last balloon? |
| relief → door | Do people see that the door is the button? |

## 5. Event spec

Names are object_action. Every event also carries session context: `audience`, `source`, `requested_path`, `device`, `reduced_motion`, `t_ms` (ms since page load). No personal data. `requested_path` is the URL path only, with the query string stripped.

| Event | Properties | Fired from |
|---|---|---|
| `page_404_viewed` | `webgl`, `viewport`, `dpr`, `referrer_host` | `analytics/session.ts` (boot) |
| `intro_finished` | `ms`, `skipped`, `timed_out` | `App.tsx` `startPlay` |
| `scene_ready` | `ms` | `Scene.tsx` `onCreated` |
| `balloon_grabbed` | `digit`, `is_first`, `ms_since_play` | `Balloon.tsx` `onDown` |
| `balloon_thrown` | `digit`, `method` (flick/keyboard), `speed`, `aim` (in/wide), `attempt_n` | `Balloon.tsx` `launch` |
| `balloon_dropped` | `digit` (released without enough flick to launch) | `Balloon.tsx` `release` |
| `throw_resolved` | `digit`, `result` (score/miss), `assist` (none/magnet/guided), `misses_in_row` (the miss streak including this throw; on a score, the streak it broke) | `Balloon.tsx` score / `miss()` |
| `digit_cleared` | `n`, `elapsed_ms`, `throws` | store subscription |
| `assist_used` | `kind` (magnet/keyboard/clear_all) | store subscription / `App.tsx` |
| `sound_toggled` | `on` | store subscription |
| `relief_shown` | `total_ms`, `throws`, `misses`, `drops` | store subscription |
| `page_exited` | `via` (door/hud_home/fallback_home), `phase`, `cleared`, `elapsed_ms` | `App.tsx`, `main.tsx` (beacon) |
| `page_abandoned` | `phase`, `cleared`, `throws`, `elapsed_ms` | `pagehide` / hidden tab (beacon, once). A tab can come back, so **abandon rate = sessions with an abandon and no exit** |
| `perf_sampled` | `fps_p10`, `fps_p50`, `frames` | the first 8 seconds of play |

## 6. Architecture

```
src/analytics/
  events.ts         typed event map: one source of truth for names and props
  track.ts          track(), session context, adapters (console · posthog), queue until PostHog loads, beacon flush
  session.ts        boot: page_404_viewed, store subscription (cleared/phase/sound/misses), abandon, FPS sampler
```

- **Adapters:** in dev, events only go to the browser console (`[analytics]` lines in devtools). Nothing appears on the page. In production, with `VITE_POSTHOG_KEY` set, events go to PostHog. In dev, `?ph` also sends to PostHog, for testing a dashboard. Switching vendors means changing one file.
- **PostHog is lazy-loaded** after the first frame and kept out of the 3D bundle. Events fired before it loads wait in a queue.
- **Privacy:** `persistence: 'memory'`, so no cookies and no storage. Also no autocapture, no session replay, and `person_profiles: 'never'`. No consent banner is needed, and a 404 shouldn't have one. Also enable **"Discard client IP data"** in the PostHog project settings.
- **Exits and abandons** go out with `sendBeacon` and `send_instantly`, so the navigation doesn't drop them.

## 7. Vercel

- `vite build` also writes `dist/404.html` (a copy of `index.html`). Vercel serves it with a **real 404 status** for any unmatched path, so `requested_path` holds the broken URL that was actually requested.
- Env vars (Project → Settings → Environment Variables): `VITE_POSTHOG_KEY`, and optionally `VITE_POSTHOG_HOST` (default `https://us.i.posthog.com`). See `.env.example`.
- ⚠ **Open decision:** Home links to `/`. If Day 007 is deployed on its own, `/` *is* this page, so "recovery" sends people back into the 404. Point Home at the series index before launch (ART_DIRECTION open decision 3).

## 8. PostHog dashboard: "Day 007 · Hot Air"

1. **Recovery rate**, a trend formula: `page_exited` ÷ `page_404_viewed` (unique sessions), broken down by `audience`.
2. **Main funnel** (section 4), broken down by `audience` and `device`.
3. **Abandon map:** `page_abandoned` broken down by `phase` and `cleared`.
4. **Time to exit (organic):** median `page_exited.elapsed_ms` where `audience = organic`.
5. **Throw quality:** `throw_resolved` result split by `attempt_n` and `assist`; `balloon_dropped` ÷ `balloon_grabbed`.
6. **Perf guardrail:** p10 of `perf_sampled.fps_p10` by `device`; `page_404_viewed` where `webgl = false`.
7. **Top broken paths:** `page_404_viewed` where `audience = organic`, broken down by `requested_path`. This is a free broken-link report.

## 9. Hypotheses (set targets after week one of real data)

No targets until there's a baseline. These are hypotheses to test, not numbers:
- H1: Organic visitors who use the HUD Home link still leave within a few seconds. The game doesn't slow them down.
- H2: Most campaign visitors who grab a balloon reach 3/3.
- H3: The two-miss magnet turns most frustrated sessions into scores instead of abandons.
- H4: The relief door gets more clicks than the HUD Home link once relief is shown, which means the door reads as a button.
- H5: Mobile `fps_p10` is the weakest point and predicts mobile abandons.

Review after 7 days. Record what you learned in the build log and in PROJECT_CONTEXT progress tracking.
