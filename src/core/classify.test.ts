import { describe, it, expect } from 'vitest'
import { allianceSchoolOf, classify, deptPrefixOf, applyClassification, isCrossSchool, isOwnDeptGenEd, isSummerSession, withGraduatePrefix } from './classify.js'
import type { Course, Program } from './types.js'
import type { ParsedCourse } from './parser.js'

const program: Program = {
  id: 'p1',
  kind: '主修',
  name: '測試系',
  deptPrefix: '900',
  requirements: {},
}

const course = (over: Partial<ParsedCourse>): ParsedCourse => ({
  name: 'x', credits: 3, semester: '114-1', ...over,
})

describe('deptPrefixOf', () => {
  it('不論識別碼格式一律取前三碼', () => {
    expect(deptPrefixOf('900 10200')).toBe('900')
    expect(deptPrefixOf('705E22200')).toBe('705')
    expect(deptPrefixOf('H01 02000')).toBe('H01')
    expect(deptPrefixOf(undefined)).toBe('')
  })
})

describe('classify', () => {
  it('停修優先於一切', () => {
    const c = course({ identifier: '900 10100', grade: '停修' })
    expect(classify(c, program)).toBe('不計入')
  })

  it('有通識領域就是通識', () => {
    expect(classify(course({ identifier: 'H01 02000', genEdDomain: 'A1' }), program)).toBe('通識')
  })

  it('依識別碼認出國文、外文、體育', () => {
    expect(classify(course({ identifier: '101 80100' }), program)).toBe('國文')
    expect(classify(course({ identifier: '102 83300' }), program)).toBe('外文')
    expect(classify(course({ identifier: '002 50010' }), program)).toBe('體育')
  })

  it('依課號前綴認出國文、外文、體育', () => {
    expect(classify(course({ code: 'CHIN8014' }), program)).toBe('國文')
    expect(classify(course({ code: 'FL1007' }), program)).toBe('外文')
    expect(classify(course({ code: 'PE1003' }), program)).toBe('體育')
  })

  it('本系課保守預設為限本系選修', () => {
    expect(classify(course({ identifier: '900 10100' }), program)).toBe('限本系選修')
  })

  it('外系課為一般選修', () => {
    expect(classify(course({ identifier: '666 30100' }), program)).toBe('一般選修')
  })

  it('服務學習預設不計入', () => {
    expect(classify(course({ code: 'StuAct0009', identifier: '005 061H0' }), program)).toBe('不計入')
    expect(classify(course({ name: '服務學習甲', identifier: '106 001A0' }), program)).toBe('不計入')
  })
})

describe('applyClassification', () => {
  const base = (over: Partial<Course>): Course => ({
    id: 'c1', name: 'x', credits: 3, semester: '114-1',
    assignments: [], overridden: false, ...over,
  })

  it('未覆寫的課會被自動歸類', () => {
    const result = applyClassification(base({ identifier: '900 10100' }), program)
    expect(result.assignments).toEqual([{ programId: 'p1', category: '限本系選修' }])
  })

  it('已覆寫的課不被自動規則蓋掉', () => {
    // 抵免案例：課名不同但系辦核可算必修，使用者手動改過
    const manual = base({
      identifier: '900 10100',
      overridden: true,
      assignments: [{ programId: 'p1', category: '系訂必修' }],
    })
    expect(applyClassification(manual, program).assignments)
      .toEqual([{ programId: 'p1', category: '系訂必修' }])
  })

  it('已覆寫的課在其他學程仍會被自動歸類', () => {
    const other: Program = { ...program, id: 'p2', deptPrefix: '666' }
    const manual = base({
      identifier: '666 30100',
      overridden: true,
      assignments: [{ programId: 'p1', category: '系訂必修' }],
    })
    const result = applyClassification(manual, other)
    expect(result.assignments).toContainEqual({ programId: 'p1', category: '系訂必修' })
    expect(result.assignments).toContainEqual({ programId: 'p2', category: '限本系選修' })
  })
})

