import type { AllianceSchool, Category, Course, Program, RequiredCourse } from './types.js'
import type { ParsedCourse } from './parser.js'
import { COMM_COURSES, FRESHMAN_COURSES } from './generalCourses.js'
import { onlineCourseOf } from './onlineCourses.js'

/** 識別碼前三碼即開課單位代碼，格式不一但位置固定。 */
export function deptPrefixOf(identifier?: string): string {
  return identifier ? identifier.slice(0, 3).toUpperCase() : ''
}

const WITHDRAWN = '停修'
// 共同必修有時掛在其他單位的識別碼下（共教中心開的健康體適能、各系自開的大一英文班），只能靠課名認
const PE_NAME = /健康體適能|專項運動|專項體育/
const FOREIGN_NAME = /^(英文\s*[(（]|英文[一二]|大一英文|大一外文)/
const COMM = new Set(COMM_COURSES.map(([id]) => id))
const FRESHMAN_IDS = new Set(FRESHMAN_COURSES.map(([id]) => id))
const squashId = (s?: string) => (s ?? '').replace(/\s+/g, '').toUpperCase()

/**
 * 溝通表達與職涯發展課程（原基本能力課程）。成績單的通識領域欄標示為 B，
 * 沒有標示時以課程網歷年開課清單的識別碼辨認。
 */
export function isCommCourse(course: ParsedCourse): boolean {
  return course.genEdDomain === 'B' || COMM.has(squashId(course.identifier))
}

/**
 * 共同教育中心的新生專題、新生講座。系上自己開、課名含「新生專題」的課（如「資管新生專題」）不算，
 * 所以只認清單上的識別碼，或課名以「新生專題」「新生講座」開頭的課。
 */
export function freshmanKind(course: ParsedCourse): 'seminar' | 'lecture' | undefined {
  const listed = FRESHMAN_IDS.has(squashId(course.identifier))
  const named = /^新生(專題|講座)/.test(course.name)
  if (!listed && !named) return undefined
  return course.name.includes('講座') ? 'lecture' : 'seminar'
}
/**
 * 不及格沒有拿到學分。
 *
 * 台大的等第只有 A+ 到 F 與 X（《學生成績評量辦法》附表一），沒有 D、E。
 * D、E 來自臺大系統跨校課程：臺師大沒有 F，不及格記成 D（50–59）或 E（1–49）。
 * 台大、臺師大、臺科大的大學部及格標準都是 C-，所以 D 與 E 都不及格。
 */
const FAILED = new Set(['F', 'X', 'D', 'E', '不通過'])

/** 學程的本系前綴，可用逗號列出多個（系與所常分屬不同前綴）。 */
export function deptPrefixesOf(program: Program): string[] {
  return program.deptPrefix.split(/[,，\s]+/).map((p) => p.trim().toUpperCase()).filter(Boolean)
}

/**
 * 台大識別碼慣例：大學部第二碼為 0，同系研究所為 2（資管 705／725、資工 902／922）。
 * 研究所開的課也是本系開授，計入系內選修。
 */
export function withGraduatePrefix(prefix: string): string {
  return /^\d0\d$/.test(prefix) ? `${prefix},${prefix[0]}2${prefix[2]}` : prefix
}

const squash = (s?: string) => (s ?? '').replace(/\s+/g, '').toUpperCase()

/**
 * 課名比對前先正規化。臺師大的跨校課程在臺大的課名會多「（教）」這個師培標記
 * （課架表寫「教學原理」、臺大寫「教學原理（教）」），去掉才對得上。
 *
 * 只砍白名單內的標記：課名後綴多半是真的在分課（中國通史（上古）／（中古）、
 * 微積分（甲）／（乙）、普通物理（上）／（下）），一律砍掉會把不同課合成一門。
 */
const COURSE_NAME_TAG = /[（(](?:教|師培)[）)]$/
/**
 * 異體字與全半形：法規常寫「台灣史一」，成績單與課程網寫「臺灣史一」；
 * 「生物化學乙（上）」與「生物化學乙上」也是同一門。不統一就永遠對不上。
 */
const normalizeVariants = (name: string) =>
  name
    .replace(/台/g, '臺')
    .replace(/[（(]([上下一二三四五六七八九十甲乙丙ⅠⅡⅢⅣ])[）)]/g, '$1')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))

const normalizeName = (name: string) =>
  normalizeVariants(name.replace(/\s+/g, '').replace(COURSE_NAME_TAG, ''))

