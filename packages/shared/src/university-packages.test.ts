import { describe, expect, it } from 'vitest'
import { isSafeExternalUrl } from './catalog.js'
import { presetNeedsConfirmation, presetPublishability, presetTotal, presetCourses, universityDirections, type PresetCourse } from './presets.js'
import * as sampleData from './sample-data.js'
import type { Preset } from './types.js'
import { UNIVERSITIES, UNIVERSITY_PACKAGES } from './university-packages.js'
import { isPreparationTrack } from './presets.js'

/** The ILMORA offline courses a subject may be mapped to (sample catalog ids; resolved by id or slug at import time). */
const OFFLINE: PresetCourse[] = sampleData.courses.map((c) => ({ id: c.id, status: c.status, visibility: c.visibility, groups: c.groups.map((g) => ({ id: g.id })) }))
const OFFLINE_IDS = new Set(OFFLINE.map((c) => c.id))
const DATE = /^\d{4}-\d{2}-\d{2}$/
const LANGS = ['uz', 'ru', 'en'] as const

const toPreset = (seed: (typeof UNIVERSITY_PACKAGES)[number]): Preset => ({
  id: seed.id, universityId: seed.universityId, program: seed.program, name: seed.name, description: seed.description, enabled: false,
  slots: seed.subjects.map((s, i) => ({ id: `${seed.id}-s${i + 1}`, label: s.label, courseId: s.course })),
  admission: { ...seed.admission },
})

/** The state universities added on 2026-12-14 (see university-packages.ts). */
const STATE_UNIVERSITIES = ['uni-nuuz', 'uni-uwed', 'uni-tsul', 'uni-tsmu', 'uni-uzswlu', 'uni-tsuos', 'uni-tstu']

describe('researched university packages', () => {
  it('have unique ids, and every package belongs to a listed university', () => {
    const uniIds = UNIVERSITIES.map((u) => u.id)
    expect(new Set(uniIds).size).toBe(uniIds.length)
    const ids = UNIVERSITY_PACKAGES.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const p of UNIVERSITY_PACKAGES) expect(uniIds, p.id).toContain(p.universityId)
  })

  it('give every university a name, a city and an https website (a preparation track is not a university and has none)', () => {
    for (const u of UNIVERSITIES.filter((x) => !isPreparationTrack(x))) {
      expect(u.name.trim(), u.id).not.toBe('')
      expect(u.city?.trim(), u.id).toBeTruthy()
      expect(isSafeExternalUrl(u.website), u.id).toBe(true)
    }
  })

  it('name, describe and label everything in Uzbek, Russian and English', () => {
    for (const p of UNIVERSITY_PACKAGES) {
      for (const lang of LANGS) {
        expect(p.name[lang].trim(), `${p.id} name ${lang}`).not.toBe('')
        expect(p.program[lang].trim(), `${p.id} program ${lang}`).not.toBe('')
        expect(p.description[lang].trim(), `${p.id} description ${lang}`).not.toBe('')
        for (const s of p.subjects) expect(s.label[lang].trim(), `${p.id} subject ${lang}`).not.toBe('')
      }
      expect(p.subjects.length, p.id).toBeGreaterThan(0)
    }
  })

  it('record an official https source and the date it was checked for every package', () => {
    for (const p of UNIVERSITY_PACKAGES) {
      expect(isSafeExternalUrl(p.admission.url), `${p.id} url`).toBe(true)
      expect(p.admission.checkedOn, `${p.id} checkedOn`).toMatch(DATE)
      expect(p.admission.note.trim(), `${p.id} note`).not.toBe('')
    }
  })

  it('call a package verified only when it also states the academic year', () => {
    for (const p of UNIVERSITY_PACKAGES) {
      if (p.admission.status === 'verified') expect(p.admission.academicYear.trim(), p.id).not.toBe('')
      expect(['verified', 'needs_review'], p.id).toContain(p.admission.status)
    }
  })

  it('map subjects only to existing ILMORA offline courses, and never invent one', () => {
    for (const p of UNIVERSITY_PACKAGES) for (const s of p.subjects) if (s.course) expect(OFFLINE_IDS.has(s.course), `${p.id}: ${s.course}`).toBe(true)
  })

  it('never lists the same course twice in one package', () => {
    for (const p of UNIVERSITY_PACKAGES) {
      const ids = p.subjects.map((s) => s.course).filter(Boolean)
      // two subjects may legitimately share a course (e.g. English and IELTS); a package then still holds it once
      expect(new Set(ids).size, p.id).toBe(ids.length)
    }
  })

  it('can be published with an official source and at least one covered required subject (unverified ones are marked)', () => {
    for (const p of UNIVERSITY_PACKAGES) {
      const preset = toPreset(p)
      const coveredRequired = preset.slots.some((s) => !s.optional && s.courseId)
      expect(presetPublishability(preset, OFFLINE).ok, p.id).toBe(isSafeExternalUrl(p.admission.url) && coveredRequired)
      expect(presetNeedsConfirmation(preset), p.id).toBe(p.admission.status !== 'verified' || !p.admission.academicYear || !p.admission.checkedOn)
    }
  })

  it('has published candidates, and drafts that are reported rather than filled in with made-up courses', () => {
    const publishable = UNIVERSITY_PACKAGES.filter((p) => presetPublishability(toPreset(p), OFFLINE).ok)
    const drafts = UNIVERSITY_PACKAGES.filter((p) => !presetPublishability(toPreset(p), OFFLINE).ok)
    expect(publishable.length).toBeGreaterThan(0)
    expect(drafts.length).toBeGreaterThan(0)
    // every unpublishable package is explained: no required subject has an ILMORA course (never a made-up one)
    for (const p of drafts) expect(p.subjects.filter((s) => !s.optional).every((s) => s.course === null), p.id).toBe(true)
  })

  it('totals a publishable package from its courses’ own prices only (no package discount of its own)', () => {
    for (const p of UNIVERSITY_PACKAGES) {
      const preset = toPreset(p)
      if (!presetPublishability(preset, OFFLINE).ok) continue
      const courses = presetCourses(preset, sampleData.courses)
      const listed = courses.reduce((sum, c) => sum + c.price, 0)
      expect(presetTotal(courses), p.id).toBeGreaterThan(0)
      expect(presetTotal(courses), p.id).toBeLessThanOrEqual(listed)
    }
  })

  it('never claim an affiliation with the university', () => {
    for (const p of UNIVERSITY_PACKAGES) {
      expect(p.description.en, p.id).toMatch(/not officially affiliated/i)
      expect(p.description.ru, p.id).toMatch(/официально не связан/)
      expect(p.description.uz, p.id).toMatch(/rasmiy boğliq emas/)
    }
  })
})

