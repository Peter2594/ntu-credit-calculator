import type { ChinesePlan } from '../core/curri'
import type { RulePage } from '../core/regrules'
import type { CreditRules, Program, RequiredCourse, Requirements } from '../core/types'
import { designatedDomains } from '../core/genEd'

export type OfficialDept = {
  code: string
  name: string
  deptPrefix: string
  requirements: Requirements
  chinesePlans: ChinesePlan[]
  /** 備註寫明的超修、本系通識與新生課程採計規定（舊資料沒有） */
  creditRules?: CreditRules
  requiredCourses: RequiredCourse[]
  /** 教務處公告的輔系、雙主修規定；科目多為文字說明 */
  minor?: RulePage
  doubleMajor?: RulePage
}

export type OfficialYear = { year: string; fetchedAt: string; departments: OfficialDept[] }

const BASE = `${import.meta.env.BASE_URL}data/requirements`
const cache = new Map<string, Promise<unknown>>()

/** 連線不穩時重試幾次再放棄；逾時才不會一直轉圈。 */
async function fetchJson<T>(url: string, attempt = 1): Promise<T> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as T
  } catch (err) {
    if (attempt >= 3) throw err
    await new Promise((r) => setTimeout(r, 500 * attempt))
    return fetchJson<T>(url, attempt + 1)
  }
}

function getJson<T>(url: string): Promise<T> {
  if (!cache.has(url)) {
    const p = fetchJson<T>(url)
    // 失敗時不留在快取，按重試就會重新抓
    p.catch(() => cache.delete(url))
    cache.set(url, p)
  }
  return cache.get(url) as Promise<T>
}

export const loadYears = () => getJson<{ years: string[] }>(`${BASE}/index.json`).then((d) => d.years)
export const loadYear = (year: string) => getJson<OfficialYear>(`${BASE}/${year}.json`)

export function officialPageUrl(year: string, code: string): string {
  return `https://curri.aca.ntu.edu.tw/NTUVoxCourse/index.php/uquery/tc?DPRNDPT=${code}&QPYEAR=${year}`
}

/** 主修的採計規定：系上備註＋共同教育中心公告的指定通識領域 */
export function creditRulesFor(dept: OfficialDept): CreditRules {
  const domains = designatedDomains(dept.code)
  return { ...dept.creditRules, ...(domains ? { genEdDomains: domains } : {}) }
}

/**
 * 早期帶入的主修沒有採計規定，官方資料更新後也可能變動；有變化時補上。
 * 沒有任何變動時回傳 null。
 */
export function refreshMainRules(programs: Program[], years: Map<string, OfficialYear>): Program[] | null {
  let changed = false
  const next = programs.map((p) => {
    if (p.kind !== '主修' || !p.source || (p.source.kind ?? '主修') !== '主修') return p
    const year = years.get(p.source.year)
    const dept = year?.departments.find((d) => d.code === p.source!.deptCode)
    if (!dept) return p
    const rules = creditRulesFor(dept)
    // 舊存檔沒記抓取日期，資料載入後補上，結論旁才標得出資料是哪一版
    const fetchedAt = year?.fetchedAt
    const sameRules = JSON.stringify(rules) === JSON.stringify(p.creditRules ?? {})
    if (sameRules && (!fetchedAt || p.source.fetchedAt === fetchedAt)) return p
    changed = true
    return {
      ...p,
      creditRules: rules,
      ...(fetchedAt ? { source: { ...p.source, fetchedAt } } : {}),
    }
  })
  return changed ? next : null
}
