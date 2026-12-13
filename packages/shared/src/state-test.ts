import { isPreparationTrack, isUniversityListed, presetsForDirection, universityDirections } from './presets.js'
import type { L, Preset, University, UniversityDirection, UniversityFaculty } from './types.js'

/**
 * The national state test for the 2026/2027 intake, as the universities' own admission pages state it
 * (qabul.nuu.uz/test-science, www.uwed.uz/admission/bachelor, uzswlu.uz/qabul-fanlari, tsuos.uz/imtihon-fanlar-royxati):
 * - three mandatory subjects (native language, mathematics, history of Uzbekistan), 10 questions each at 1.1 points;
 * - the direction's first subject, 30 questions at 3.1 points;
 * - its second subject, 30 questions at 2.1 points.
 * That is 90 questions and 189 points at most. Points are kept in tenths (11, 31, 21) so that every sum stays exact.
 * Pass marks differ by direction and year and are not stored here: the student enters a target themselves.
 */
export const STATE_TEST = {
  academicYear: '2026/2027',
  mandatory: { subjects: 3, questions: 10, tenths: 11 },
  first: { questions: 30, tenths: 31 },
  second: { questions: 30, tenths: 21 },
  maxTenths: 1890,
} as const

/** Correct answers: one count per mandatory subject (native language, mathematics, history), then the two direction subjects. */
export interface StateTestAnswers {
  mandatory: readonly [number, number, number]
  first: number
  second: number
}

export const EMPTY_STATE_TEST_ANSWERS: StateTestAnswers = { mandatory: [0, 0, 0], first: 0, second: 0 }

/** A count of correct answers kept to 0…max whole questions (anything typed that is not a number counts as 0). */
export const clampAnswers = (n: number, max: number): number => (Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0)

const normalized = (a: StateTestAnswers): StateTestAnswers => {
  const [native, math, history] = a.mandatory.map((n) => clampAnswers(n, STATE_TEST.mandatory.questions))
  return { mandatory: [native ?? 0, math ?? 0, history ?? 0], first: clampAnswers(a.first, STATE_TEST.first.questions), second: clampAnswers(a.second, STATE_TEST.second.questions) }
}

/** The score in tenths of a point (1512 = 151.2 points). */
export function stateTestTenths(answers: StateTestAnswers): number {
  const a = normalized(answers)
  return a.mandatory.reduce((sum, n) => sum + n * STATE_TEST.mandatory.tenths, 0) + a.first * STATE_TEST.first.tenths + a.second * STATE_TEST.second.tenths
}

/** A target score typed in points (151.2) as tenths, kept to 0…189 points. */
export const targetTenths = (points: number): number => (Number.isFinite(points) ? Math.max(0, Math.min(STATE_TEST.maxTenths, Math.round(points * 10))) : 0)

/**
 * How far a result is from a target, and how many more correct answers would close the gap if they all came from one
 * part of the test: the first subject, the second subject, or the mandatory subjects together. A part whose remaining
 * questions cannot close the gap on their own gets null.
 */
export interface StateTestGap {
  /** Tenths of a point still missing; 0 once the target is reached. */
  shortTenths: number
  /** Tenths of a point above the target; 0 while it is not reached. */
  spareTenths: number
  first: number | null
  second: number | null
  mandatory: number | null
}

/** `target` is in tenths of a point, as targetTenths() gives it. */
export function stateTestGap(answers: StateTestAnswers, target: number): StateTestGap {
  const a = normalized(answers)
  const score = stateTestTenths(a)
  const goal = Math.max(0, Math.min(STATE_TEST.maxTenths, Math.round(target)))
  const short = Math.max(0, goal - score)
  const needed = (weight: number, left: number): number | null => {
    const n = Math.ceil(short / weight)
    return n <= left ? n : null
  }
  return {
    shortTenths: short,
    spareTenths: Math.max(0, score - goal),
    first: needed(STATE_TEST.first.tenths, STATE_TEST.first.questions - a.first),
    second: needed(STATE_TEST.second.tenths, STATE_TEST.second.questions - a.second),
    mandatory: needed(STATE_TEST.mandatory.tenths, a.mandatory.reduce((left, n) => left + STATE_TEST.mandatory.questions - n, 0)),
  }
}

