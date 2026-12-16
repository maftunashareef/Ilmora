import { describe, expect, it } from 'vitest'
import {
  clampAnswers, EMPTY_STATE_TEST_ANSWERS, findStateTestDirections, isStateTestDirection, STATE_TEST, stateSubjectKey, stateTestEvenPlan, stateTestGap,
  stateTestSubjects, stateTestTenths, targetTenths, type StateTestAnswers,
} from './state-test.js'
import { UNIVERSITIES } from './university-packages.js'
import type { L, Preset, University } from './types.js'

const l = (uz: string, ru: string, en: string): L => ({ uz, ru, en })
const MANDATORY = l('Majburiy fanlar: ona tili, matematika, Özbekiston tarixi', 'Обязательные предметы', 'Mandatory subjects: native language, mathematics, history of Uzbekistan')
const MATH = l('Matematika', 'Математика', 'Mathematics')
const PHYSICS = l('Fizika', 'Физика', 'Physics')
const FOREIGN = l('Çet tili', 'Иностранный язык', 'Foreign language')
const answers = (m: number, first: number, second: number): StateTestAnswers => ({ mandatory: [m, m, m], first, second })

describe('the 2026/2027 state test score', () => {
  it('is 3 × 10 × 1.1 + 30 × 3.1 + 30 × 2.1 = 189 points at most, kept in tenths', () => {
    expect(STATE_TEST.mandatory.subjects * STATE_TEST.mandatory.questions * STATE_TEST.mandatory.tenths + STATE_TEST.first.questions * STATE_TEST.first.tenths + STATE_TEST.second.questions * STATE_TEST.second.tenths).toBe(STATE_TEST.maxTenths)
    expect(STATE_TEST.maxTenths).toBe(1890)
    expect(stateTestTenths(answers(10, 30, 30))).toBe(1890)
    expect(stateTestTenths(EMPTY_STATE_TEST_ANSWERS)).toBe(0)
  })

  it('weighs each part by its own points: 1.1 for a mandatory question, 3.1 for the first subject, 2.1 for the second', () => {
    expect(stateTestTenths({ mandatory: [1, 0, 0], first: 0, second: 0 })).toBe(11)
    expect(stateTestTenths({ mandatory: [0, 0, 0], first: 1, second: 0 })).toBe(31)
    expect(stateTestTenths({ mandatory: [0, 0, 0], first: 0, second: 1 })).toBe(21)
    expect(stateTestTenths(answers(8, 24, 24))).toBe(1512)
    expect(stateTestTenths({ mandatory: [7, 9, 6], first: 21, second: 17 })).toBe(22 * 11 + 21 * 31 + 17 * 21)
  })

  it('counts only whole answers within each part, whatever is typed', () => {
    expect(clampAnswers(-3, 10)).toBe(0)
    expect(clampAnswers(14, 10)).toBe(10)
    expect(clampAnswers(7.9, 10)).toBe(7)
    expect(clampAnswers(Number.NaN, 30)).toBe(0)
    expect(stateTestTenths({ mandatory: [99, -1, 5.5], first: 31, second: Number.POSITIVE_INFINITY })).toBe(stateTestTenths({ mandatory: [10, 0, 5], first: 30, second: 0 }))
  })

  it('reads a typed target in points and keeps it to 0…189', () => {
    expect(targetTenths(151.2)).toBe(1512)
    expect(targetTenths(150.25)).toBe(1503)
    expect(targetTenths(250)).toBe(1890)
    expect(targetTenths(-4)).toBe(0)
    expect(targetTenths(Number.NaN)).toBe(0)
  })
})

describe('the gap to a target', () => {
  it('says what one part alone would need, or null when its remaining questions are too few', () => {
    const gap = stateTestGap(answers(8, 24, 24), 1600)
    expect(gap).toEqual({ shortTenths: 88, spareTenths: 0, first: 3, second: 5, mandatory: null })
  })

  it('reports the points to spare once the target is reached', () => {
    expect(stateTestGap(answers(8, 24, 24), 1500)).toEqual({ shortTenths: 0, spareTenths: 12, first: 0, second: 0, mandatory: 0 })
  })

  it('never asks for more questions than a part has', () => {
    const gap = stateTestGap(answers(10, 30, 0), 1890)
    expect(gap.shortTenths).toBe(630)
    expect(gap).toMatchObject({ first: null, second: 30, mandatory: null })
  })
})

describe('the even plan for a target', () => {
  it('is the smallest equal share of correct answers that reaches the target', () => {
    expect(stateTestEvenPlan(1500)).toEqual({ mandatory: 8, specialised: 24, tenths: 1512 })
    expect(stateTestEvenPlan(1890)).toEqual({ mandatory: 10, specialised: 30, tenths: 1890 })
    expect(stateTestEvenPlan(0)).toEqual({ mandatory: 0, specialised: 0, tenths: 0 })
    for (let target = 0; target <= 1890; target += 37) {
      const plan = stateTestEvenPlan(target)!
      expect(plan.tenths).toBeGreaterThanOrEqual(target)
      if (plan.specialised > 0) {
        const less = plan.specialised - 1, m = Math.ceil((less * 10) / 30)
        expect(stateTestTenths(answers(m, less, less))).toBeLessThan(target)
      }
    }
  })

  it('does not exist above 189 points', () => {
    expect(stateTestEvenPlan(1891)).toBeNull()
  })
})