describe('不及格', () => {
  it('F、X、不通過的課不計入', () => {
    for (const grade of ['F', 'X', '不通過']) {
      expect(classify(course({ identifier: '900 10100', grade }), program)).toBe('不計入')
    }
  })

  it('通過仍照常歸類', () => {
    expect(classify(course({ identifier: '900 10100', grade: '通過' }), program)).toBe('限本系選修')
  })
})

describe('系訂必修清單', () => {
  const withList: Program = {
    ...program,
    deptPrefix: '900,925',
    requiredCourses: [
      { code: 'AAA1003', identifier: '900 10300', name: '本系核心一', credits: 3, scope: '限本系課程' },
      { code: 'MATH4006', identifier: '201 49810', name: '微積分1', credits: 2, scope: '不限本院(系)課程' },
    ],
  }

  it('課號或識別碼符合清單就是系訂必修', () => {
    expect(classify(course({ code: 'AAA1003', identifier: '900 10300' }), withList)).toBe('系訂必修')
    expect(classify(course({ code: 'MATH4006', identifier: '201 49810' }), withList)).toBe('系訂必修')
  })

  it('識別碼空格不同也認得', () => {
    expect(classify(course({ code: 'X', identifier: '90010300' }), withList)).toBe('系訂必修')
  })

  it('認可範圍不限本系時，他系同名課也算', () => {
    expect(classify(course({ code: 'MATH4106', identifier: '221 U1510', name: '微積分1' }), withList)).toBe('系訂必修')
  })

  it('限本系課程的必修，他系同名課不算', () => {
    expect(classify(course({ code: 'BBB1003', identifier: '666 10300', name: '本系核心一' }), withList)).toBe('一般選修')
  })

  it('必修清單優先於通識領域', () => {
    expect(classify(course({ code: 'AAA1003', identifier: '900 10300', genEdDomain: 'A8*' }), withList)).toBe('系訂必修')
  })

  it('多個本系前綴都算系內選修', () => {
    expect(classify(course({ identifier: '925 U0100' }), withList)).toBe('限本系選修')
  })
})

describe('系上開的通識課', () => {
  it('沒有星號的通識，即使是本系開的仍算通識', () => {
    expect(classify(course({ identifier: '900 00100', genEdDomain: 'A5' }), program)).toBe('通識')
  })

  it('有星號的專業通識課若為本系開授，不得採計通識，改算系內選修', () => {
    expect(classify(course({ identifier: '900 20100', genEdDomain: 'A5*' }), program)).toBe('限本系選修')
  })

  it('他系開的專業通識課照常算通識', () => {
    expect(classify(course({ identifier: '666 20100', genEdDomain: 'A5*' }), program)).toBe('通識')
  })

  it('isOwnDeptGenEd 標出需要使用者確認的課', () => {
    expect(isOwnDeptGenEd(course({ identifier: '900 00100', genEdDomain: 'A5' }), program)).toBe(true)
    expect(isOwnDeptGenEd(course({ identifier: '666 00100', genEdDomain: 'A5' }), program)).toBe(false)
    // 有星號的已經確定改算系內選修，不需要再問
    expect(isOwnDeptGenEd(course({ identifier: '900 20100', genEdDomain: 'A5*' }), program)).toBe(false)
  })
})

describe('withGraduatePrefix', () => {
  it('大學部前綴補上同系研究所（第二碼 0 → 2）', () => {
    expect(withGraduatePrefix('705')).toBe('705,725')
    expect(withGraduatePrefix('902')).toBe('902,922')
  })

  it('不符合慣例的前綴原樣保留', () => {
    expect(withGraduatePrefix('H01')).toBe('H01')
    expect(withGraduatePrefix('725')).toBe('725')
  })
})

