import type { Theme } from '../types'

const RADIUS: Record<Theme['radius'], { card: string; control: string }> = {
  sharp: { card: '0.375rem', control: '0.25rem' },
  soft: { card: '1.25rem', control: '0.75rem' },
  round: { card: '2rem', control: '999px' },
}

/** Push Super Admin theme settings into CSS variables consumed by Tailwind tokens. Fonts are fixed (Prata + Manrope,
 * globals.css): a `theme.fonts` value stored in the database is ignored. */
export function applyTheme(theme: Theme) {
  const root = document.documentElement
  const c = theme.colors
  root.style.setProperty('--c-ivory', c.ivory)
  root.style.setProperty('--c-forest', c.forest)
  root.style.setProperty('--c-charcoal', c.charcoal)
  root.style.setProperty('--c-champagne', c.champagne)
  root.style.setProperty('--c-sage', c.sage)
  root.style.setProperty('--c-white', c.white)
  const r = RADIUS[theme.radius] ?? RADIUS.soft
  root.style.setProperty('--r-card', r.card)
  root.style.setProperty('--r-control', r.control)
}