/**
 * The smallest even plan that reaches a target: the same share of correct answers everywhere, as whole questions
 * (`specialised` of 30 in each direction subject, `mandatory` of 10 in each mandatory subject). Null above 189 points.
 */
/** `target` is in tenths of a point. */
export function stateTestEvenPlan(target: number): { mandatory: number; specialised: number; tenths: number } | null {
  const goal = Math.max(0, Math.round(target))
  for (let specialised = 0; specialised <= STATE_TEST.first.questions; specialised++) {
    const mandatory = Math.ceil((specialised * STATE_TEST.mandatory.questions) / STATE_TEST.first.questions)
    const tenths = stateTestTenths({ mandatory: [mandatory, mandatory, mandatory], first: specialised, second: specialised })
    if (tenths >= goal) return { mandatory, specialised, tenths }
  }
  return null
}

// ── «Mening fanlarim»: directions by the two subjects a student sits ──

/** The block the state-test directions list first: "Mandatory subjects: native language, mathematics, history of Uzbekistan". */
const isMandatoryBlock = (s: L): boolean => /^mandatory subjects\b/i.test(s.en.trim()) || /^majburiy fanlar\b/i.test(s.uz.trim())

/** A direction entered by the state test: the mandatory block, then its first and its second subject. */
export const isStateTestDirection = (d: Pick<UniversityDirection, 'subjects'>): boolean => d.subjects.length === 3 && isMandatoryBlock(d.subjects[0])

/** Two subject labels are the same subject when their English names match (the data file writes each subject one way). */
export const stateSubjectKey = (s: L): string => (s.en.trim() || s.uz.trim()).toLowerCase().replace(/\s+/g, ' ')

const shownUniversities = (universities: University[], presets: Preset[]): University[] => {
  const live = presets.filter((p) => p.enabled && p.universityId)
  return universities.filter((u) => !isPreparationTrack(u) && isUniversityListed(u, live))
}

export interface StateTestSubject {
  key: string
  label: L
  /** Directions of the universities the site shows that test this subject (as the first or the second subject). */
  directions: number
}

/** Every direction subject of the state-test directions the site shows, once each. */
export function stateTestSubjects(universities: University[], presets: Preset[]): StateTestSubject[] {
  const found = new Map<string, StateTestSubject>()
  for (const u of shownUniversities(universities, presets)) {
    for (const { direction } of universityDirections(u)) {
      if (!isStateTestDirection(direction)) continue
      for (const label of direction.subjects.slice(1)) {
        const key = stateSubjectKey(label)
        const entry = found.get(key) ?? { key, label, directions: 0 }
        entry.directions++
        found.set(key, entry)
      }
    }
  }
  return [...found.values()]
}

export interface StateTestMatch {
  university: University
  faculty: UniversityFaculty
  direction: UniversityDirection
  /** The published packages that prepare for this direction. */
  presets: Preset[]
  /**
   * 'same': the direction tests the subjects in the order chosen (with one subject chosen: as its first subject).
   * 'reversed': in the other order (with one subject chosen: as its second subject), so the points weigh differently.
   */
  order: 'same' | 'reversed'
}

/**
 * The state-test directions of the universities the site shows that take the chosen subjects: `first` as the first
 * subject and `second` as the second, or the other way round. Without `second`, every direction that tests `first`.
 */
export function findStateTestDirections(universities: University[], presets: Preset[], first: string, second?: string | null): StateTestMatch[] {
  if (!first || first === second) return []
  const live = presets.filter((p) => p.enabled && p.universityId)
  const matches: StateTestMatch[] = []
  for (const university of shownUniversities(universities, presets)) {
    const own = live.filter((p) => p.universityId === university.id)
    for (const { faculty, direction } of universityDirections(university)) {
      if (!isStateTestDirection(direction)) continue
      const one = stateSubjectKey(direction.subjects[1])
      const two = stateSubjectKey(direction.subjects[2])
      const order = second
        ? one === first && two === second ? 'same' : one === second && two === first ? 'reversed' : null
        : one === first ? 'same' : two === first ? 'reversed' : null
      if (order) matches.push({ university, faculty, direction, presets: presetsForDirection(own, direction.id), order })
    }
  }
  return matches
}