/** 這門課是否滿足某一門系訂必修。認可範圍不限本系時，他系開的同名課也算。 */
export function matchesRequired(course: ParsedCourse, r: RequiredCourse): boolean {
  const code = squash(course.code)
  const identifier = squash(course.identifier)
  return (code !== '' && squash(r.code) === code) ||
    (identifier !== '' && squash(r.identifier) === identifier) ||
    (!r.scope.includes('限本系') && normalizeName(r.name) === normalizeName(course.name))
}

/**
 * 同 matchesRequired，但先依課號、識別碼、課名建索引，給一整份清單逐項比對時用。
 * 回傳的課依原本順序排列。
 */
export function requiredMatcher<T extends ParsedCourse>(courses: T[]): (r: RequiredCourse) => T[] {
  const order = new Map(courses.map((c, i) => [c, i]))
  const index = (key: (c: T) => string) => {
    const map = new Map<string, T[]>()
    for (const c of courses) {
      const k = key(c)
      if (k !== '') map.set(k, [...(map.get(k) ?? []), c])
    }
    return map
  }
  const byCode = index((c) => squash(c.code))
  const byIdentifier = index((c) => squash(c.identifier))
  const byName = index((c) => normalizeName(c.name))
  return (r) => {
    const found = new Set([
      ...(byCode.get(squash(r.code)) ?? []),
      ...(byIdentifier.get(squash(r.identifier)) ?? []),
      ...(r.scope.includes('限本系') ? [] : byName.get(normalizeName(r.name)) ?? []),
    ])
    return [...found].sort((a, b) => order.get(a)! - order.get(b)!)
  }
}

/** 臺大暑期班識別碼：大寫字母接五位數字，以 SC 開頭（SCN 20440） */
const SUMMER = /^SC[A-Z]{1,2}\d{5}$/

/** 臺大系統跨校課程識別碼：TA 臺師大、TB 臺科大，共九碼 */
const ALLIANCE = /^T([AB])[0-9A-Z]{7}$/

export function isSummerSession(course: ParsedCourse): boolean {
  return SUMMER.test(squashId(course.identifier))
}

/**
 * 這門課是臺灣大學系統哪一校開的（臺師大、臺科大），不是跨校課程時回傳 undefined。
 * 依臺大校際選課規定：通識由共同教育中心認列、體育認列選修體育、軍訓不計入，
 * 其餘是否計入畢業學分由所屬系所審核。
 */
export function allianceSchoolOf(course: ParsedCourse): AllianceSchool | undefined {
  const m = ALLIANCE.exec(squashId(course.identifier))
  return m ? (m[1] === 'A' ? '臺師大' : '臺科大') : undefined
}

export function isCrossSchool(course: ParsedCourse): boolean {
  return allianceSchoolOf(course) !== undefined
}

/** 這門課是否屬於某個跨校雙主修／輔系：看識別碼的學校代碼。 */
export function isCrossSchoolProgramCourse(course: ParsedCourse, program: Program): boolean {
  return program.crossSchool !== undefined && allianceSchoolOf(course) === program.crossSchool
}

export function isRequiredCourse(course: ParsedCourse, program: Program): boolean {
  // 跨校學程的科目表只有課名，不先確認是不是該校開的，本校的同名課（統計學、經濟學）會被當成必修
  if (program.crossSchool !== undefined && !isCrossSchoolProgramCourse(course, program)) return false
  return (program.requiredCourses ?? []).some((r) => matchesRequired(course, r))
}

/**
 * 本系開的一般通識課（無星號），而且系上沒寫明怎麼採計。依通識課程注意事項「畢業學系所開授之課程，
 * 不得採計為通識課程學分」；系上備註寫明計入或不計入選修時 classify 直接處理，
 * 沒寫時工具先算通識、由介面提醒使用者確認。
 */
export function isOwnDeptGenEd(course: ParsedCourse, program: Program): boolean {
  const online = onlineCourseOf(course)
  const domain = course.genEdDomain ?? online?.domain
  return program.creditRules?.ownGenEdToElective === undefined &&
    !!domain && !domain.endsWith('*') &&
    deptPrefixesOf(program).includes(online?.deptPrefix ?? deptPrefixOf(course.identifier))
}

