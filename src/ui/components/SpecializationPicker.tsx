import { useEffect, useMemo, useState } from 'react'
import type { Program, RequiredCourse } from '../../core/types'
import { Info } from './Progress'

/** 領域專長的一門課；alternatives 是替代課程，coRequisites 是要一起修的另一門。 */
type SpecCourse = {
  identifier: string
  name: string
  credits: number
  coRequisites?: string[]
  alternatives?: SpecCourse[]
}

/** 一個編號就是一個名額：從 options 裡選 choose 門（替代課程也算數）。 */
type Slot = { choose: number; options: SpecCourse[] }

type Specialization = {
  code: string
  name: string
  period?: string
  owner?: string
  totalCourses?: number
  totalCredits?: number
  slots: Slot[]
}

type SpecializationData = { source: string; fetchedAt: string; programs: Specialization[] }

let cache: Promise<SpecializationData> | null = null
function loadData(): Promise<SpecializationData> {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/specializations.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<SpecializationData>
    })
    .catch((err) => {
      cache = null
      throw err
    })
  return cache
}

export function loadSpecializations(): Promise<SpecializationData> {
  return loadData()
}

/** 只有一個選項、也沒有替代課程的名額就是指定必修，其餘列成「N 選 M」。 */
const soleOption = (s: Slot) => s.options.length === 1 && !s.options[0]?.alternatives?.length
export const REQUIRED_GROUP = '指定必修'
function slotLabel(s: Slot, index: number): string {
  if (soleOption(s)) return REQUIRED_GROUP
  const count = s.options.reduce((n, c) => n + 1 + (c.alternatives?.length ?? 0), 0)
  return `第 ${index + 1} 項（${count} 選 ${s.choose}）`
}

/**
 * 領域專長的認證本來就是以課程識別碼自動審核的，所以一律以識別碼比對，不靠課名。
 * 替代課程與併修的另一門也列進去，不然學生修了替代的那門會被判未修。
 */
function expand(c: SpecCourse, group: string): RequiredCourse[] {
  const self: RequiredCourse = {
    code: '',
    identifier: c.identifier,
    name: c.name,
    credits: c.credits,
    group,
    scope: '限本系課程',
  }
  return [self, ...(c.alternatives ?? []).flatMap((a) => expand(a, group))]
}

/** 從領域專長資料帶入的欄位。使用者自填的門檻不在其中。 */
function derive(s: Specialization, program: Program, fetchedAt?: string): Program {
  // 指定必修合成一組，門檻是它的門數；其餘每個名額各自一組。
  // 上下限都設成同一個數字：一個名額只算一門，多修的替代課程或同組其他選項不該重複計入學分。
  const requiredCount = s.slots.filter(soleOption).length
  const groups = [
    ...(requiredCount
      ? [{ name: REQUIRED_GROUP, minCourses: requiredCount, maxCourses: requiredCount }]
      : []),
    ...s.slots.flatMap((slot, i) =>
      soleOption(slot)
        ? []
        : [{ name: slotLabel(slot, i), minCourses: slot.choose, maxCourses: slot.choose }],
    ),
  ]
  return {
    ...program,
    name: s.name,
    deptPrefix: '',
    requirements: s.totalCredits === undefined ? program.requirements : { total: s.totalCredits },
    requiredCourses: s.slots.flatMap((slot, i) =>
      slot.options.flatMap((c) => expand(c, slotLabel(slot, i))),
    ),
    requiredMode: 'pick',
    requiredNote: specNote(s),
    requiredGroups: groups,
    // 不設 courseTarget：那個欄位算的是「涵蓋幾個模組」（半導體學程的 11 科），
    // 而領域專長的「合計 N 門課」是課數。各名額的 minCourses 已經把要求講完了。
    source: {
      year: s.period ?? '',
      deptCode: s.code,
      kind: '領域專長',
      ...(fetchedAt ? { fetchedAt } : {}),
    },
  }
}

