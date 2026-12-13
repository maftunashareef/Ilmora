import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

// The UI kit and the page import the router through the '@/' alias, which only Next resolves.
vi.mock('@/lib/router', () => ({ Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => <a href={to} className={className}>{children}</a> }))
// The texts in Uzbek, without the app's store.
vi.mock('../../i18n/useT', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../i18n/useT')>()
  const { pickDisplay } = await import('@ilmora/shared')
  return {
    ...real,
    useT: () => ({ t: (key: Parameters<typeof real.translate>[1], vars?: Record<string, string | number>) => real.translate('uz', key, vars), tr: (l: Parameters<typeof pickDisplay>[1]) => pickDisplay('uz', l), lang: 'uz' as const }),
  }
})
// The site as the store holds it: the researched universities and their packages, published as the seed publishes them.
vi.mock('../../store/useStore', async () => {
  const { UNIVERSITIES, UNIVERSITY_PACKAGES } = await import('@ilmora/shared')
  const shown = new Set(UNIVERSITIES.filter((u) => u.published).map((u) => u.id))
  const presets = UNIVERSITY_PACKAGES.map((p) => ({
    id: p.id, universityId: p.universityId, directionIds: p.directionIds ?? [], name: p.name, description: p.description, admission: p.admission, enabled: shown.has(p.universityId),
    slots: p.subjects.map((s, i) => ({ id: `${p.id}-s${i}`, label: s.label, courseId: s.course })),
  }))
  const state = { site: { universities: UNIVERSITIES, presets } }
  return { useStore: (select: (s: typeof state) => unknown) => select(state) }
})
import { findStateTestDirections, UNIVERSITIES, UNIVERSITY_PACKAGES, stateTestSubjects } from '@ilmora/shared'
import { ScoreCalculator, StudentAdmission, SubjectSearch } from './StudentAdmission'

const text = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&nbsp;| | /g, ' ').replace(/\s+/g, ' ')
const shown = new Set(UNIVERSITIES.filter((u) => u.published).map((u) => u.id))
const presets = UNIVERSITY_PACKAGES.map((p) => ({ id: p.id, universityId: p.universityId, directionIds: p.directionIds ?? [], name: p.name, description: p.description, admission: p.admission, enabled: shown.has(p.universityId), slots: [] }))
const subjects = stateTestSubjects(UNIVERSITIES, presets)
const search = (first: string, second = '') =>
  renderToStaticMarkup(<SubjectSearch subjects={subjects} first={first} second={second} onFirst={() => undefined} onSecond={() => undefined} onSwap={() => undefined} />)

describe('Kiriş testi page', () => {
  it('opens with the subject choice and an empty calculator', () => {
    const out = renderToStaticMarkup(<StudentAdmission />)
    const t = text(out)
    expect(t).toContain('Oliy ta’limga kiriş testi')
    expect(t).toContain('Mening fanlarim')
    expect(t).toContain('Natijalarni köriş uçun 1-fanni tanlang.')
    expect(t).toContain('Ball kalkulyatori')
    expect(t).toContain('0,0 / 189')
    for (const name of ['Matematika', 'Fizika', 'Çet tili']) expect(out).toContain(`>${name}</option>`)
  })
})

describe('«Mening fanlarim» results', () => {
  it('lists Mathematics + Physics directions, in this order and the other way round, with the universities’ pages', () => {
    const matches = findStateTestDirections(UNIVERSITIES, presets, 'mathematics', 'physics')
    const out = search('mathematics', 'physics')
    const t = text(out)
    const unis = new Set(matches.map((m) => m.university.id))
    expect(t).toContain(`Yönalişlar: ${matches.length} · universitetlar: ${unis.size}`)
    expect(t).toContain('Aynan şu tartibda')
    for (const id of unis) expect(out).toContain(`href="/universities/${id}"`)
    if (matches.some((m) => m.order === 'reversed')) expect(t).toContain('Bu yönalişlarda Matematika 2-fan, Fizika esa 1-fan')
    for (const m of matches) expect(t).toContain(m.direction.name.uz)
  })

  it('with one subject, names it as the first or the second subject', () => {
    const t = text(search('physics'))
    expect(t).toMatch(/Fizika (1|2)-fan sifatida/)
  })

  it('says so when no direction takes the pair', () => {
    expect(text(search('no-such-subject'))).toContain('Saytdagi universitetlarda bu fanlar bilan yönaliş topilmadi.')
  })
})

describe('the score calculator', () => {
  const calc = (answers: Record<string, number>, target?: string) => text(renderToStaticMarkup(<ScoreCalculator initial={{ answers, target }} />))
  const typical = { native: 8, math: 8, history: 8, first: 24, second: 24 }

  it('adds up the parts: 8, 8, 8 mandatory and 24 + 24 → 151,2 of 189', () => {
    const t = calc(typical)
    expect(t).toContain('151,2 / 189')
    expect(t).toContain('8,8 ball')
    expect(t).toContain('74,4 ball')
    expect(t).toContain('50,4 ball')
  })

  it('shows what a target needs: one part at a time, and an even plan', () => {
    const t = calc(typical, '160')
    expect(t).toContain('Maqsadgaça 8,8 ball yetmayapti.')
    expect(t).toContain('1-fandan yana 3 ta tögri javob')
    expect(t).toContain('2-fandan yana 5 ta tögri javob')
    expect(t).toContain('Majburiy fanlar: qolgan savollar yetmaydi')
    expect(t).toContain('Bir tekis reja: har bir majburiy fandan 9/10, 1- va 2-fandan 26/30 tadan tögri javob, jami 164,9 ball.')
  })

  it('says when the target is reached, and that 189 is the most', () => {
    expect(calc(typical, '150')).toContain('Maqsadga yetdingiz, 1,2 ball zaxira bilan.')
    expect(calc(typical, '150,5')).toContain('Maqsadga yetdingiz, 0,7 ball zaxira bilan.')
    expect(calc(typical, '200')).toContain('Eng yuqori ball 189.')
  })

  it('keeps typed answers within each part', () => {
    expect(calc({ native: 25, math: 10, history: 10, first: 99, second: 30 })).toContain('189,0 / 189')
  })
})
