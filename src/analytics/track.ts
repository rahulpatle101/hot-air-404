import type { PostHog } from 'posthog-js'
import { CRITICAL, type Audience, type EventName, type Events } from './events'

/**
 * Vendor-agnostic tracking. track() → session context → adapters.
 * Dev: console only (open devtools). Prod (VITE_POSTHOG_KEY set): PostHog, lazy-loaded, memory-only persistence.
 * `?ph` in dev also sends to PostHog, for testing the dashboard.
 */

const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || 'https://us.i.posthog.com'
const params = new URLSearchParams(location.search)
const SEND = !!KEY && (import.meta.env.PROD || params.has('ph'))
const LOG = import.meta.env.DEV

/* ---------------- session context (no PII: path only, no query, no ids that outlive the tab) ---------------- */
const SOCIAL = /(^|\.)(t\.co|x\.com|twitter\.com|linkedin\.com|lnkd\.in|bsky\.app|threads\.net|instagram\.com|reddit\.com|news\.ycombinator\.com)$/

function referrerHost(): string | null {
  try {
    const h = document.referrer ? new URL(document.referrer).hostname : ''
    return h && h !== location.hostname ? h : null
  } catch {
    return null
  }
}

function audience(path: string, ref: string | null): { audience: Audience; source: string } {
  const utm = params.get('utm_source')
  if (utm) return { audience: 'campaign', source: utm.slice(0, 40) }
  if (ref && SOCIAL.test(ref)) return { audience: 'campaign', source: ref }
  if ((path === '/' || path === '/404' || path === '/404.html') && !ref) return { audience: 'demo', source: 'direct' }
  return { audience: 'organic', source: ref ?? 'direct' }
}

const path = location.pathname.slice(0, 200)
const ref = referrerHost()
export const context = {
  ...audience(path, ref),
  requested_path: path,
  device: matchMedia('(pointer: coarse)').matches ? 'touch' : 'desktop',
  reduced_motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
}
export const refHost = ref

/** ms since page load: a clock every event shares */
export const tMs = () => Math.round(performance.now())

/* ---------------- adapters ---------------- */
let ph: PostHog | null = null
let queue: [EventName, Record<string, unknown>][] = []

function send(name: EventName, props: Record<string, unknown>) {
  if (!SEND) return
  if (!ph) return void queue.push([name, props])
  ph.capture(name, props, CRITICAL.has(name) ? { transport: 'sendBeacon', send_instantly: true } : undefined)
}

/** Load PostHog off the critical path (called after the first frame). */
export async function loadVendor() {
  if (!SEND || ph) return
  const { default: posthog } = await import('posthog-js')
  posthog.init(KEY!, {
    api_host: HOST,
    persistence: 'memory', // no cookies, no storage: one anonymous session per page view
    person_profiles: 'never',
    autocapture: false,
    capture_pageview: false, // page_404_viewed is our pageview
    capture_pageleave: false, // page_exited / page_abandoned instead
    disable_session_recording: true,
    disable_surveys: true,
    advanced_disable_flags: true,
    respect_dnt: true,
  })
  posthog.register({ app: 'day-007-hot-air', ...context })
  ph = posthog
  const q = queue
  queue = []
  q.forEach(([n, p]) => send(n, p))
}

export function track<E extends EventName>(name: E, props: Events[E]) {
  const p = { ...(props as Record<string, unknown>), t_ms: tMs() }
  if (LOG) console.debug(`%c[analytics] ${name}`, 'color:#FF5A1F', p)
  send(name, p)
}