function specNote(s: Specialization): string {
  const parts = [
    s.owner ? `主責單位：${s.owner}` : '',
    s.period ? `施行學期：${s.period}` : '',
    s.totalCourses && s.totalCredits ? `應修 ${s.totalCourses} 門課、共 ${s.totalCredits} 學分` : '',
    s.slots.some((x) => x.options.some((c) => c.coRequisites?.length))
      ? '有些名額要兩門課併修才算數，清單上只列第一門，兩門都要修完'
      : '',
    '認證以課程識別碼自動審核，所以本工具也只比對識別碼、不比對課名。',
    '替代課程與要一起修的併修課都列在清單裡。',
    '領域專長的施行學期若晚於畢業當學期，即使修畢且及格也拿不到認證；',
    '課程另有先修科目或開放對象限制，選課前請到臺大課程網確認。',
  ]
  return parts.filter(Boolean).join('；').replace(/；。/g, '。')
}

const derivedFields = (p: Program) =>
  JSON.stringify([p.name, p.requirements, p.requiredCourses, p.requiredNote, p.requiredGroups, p.courseTarget])

/** 資料更新後，已選過的領域專長換成新的清單與門檻。沒有變動時回傳 null。 */
export function refreshSpecializations(programs: Program[], data: SpecializationData): Program[] | null {
  let changed = false
  const next = programs.map((program) => {
    const s = program.source?.kind === '領域專長'
      ? data.programs.find((x) => x.code === program.source?.deptCode)
      : undefined
    if (!s) return program
    const fresh = derive(s, program, data.fetchedAt)
    if (derivedFields(fresh) === derivedFields(program)) return program
    changed = true
    return fresh
  })
  return changed ? next : null
}

export function SpecializationPicker({
  program,
  onChange,
}: {
  program: Program
  onChange: (p: Program) => void
}) {
  const [data, setData] = useState<SpecializationData | null>(null)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => {
    loadSpecializations().then(setData, () => setError(true))
  }, [])
  const all = data?.programs ?? null

  const selected = all?.find(
    (s) => s.code === program.source?.deptCode && program.source?.kind === '領域專長',
  )

  // 287 個領域專長塞不進下拉選單，用關鍵字篩：專長名稱、主責單位、課名都算
  const matches = useMemo(() => {
    if (!all) return []
    const q = query.trim()
    if (!q) return []
    const hit = (s: Specialization) =>
      s.name.includes(q) ||
      (s.owner ?? '').includes(q) ||
      s.slots.some((slot) => slot.options.some((c) => c.name.includes(q)))
    return all.filter(hit).slice(0, 30)
  }, [all, query])

  if (error) {
    return <p className="notice">領域專長資料載入失敗，請重新整理，或在下面手動填門檻。</p>
  }

  return (
    <div className="stack-sm">
      <label className="field">
        <span className="field-label">
          找領域專長
          <Info text="輸入專長名稱、開課單位或課名的一部分。資料取自教務處的領域專長查詢系統。" />
        </span>
        <input
          type="search"
          value={query}
          placeholder={all ? '例如：永續、資料科學、熱傳' : '載入中…'}
          disabled={!all}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      {query.trim() !== '' && (
        <ul className="pick-list">
          {matches.length === 0 && <li className="muted">沒有符合的領域專長</li>}
          {matches.map((s) => (
            <li key={s.code}>
              <button
                className={`btn ghost small${s.code === selected?.code ? ' active' : ''}`}
                onClick={() => {
                  // 換專長時把舊的抵免與自訂規則清掉，不然會留在新的清單上
                  const { waivers, groupRules, outsideRules, ...rest } = program
                  onChange(derive(s, rest, data?.fetchedAt))
                  setQuery('')
                }}
              >
                {s.name}
                {s.owner && <span className="muted">（{s.owner}）</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <div className="rule-box">
          <div className="rule-head">
            <b>{selected.name}</b>
            <span className="muted">
              {selected.totalCourses} 門課 · {selected.totalCredits} 學分
            </span>
          </div>
          <p className="rule-text">{specNote(selected)}</p>
        </div>
      )}
    </div>
  )
}
