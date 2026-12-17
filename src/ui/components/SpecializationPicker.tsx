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
  /** 備註原文，例如「114-2終止， 116-2退場」 */
  note?: string
  /** 該學期起不再招收新學生 */
  endedAt?: string
  /** 該學期整個移除，已在修的學生要在那之前修完 */
  retiredAt?: string
  slots: Slot[]
}

/**
 * 同一個專長改版時會發新代碼、把舊的標終止，所以同名會有兩三筆。
 * 已終止的不能再登記，但已經在修的學生到退場前還需要它，所以不刪，只標出來排在後面。
 */
const endedLabel = (s: Specialization) =>
  s.endedAt ? `已於 ${s.endedAt} 終止${s.retiredAt ? `、${s.retiredAt} 退場` : ''}` : ''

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
 * 替代課程也列進去，不然學生修了替代的那門會被判未修。
 *
 * 併修的另一門「沒有」列進來：一個名額只對應一筆 RequiredCourse，學分是合併後的，
 * 硬塞第二門會讓同一個名額佔兩筆、和 maxCourses 打架。所以只比對第一門，
 * 兩門都要修完這件事靠 specNote 的提醒，README 也記了這個限制。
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
    endedLabel(s) ? `這個專長${endedLabel(s)}，不再招收新學生；已經登記的人要在退場前修完` : '',
    s.owner ? `主責單位：${s.owner}` : '',
    s.period ? `施行學期：${s.period}` : '',
    s.totalCourses && s.totalCredits ? `應修 ${s.totalCourses} 門課、共 ${s.totalCredits} 學分` : '',
    s.slots.some((x) => x.options.some((c) => c.coRequisites?.length))
      ? '有些名額要兩門課併修才算數，清單上只列第一門，兩門都要修完'
      : '',
    '認證以課程識別碼自動審核，所以本工具也只比對識別碼、不比對課名。',
    '替代課程也列在清單裡，修替代的那門一樣算數。',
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
  const [owner, setOwner] = useState('')

  useEffect(() => {
    loadSpecializations().then(setData, () => setError(true))
  }, [])
  const all = data?.programs ?? null

  const selected = all?.find(
    (s) => s.code === program.source?.deptCode && program.source?.kind === '領域專長',
  )

  // 先選主責單位再選專長，跟查詢系統的操作一致；287 個擠在同一個選單裡找不到
  const owners = useMemo(
    () => [...new Set((all ?? []).map((s) => s.owner ?? '其他'))].sort((a, b) => a.localeCompare(b, 'zh-Hant')),
    [all],
  )

  const current = owner || selected?.owner || ''
  const inOwner = useMemo(() => {
    const list = (all ?? []).filter((s) => (s.owner ?? '其他') === current)
    // 現行的排前面，同組內照代碼，這樣改版後的新代碼會排在舊的後面
    return list.sort((a, b) => Number(!!a.endedAt) - Number(!!b.endedAt) || a.code.localeCompare(b.code))
  }, [all, current])

  if (error) {
    return <p className="notice">領域專長資料載入失敗，請重新整理，或在下面手動填門檻。</p>
  }

  return (
    <div className="stack-sm">
      <label className="field">
        <span className="field-label">
          主責單位
          <Info text="資料取自教務處的領域專長查詢系統，和那邊一樣先選單位再選專長。" />
        </span>
        <select value={current} disabled={!all} onChange={(e) => setOwner(e.target.value)}>
          <option value="" disabled>{all ? '請選擇主責單位' : '載入中…'}</option>
          {owners.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </label>

      <label className="field">
        <span className="field-label">
          領域專長
          <Info text="標「已終止」的不再招收新學生；已經在修的人到退場學期前還是要照它的清單修完。" />
        </span>
        <select
          value={selected?.code ?? ''}
          disabled={!current}
          onChange={(e) => {
            const s = all?.find((x) => x.code === e.target.value)
            if (!s) return
            // 換專長時把舊的抵免與自訂規則清掉，不然會留在新的清單上
            const { waivers, groupRules, outsideRules, ...rest } = program
            onChange(derive(s, rest, data?.fetchedAt))
          }}
        >
          <option value="" disabled>{current ? '請選擇領域專長' : '先選主責單位'}</option>
          {inOwner.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}（{s.period}{s.endedAt ? ` 起，已於 ${s.endedAt} 終止` : ''}）
            </option>
          ))}
        </select>
      </label>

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
