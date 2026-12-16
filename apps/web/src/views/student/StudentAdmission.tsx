'use client'
import { useId, useMemo, useState, type ReactNode } from 'react'
import {
  clampAnswers, findStateTestDirections, presetNeedsConfirmation, STATE_TEST, stateTestEvenPlan, stateTestGap, stateTestSubjects, stateTestTenths, targetTenths,
  universityName, type Lang, type StateTestAnswers, type StateTestMatch, type StateTestSubject,
} from '@ilmora/shared'
import { Link } from '@/lib/router'
import { Badge, Button, Card, Icon, Input, Notice, PageTitle, Select } from '../../components/ui'
import { cx } from '../../components/ui/helpers'
import { useT } from '../../i18n/useT'
import { useStore } from '../../store/useStore'

/** Points from tenths, written the way each language writes decimals (151,2 in Uzbek and Russian, 151.2 in English). */
const points = (tenths: number, lang: Lang): string => {
  const s = (tenths / 10).toFixed(1)
  return lang === 'en' ? s : s.replace('.', ',')
}

/**
 * «Kiriş testi»: two tools for the state entrance test, built only from data the site already holds.
 * - «Mening fanlarim»: the student picks the two direction subjects they will sit and sees the state-test directions of
 *   the universities on the site that take them, in that order or the other way round, with their packages.
 * - The score calculator: correct answers per part → points out of 189 (2026/2027 structure), and what a target needs.
 * No pass marks are stored or guessed: the student types a target themselves.
 */
export function StudentAdmission() {
  const { t } = useT()
  const universities = useStore((s) => s.site.universities)
  const presets = useStore((s) => s.site.presets)
  const subjects = useMemo(() => stateTestSubjects(universities ?? [], presets ?? []), [universities, presets])
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const subject = (key: string) => subjects.find((s) => s.key === key)

  return (
    <div>
      <PageTitle eyebrow={t('dash.studentSpace')} title={t('st.a.title')} subtitle={t('st.a.hint')} />
      <div className="grid gap-6">
        <SubjectSearch subjects={subjects} first={first} second={second} onFirst={(v) => { setFirst(v); if (v === second) setSecond('') }} onSecond={setSecond}
          onSwap={() => { setFirst(second); setSecond(first) }} />
        <ScoreCalculator firstLabel={subject(first)?.label} secondLabel={subject(second)?.label} />
      </div>
    </div>
  )
}

export function SubjectSearch({ subjects, first, second, onFirst, onSecond, onSwap }: {
  subjects: StateTestSubject[]; first: string; second: string; onFirst: (v: string) => void; onSecond: (v: string) => void; onSwap: () => void
}) {
  const { t, tr, lang } = useT()
  const universities = useStore((s) => s.site.universities)
  const presets = useStore((s) => s.site.presets)
  const firstId = useId(), secondId = useId()
  const sorted = useMemo(() => [...subjects].sort((a, b) => tr(a.label).localeCompare(tr(b.label), lang)), [subjects, tr, lang])
  const matches = useMemo(() => findStateTestDirections(universities ?? [], presets ?? [], first, second || null), [universities, presets, first, second])
  const label = (key: string) => tr(subjects.find((s) => s.key === key)?.label)
  const same = matches.filter((m) => m.order === 'same'), reversed = matches.filter((m) => m.order === 'reversed')
  const unis = new Set(matches.map((m) => m.university.id)).size

  return (
    <Card as="section">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sage/70 text-forest"><Icon name="search" className="h-4 w-4" /></span>
        <div>
          <h2 className="font-display text-xl text-charcoal">{t('st.a.find.title')}</h2>
          <p className="mt-1 text-sm text-charcoal/65">{t('st.a.find.how')}</p>
        </div>
      </div>
      <div className="mt-5 grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <label htmlFor={firstId} className="block">
          <span className="mb-1.5 block text-xs font-medium text-charcoal/70">{t('st.a.first')} <span className="font-normal text-charcoal/45">· {t('st.a.firstHint')}</span></span>
          <Select id={firstId} value={first} onChange={(e) => onFirst(e.target.value)} className={first ? undefined : 'text-charcoal/45'}>
            <option value="" disabled>{t('st.a.chooseSubject')}</option>
            {sorted.map((s) => <option key={s.key} value={s.key} className="text-charcoal">{tr(s.label)}</option>)}
          </Select>
        </label>
        <Button type="button" variant="ghost" size="sm" onClick={onSwap} disabled={!first || !second} aria-label={t('st.a.swap')} title={t('st.a.swap')} className="justify-self-center">
          <Icon name="refresh" className="h-4 w-4" />
        </Button>
        <label htmlFor={secondId} className="block">
          <span className="mb-1.5 block text-xs font-medium text-charcoal/70">{t('st.a.second')} <span className="font-normal text-charcoal/45">· {t('st.a.secondHint')}</span></span>
          <Select id={secondId} value={second} onChange={(e) => onSecond(e.target.value)} disabled={!first}>
            <option value="">{t('st.a.anySubject')}</option>
            {sorted.filter((s) => s.key !== first).map((s) => <option key={s.key} value={s.key}>{tr(s.label)}</option>)}
          </Select>
        </label>
      </div>

      <div className="mt-6" aria-live="polite">
        {!first ? <p className="text-sm text-charcoal/55">{t('st.a.pickFirst')}</p>
          : !matches.length ? <Notice>{t('st.a.none')}</Notice>
            : <>
              <p className="text-sm font-medium text-charcoal/70">{t('st.a.found', { count: matches.length, unis })}</p>
              {same.length > 0 && <MatchGroup title={second ? t('st.a.same') : t('st.a.asFirst', { subject: label(first) })} matches={same} />}
              {reversed.length > 0 && (
                <MatchGroup title={second ? t('st.a.reversed') : t('st.a.asSecond', { subject: label(first) })} matches={reversed}
                  hint={second ? t('st.a.reversedHint', { first: label(first), second: label(second) }) : undefined} />
              )}
            </>}
      </div>
      <p className="mt-5 text-xs leading-relaxed text-charcoal/50">{t('st.a.source')}</p>
    </Card>
  )
}

