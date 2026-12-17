import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { redactContacts } from './regrules.js'

/**
 * 這個 repo 是公開的，而且會部署成網站。官方來源（教務處的規定說明、各校的科目表 PDF）
 * 本來就附著承辦人姓名、信箱、電話與授課教師，抓取程式必須在存檔前拿掉。
 * 這組測試擋的是「抓取程式改壞了、個資又被 commit 進來」。
 */
const DATA = fileURLToPath(new URL('../../public/data/', import.meta.url))
const ROOT = fileURLToPath(new URL('../../', import.meta.url))

/**
 * 遞迴走訪，不要列舉檔名或資料夾：新的抓取程式只要把檔案寫進 public/data，
 * 這組測試就自動涵蓋。先前只掃 requirements/，別的資料檔各自土法煉鋼。
 */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  )
}

const files = walk(DATA)

/**
 * 個資不是只會跑進 public/data。真正外洩過的那一筆是 redactContacts 的測試字串，
 * 裡面放了真的承辦人姓名與信箱，而原本的掃描只看 public/data，所以一路活著被推上 GitHub。
 * 這裡掃整個 repo 的原始碼、資料與測試夾具，只跳過產出物與外部套件。
 */
const SKIP = new Set(['node_modules', 'dist', '.git', '.cache', '__pycache__', 'coverage'])
const TEXT = /\.(ts|tsx|js|jsx|json|py|md|html|css|yml|yaml)$/

function walkRepo(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return []
    const full = join(dir, e.name)
    return e.isDirectory() ? walkRepo(full) : TEXT.test(e.name) ? [full] : []
  })
}

const repoFiles = walkRepo(ROOT)

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
const PHONE = /\(0\d\)\s?\d{7,8}|0\d-\d{7,8}|09\d{2}-?\d{6}|分機\s?\d+/
const STUDENT_ID = /\b[A-Za-z]\d{8}\b/
// 查詢系統的頁面上有主責教師與聯絡窗口，科目表 PDF 上有授課教師
const CONTACT_LABEL = /主責教師|聯絡窗口|承辦人姓名|授課教師/

describe('整個 repo 不含真人的聯絡資料', () => {
  it('掃得到檔案', () => {
    // 跑到 11 個資料檔、數百個原始檔；掃到的檔案數崩掉代表走訪壞了
    expect(files.length).toBeGreaterThanOrEqual(11)
    expect(repoFiles.length).toBeGreaterThan(50)
  })

  it('沒有任何真實信箱', () => {
    // 佔位字串與明顯的假資料例外；其餘一律不准
    const ALLOW = /abc@ntu\.edu\.tw|example\.com|noreply@|@types\//
    const hits = repoFiles.flatMap((path) => {
      const text = readFileSync(path, 'utf8')
      return text.split('\n').flatMap((line, i) => {
        const m = EMAIL.exec(line)
        return m && !ALLOW.test(line) ? [`${path.slice(ROOT.length)}:${i + 1} ${m[0]}`] : []
      })
    })
    expect(hits).toEqual([])
  })
})

describe('公開資料不含個資', () => {

  it.each(files.map((f) => [f.slice(DATA.length), f] as const))('%s 沒有信箱', (_, path) => {
    const text = readFileSync(path, 'utf8')
    expect(EMAIL.exec(text)?.[0]).toBeUndefined()
  })

  it.each(files.map((f) => [f.slice(DATA.length), f] as const))('%s 沒有電話或分機', (_, path) => {
    const text = readFileSync(path, 'utf8')
    expect(PHONE.exec(text)?.[0]).toBeUndefined()
  })

  it.each(files.map((f) => [f.slice(DATA.length), f] as const))('%s 沒有學號', (_, path) => {
    const text = readFileSync(path, 'utf8')
    expect(STUDENT_ID.exec(text)?.[0]).toBeUndefined()
  })

  it.each(files.map((f) => [f.slice(DATA.length), f] as const))('%s 沒有抄進聯絡人欄位', (_, path) => {
    const text = readFileSync(path, 'utf8')
    expect(CONTACT_LABEL.exec(text)?.[0]).toBeUndefined()
  })
})

describe('redactContacts', () => {
  it('拿掉信箱', () => {
    expect(redactContacts('請寄至 abc@ntu.edu.tw，逾期不受理'))
      .toBe('請寄至 〔承辦人信箱，見系所公告〕，逾期不受理')
  })

  it('拿掉夾在空白之間的承辦人姓名', () => {
    // 用假名假信箱：這個 repo 是公開的，測試字串本身也不能放真的承辦人資料
    expect(redactContacts('繳交至生物產業傳播暨發展學系 王小明 承辦人電子信箱：abc@ntu.edu.tw'))
      .toBe('繳交至生物產業傳播暨發展學系 承辦人電子信箱：〔承辦人信箱，見系所公告〕')
  })

  it('不會誤刪系名', () => {
    expect(redactContacts('由日文系承辦人確認')).toBe('由日文系承辦人確認')
  })

  it('沒有個資時原樣回傳', () => {
    expect(redactContacts('須修畢本系系訂必修學分。')).toBe('須修畢本系系訂必修學分。')
  })
})