describe('faculties, directions and the INHA and Narxoz data', () => {
  const directionsOf = (universityId: string) => universityDirections(UNIVERSITIES.find((u) => u.id === universityId) ?? { faculties: [] }).map((d) => d.direction.id)

  it('points every package only at directions its own university has, with unique direction ids', () => {
    const all = UNIVERSITIES.flatMap((u) => directionsOf(u.id))
    expect(new Set(all).size).toBe(all.length)
    for (const p of UNIVERSITY_PACKAGES) for (const d of p.directionIds ?? []) expect(directionsOf(p.universityId), `${p.id} → ${d}`).toContain(d)
  })

  it('separates INHA Business Administration and Logistics Management as directions served by one package', () => {
    expect(directionsOf('uni-inha')).toEqual(expect.arrayContaining(['inha-socie-cse-ice', 'inha-sbl-ba', 'inha-sbl-lm']))
    const sbl = UNIVERSITY_PACKAGES.filter((p) => p.directionIds?.includes('inha-sbl-ba'))
    expect(sbl.map((p) => p.id)).toEqual(['uni-inha-business'])
    expect(sbl[0].directionIds).toEqual(['inha-sbl-ba', 'inha-sbl-lm'])
  })

  it('offers IELTS at INHA as an optional extra next to the verified exam subjects', () => {
    const socie = UNIVERSITY_PACKAGES.find((p) => p.id === 'uni-inha-socie')!
    expect(socie.subjects.filter((s) => !s.optional).map((s) => s.label.en)).toEqual(['Mathematics', 'Physics'])
    expect(socie.subjects.filter((s) => s.optional).map((s) => s.course)).toEqual(['c-ielts'])
    expect(socie.admission).toMatchObject({ status: 'verified', academicYear: '2026-2027', checkedOn: '2026-11-03' })
    const business = UNIVERSITY_PACKAGES.find((p) => p.id === 'uni-inha-business')!
    expect(business.subjects.filter((s) => !s.optional).map((s) => s.label.en)).toEqual(['Mathematics'])
  })

  it('keeps every Narxoz pair marked for confirmation: one package per pair, never one universal package', () => {
    const narxoz = UNIVERSITY_PACKAGES.filter((p) => p.universityId === 'uni-narxoz')
    expect(narxoz).toHaveLength(6)
    for (const p of narxoz) {
      expect(p.admission.status, p.id).toBe('needs_review')
      expect(presetNeedsConfirmation(toPreset(p)), p.id).toBe(true)
      expect(p.subjects, p.id).toHaveLength(2)
      expect(p.directionIds, p.id).toHaveLength(1)
    }
    // Law + World History: ILMORA has a course for neither, so that pair cannot be offered
    expect(narxoz.filter((p) => !presetPublishability(toPreset(p), OFFLINE).ok).map((p) => p.id)).toEqual(['uni-narxoz-law-history'])
  })
})

