'use client'
import { useEffect, useRef, useState } from 'react'
import { Button, Icon, LinkButton } from '../../components/ui'
import { QrCode } from '../../components/QrCode'
import { useT } from '../../i18n/useT'
import { api, isApiError } from '../../lib/api'
import type { CenterOverview, CenterQr } from './centerApi'

interface LiveQr { code: string; url: string; stepSec: number; expiresAt: string; refreshInSec: number }
type Shown = { kind: 'live'; qr: LiveQr; nextAt: number } | { kind: 'standing'; url: string } | null

/**
 * The center's screen at the entrance (ТЗ 03.11 tails, 12.1 «Меняющийся код центра на экране»): a QR code that changes
 * every `stepSec` seconds (GET /center/qr/live, Nozim, #172); a student scans it and checks in at /attend/c/<code>, as
 * with the poster. The server says when to ask for the next one (`refreshInSec`). Without the server key (409
 * center_live_code_off) the standing poster code is shown, with a note. A failed request keeps the last code while it is
 * still accepted and tries again.
 */
export function CenterScreen() {
  const { t } = useT()
  const [shown, setShown] = useState<Shown>(null)
  const [name, setName] = useState('')
  const [offline, setOffline] = useState(false)
  const [left, setLeft] = useState(0)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => { api<CenterOverview>('/center/overview').then((o) => setName(o.center.name)).catch(() => undefined) }, [])

  useEffect(() => {
    let stopped = false
    const next = (sec: number) => { window.clearTimeout(timer.current); if (!stopped) timer.current = window.setTimeout(load, Math.max(1, sec) * 1000) }
    async function load() {
      try {
        const qr = await api<LiveQr>('/center/qr/live')
        if (stopped) return
        setShown({ kind: 'live', qr, nextAt: Date.now() + qr.refreshInSec * 1000 }); setOffline(false)
        next(qr.refreshInSec)
      } catch (err) {
        if (stopped) return
        if (isApiError(err) && err.code === 'center_live_code_off') {
          const standing = await api<CenterQr>('/center/qr').catch(() => null)
          if (!stopped && standing) { setShown({ kind: 'standing', url: standing.url }); setOffline(false) }
          next(300)
          return
        }
        setOffline(true)
        next(10)
      }
    }
    void load()
    return () => { stopped = true; window.clearTimeout(timer.current) }
  }, [])

  // The countdown to the next code, and a code no longer accepted is taken off the screen: a scan would only fail.
  useEffect(() => {
    if (shown?.kind !== 'live') return
    const tick = () => {
      setLeft(Math.max(0, Math.ceil((shown.nextAt - Date.now()) / 1000)))
      if (new Date(shown.qr.expiresAt).getTime() <= Date.now()) setShown(null)
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [shown])

  // An entrance screen stays on: ask the browser not to dim it (where supported; nothing happens otherwise).
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }
    const ask = () => { if (document.visibilityState === 'visible') nav.wakeLock?.request('screen').then((l) => { lock = l }, () => undefined) }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => { document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => undefined) }
  }, [])

  const url = shown?.kind === 'live' ? shown.qr.url : shown?.kind === 'standing' ? shown.url : null
  const fullscreen = () => { void document.documentElement.requestFullscreen?.().catch(() => undefined) }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-ivory px-4 py-8 text-center">
      <div className="fixed right-4 top-4 flex gap-2 print:hidden">
        <Button size="sm" variant="secondary" onClick={fullscreen}><Icon name="external" className="h-3.5 w-3.5" />{t('screen.fullscreen')}</Button>
        <LinkButton size="sm" variant="secondary" to="/center/settings">{t('common.back')}</LinkButton>
      </div>
      <div>
        <div className="eyebrow">{t('attend.title')}</div>
        {name && <h1 className="mt-2 font-display text-3xl text-charcoal md:text-5xl">{name}</h1>}
      </div>
      <div className="rounded-card border border-charcoal/10 bg-paper p-4 md:p-6">
        {url ? <QrCode value={url} size={640} label={t('center.qrTitle')} className="h-auto w-[min(62vh,86vw)]" /> : <div className="aspect-square w-[min(62vh,86vw)] animate-pulse rounded-card bg-sage/60" aria-hidden="true" />}
      </div>
      <p className="max-w-xl text-lg text-charcoal/75">{t('screen.scan')}</p>
      <p className="text-sm text-charcoal/55" role="status" aria-live="polite">
        {offline ? t('screen.offline') : shown?.kind === 'live' ? t('screen.changes', { n: shown.qr.stepSec, left }) : shown?.kind === 'standing' ? t('apiError.centerLiveCodeOff') : ''}
      </p>
    </main>
  )
}