describe('識別碼不是體育室或外文系開的共同必修', () => {
  it('健康體適能、專項運動依課名認成體育', () => {
    expect(classify(course({ identifier: 'H01 99900', name: '健康體適能' }), program)).toBe('體育')
    expect(classify(course({ identifier: 'H01 99901', name: '專項運動：羽球' }), program)).toBe('體育')
  })

  it('掛在本系的大一英文班仍算外文', () => {
    expect(classify(course({ identifier: '900 13200', name: '英文(附一小時英聽)二' }), program)).toBe('外文')
    expect(classify(course({ identifier: '900 13201', name: '大一英文一' }), program)).toBe('外文')
  })

  it('一般含「英文」的專業課不受影響', () => {
    expect(classify(course({ identifier: '900 50100', name: '商用英文寫作' }), program)).toBe('限本系選修')
  })
})

describe('classify：依各系規定處理本系通識與新生課程', () => {
  const own = course({ identifier: '900 10100', genEdDomain: 'A5' })

  it('本系開的通識依系上規定計入系內選修或不計入', () => {
    expect(classify(own, { ...program, creditRules: { ownGenEdToElective: true } })).toBe('限本系選修')
    expect(classify(own, { ...program, creditRules: { ownGenEdToElective: false } })).toBe('不計入')
  })

  it('系上規定明確時不再提醒確認；沒有規定時維持先算通識並提醒', () => {
    expect(isOwnDeptGenEd(own, { ...program, creditRules: { ownGenEdToElective: false } })).toBe(false)
    expect(classify(own, program)).toBe('通識')
    expect(isOwnDeptGenEd(own, program)).toBe(true)
  })

  it('新生專題、新生講座依系上規定不計入', () => {
    const seminar = course({ identifier: 'H02 10100', name: '新生專題' })
    const lecture = course({ identifier: 'H02 20090', name: '新生講座-活出精彩' })
    const none = { ...program, creditRules: { freshman: 'none' as const } }
    const onlySeminar = { ...program, creditRules: { freshman: 'seminar' as const } }
    expect(classify(seminar, none)).toBe('不計入')
    expect(classify(lecture, onlySeminar)).toBe('不計入')
    expect(classify(seminar, onlySeminar)).toBe('一般選修')
    expect(classify(seminar, program)).toBe('一般選修')
  })
})

describe('classify：溝通表達課程、系上自開的新生專題、全年課只修半年', () => {
  it('溝通表達與職涯發展課程（原基本能力課程）算通識，本系開的算系內選修', () => {
    expect(classify(course({ identifier: 'Q01 U0510', name: '框架外的思考:五分鐘英文講台' }), program)).toBe('通識')
    expect(classify(course({ identifier: 'Q01 U0510', name: '框架外的思考:五分鐘英文講台' }), { ...program, deptPrefix: 'Q01' })).toBe('限本系選修')
  })

  it('系上自己開、課名含「新生專題」的課不當成共同教育中心的新生專題', () => {
    const own = course({ identifier: '900 10090', name: '編造系新生專題' })
    expect(classify(own, { ...program, creditRules: { freshman: 'none' } })).toBe('限本系選修')
  })

  it('全年課只修半年，系上規定不計入時歸為不計入', () => {
    const half = course({ identifier: '900 20010', name: '編造學上', grade: 'A' })
    expect(classify(half, { ...program, creditRules: { halfYearCounts: false } }, { halfYear: true })).toBe('不計入')
    expect(classify(half, { ...program, creditRules: { halfYearCounts: true } }, { halfYear: true })).toBe('限本系選修')
  })
})

describe('classify：體育課不會被當成通識', () => {
  it('專項體育的班次（如 A1）被讀成通識領域時，仍歸為體育', () => {
    expect(classify(course({ code: 'PE2001', identifier: 'H02 10200', genEdDomain: 'A1', name: '專項體育：羽球' }), program)).toBe('體育')
    expect(classify(course({ identifier: 'H02 10200', genEdDomain: 'A2', name: '專項體育：籃球' }), program)).toBe('體育')
  })
})

