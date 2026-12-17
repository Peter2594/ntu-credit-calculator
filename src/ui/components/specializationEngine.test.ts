import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { reclassifyAll } from '../../core/courses.js'
import { evaluateAll } from '../../core/engine.js'
import { refreshSpecializations } from './SpecializationPicker.js'
import type { Course, Program } from '../../core/types.js'

/**
 * 這組測試走完整條路：抓下來的資料 → derive() → 分類 → 引擎判定。
 * 先前只測了 JSON 的不變量，derive() 與判定結果完全沒有覆蓋，
 * 所以併修與「N 選 M」的計算錯誤一直沒被發現。
 */
const data = JSON.parse(readFileSync(new URL('../../../public/data/specializations.json', import.meta.url), 'utf8'))

/** 用真實資料組出一個已選好該領域專長的 program */
function spec(code: string): Program {
  const base = {
    id: 'spec',
    name: '',
    kind: '輔系' as const,
    requirements: {},
    source: { year: '', deptCode: code, kind: '領域專長' as const },
  } as unknown as Program
  const out = refreshSpecializations([base], data)
  expect(out, `${code} 沒有被 derive`).not.toBeNull()
  return out![0]!
}

const took = (identifier: string, credits: number): Course => ({
  id: identifier,
  name: identifier,
  identifier,
  credits,
  semester: '114-1',
  grade: 'A',
  assignments: [],
  overridden: false,
})

function verdict(program: Program, courses: Course[]) {
  const classified = reclassifyAll(courses, [program])
  const evaluation = evaluateAll(classified, [program]).get(program.id)!
  return {
    counted: evaluation.totalCounted,
    need: program.requirements.total,
    groups: (evaluation.groups ?? []).map((g) => `${g.name} ${g.count}門/${g.credits}學分${g.unmet ? ' 未達' : ''}`),
  }
}

describe('領域專長的判定', () => {
  it('併修的兩門都修完就該達標（102014 語音音韻）', () => {
    const p = spec('102014')
    // 編號1 語言學概論上＋下、編號2 語音學一＋音韻學一、編號3 二選一
    const done = [
      took('102 21111', 3), took('102 21112', 3),
      took('102 24560', 3), took('102 30020', 3),
      took('102 24650', 3),
    ]
    const r = verdict(p, done)
    expect(r.counted, `全部修完卻只算到 ${r.counted}/${r.need}：${r.groups.join('、')}`)
      .toBeGreaterThanOrEqual(r.need!)
  })

  // 已知問題，還沒修：群組算的是「配對到幾個項目」，不是「佔了幾個名額」。
  // 一門課加它自己的替代課程會被當成兩個名額，「N 選 M」的 M 可能被灌水。
  // 要乾淨修得在 RequiredCourse 上加「名額」欄位、讓 coveredGroups 以名額配對，
  // 那會動到所有學程種類共用的比對邏輯，不是這一輪該做的。
  // 用 it.fails 記著：行為一改好，這條就會示警。
  it.fails('同一個選項的替代課程不能充當兩個名額（302006 比較政治 編號5 八選二）', () => {
    const p = spec('302006')
    // 只修「比較東南亞政治專題」和它自己的替代課程，等於只佔一個名額
    const r = verdict(p, [took('322 M5340', 2), took('322 U2560', 2)])
    const slot5 = r.groups.find((g) => g.includes('選 2'))
    expect(slot5, `找不到八選二那組：${r.groups.join('、')}`).toBeDefined()
    expect(slot5, '一門課加它的替代課程被當成兩個名額').toContain('未達')
  })
})