describe('the seven universities of the preparation catalogue', () => {
  const ids = ['uni-inha', 'uni-tsue', 'uni-tuit', 'uni-kiut', 'uni-mdis', 'uni-millat-umidi', 'uni-wiut']
  const packagesOf = (id: string) => UNIVERSITY_PACKAGES.filter((p) => p.universityId === id)

  it('each has its official name and an https website on its own domain', () => {
    for (const id of ids) {
      const u = UNIVERSITIES.find((x) => x.id === id)
      expect(u, id).toBeDefined()
      expect(u!.website && isSafeExternalUrl(u!.website), id).toBe(true)
      expect(u!.country, id).toBeTruthy()
    }
  })

  it('calls verified only what an official 2026 page states: INHA and WIUT verified, Narxoz, TUIT, KIUT and MDIS to be confirmed', () => {
    for (const id of ['uni-inha', 'uni-wiut']) for (const p of packagesOf(id)) expect(p.admission, p.id).toMatchObject({ status: 'verified', academicYear: '2026-2027' })
    for (const id of ['uni-narxoz', 'uni-tuit', 'uni-kiut', 'uni-mdis']) for (const p of packagesOf(id)) expect(presetNeedsConfirmation(toPreset(p)), p.id).toBe(true)
  })

  it('gives every university of the catalogue (and CAU) at least one package the site can publish', () => {
    for (const id of [...ids, 'uni-cau']) expect(packagesOf(id).filter((p) => presetPublishability(toPreset(p), OFFLINE).ok).length, id).toBeGreaterThan(0)
  })

  const tracks = ['prep-economics', 'prep-general', 'prep-it', 'prep-law', 'prep-medical']

  it('are all shown on the University Admission page (with CAU, the state universities added on 2026-12-14 and the preparation tracks); Narxoz is not', () => {
    expect(UNIVERSITIES.filter((u) => u.published).map((u) => u.id).sort()).toEqual([...ids, 'uni-cau', ...STATE_UNIVERSITIES, ...tracks].sort())
    expect(UNIVERSITIES.filter((u) => isPreparationTrack(u)).map((u) => u.id).sort()).toEqual(tracks)
  })

  it('gives every route of every preparation track a package the site can publish, from existing courses', () => {
    for (const id of tracks) {
      const routes = UNIVERSITIES.find((u) => u.id === id)!.faculties!.flatMap((f) => f.directions)
      expect(routes.length, id).toBeGreaterThanOrEqual(2)
      for (const route of routes) {
        const offers = packagesOf(id).filter((p) => p.directionIds?.includes(route.id))
        expect(offers.filter((p) => presetPublishability(toPreset(p), OFFLINE).ok).length, route.id).toBeGreaterThan(0)
      }
    }
  })

  it('marks a track package unverified unless it rests on a source that states the requirement, and keeps programming an optional extra', () => {
    const status = (id: string) => UNIVERSITY_PACKAGES.find((p) => p.id === id)!.admission.status
    expect(status('prep-it-state')).toBe('verified')
    expect(status('prep-economics-state')).toBe('verified')
    for (const id of ['prep-general-state', 'prep-general-international', 'prep-it-engineering', 'prep-it-international', 'prep-economics-english']) expect(status(id), id).toBe('needs_review')
    const extra = UNIVERSITY_PACKAGES.find((p) => p.id === 'prep-it-state')!.subjects.find((s) => s.course === 'c-python')!
    expect(extra.optional).toBe(true)
  })

  it('maps WIUT programmes to packages by their stated requirements, and leaves Business Information Systems without one', () => {
    const served = (dir: string) => UNIVERSITY_PACKAGES.filter((p) => p.directionIds?.includes(dir)).map((p) => p.id)
    expect(served('wiut-cs')).toEqual(['uni-wiut-cs'])
    expect(served('wiut-finance')).toEqual(['uni-wiut-business'])
    expect(served('wiut-commercial-law')).toEqual(['uni-wiut-law'])
    expect(served('wiut-bis')).toEqual([])
    const law = UNIVERSITY_PACKAGES.find((p) => p.id === 'uni-wiut-law')!
    expect(law.subjects.map((s) => !!s.optional)).toEqual([false]) // English is its only requirement
  })
})