describe('classify：線上課程學分採計', () => {
  const online = (over: Partial<ParsedCourse> = {}) =>
    course({ identifier: 'N0100600', name: '用 Python 做商管程式設計', credits: 2, grade: '通過', ...over })

  it('成績單沒有通識領域欄時，依清單認定為通識', () => {
    expect(classify(online(), program)).toBe('通識')
  })

  it('畢業學系開授的線上課程不得採計通識，依系上規定計入系內選修或不計入', () => {
    const im = { ...program, deptPrefix: '705' }
    expect(classify(online(), { ...im, creditRules: { ownGenEdToElective: true } })).toBe('限本系選修')
    expect(classify(online(), { ...im, creditRules: { ownGenEdToElective: false } })).toBe('不計入')
  })

  it('入學後已修過同名課程時不得採計', () => {
    expect(classify(online(), program, { duplicateOnline: true })).toBe('不計入')
  })
})

describe('classify：溝通表達課程與臺大系統跨校課程', () => {
  it('通識領域 B 依規定算通識', () => {
    expect(classify(course({ identifier: 'Z00 U0230', genEdDomain: 'B', name: '設計你的人生' }), program)).toBe('通識')
  })

  it('跨校課程沒有通識領域時算一般選修（是否計入畢業學分由系所審核）', () => {
    const c = course({ identifier: 'TBFB36027', code: 'TB10310647', name: '基礎理財規劃實務' })
    expect(classify(c, program)).toBe('一般選修')
    expect(isCrossSchool(c)).toBe(true)
    expect(isCrossSchool(course({ identifier: '705 10300', name: '程式設計' }))).toBe(false)
  })
})

describe('臺大系統跨校課程', () => {
  it('依識別碼開頭分辨開課學校', () => {
    expect(allianceSchoolOf(course({ identifier: 'TA01UG004' }))).toBe('臺師大')
    expect(allianceSchoolOf(course({ identifier: 'TAAEC8015' }))).toBe('臺師大')
    expect(allianceSchoolOf(course({ identifier: 'TBFB36027' }))).toBe('臺科大')
    // 暑期班與一般臺大課程不是跨校課程
    expect(allianceSchoolOf(course({ identifier: 'SCN 20440' }))).toBeUndefined()
    expect(allianceSchoolOf(course({ identifier: '705 10300' }))).toBeUndefined()
    expect(isCrossSchool(course({ identifier: 'TA0 1UG006' }))).toBe(true)
    expect(isSummerSession(course({ identifier: 'SCN 20440' }))).toBe(true)
  })

  it('跨校輔系以開課學校認本系的課', () => {
    const minor: Program = { id: 'm1', kind: '輔系', name: '臺師大教育學系', deptPrefix: '', crossSchool: '臺師大', requirements: { total: 20 } }
    expect(classify(course({ identifier: 'TAAEC8015', grade: 'A' }), minor)).toBe('限本系選修')
    // 臺科大的課不屬於臺師大輔系
    expect(classify(course({ identifier: 'TBFB36027', grade: 'A' }), minor)).toBe('一般選修')
    // 本校的課也不屬於跨校輔系
    expect(classify(course({ identifier: '705 10300', grade: 'A' }), minor)).toBe('一般選修')
  })

  it('跨校課程的通識仍算通識，不會被算成輔系的課', () => {
    const minor: Program = { id: 'm1', kind: '輔系', name: '臺師大教育學系', deptPrefix: '', crossSchool: '臺師大', requirements: { total: 20 } }
    expect(classify(course({ identifier: 'TA01UG004', genEdDomain: 'A1', grade: 'A' }), minor)).toBe('通識')
  })
})

describe('跨校課名的後綴', () => {
  const minor: Program = {
    id: 'm1', kind: '輔系', name: '臺師大教育學系', deptPrefix: '', crossSchool: '臺師大',
    requirements: { total: 28 },
    requiredMode: 'pick',
    requiredCourses: [
      { code: '', identifier: '', name: '教學原理', credits: 2, scope: '不限本院(系)課程' },
      { code: '', identifier: '', name: '教育統計學（一）', credits: 2, scope: '不限本院(系)課程' },
    ],
  }

  it('臺大那邊多出來的「（教）」不影響比對', () => {
    expect(classify(course({ name: '教學原理（教）', identifier: 'TA00UE005', grade: 'A' }), minor)).toBe('系訂必修')
  })

  it('「（一）」「（二）」是不同課，不會被混為一談', () => {
    expect(classify(course({ name: '教育統計學（一）', identifier: 'TA00UE006', grade: 'A' }), minor)).toBe('系訂必修')
    expect(classify(course({ name: '教育統計學（二）', identifier: 'TA00UE007', grade: 'A' }), minor)).toBe('一般選修')
  })
})

