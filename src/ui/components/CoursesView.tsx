import { startTransition, useEffect, useMemo, useState } from 'react'
import { parseGradeRows, parseTranscriptRows, type GradeRow, type ParsedCourse } from '../../core/parser'
import { halfYearOnly, repeatedTakes, updateGrades } from '../../core/courses'
import { deptPrefixOf, deptPrefixesOf, isCommCourse, isCrossSchool, isOwnDeptGenEd } from '../../core/classify'
import { onlineCourseOf } from '../../core/onlineCourses'
import { SYNTHETIC_TRANSCRIPT } from '../../core/fixtures/transcript'
import type { AppState } from '../../core/storage'
import { CATEGORIES, type Category, type Course } from '../../core/types'
import type { Actions, Tab } from '../App'
import { categoryLabel, isPlanned } from '../constants'
import { computeGpa } from '../../core/gpa'
import { fmtGpa } from './GpaCard'

type Props = { state: AppState; actions: Actions; goTo(tab: Tab): void }
type Filter = 'all' | 'dept' | 'planned'

/** 課很多時先畫前面幾門，其餘在背景接著畫（可被操作打斷），切到這頁才不會卡住 */
const FIRST_PAINT = 40

export function CoursesView({ state, actions, goTo }: Props) {
  const [raw, setRaw] = useState('')
  const [preview, setPreview] = useState<ParsedCourse[] | null>(null)
  const [justImported, setJustImported] = useState<number | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [usingSample, setUsingSample] = useState(false)
  const [gradeRows, setGradeRows] = useState<GradeRow[]>([])
  const [gradesUpdated, setGradesUpdated] = useState<number | null>(null)
  const [desktopUnreadable, setDesktopUnreadable] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])
  const [limit, setLimit] = useState(FIRST_PAINT)
  useEffect(() => {
    startTransition(() => setLimit(Infinity))
  }, [])

  const parse = (text: string) => {
    const { courses, skipped: missed } = parseTranscriptRows(text)
    setPreview(courses)
    setSkipped(missed)
    // 有「課程識別碼」欄位標題表示是電腦版頁面，讀不到課是格式問題，不是手機版
    const desktop = text.includes('課程識別碼')
    setGradeRows(courses.length === 0 && !desktop ? parseGradeRows(text) : [])
    setDesktopUnreadable(courses.length === 0 && desktop)
    setJustImported(null)
    setGradesUpdated(null)
  }

  const gradeMatch = gradeRows.length > 0 ? updateGrades(state.courses, gradeRows) : null

  const confirmImport = () => {
    if (!preview?.length) return
    actions.importCourses(preview)
    setJustImported(preview.length)
    setPreview(null)
    setSkipped([])
    setRaw('')
    // 匯入後預設看「本系課」，但大一只修共同必修與通識、或貼的是範例資料時一門都沒有，
    // 切過去會看到「沒有符合的課程」，像壞掉。真的有本系課才切。
    const ownDept = new Set(state.programs.flatMap(deptPrefixesOf))
    setFilter(preview.some((c) => ownDept.has(deptPrefixOf(c.identifier))) ? 'dept' : 'all')
  }

  const prefixes = new Set(state.programs.flatMap(deptPrefixesOf))
  const visible = state.courses.filter((c) =>
    filter === 'dept' ? prefixes.has(deptPrefixOf(c.identifier))
      : filter === 'planned' ? isPlanned(c)
        : true,
  )

  const bySemester = useMemo(() => {
    const groups = new Map<string, Course[]>()
    for (const c of visible) groups.set(c.semester, [...(groups.get(c.semester) ?? []), c])
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [visible])
  const halfYear = useMemo(() => halfYearOnly(state.courses), [state.courses])
  const repeated = useMemo(() => repeatedTakes(state.courses), [state.courses])
  const shown = useMemo(() => {
    let budget = limit
    return bySemester.map(([semester, list]): [string, Course[], number] => {
      const part = list.slice(0, Math.max(0, budget))
      budget -= list.length
      return [semester, part, list.length]
    }).filter(([, part]) => part.length > 0)
  }, [bySemester, limit])

  return (
    <section className="stack">
      <div className="section-head">
        <h1>匯入成績</h1>
      </div>

      <div className="card stack-sm">
        <textarea
          rows={6}
          placeholder={'「成績與名次查詢」頁面 → Ctrl+A 全選 → Ctrl+C 複製 → 貼在這裡'}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value)
            setUsingSample(false)
          }}
          aria-label="成績與名次查詢原文"
        />
        <div className="row wrap">
          <button className="btn primary" disabled={!raw.trim()} onClick={() => parse(raw)}>解析</button>
          <a className="btn ghost" href="https://ifsel3.aca.ntu.edu.tw/hissco/index.asp" target="_blank" rel="noreferrer">
            開啟成績與名次查詢 ↗
          </a>
          <button
            className="btn ghost"
            onClick={() => {
              setRaw(SYNTHETIC_TRANSCRIPT)
              parse(SYNTHETIC_TRANSCRIPT)
              setUsingSample(true)
            }}
          >
            用範例資料試試
          </button>
        </div>

        {usingSample && preview && (
          <p className="notice">
            範例資料是編造的，本系課的識別碼開頭是 <span className="mono">900</span>。
            想看分類效果，把學程的「識別碼前三碼」設成 900。
          </p>
        )}
        {preview && preview.length === 0 && gradeRows.length === 0 && gradesUpdated === null && (
          <p className="notice warn">
            {desktopUnreadable ? (
              <>看起來是電腦版的成績頁面，但讀不到任何一門課的課程識別碼。請確認是用 Ctrl+A 整頁全選後複製；
              若還是不行，請回報你使用的瀏覽器，方便修正。</>
            ) : (
              <>沒有解析出任何課程。工具要靠「課程識別碼」（例如 705 10300）判斷開課單位，只有課號無法分類。
              教務處的成績紀錄 PDF 沒有這一欄，請改用「成績與名次查詢」頁整頁複製（手機請先切換成電腦版網站）。</>
            )}
          </p>
        )}
        {gradeMatch && gradesUpdated === null && (
          <div className="notice warn stack-xs">
            <div>
              這是<strong>手機版頁面</strong>，只有課名和成績，缺少課號、識別碼與學分，無法計算學分。
              請在手機瀏覽器選單切換「電腦版網站」後再複製，或改用電腦。
            </div>
            {gradeMatch.updated > 0 && (
              <div className="row wrap">
                <span>其中 {gradeMatch.updated} 門之前匯入過，可以直接更新成績：</span>
                <button
                  className="btn primary small"
                  onClick={() => {
                    actions.updateGrades(gradeRows)
                    setGradesUpdated(gradeMatch.updated)
                    setGradeRows([])
                    setPreview(null)
                    setRaw('')
                  }}
                >
                  更新 {gradeMatch.updated} 門成績
                </button>
              </div>
            )}
          </div>
        )}
        {gradesUpdated !== null && <p className="notice ok-bg">已更新 {gradesUpdated} 門課的成績。</p>}
        {preview && preview.length > 0 && (
          <div className="stack-sm">
            <p>
              解析出 <strong>{preview.length}</strong> 門課、共{' '}
              <strong>{preview.reduce((s, c) => s + c.credits, 0)}</strong> 學分。
              已經匯入過的課會更新成績，你改過的分類會保留。
            </p>
            {skipped.length > 0 && <SkippedRows rows={skipped} />}
            <div className="table-wrap">
              <table className="table compact">
                <thead>
                  <tr><th>學期</th><th>課名</th><th>識別碼</th><th className="num">學分</th><th>成績</th></tr>
                </thead>
                <tbody>
                  {preview.map((c, i) => (
                    <tr key={i}>
                      <td>{c.semester}</td><td>{c.name}</td><td className="mono">{c.identifier}</td>
                      <td className="num">{c.credits}</td><td>{c.grade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row wrap">
              <button className="btn primary" onClick={confirmImport}>確認匯入</button>
              <button className="btn ghost" onClick={() => setPreview(null)}>取消</button>
            </div>
          </div>
        )}
      </div>

      {justImported !== null && (
        <div className="notice ok-bg">
          已匯入 {justImported} 門課。
          {state.programs.some((p) => p.requiredCourses?.length)
            ? <>系訂必修已依課程規定自動標好，<strong>抵免或群組選修</strong>的課請在下方自己調整。</>
            : <><strong>成績單沒有標示必修或選修</strong>，本系課一律先算「系內選修」。請在下方把系訂必修改掉。</>}
          {state.programs.length === 0 && (
            <> 你還沒設定學程，<button className="link" onClick={() => goTo('programs')}>先去設定</button>才能分類。</>
          )}
        </div>
      )}

      {state.courses.length > 0 && (
        <>
          <div className="section-head row between wrap">
            <h2>課程分類</h2>
            <div className="segmented" role="group" aria-label="篩選">
              <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>全部</button>
              <button className={filter === 'dept' ? 'active' : ''} onClick={() => setFilter('dept')}>本系課</button>
              <button className={filter === 'planned' ? 'active' : ''} onClick={() => setFilter('planned')}>計畫中</button>
            </div>
          </div>

          {visible.length === 0 && <p className="muted">沒有符合的課程。</p>}

          {shown.map(([semester, list]) => {
            const all = bySemester.find(([s]) => s === semester)![1]
            const gpa = computeGpa(all).overall.ntu
            return (
            <div key={semester} className="stack-sm">
              <h3 className="semester-title">
                {semester}
                <span className="muted"> · {all.reduce((s, c) => s + c.credits, 0)} 學分</span>
                {gpa !== null && <span className="muted"> · GPA {fmtGpa(gpa)}</span>}
              </h3>
              <ul className="course-list">
                {list.map((c) => (
                  <CourseItem
                    key={c.id} course={c} state={state} actions={actions}
                    halfYear={halfYear.has(c)} repeated={repeated.has(c)}
                  />
                ))}
              </ul>
            </div>
            )
          })}
        </>
      )}
    </section>
  )
}

function CourseItem({ course, state, actions, halfYear, repeated }: {
  course: Course; state: AppState; actions: Actions; halfYear: boolean; repeated: boolean
}) {
  const main = state.programs.find((p) => p.kind === '主修')
  const failedOrWithdrawn = course.grade && ['停修', 'F', 'X', '不通過'].includes(course.grade)

  return (
    <li className={failedOrWithdrawn ? 'course dim' : 'course'}>
      <div className="course-main">
        <div className="course-name">
          {course.name}
          {course.overridden && <span className="chip accent">手動</span>}
          {!course.overridden && state.programs.some((p) => isOwnDeptGenEd(course, p)) && (
            <span className="chip warn" title="依規定，畢業學系開授的課可能不採計通識">本系通識，請確認</span>
          )}
          {halfYear && main?.creditRules?.halfYearCounts === false && (
            <span className="chip warn" title="系上規定全年課程只修半年及格者不計入畢業學分；若其實是半年課，請手動改分類">全年課只修上學期</span>
          )}
          {repeated && (
            <span className="chip warn" title="同一門課重複修習只計一次學分，這裡留最後修的那次；若其實是可重複修習的課，請手動改分類">重修，只計最後一次</span>
          )}
          {isCrossSchool(course) && (
            <span className="chip warn" title="臺大系統跨校課程：通識由共同教育中心認列、體育認列選修體育、軍訓不計入，其餘是否計入畢業學分由所屬系所審核">跨校課程，需系所認定</span>
          )}
          {onlineCourseOf(course) && (
            <span className="chip" title="線上課程學分採計：限通識或選修、畢業前至多 6 學分，成績不計入 GPA">線上課程</span>
          )}
          {isCommCourse(course) && !course.genEdDomain && (
            <span className="chip" title="原基本能力課程，可充抵通識至多 6 學分，超出的計入選修">溝通表達課程</span>
          )}
        </div>
        <div className="course-meta muted">
          <span className="mono">{course.identifier || course.code || '—'}</span>
          <span>{course.credits} 學分</span>
          <span>{isPlanned(course) ? '計畫中' : `成績 ${course.grade}`}</span>
        </div>
      </div>

      <div className="course-controls">
        {state.programs.map((p) => {
          const current = course.assignments.find((a) => a.programId === p.id)?.category
          return (
            <label key={p.id} className="inline-field">
              {state.programs.length > 1 && <span className="muted">{p.name || p.kind}</span>}
              <select
                value={current ?? ''}
                onChange={(e) => actions.setCourseCategory(course.id, p.id, e.target.value as Category)}
                aria-label={`${course.name} 在 ${p.name || p.kind} 的分類`}
              >
                {!current && <option value="">—</option>}
                {CATEGORIES.map((k) => <option key={k} value={k}>{categoryLabel(k)}</option>)}
              </select>
            </label>
          )
        })}
        <div className="row tight">
          {course.overridden && (
            <button className="btn ghost small" onClick={() => actions.resetCourse(course.id)} title="恢復自動分類">
              恢復自動
            </button>
          )}
          <button
            className="btn ghost small danger-text"
            onClick={() => {
              if (confirm(`刪除「${course.name}」？`)) actions.deleteCourse(course.id)
            }}
            aria-label={`刪除 ${course.name}`}
          >
            刪除
          </button>
        </div>
      </div>
    </li>
  )
}

/**
 * 看起來是課、卻沒被讀出來的列。解析失敗本來是靜默的——使用者只會看到偏低的學分數，
 * 不知道少了什麼——所以直接把原始文字列出來，也方便回報。
 */
/** 回報用：拿掉成績等第。GitHub issue 是公開且綁真實帳號的，debug 解析只需要欄位結構。 */
const GRADE_TOKEN = /(^|\s)(?:A\+|A-?|B[+-]?|C[+-]?|D|E|F|X|通過|不通過|停修|抵免|免修)(?=\s|$)/g
const withoutGrade = (row: string) => {
  // 只換最後一個：通識領域欄的「B」也長得像等第，換掉會失去回報價值
  const last = [...row.matchAll(GRADE_TOKEN)].at(-1)
  const lead = last?.[1]
  if (!last || lead === undefined || last.index === undefined) return row
  const at = last.index + lead.length
  return `${row.slice(0, at)}(成績)${row.slice(at + last[0].length - lead.length)}`
}

function SkippedRows({ rows }: { rows: string[] }) {
  const [open, setOpen] = useState(false)
  const shown = open ? rows : rows.slice(0, 3)

  return (
    <div className="notice warn stack-xs">
      <div>
        另外有 <strong>{rows.length}</strong> 列看起來是課，但沒讀出來，<strong>不會計入學分</strong>。
        多半是識別碼格式沒見過，或這一列缺了學分、成績。
      </div>
      <ul className="skipped-rows">
        {shown.map((row, i) => <li key={i} className="mono">{row}</li>)}
      </ul>
      <div className="row wrap">
        {rows.length > 3 && (
          <button className="btn ghost small" onClick={() => setOpen(!open)}>
            {open ? '收合' : `顯示其餘 ${rows.length - 3} 列`}
          </button>
        )}
        <a
          className="btn small"
          href={`https://github.com/Peter2594/ntu-credit-calculator/issues/new?title=${
            encodeURIComponent('有課沒被讀到')}&body=${
            encodeURIComponent(
              `沒讀出來的列（已拿掉成績，不含姓名學號）：\n\n${rows.map((r) => `- ${withoutGrade(r)}`).join('\n')}`,
            )}`}
          target="_blank"
          rel="noreferrer"
        >
          回報這幾列 ↗
        </a>
      </div>
      <div className="muted small">
        <strong>GitHub issue 是公開的</strong>，而且會顯示你的 GitHub 帳號。回報只會帶上學期、課號、
        識別碼與課名，<strong>成績已經拿掉</strong>，也不含姓名與學號；送出前可以自己再看一遍。
      </div>
    </div>
  )
}
