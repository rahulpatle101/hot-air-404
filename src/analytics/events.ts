import type { Phase } from '../store'

/** One source of truth for event names and their props (see ANALYTICS.md §5). */
export type Events = {
  page_404_viewed: { webgl: boolean; viewport: string; dpr: number; referrer_host: string | null }
  intro_finished: { ms: number; skipped: boolean; timed_out: boolean }
  scene_ready: { ms: number }
  balloon_grabbed: { digit: number; is_first: boolean; ms_since_play: number }
  balloon_thrown: { digit: number; method: 'flick' | 'keyboard'; speed: number; aim: 'in' | 'wide'; attempt_n: number }
  balloon_dropped: { digit: number }
  throw_resolved: { digit: number; result: 'score' | 'miss'; assist: 'none' | 'magnet' | 'guided'; misses_in_row: number }
  digit_cleared: { n: number; elapsed_ms: number; throws: number }
  assist_used: { kind: 'magnet' | 'keyboard' | 'clear_all' }
  sound_toggled: { on: boolean }
  relief_shown: { total_ms: number; throws: number; misses: number; drops: number }
  page_exited: { via: ExitVia; phase: Phase | 'fallback'; cleared: number; elapsed_ms: number }
  page_abandoned: { phase: Phase; cleared: number; throws: number; elapsed_ms: number }
  perf_sampled: { fps_p10: number; fps_p50: number; frames: number }
}

export type EventName = keyof Events
export type ExitVia = 'door' | 'hud_home' | 'fallback_home'
export type Audience = 'organic' | 'campaign' | 'demo'

/** Events that must survive a navigation / tab close: sent by beacon, immediately. */
export const CRITICAL: ReadonlySet<EventName> = new Set(['page_exited', 'page_abandoned'])
