import { useEffect, useState } from 'react'
import type { Category, Course, Program } from '../core/types'
import type { GradeRow, ParsedCourse } from '../core/parser'
import {
  mergeImported, reclassifyAll, removeProgram, resetCategory, setCategory,
  unwaiveRequired, updateGrades, waiveRequired,
} from '../core/courses'
import type { RequiredCourse } from '../core/types'
import { useAppState } from './useAppState'
import { Dashboard } from './components/Dashboard'
import { CoursesView } from './components/CoursesView'
import { ScheduleView } from './components/ScheduleView'
import { TrialView } from './components/TrialView'
import { ProgramSetup } from './components/ProgramSetup'
import { loadPrograms, refreshCreditPrograms } from './components/CreditProgramPicker'
import { loadSpecializations, refreshSpecializations } from './components/SpecializationPicker'
import { loadCollegeDegrees, refreshCollegeDegrees } from './components/CollegeDegreePicker'
import { loadAlliance, refreshAlliance } from './components/AlliancePicker'
import { loadYear, refreshMainRules, type OfficialYear } from './officialData'
import { useTheme } from './theme'

export type Tab = 'dashboard' | 'courses' | 'schedule' | 'trial' | 'programs'

const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: '進度' },
  { id: 'courses', label: '課程' },
  { id: 'schedule', label: '課表' },
  { id: 'trial', label: '試算' },
  { id: 'programs', label: '學程設定' },
]

export type Actions = {
  addProgram(p: Program): void
  updateProgram(p: Program): void
  deleteProgram(id: string): void
  importCourses(parsed: ParsedCourse[]): void
  updateGrades(rows: GradeRow[]): void
  addCourses(courses: Course[]): void
  deleteCourse(id: string): void
  setCourseCategory(courseId: string, programId: string, category: Category): void
  resetCourse(courseId: string): void
  clearAll(): void
  waive(programId: string, required: RequiredCourse, courseId?: string): void
  unwaive(programId: string, key: string): void
  /** 把還沒修的必修直接丟進試算，不必重打課名學分 */
  addToTrial(courses: Course[]): void
}