describe('the state universities added on 2026-12-14', () => {
  const STATE = STATE_UNIVERSITIES
  const uni = (id: string) => UNIVERSITIES.find((u) => u.id === id)!
  const packagesOf = (id: string) => UNIVERSITY_PACKAGES.filter((p) => p.universityId === id)
  const NO_COURSE = ['History', 'Geography', 'Mother tongue and literature', 'Biology', 'Legal sciences', 'Law (', 'French', 'Russian language and literature', 'Uzbek language and literature']

  it('are shown with their name in three languages, a sourced description, an https website and faculties', () => {
    for (const id of STATE) {
      const u = uni(id)
      expect(u, id).toBeDefined()
      expect(u.published, id).toBe(true)
      expect(u.country, id).toBe('Uzbekistan')
      expect(isSafeExternalUrl(u.website), id).toBe(true)
      for (const lang of LANGS) {
        expect(u.localName?.[lang].trim(), `${id} localName ${lang}`).toBeTruthy()
        expect(u.description?.[lang].trim(), `${id} description ${lang}`).toBeTruthy()
      }
      expect(u.faculties?.length, id).toBeGreaterThan(0)
    }
  })

  it('give every direction the three mandatory subjects of the state test before its two specialised subjects', () => {
    for (const id of STATE) for (const d of universityDirections(uni(id))) {
      expect(d.direction.subjects.length, d.direction.id).toBe(3)
      expect(d.direction.subjects[0].en, d.direction.id).toMatch(/^Mandatory subjects/)
    }
  })

  it('give each university packages the site can publish, each pointing at the directions it prepares for', () => {
    for (const id of STATE) {
      const packages = packagesOf(id)
      expect(packages.filter((p) => presetPublishability(toPreset(p), OFFLINE).ok).length, id).toBeGreaterThan(0)
      for (const p of packages) {
        expect(p.directionIds?.length, p.id).toBeGreaterThan(0)
        expect(p.subjects[0].course, p.id).toBe('c-dtm')
      }
    }
  })

  it('calls a pair verified only on a 2026/2027 list the university posts itself; TSMU and TSTU post none, so theirs are to be confirmed', () => {
    for (const id of STATE) for (const p of packagesOf(id)) {
      expect(isSafeExternalUrl(p.admission.url), p.id).toBe(true)
      expect(p.admission.academicYear, p.id).toBe('2026/2027')
      expect(p.admission.status, p.id).toBe(['uni-tsmu', 'uni-tstu'].includes(id) ? 'needs_review' : 'verified')
      if (p.admission.status === 'needs_review') expect(p.admission.note, p.id).toMatch(/^To be confirmed/)
    }
  })

  it('fits what the site stores: notes up to 600 characters, up to 30 directions per package and per faculty', () => {
    for (const id of STATE) {
      for (const f of uni(id).faculties ?? []) expect(f.directions.length, f.id).toBeLessThanOrEqual(30)
      for (const p of packagesOf(id)) {
        expect(p.admission.note.length, p.id).toBeLessThanOrEqual(600)
        expect(p.directionIds?.length ?? 0, p.id).toBeLessThanOrEqual(30)
      }
    }
  })

  it('keeps every package on directions of its own university, each direction in at most one package', () => {
    for (const id of STATE) {
      const own = new Set(universityDirections(uni(id)).map((d) => d.direction.id))
      const seen = new Set<string>()
      for (const p of packagesOf(id)) for (const d of p.directionIds ?? []) {
        expect(own.has(d), `${p.id}: ${d}`).toBe(true)
        expect(seen.has(d), `${p.id}: ${d} twice`).toBe(false)
        seen.add(d)
      }
    }
  })

  it('leaves subjects without an ILMORA course unmapped instead of inventing one', () => {
    for (const id of STATE) for (const p of packagesOf(id)) for (const s of p.subjects) {
      if (NO_COURSE.some((name) => s.label.en.startsWith(name))) expect(s.course, `${p.id}: ${s.label.en}`).toBeNull()
    }
  })
})
