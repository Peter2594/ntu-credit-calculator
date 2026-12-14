import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * 領域專長資料是從教務處的查詢系統抓的，解析一旦走樣會悄悄算錯畢業條件，
 * 所以這裡用資料本身能驗的不變量把關：識別碼格式、名額數、學分區間。
 */
type SpecCourse = {
  identifier: string
  name: string
  credits: number
  coRequisites?: string[]
  alternatives?: SpecCourse[]
}
/** 一個編號就是一個名額：從 options 裡選 choose 門 */
type Slot = { choose: number; options: SpecCourse[] }
type Spec = {
  code: string
  name: string
  period?: string
  owner?: string
  totalCourses?: number
  totalCredits?: number
  note?: string
  endedAt?: string
  retiredAt?: string
  slots: Slot[]
}

const raw = readFileSync(new URL('../../public/data/specializations.json', import.meta.url), 'utf8')
const { programs, fetchedAt } = JSON.parse(raw) as { programs: Spec[]; fetchedAt: string }

/** 一門課加上它的替代課程 */
const withAlternatives = (c: SpecCourse): SpecCourse[] => [c, ...(c.alternatives ?? []).flatMap(withAlternatives)]
const everyCourse = (s: Spec): SpecCourse[] => s.slots.flatMap((x) => x.options).flatMap(withAlternatives)

/**
 * 每個名額的可能區間：一個選項可以用它本身，也可以用它的替代課程，所以取兩者的最小與最大，
 * 再在名額內挑要選的那幾門。頁面寫的合計就是某一種修法，應該落在這個區間裡。
 */
function range(s: Spec, value: (c: SpecCourse) => number): [number, number] {
  let low = 0
  let high = 0
  for (const slot of s.slots) {
    const perOption = slot.options.map((c) => withAlternatives(c).map(value))
    const mins = perOption.map((v) => Math.min(...v)).sort((a, b) => a - b)
    const maxes = perOption.map((v) => Math.max(...v)).sort((a, b) => a - b)
    low += mins.slice(0, slot.choose).reduce((n, x) => n + x, 0)
    high += maxes.slice(-slot.choose).reduce((n, x) => n + x, 0)
  }
  return [low, high]
}
// 併修的那一門也要修完，所以一個選項可能佔兩門
const courseCount = (c: SpecCourse) => 1 + (c.coRequisites?.length ?? 0)

describe('領域專長資料', () => {
  it('抓到的數量沒有掉下來', () => {
    // 115 學年度是 287 個；大幅減少代表列表分頁或解析壞了
    expect(programs.length).toBeGreaterThan(250)
    expect(fetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('代碼不重複', () => {
    const codes = programs.map((p) => p.code)
    expect(codes.length).toBe(new Set(codes).size)
  })

  it('每門課都有合法的課程識別碼', () => {
    // 認證是以識別碼自動審核的，格式錯了就比對不到
    for (const p of programs) {
      for (const c of everyCourse(p)) {
        // 一般是「303 24730」；英語授課班與跨校課是九碼無空格（303E20011、TAESC0123）
        expect(c.identifier, `${p.code} ${c.name}`).toMatch(/^[0-9A-Z]{3}(?: [0-9A-Z]{5}|[0-9A-Z]{6})$/)
        expect(c.name.trim()).not.toBe('')
        expect(c.credits).toBeGreaterThan(0)
      }
    }
  })

  it('能修到的門數涵蓋頁面寫的合計門數', () => {
    const out: string[] = []
    for (const p of programs) {
      expect(p.slots.length, p.code).toBeGreaterThan(0)
      if (p.totalCourses === undefined) continue
      const [low, high] = range(p, courseCount)
      if (p.totalCourses < low || p.totalCourses > high) {
        out.push(`${p.code} ${p.name}：合計 ${p.totalCourses} 門不在 ${low}–${high}`)
      }
    }
    expect(out).toEqual([])
  })

  it('合計學分落在可能修到的區間內', () => {
    const out: string[] = []
    for (const p of programs) {
      if (p.totalCredits === undefined) continue
      const [low, high] = range(p, (c) => c.credits)
      if (p.totalCredits < low - 0.01 || p.totalCredits > high + 0.01) {
        out.push(`${p.code} ${p.name}：合計 ${p.totalCredits} 學分不在 ${low}–${high}`)
      }
    }
    expect(out).toEqual([])
  })

  it('每個名額的選項都不少於要選的門數', () => {
    for (const p of programs) {
      for (const slot of p.slots) {
        expect(slot.options.length, `${p.code} 選 ${slot.choose}`).toBeGreaterThanOrEqual(slot.choose)
        expect(slot.choose).toBeGreaterThan(0)
      }
    }
  })

  it('專長名稱不是網站標題', () => {
    // 名稱要從 main-title 讀；抓錯元素會整批變成「臺大領域專長」
    expect(programs.filter((p) => p.name === '臺大領域專長')).toEqual([])
  })

  it('課名沒有混進「替代課程」「併修」這些標記', () => {
    const dirty = programs.flatMap((p) =>
      everyCourse(p).filter((c) => /替代課程|併修|\(\d/.test(c.name)).map((c) => `${p.code} ${c.name}`),
    )
    expect(dirty).toEqual([])
  })

  it('抓到了終止與退場的學期', () => {
    // 備註欄寫「114-2終止， 116-2退場」。沒抓這欄的話，已停招的專長看起來和現行的一樣
    const ended = programs.filter((p) => p.endedAt)
    expect(ended.length).toBeGreaterThan(20)
    for (const p of ended) {
      expect(p.endedAt, p.code).toMatch(/^\d{3}-\d$/)
      expect(p.note, p.code).toContain('終止')
      if (p.retiredAt) expect(p.retiredAt).toMatch(/^\d{3}-\d$/)
    }
    // 沒有備註的就不該有終止學期
    for (const p of programs.filter((x) => !x.note)) expect(p.endedAt, p.code).toBeUndefined()
  })

  it('同名同單位最多只有一個現行版本', () => {
    // 專長改版會發新代碼、把舊的標終止。若有兩個現行的同名版本，代表備註漏抓了
    const live = new Map<string, string[]>()
    for (const p of programs) {
      if (p.endedAt) continue
      const key = `${p.owner ?? ''}／${p.name}`
      live.set(key, [...(live.get(key) ?? []), p.code])
    }
    expect([...live].filter(([, codes]) => codes.length > 1)).toEqual([])
  })

  it('沒有把主責教師的姓名信箱抄進公開資料', () => {
    // 查詢系統的頁面上有主責教師與聯絡窗口，公開 repo 不放
    expect(raw).not.toMatch(/@[\w.-]+\.(?:tw|com|edu|org)/)
    expect(raw).not.toMatch(/主責教師|聯絡窗口/)
  })
})