describe('MAGI 審查抓到的缺陷', () => {
  it('課名後綴只拿掉師培標記，不會把分課的後綴也砍掉', () => {
    const program: Program = {
      id: 'p9', kind: '輔系', name: '臺師大歷史學系', deptPrefix: '', crossSchool: '臺師大',
      requirements: { total: 24 },
      requiredMode: 'pick',
      requiredCourses: [
        { code: '', identifier: '', name: '中國通史（上古）', credits: 2, scope: '不限本院(系)課程' },
      ],
    }
    // 臺大那邊多出來的師培標記要忽略
    const teaching: Program = {
      ...program,
      requiredCourses: [{ code: '', identifier: '', name: '教學原理', credits: 2, scope: '不限本院(系)課程' }],
    }
    expect(classify(course({ name: '教學原理（教）', identifier: 'TA00UE005', grade: 'A' }), teaching)).toBe('系訂必修')
    // 中國通史的四個斷代是不同課，不能混為一談
    expect(classify(course({ name: '中國通史（上古）', identifier: 'TA01UG001', grade: 'A' }), program)).toBe('系訂必修')
    expect(classify(course({ name: '中國通史（中古）', identifier: 'TA01UG002', grade: 'A' }), program)).toBe('一般選修')
    expect(classify(course({ name: '中國通史（近現代）', identifier: 'TA01UG003', grade: 'A' }), program)).toBe('一般選修')
    // 微積分甲乙、普物上下同理
    const calc: Program = {
      ...program,
      requiredCourses: [{ code: '', identifier: '', name: '微積分（甲）', credits: 3, scope: '不限本院(系)課程' }],
    }
    expect(classify(course({ name: '微積分（乙）', identifier: 'TA01UG004', grade: 'A' }), calc)).toBe('一般選修')
  })
})

describe('課名的異體字與全半形', () => {
  const program = (name: string): Program => ({
    id: 'p1', kind: '主修', name: '測試', deptPrefix: '999',
    requirements: {}, requiredMode: 'pick',
    requiredCourses: [{ code: '', identifier: '', name, credits: 3, scope: '不限本院(系)課程' }],
  })

  it('法規寫「台」、成績單寫「臺」也對得上', () => {
    expect(classify(course({ name: '臺灣史一', identifier: '103 20100', grade: 'A' }), program('台灣史一')))
      .toBe('系訂必修')
  })

  it('「乙（上）」與「乙上」是同一門', () => {
    expect(classify(course({ name: '生物化學乙上', identifier: 'B01 20100', grade: 'A' }), program('生物化學乙（上）')))
      .toBe('系訂必修')
  })

  it('「（一）」「（二）」仍然是不同課', () => {
    expect(classify(course({ name: '微積分（二）', identifier: '201 10100', grade: 'A' }), program('微積分（一）')))
      .toBe('一般選修')
  })

  it('「中國通史（上古）」不會跟「（中古）」混在一起', () => {
    expect(classify(course({ name: '中國通史（中古）', identifier: '103 20200', grade: 'A' }), program('中國通史（上古）')))
      .toBe('一般選修')
  })
})

describe('跨校的 D、E 等第', () => {
  // 台大沒有 D、E；臺師大沒有 F，不及格記成 D（50–59）或 E（1–49）。
  // 三校的大學部及格標準都是 C-，所以兩者都不計入學分。
  it.each(['D', 'E'])('%s 不計入畢業學分，與 GPA 的零學分一致', (grade) => {
    expect(classify(course({ name: '某課', identifier: 'TA01UG004', credits: 3, grade }), program))
      .toBe('不計入')
  })
})