export function App() {
  const { state, setState, saveFailed } = useAppState()
  // 試算草稿只活在記憶體，不寫入存檔；放在這一層是為了讓進度頁的必修清單也能加入
  const [trial, setTrial] = useState<Course[]>([])
  const trialKeys = new Set(trial.map((c) => `${c.name}|${c.identifier ?? ''}`))
  const [tab, setTab] = useState<Tab>(state.programs.length === 0 ? 'programs' : 'dashboard')
  const [theme, setTheme] = useTheme()

  // 已選的學分學程換成最新的課程清單與門檻
  const hasCreditProgram = state.programs.some((p) => p.source?.kind === '學程')
  useEffect(() => {
    if (!hasCreditProgram) return
    loadPrograms()
      .then((data) =>
        setState((s) => {
          const programs = refreshCreditPrograms(s.programs, data)
          return programs ? { programs, courses: reclassifyAll(s.courses, programs) } : s
        }),
      )
      .catch(() => {})
  }, [hasCreditProgram, setState])

  // 已選的領域專長換成最新的課程清單
  const hasSpecialization = state.programs.some((p) => p.source?.kind === '領域專長')
  useEffect(() => {
    if (!hasSpecialization) return
    loadSpecializations()
      .then((data) =>
        setState((s) => {
          const programs = refreshSpecializations(s.programs, data)
          return programs ? { programs, courses: reclassifyAll(s.courses, programs) } : s
        }),
      )
      .catch(() => {})
  }, [hasSpecialization, setState])

  // 已選的院學士換成最新的科目表與規定
  const hasCollegeDegree = state.programs.some((p) => p.source?.kind === '院學士')
  useEffect(() => {
    if (!hasCollegeDegree) return
    loadCollegeDegrees()
      .then((data) =>
        setState((s) => {
          const programs = refreshCollegeDegrees(s.programs, data)
          return programs ? { programs, courses: reclassifyAll(s.courses, programs) } : s
        }),
      )
      .catch(() => {})
  }, [hasCollegeDegree, setState])

  // 已選的跨校雙主修、輔系換成最新的應修科目表
  const hasAlliance = state.programs.some((p) => p.source?.kind === '跨校')
  useEffect(() => {
    if (!hasAlliance) return
    loadAlliance()
      .then((schools) =>
        setState((s) => {
          const programs = refreshAlliance(s.programs, schools)
          return programs ? { programs, courses: reclassifyAll(s.courses, programs) } : s
        }),
      )
      .catch(() => {})
  }, [hasAlliance, setState])

  // 主修補上系上的超修、本系通識、新生課程規定與指定通識領域
  const mainYears = [...new Set(state.programs.flatMap((p) => (p.kind === '主修' && p.source ? [p.source.year] : [])))].sort().join(',')
  useEffect(() => {
    if (!mainYears) return
    Promise.all(mainYears.split(',').map((y) => loadYear(y).then((d): [string, OfficialYear] => [y, d])))
      .then((entries) =>
        setState((s) => {
          const programs = refreshMainRules(s.programs, new Map(entries))
          return programs ? { programs, courses: reclassifyAll(s.courses, programs) } : s
        }),
      )
      .catch(() => {})
  }, [mainYears, setState])

  const actions: Actions = {
    addProgram: (p) =>
      setState((s) => {
        const programs = [...s.programs, p]
        return { programs, courses: reclassifyAll(s.courses, programs) }
      }),
    updateProgram: (p) =>
      setState((s) => {
        const programs = s.programs.map((x) => (x.id === p.id ? p : x))
        return { programs, courses: reclassifyAll(s.courses, programs) }
      }),
    deleteProgram: (id) =>
      setState((s) => ({
        programs: s.programs.filter((x) => x.id !== id),
        courses: removeProgram(s.courses, id),
      })),
    importCourses: (parsed) =>
      setState((s) => ({ ...s, courses: mergeImported(s.courses, parsed, s.programs) })),
    updateGrades: (rows) =>
      setState((s) => ({ ...s, courses: reclassifyAll(updateGrades(s.courses, rows).courses, s.programs) })),
    addCourses: (courses) =>
      setState((s) => ({ ...s, courses: reclassifyAll([...s.courses, ...courses], s.programs) })),
    deleteCourse: (id) =>
      setState((s) => ({ ...s, courses: s.courses.filter((c) => c.id !== id) })),
    setCourseCategory: (courseId, programId, category) =>
      setState((s) => ({
        ...s,
        courses: s.courses.map((c) => (c.id === courseId ? setCategory(c, programId, category) : c)),
      })),
    resetCourse: (courseId) =>
      setState((s) => ({
        ...s,
        courses: s.courses.map((c) => (c.id === courseId ? resetCategory(c, s.programs, s.courses) : c)),
      })),
    clearAll: () => setState({ programs: [], courses: [] }),
    waive: (programId, required, courseId) =>
      setState((s) => {
        const target = s.programs.find((p) => p.id === programId)
        if (!target) return s
        const { program, courses } = waiveRequired(target, s.courses, required, courseId)
        return { programs: s.programs.map((p) => (p.id === programId ? program : p)), courses }
      }),
    addToTrial: (added) =>
      setTrial((t) => {
        const seen = new Set(t.map((c) => `${c.name}|${c.identifier ?? ''}`))
        return [...t, ...added.filter((c) => !seen.has(`${c.name}|${c.identifier ?? ''}`))]
      }),
    unwaive: (programId, key) =>
      setState((s) => ({
        ...s,
        programs: s.programs.map((p) => (p.id === programId ? unwaiveRequired(p, key) : p)),
      })),
  }

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">學</span>
            <span className="brand-name">學分計算表</span>
          </div>
          <div className="masthead-right">
            <button
              type="button"
              className="theme-toggle"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? '切換到淺色主題' : '切換到深色主題'}
              title={theme === 'dark' ? '切換到淺色主題' : '切換到深色主題'}
            >
              <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
            </button>
            <span className="privacy-badge" title="沒有伺服器，資料不會上傳">
              <span className="lock" aria-hidden="true">●</span> 資料只存在本機
            </span>
          </div>
        </div>
        <nav className="tabs" aria-label="主選單">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={t.id === tab ? 'tab active' : 'tab'}
              aria-current={t.id === tab ? 'page' : undefined}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === 'trial' && trial.length > 0 && <span className="tab-badge">{trial.length}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="content">
        {saveFailed && (
          <p className="notice warn">
            瀏覽器不允許儲存資料（可能是私密瀏覽），關掉分頁後內容會消失。
          </p>
        )}
        {tab === 'dashboard' && (
          <Dashboard state={state} actions={actions} goTo={setTab} inTrial={trialKeys} />
        )}
        {tab === 'courses' && <CoursesView state={state} actions={actions} goTo={setTab} />}
        {tab === 'schedule' && <ScheduleView state={state} actions={actions} />}
        {tab === 'trial' && <TrialView state={state} actions={actions} trial={trial} setTrial={setTrial} />}
        {tab === 'programs' && <ProgramSetup state={state} actions={actions} goTo={setTab} />}
      </main>

      <footer className="footer">非官方工具 · 以系辦審查為準</footer>
    </div>
  )
}