function MatchGroup({ title, hint, matches }: { title: string; hint?: string; matches: StateTestMatch[] }) {
  const { lang } = useT()
  const byUniversity = useMemo(() => {
    const groups = new Map<string, StateTestMatch[]>()
    for (const m of matches) groups.set(m.university.id, [...(groups.get(m.university.id) ?? []), m])
    return [...groups.values()].sort((a, b) => b.length - a.length || universityName(a[0].university, lang).localeCompare(universityName(b[0].university, lang), lang))
  }, [matches, lang])
  return (
    <div className="mt-5">
      <h3 className="text-[13px] font-semibold uppercase tracking-[0.14em] text-forest">{title}</h3>
      {hint && <p className="mt-1 text-xs text-charcoal/55">{hint}</p>}
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {byUniversity.map((group) => <UniversityMatches key={group[0].university.id} matches={group} />)}
      </ul>
    </div>
  )
}

function UniversityMatches({ matches }: { matches: StateTestMatch[] }) {
  const { t, tr, lang } = useT()
  const { university } = matches[0]
  const [logoFailed, setLogoFailed] = useState(false)
  const logo = university.logoUrl && !logoFailed
  return (
    <li className="rounded-2xl border border-charcoal/10 bg-paper p-4">
      <div className="flex items-center gap-3">
        {logo
          ? <span className={cx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', university.logoOnDark ? 'bg-forest p-1.5' : 'bg-white')}>
            <img src={university.logoUrl} alt="" className="max-h-full max-w-full object-contain" onError={() => setLogoFailed(true)} />
          </span>
          : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sage/60 font-display text-[11px] font-semibold text-forest">{(university.shortName || university.name).slice(0, 6)}</span>}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-charcoal" title={universityName(university, lang)}>{universityName(university, lang)}</p>
          <Link to={`/universities/${university.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-forest hover:underline">
            {t('st.a.openUni')} <Icon name="arrowRight" className="h-3 w-3" />
          </Link>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-charcoal/8">
        {matches.map(({ direction, faculty, presets }) => (
          <li key={direction.id} className="py-2.5">
            <p className="text-sm text-charcoal">{tr(direction.name)}</p>
            <p className="text-xs text-charcoal/50">{tr(faculty.name)}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {presets.length ? <Badge tone="sage">{t('st.a.packages', { count: presets.length })}</Badge> : <Badge tone="muted">{t('st.a.noPackage')}</Badge>}
              {presets.some(presetNeedsConfirmation) && <Badge tone="warn">{t('uni.needsReview')}</Badge>}
            </div>
          </li>
        ))}
      </ul>
    </li>
  )
}

export type Part = 'native' | 'math' | 'history' | 'first' | 'second'
const EMPTY: Record<Part, string> = { native: '', math: '', history: '', first: '', second: '' }

/** `initial` fills the fields in advance (correct answers per part and a typed target). */
export function ScoreCalculator({ firstLabel, secondLabel, initial }: {
  firstLabel?: StateTestSubject['label']; secondLabel?: StateTestSubject['label']; initial?: { answers?: Partial<Record<Part, number>>; target?: string }
}) {
  const { t, tr, lang } = useT()
  const [raw, setRaw] = useState<Record<Part, string>>(() => ({ ...EMPTY, ...Object.fromEntries(Object.entries(initial?.answers ?? {}).map(([part, n]) => [part, String(n)])) }))
  const [target, setTarget] = useState(initial?.target ?? '')
  const count = (part: Part, max: number) => clampAnswers(Number.parseInt(raw[part], 10), max)
  const answers: StateTestAnswers = {
    mandatory: [count('native', STATE_TEST.mandatory.questions), count('math', STATE_TEST.mandatory.questions), count('history', STATE_TEST.mandatory.questions)],
    first: count('first', STATE_TEST.first.questions),
    second: count('second', STATE_TEST.second.questions),
  }
  const score = stateTestTenths(answers)
  const typedTarget = target.trim() ? Number(target.trim().replace(',', '.')) : null
  const goal = typedTarget !== null && Number.isFinite(typedTarget) ? targetTenths(typedTarget) : null
  const overMax = typedTarget !== null && Number.isFinite(typedTarget) && typedTarget * 10 > STATE_TEST.maxTenths
  const gap = goal !== null ? stateTestGap(answers, goal) : null
  const plan = goal !== null ? stateTestEvenPlan(goal) : null
  const set = (part: Part) => (value: string) => setRaw((r) => ({ ...r, [part]: value.replace(/[^\d]/g, '').slice(0, 2) }))
  const tidy = (part: Part, max: number) => () => setRaw((r) => (r[part] === '' ? r : { ...r, [part]: String(clampAnswers(Number.parseInt(r[part], 10), max)) }))
  const row = (part: Part, name: ReactNode, max: number, weight: number) => (
    <AnswerRow key={part} name={name} max={max} value={raw[part]} onChange={set(part)} onBlur={tidy(part, max)}
      earned={points(count(part, max) * weight, lang)} />
  )
  const subjectName = (prefix: string, l?: StateTestSubject['label']) => (l ? <>{prefix} <span className="text-charcoal/55">· {tr(l)}</span></> : prefix)

  return (
    <Card as="section">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-champagne/25 text-charcoal"><Icon name="chart" className="h-4 w-4" /></span>
          <div>
            <h2 className="font-display text-xl text-charcoal">{t('st.a.calc.title')}</h2>
            <p className="mt-1 text-sm text-charcoal/65">{t('st.a.calc.how')}</p>
          </div>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => { setRaw(EMPTY); setTarget('') }}>{t('st.a.calc.reset')}</Button>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="grid gap-5">
          <fieldset>
            <legend className="text-sm font-medium text-charcoal">{t('st.a.calc.mandatory')} <span className="font-normal text-charcoal/50">· {t('st.a.calc.mandatoryHint')}</span></legend>
            <div className="mt-2 divide-y divide-charcoal/8">
              {row('native', t('st.a.calc.native'), STATE_TEST.mandatory.questions, STATE_TEST.mandatory.tenths)}
              {row('math', t('st.a.calc.math'), STATE_TEST.mandatory.questions, STATE_TEST.mandatory.tenths)}
              {row('history', t('st.a.calc.history'), STATE_TEST.mandatory.questions, STATE_TEST.mandatory.tenths)}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium text-charcoal">{t('st.a.calc.specialised')} <span className="font-normal text-charcoal/50">· {t('st.a.calc.specialisedHint')}</span></legend>
            <div className="mt-2 divide-y divide-charcoal/8">
              {row('first', subjectName(t('st.a.first'), firstLabel), STATE_TEST.first.questions, STATE_TEST.first.tenths)}
              {row('second', subjectName(t('st.a.second'), secondLabel), STATE_TEST.second.questions, STATE_TEST.second.tenths)}
            </div>
          </fieldset>
        </div>

        <div className="flex flex-col gap-4">
          <div className="rounded-2xl bg-forest p-5 text-ivory">
            <p className="text-xs uppercase tracking-[0.16em] text-ivory/70">{t('st.a.calc.total')}</p>
            <p className="mt-1 font-display text-4xl lining-nums" aria-live="polite">{points(score, lang)} <span className="text-lg text-ivory/60">/ 189</span></p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-ivory/20" aria-hidden="true">
              <div className="h-full rounded-full bg-champagne transition-[width] duration-300" style={{ width: `${(score / STATE_TEST.maxTenths) * 100}%` }} />
            </div>
          </div>
          <TargetField value={target} onChange={setTarget} />
          {goal !== null && gap && (
            <div aria-live="polite" className="grid gap-3">
              {overMax && <Notice tone="warn">{t('st.a.calc.max')}</Notice>}
              {gap.shortTenths === 0
                ? <Notice tone="ok">{t('st.a.calc.reached', { spare: points(gap.spareTenths, lang) })}</Notice>
                : (
                  <div className="rounded-control border border-champagne/50 bg-champagne/10 px-4 py-3 text-[13px] leading-relaxed text-charcoal">
                    <p>{t('st.a.calc.short', { gap: points(gap.shortTenths, lang) })}</p>
                    <ul className="mt-2 grid gap-1">
                      <GapLine value={gap.first} part={t('st.a.first')} text={(n) => t('st.a.calc.moreFirst', { count: n })} />
                      <GapLine value={gap.second} part={t('st.a.second')} text={(n) => t('st.a.calc.moreSecond', { count: n })} />
                      <GapLine value={gap.mandatory} part={t('st.a.calc.mandatory')} text={(n) => t('st.a.calc.moreMandatory', { count: n })} />
                    </ul>
                  </div>
                )}
              {plan && <p className="text-[13px] leading-relaxed text-charcoal/70">{t('st.a.calc.plan', { mandatory: plan.mandatory, spec: plan.specialised, points: points(plan.tenths, lang) })}</p>}
            </div>
          )}
        </div>
      </div>
      <p className="mt-5 text-xs leading-relaxed text-charcoal/50">{t('st.a.calc.note')}</p>
    </Card>
  )
}

function AnswerRow({ name, max, value, onChange, onBlur, earned }: { name: ReactNode; max: number; value: string; onChange: (v: string) => void; onBlur: () => void; earned: string }) {
  const { t } = useT()
  const id = useId()
  return (
    <div className="flex items-center gap-3 py-2.5">
      <label htmlFor={id} className="min-w-0 flex-1 text-sm text-charcoal">{name}</label>
      <div className="flex items-center gap-2">
        <Input id={id} type="text" inputMode="numeric" autoComplete="off" placeholder="0" value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur}
          className="w-16 text-center lining-nums" aria-describedby={`${id}-of`} />
        <span id={`${id}-of`} className="w-14 text-xs text-charcoal/50">{t('st.a.calc.of', { max })}</span>
      </div>
      <span className="w-20 text-right text-sm font-medium text-forest lining-nums">{t('st.a.calc.points', { points: earned })}</span>
    </div>
  )
}

function TargetField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useT()
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-charcoal">{t('st.a.calc.target')}</label>
      <Input id={id} type="text" inputMode="decimal" autoComplete="off" placeholder="150,0" value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, '').slice(0, 6))} className="max-w-[10rem] lining-nums" aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className="mt-1.5 text-xs leading-relaxed text-charcoal/55">{t('st.a.calc.targetHint')}</p>
    </div>
  )
}

/** One way to close the gap; a part whose remaining questions are too few says so. */
function GapLine({ value, part, text }: { value: number | null; part: string; text: (n: number) => string }) {
  const { t } = useT()
  return (
    <li className="flex items-start gap-2">
      <Icon name={value === null ? 'x' : 'check'} className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', value === null ? 'text-charcoal/35' : 'text-forest')} />
      <span className={value === null ? 'text-charcoal/45' : undefined}>{value === null ? `${part}: ${t('st.a.calc.notEnough')}` : text(value)}</span>
    </li>
  )
}
