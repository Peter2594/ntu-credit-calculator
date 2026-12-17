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
  totalCreditsMax?: number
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
/**
 * 併修的一對在「合計 N 門課」裡算 1 門還是 2 門，來源自己就不一致（這欄是人工填的）：
 *   102014 語音音韻   併修、併修、2選1       合計 5 → 併修算 2 門才對
 *   302006 比較政治   併修、單、4選1、5選1、8選2  合計 6 → 併修算 1 門才對
 * 所以門數只能驗區間：下限把併修算 1 門，上限算 2 門，頁面寫的要落在裡面。
 */
const courseCountRange = (c: SpecCourse): [number, number] => [1, 1 + (c.coRequisites?.length ?? 0)]

/** 一門課連同它的併修課，用來判斷兩個選項是不是同一個 */
const courseKey = (c: SpecCourse) => [c.identifier, ...(c.coRequisites ?? [])].join('+')

describe('領域專長資料', () => {
  it('抓到的數量沒有掉下來', () => {
    // 115 學年度是 287 個。門檻訂 250 的話可以無聲掉 13% 還過關，改成貼著實際數字
    expect(programs.length).toBeGreaterThanOrEqual(285)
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
        // 0 學分的必修存在（機械工程概論），不能要求大於 0
        expect(c.credits, `${p.code} ${c.name}`).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('能修到的門數涵蓋頁面寫的合計門數', () => {
    const out: string[] = []
    for (const p of programs) {
      expect(p.slots.length, p.code).toBeGreaterThan(0)
      if (p.totalCourses === undefined) continue
      let low = 0
      let high = 0
      for (const slot of p.slots) {
        const lows = slot.options.map((c) => courseCountRange(c)[0]).sort((a, b) => a - b)
        const highs = slot.options.map((c) => courseCountRange(c)[1]).sort((a, b) => a - b)
        low += lows.slice(0, slot.choose).reduce((n, x) => n + x, 0)
        high += highs.slice(-slot.choose).reduce((n, x) => n + x, 0)
      }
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
      // 頁面自己寫出區間時，上限也要落在算得出來的區間內
      if (p.totalCreditsMax !== undefined && p.totalCreditsMax > high + 0.01) {
        out.push(`${p.code} ${p.name}：合計上限 ${p.totalCreditsMax} 超過 ${high}`)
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

  it('同一個專長裡沒有重複的識別碼', () => {
    // 替代課程只屬於緊接在它前面的那個選項。若用「往後搜尋」掛上去，同名額前面的選項
    // 會全部被掛上同一批替代課程，症狀就是識別碼在同一個專長裡出現好幾次。
    // 比對識別碼集合抓不到這種錯（那些課確實都在頁面上），只有重複才看得出來。
    // 以「課＋它的併修課」為單位比對：504007 生物工程的替代課程把生物化學乙上／下兩個系的
    // 四種組合都列出來，上冊的識別碼本來就會重複出現，那是頁面的內容，不是解析錯誤。
    const dup = programs.flatMap((p) => {
      const seen = new Map<string, number>()
      for (const c of everyCourse(p)) seen.set(courseKey(c), (seen.get(courseKey(c)) ?? 0) + 1)
      return [...seen].filter(([, n]) => n > 1).map(([id, n]) => `${p.code} ${p.name}：${id} 出現 ${n} 次`)
    })
    expect(dup).toEqual([])
  })

  it('合計學分的區間也要抓到', () => {
    // 各選項學分不同時，頁面寫成「共 13 - 15 學分」。只吃單一數字的話整欄會是空的
    const ranged = programs.filter((p) => p.totalCreditsMax !== undefined)
    // 實際是 25 個；訂 10 的話只解析到 11 個也會過
    expect(ranged.length).toBeGreaterThanOrEqual(24)
    for (const p of ranged) {
      expect(p.totalCredits, p.code).toBeDefined()
      expect(p.totalCreditsMax!, p.code).toBeGreaterThan(p.totalCredits!)
    }
    // 每個專長都要有合計門數與學分，沒有就是版面又變了
    expect(programs.filter((p) => p.totalCourses === undefined).map((p) => p.code)).toEqual([])
    expect(programs.filter((p) => p.totalCredits === undefined).map((p) => p.code)).toEqual([])
  })

  it('0 學分的必修還在（502011 機械工程概論）', () => {
    // 學分欄寫成「.00」，要求學分大於 0 或小數點前一定要有數字，整門課就會被靜默丟掉。
    // 區間檢查抓不到：0 學分對上下限都加 0。這是唯一直接擋住那個 bug 的測試。
    const p = programs.find((x) => x.code === '502011')
    expect(p, '502011 不見了').toBeDefined()
    const zero = p!.slots.flatMap((s) => s.options).find((c) => c.identifier === '502 17050')
    expect(zero, '502 17050 機械工程概論 被丟掉了').toBeDefined()
    expect(zero!.credits).toBe(0)
    expect(p!.slots.length).toBe(5)
  })

  it('每個專長都有施行學期與主責單位', () => {
    // 「286 個有、1 個沒有」就是靜默失敗的典型樣子
    expect(programs.filter((p) => !p.period).map((p) => p.code)).toEqual([])
    expect(programs.filter((p) => !p.owner).map((p) => p.code)).toEqual([])
  })

  it('抓到了終止與退場的學期', () => {
    // 備註欄寫「114-2終止， 116-2退場」。沒抓這欄的話，已停招的專長看起來和現行的一樣
    const ended = programs.filter((p) => p.endedAt)
    // 實際是 29 個
    expect(ended.length).toBeGreaterThanOrEqual(28)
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