/** 需要看整份成績單才知道的資訊，由 reclassifyAll 提供 */
export type ClassifyContext = {
  halfYear?: boolean
  /** 線上課程的同名課在校內已經修過，依要點第六點不得採計 */
  duplicateOnline?: boolean
  /** 同一門課重複修習且都及格，較早的那次不重複計入學分 */
  repeated?: boolean
}

export function classify(course: ParsedCourse, program: Program, context: ClassifyContext = {}): Category {
  // 線上採計課程的通識領域與開課學系來自數位學習中心的清單，成績單上不一定有這兩欄
  const online = onlineCourseOf(course)
  const prefix = online?.deptPrefix ?? deptPrefixOf(course.identifier)
  const genEdDomain = course.genEdDomain ?? online?.domain
  const code = course.code ?? ''
  // 跨校學程：清單是一份可選範圍（pick）時，清單外的課不算，不然同校別系、通識都會被掃進來；
  // 清單只列必修、其餘由該系課程自由補足（all），或根本沒有清單時，才退回以學校判斷。
  const crossListIsMenu = (program.requiredCourses ?? []).length > 0 && program.requiredMode !== 'all'
  const ownDept = program.crossSchool !== undefined
    ? isCrossSchoolProgramCourse(course, program) && !crossListIsMenu
    : deptPrefixesOf(program).includes(prefix)

  if (course.grade === WITHDRAWN) return '不計入'
  if (course.grade && FAILED.has(course.grade)) return '不計入'
  const rules = program.creditRules ?? {}
  if (context.halfYear && rules.halfYearCounts === false) return '不計入'
  // 重修：同一門課只計一次學分，留最後修的那次
  if (context.repeated) return '不計入'
  // 入學後已修過同名課程者，線上課程不得辦理採計
  if (online && context.duplicateOnline) return '不計入'
  if (isRequiredCourse(course, program)) return '系訂必修'
  // 有星號的是「經認可為通識的專業課」，本系開授者不得採計通識，但可計入系內選修
  if (genEdDomain?.endsWith('*') && ownDept) return '限本系選修'
  // 本系開的一般通識不得採計通識；系上寫明是否計入選修
  if (genEdDomain && ownDept && rules.ownGenEdToElective !== undefined) {
    return rules.ownGenEdToElective ? '限本系選修' : '不計入'
  }
  // 線上課程只能採計通識或選修，本系開授時不得計通識
  if (online && ownDept) return '限本系選修'
  // 體育的班次可能是 A1、A2，會被讀成通識領域，所以先認體育
  if (prefix === '002' || code.startsWith('PE') || PE_NAME.test(course.name)) return '體育'
  if (genEdDomain) return '通識'
  // 新生專題、新生講座是否納入畢業學分由各系決定；擇一計入在 engine 處理
  const freshman = freshmanKind(course)
  if (freshman && rules.freshman) {
    const counts = rules.freshman === 'both' || rules.freshman === 'one' || rules.freshman === freshman
    if (!counts) return '不計入'
  }
  if (prefix === '101' || code.startsWith('CHIN')) return '國文'
  if (prefix === '102' || code.startsWith('FL') || FOREIGN_NAME.test(course.name)) return '外文'
  // 服務學習自 114 學年度起不計入畢業總學分。115 起入學者可計選修至多 2 學分，
  // 但那取決於入學年度，工具不猜 —— 由使用者手動覆寫。
  if (code.startsWith('StuAct') || course.name.includes('服務學習')) return '不計入'
  // 溝通表達與職涯發展課程可充抵通識（上限在 engine）；畢業學系開授者不得採計，改算系內選修
  if (isCommCourse(course) && !ownDept) return '通識'
  // 成績單沒有必選修欄位。猜錯必修會讓使用者誤以為已達標，
  // 代價高於猜錯選修，因此保守預設為選修，由使用者勾選必修。
  if (ownDept) return '限本系選修'
  return '一般選修'
}

/**
 * 為某一學程填上歸類。已覆寫（overridden）的課保留使用者的判斷，
 * 因為抵免屬系辦裁量，自動規則永遠猜不到。
 */
export function applyClassification(course: Course, program: Program, context: ClassifyContext = {}): Course {
  const existing = course.assignments.find((a) => a.programId === program.id)
  if (existing && course.overridden) return course

  const others = course.assignments.filter((a) => a.programId !== program.id)
  return {
    ...course,
    assignments: [...others, { programId: program.id, category: classify(course, program, context) }],
  }
}