const uni = (id: string, directions: { id: string; subjects: L[] }[], extra: Partial<University> = {}): University => ({
  id, name: id, published: true, faculties: [{ id: `${id}-f`, name: l('F', 'F', 'F'), directions: directions.map((d) => ({ ...d, name: l(d.id, d.id, d.id) })) }], ...extra,
})
const preset = (id: string, universityId: string, directionIds: string[], enabled = true): Preset => ({
  id, universityId, directionIds, enabled, name: l(id, id, id), description: l(id, id, id), slots: [{ id: `${id}-s`, label: MATH, courseId: 'c-algebra' }],
})

describe('«Mening fanlarim»: directions by the subjects a student sits', () => {
  const universities = [
    uni('u-a', [{ id: 'a-cs', subjects: [MANDATORY, MATH, PHYSICS] }, { id: 'a-eng', subjects: [MANDATORY, PHYSICS, MATH] }, { id: 'a-econ', subjects: [MANDATORY, MATH, FOREIGN] }]),
    uni('u-b', [{ id: 'b-cs', subjects: [MANDATORY, MATH, PHYSICS] }, { id: 'b-own-exam', subjects: [MATH, PHYSICS] }]),
    uni('u-hidden', [{ id: 'h-cs', subjects: [MANDATORY, MATH, PHYSICS] }], { published: false }),
    uni('u-track', [{ id: 't-cs', subjects: [MANDATORY, MATH, PHYSICS] }], { kind: 'track' }),
  ]
  const presets = [preset('p-a', 'u-a', ['a-cs']), preset('p-a-draft', 'u-a', ['a-cs', 'a-eng'], false)]
  const math = stateSubjectKey(MATH), physics = stateSubjectKey(PHYSICS), foreign = stateSubjectKey(FOREIGN)

  it('knows a state-test direction by its mandatory block and two subjects', () => {
    expect(isStateTestDirection({ subjects: [MANDATORY, MATH, PHYSICS] })).toBe(true)
    expect(isStateTestDirection({ subjects: [MATH, PHYSICS] })).toBe(false)
    expect(isStateTestDirection({ subjects: [MATH, PHYSICS, FOREIGN] })).toBe(false)
    expect(isStateTestDirection({ subjects: [] })).toBe(false)
  })

  it('finds the pair in the chosen order and in the other order, only at universities the site shows', () => {
    const found = findStateTestDirections(universities, presets, math, physics)
    expect(found.map((m) => [m.direction.id, m.order])).toEqual([['a-cs', 'same'], ['a-eng', 'reversed'], ['b-cs', 'same']])
  })

  it('attaches only the published packages of the direction', () => {
    const found = findStateTestDirections(universities, presets, math, physics)
    expect(found.find((m) => m.direction.id === 'a-cs')!.presets.map((p) => p.id)).toEqual(['p-a'])
    expect(found.find((m) => m.direction.id === 'a-eng')!.presets).toEqual([])
  })

  it('with one subject, lists every direction that tests it, as the first or the second subject', () => {
    expect(findStateTestDirections(universities, presets, physics).map((m) => [m.direction.id, m.order])).toEqual([['a-cs', 'reversed'], ['a-eng', 'same'], ['b-cs', 'reversed']])
    expect(findStateTestDirections(universities, presets, foreign).map((m) => [m.direction.id, m.order])).toEqual([['a-econ', 'reversed']])
  })

  it('finds nothing without a first subject or with the same subject twice', () => {
    expect(findStateTestDirections(universities, presets, '')).toEqual([])
    expect(findStateTestDirections(universities, presets, math, math)).toEqual([])
  })

  it('offers each subject of the shown state-test directions once, with how many directions test it', () => {
    const subjects = stateTestSubjects(universities, presets)
    expect(subjects.map((s) => [s.label.en, s.directions])).toEqual([['Mathematics', 4], ['Physics', 3], ['Foreign language', 1]])
  })
})

describe('«Mening fanlarim» on the researched universities', () => {
  const live = [] as Preset[]
  const shown = UNIVERSITIES.filter((u) => u.published && u.kind !== 'track')

  it('offers a subject for every subject of their state-test directions', () => {
    const keys = new Set(stateTestSubjects(UNIVERSITIES, live).map((s) => s.key))
    for (const u of shown) for (const f of u.faculties ?? []) for (const d of f.directions) {
      if (isStateTestDirection(d)) for (const s of d.subjects.slice(1)) expect(keys.has(stateSubjectKey(s)), `${d.id}: ${s.en}`).toBe(true)
    }
  })

  it('finds Mathematics + Physics directions, each counted once', () => {
    const found = findStateTestDirections(UNIVERSITIES, live, 'mathematics', 'physics')
    expect(found.length).toBeGreaterThan(0)
    expect(new Set(found.map((m) => `${m.university.id}/${m.direction.id}`)).size).toBe(found.length)
    for (const m of found) expect([stateSubjectKey(m.direction.subjects[1]), stateSubjectKey(m.direction.subjects[2])].sort()).toEqual(['mathematics', 'physics'])
  })
})
