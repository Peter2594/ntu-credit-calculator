import { useState } from 'react'
import type { Evaluation } from '../../core/engine'
import { isMainDegree, type Category, type Course, type Program } from '../../core/types'
import { isPlanned } from '../constants'

export type Tone = 'major' | 'in' | 'out' | 'elective' | 'common' | 'pe'

/** 說明收進圖示，滑鼠移上或聚焦時才顯示，版面保持乾淨。 */
export function Info({ text }: { text: string }) {
  return (
    <span className="info" tabIndex={0} role="img" aria-label={text} data-tip={text}>
      i
    </span>
  )
}

function Delta({ value }: { value?: number }) {
  if (value === undefined || value === 0) return null
  return <span className={value > 0 ? 'delta up' : 'delta down'}>{value > 0 ? `+${value}` : value}</span>
}

type TileProps = {
  label: string
  tone: Tone
  value: number
  required?: number
  delta?: number
  info?: string
  /** 有課程清單時整塊可以點開，看看哪些課被歸到這一類 */
  open?: boolean
  onToggle?(): void
}

export function StatTile({ label, tone, value, required, delta, info, open, onToggle }: TileProps) {
  const hasTarget = required !== undefined && required > 0
  const pct = hasTarget ? Math.min(100, (value / required) * 100) : 0
  const gap = hasTarget ? Math.max(0, required - value) : 0

  const Wrapper = onToggle ? 'button' : 'div'
  return (
    <Wrapper
      className={`tile tone-${tone}${gap > 0 ? ' short' : ''}${onToggle ? ' clickable' : ''}${open ? ' open' : ''}`}
      {...(onToggle ? { type: 'button' as const, onClick: onToggle, 'aria-expanded': !!open } : {})}
    >
      <div className="tile-head">
        <span className="tile-label">
          {label}
          {info && <Info text={info} />}
          {onToggle && <span className="tile-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>}
        </span>
      </div>
      <div className="tile-value">
        <strong>{value}</strong>
        {hasTarget && <span className="of">/ {required}</span>}
        <Delta value={delta} />
        {hasTarget && (gap === 0
          ? <span className="badge ok">達標</span>
          : <span className="badge gap">差 {gap}</span>)}
      </div>
      {hasTarget && (
      <div
        className="bar"
        {...({
          role: 'progressbar',
          'aria-label': label,
          'aria-valuemin': 0,
          'aria-valuemax': required,
          'aria-valuenow': Math.min(value, required),
        })}
      >
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      )}
    </Wrapper>
  )
}

/** 點開方塊後列出被歸到這一類的課，讓使用者確認分類對不對 */
function CourseBreakdown({ label, courses, programId, categories }: {
  label: string
  courses: Course[]
  programId: string
  categories: Category[]
}) {
  const rows = courses
    .filter((c) => c.assignments.some((a) => a.programId === programId && categories.includes(a.category)))
    .sort((a, b) => a.semester.localeCompare(b.semester) || a.name.localeCompare(b.name))
  const credits = rows.reduce((s, c) => s + c.credits, 0)

  return (
    <div className="breakdown card stack-xs">
      <div className="row between wrap">
        <strong>{label}</strong>
        <span className="muted small">{rows.length} 門 · {credits} 學分</span>
      </div>
      {rows.length === 0 ? (
        <p className="muted small">沒有課程歸在這一類。</p>
      ) : (
        <div className="table-wrap">
          <table className="table compact">
            <thead>
              <tr><th>學期</th><th>課名</th><th className="num">學分</th><th>分類</th><th>成績</th></tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.semester}</td>
                  <td>{c.name}</td>
                  <td className="num">{c.credits}</td>
                  <td>{c.assignments.find((a) => a.programId === programId)?.category}</td>
                  <td>{isPlanned(c) ? '計畫中' : c.grade}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Ring({ value, total }: { value: number; total?: number }) {
  const r = 52
  const circumference = 2 * Math.PI * r
  const pct = total ? Math.min(1, value / total) : 0
  return (
    <svg className="ring" viewBox="0 0 120 120" aria-hidden="true">
      <circle className="ring-track" cx="60" cy="60" r={r} />
      <circle
        className="ring-fill"
        cx="60" cy="60" r={r}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - pct)}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" className="ring-pct">{Math.round(pct * 100)}%</text>
      <text x="60" y="78" className="ring-sub">完成</text>
    </svg>
  )
}

/** MAGI 面板：梯形紅底、琥珀描邊，點開看這一類有哪些課。 */
function Sage({ shape, code, label, value, required, delta, open, onToggle }: {
  shape: 'top' | 'left' | 'right'
  code: string
  label: string
  value: number
  required?: number
  delta?: number
  open?: boolean
  onToggle?(): void
}) {
  const gap = required !== undefined && required > 0 ? Math.max(0, required - value) : 0
  const Wrapper = onToggle ? 'button' : 'div'
  return (
    <Wrapper
      className={`sage sage-${shape}${gap > 0 ? ' short' : ''}${onToggle ? ' clickable' : ''}${open ? ' open' : ''}`}
      {...(onToggle ? { type: 'button' as const, onClick: onToggle, 'aria-expanded': !!open } : {})}
    >
      <span className="sage-in">
        <span className="sage-code">{code}</span>
        <span className="sage-label">
          {label}
          {onToggle && <span className="sage-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>}
        </span>
        <span className="sage-value">
          <strong>{value}</strong>
          {required !== undefined && required > 0 && <span className="of">／ {required}</span>}
          <Delta value={delta} />
        </span>
        {required !== undefined && required > 0 && (
          <span className={gap > 0 ? 'sage-state' : 'sage-state ok'}>{gap > 0 ? `差 ${gap}` : '達標'}</span>
        )}
      </span>
    </Wrapper>
  )
}

/** 技術讀數：規定是哪一年的、資料什麼時候抓的，學生要能看出自己看的是哪一版。 */
function Readout({ program, mode }: { program: Program; mode: string }) {
  const s = program.source
  const req = program.requirements
  return (
    <div className="readout">
      {s?.deptCode && <div><i>DEPT</i>{s.deptCode} {program.name}</div>}
      {/* TOTAL 不能掛在 YEAR 那行：沒有 year 的學程就看不到畢業總學分 */}
      {s?.year && <div><i>YEAR</i>{s.year}</div>}
      {req.total !== undefined && <div><i>TOTAL</i>{req.total}CR</div>}
      {s?.fetchedAt && <div><i>FETCHED</i>{s.fetchedAt.slice(0, 10)}</div>}
      <div><i>MODE</i>{mode}</div>
    </div>
  )
}

/** 各系指定的通識領域不一樣，原本只藏在滑鼠提示裡，手機看不到。 */
function DomainRow({ genEd, gap }: { genEd: NonNullable<Evaluation['genEd']>; gap: number }) {
  const covered = new Set(genEd.covered)
  return (
    <div className="domains">
      <div className="domains-head">
        <b>指定通識領域</b>
        <span>
          須修 {genEd.designated.length} 個領域中的 {genEd.need} 個，已修 {genEd.covered.length} 個
          {gap > 0 && <em>還差 {gap} 個</em>}
        </span>
      </div>
      <div className="domain-chips">
        {genEd.designated.map((d) => (
          <span key={d} className={covered.has(d) ? 'domain on' : 'domain'}>
            <b>{d}</b>
            {covered.has(d) && <i aria-hidden="true">✓</i>}
          </span>
        ))}
      </div>
      {/* 這兩條原本藏在滑鼠提示裡，手機看不到；國際學生會被「還差 N 個」誤導。
          need 已由 engine 依大一國文學分算成 2 或 3，這裡只說明，不要再自己推算。 */}
      <p className="domain-note">
        需要 {genEd.need} 個是因為{genEd.need === 2 ? '大一國文已修 6 學分' : '大一國文未修滿 6 學分'}。
        國際學生不受指定領域限制。
      </p>
    </div>
  )
}

function Segments({ value, total }: { value: number; total: number }) {
  const n = 24
  const on = total > 0 ? Math.round(Math.min(1, value / total) * n) : 0
  return (
    <span className="seg" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <i key={i} className={i < on ? 'on' : undefined} />)}
    </span>
  )
}

/** 一個學程的完整進度，儀表板與試算共用。 */
export function ProgramProgress({ program, result, baseline, courses, mode }: {
  program: Program
  result: Evaluation
  baseline?: Evaluation
  /** 有給課程時，方塊可以點開看哪些課被歸到那一類 */
  courses?: Course[]
  /** 這份數字是怎麼算出來的（有沒有含課表、含試算）。元件自己猜會說謊，由呼叫端給。 */
  mode?: string
}) {
  const [openTile, setOpenTile] = useState<string | null>(null)
  const breakdown = (label: string, categories: Category[]) => courses && {
    open: openTile === label,
    onToggle: () => setOpenTile((x) => (x === label ? null : label)),
    categories,
  }
  const panel = (label: string, categories: Category[]) =>
    courses && openTile === label
      ? <CourseBreakdown label={label} courses={courses} programId={program.id} categories={categories} />
      : null
  const req = program.requirements
  const d = (pick: (e: Evaluation) => number) => (baseline ? pick(result) - pick(baseline) : undefined)
  const lost = result.totalTaken - result.totalCounted
  // 以學程科目數為門檻的學程（半導體學程）顯示科目數，不顯示學分
  const subjects = result.subjects
  const remaining = subjects
    ? Math.max(0, subjects.target - subjects.count)
    : req.total !== undefined ? Math.max(0, req.total - result.totalCounted) : undefined
  const genEdGap = result.gaps.genEdDomains
  const unmetGroups = [
    ...result.gaps.groups.filter((g) => !(subjects && g.startsWith('學程科目'))),
    ...(genEdGap > 0 ? [`通識指定領域（還差 ${genEdGap} 個）`] : []),
  ]
  const outsideCap = req.elective !== undefined && req.electiveInMajor !== undefined
    ? req.elective - req.electiveInMajor
    : undefined

  const isMain = isMainDegree(program)
  // 停修、不及格、服務學習、全年課只修半年等被排除的課，讓使用者也能確認
  const excluded = (courses ?? []).filter((c) =>
    c.assignments.some((a) => a.programId === program.id && a.category === '不計入')).length
  // 主修走 MAGI 版面、不經過這裡，所以只留學程用得到的項目
  const gaps = [{ label: '系訂必修', gap: result.gaps.major }].filter((g) => g.gap > 0)
  // 各類別的缺口在下方每個方塊都會標，這裡只放沒有專屬方塊的規定（模組、指定領域）
  const chips = [
    ...(program.kind === '學程' ? gaps.map((g) => `${g.label} −${g.gap}`) : []),
    ...unmetGroups.map((name) => `${name}未達標`),
  ]

  // 主修走 MAGI 版面：三個主要門檻擺成三角，中間放判定。
  if (isMain) {
    const hasTotal = req.total !== undefined && req.total > 0
    const pct = hasTotal ? Math.min(100, Math.round((result.totalCounted / req.total!) * 100)) : null
    // 體育與系內選修不在 gaps.groups 裡，只看總學分會讓體育還沒修完的人看到大大的「達成」
    // 院學士的模組規定（院基礎必修、院總整課程…）原本整個沒顯示。
    // 通識指定領域不放這裡，下面 DomainRow 已經講得更清楚。
    const moduleGaps = result.gaps.groups.filter((g) => !(subjects && g.startsWith('學程科目')))
    const otherGaps = result.pe.gap + result.gaps.electiveInMajor + result.gaps.major + result.gaps.elective + result.gaps.common
    const done = remaining === 0 && unmetGroups.length === 0 && otherGaps === 0 && !program.unverifiedSubjects
    return (
      <div className="magi">
        <div className="magi-head">
          <Readout program={program} mode={mode ?? '只算已修'} />
          <div className={done ? 'verdict ok' : 'verdict'}>
            <span className="verdict-label">判定</span>
            <strong>{done ? '達成' : remaining !== undefined && remaining > 0 ? '未達' : '保留'}</strong>
            <span className="verdict-note">
              {remaining === undefined ? '尚未填畢業總學分'
                : remaining > 0 ? `還差 ${remaining} 學分`
                : otherGaps > 0 ? '學分夠了，但還有分項沒達到'
                : unmetGroups.length > 0 ? '學分夠了，還有規定沒達到'
                : program.unverifiedSubjects
                  ? <>學分夠了，科目未驗證<Info text={program.unverifiedSubjects} /></>
                  : <>依本工具計算已達標<Info text="這是依公告規定試算的結果，不是畢業資格審查。實際是否通過以系辦與教務處審查為準。" /></>}
            </span>
          </div>
        </div>

        <div className="magi-body">
          <Sage
            shape="top" code="ITEM・01" label="系訂必修"
            value={result.counted.major} required={req.major}
            delta={d((e) => e.counted.major)} {...breakdown('系訂必修', ['系訂必修'])}
          />
          <Sage
            shape="left" code="ITEM・02" label="選修合計"
            value={result.counted.elective} required={req.elective}
            delta={d((e) => e.counted.elective)} {...breakdown('選修合計', ['限本系選修', '一般選修'])}
          />
          <Sage
            shape="right" code="ITEM・03" label="共同＋通識"
            value={result.counted.common} required={req.common}
            delta={d((e) => e.counted.common)}
            {...breakdown('共同＋通識', ['國文', '外文', '通識'])}
          />
          <div className="core">
            <span className="core-pct">{pct === null ? '—' : `${pct}%`}</span>
            <span className="core-sub">COMPLETE</span>
          </div>
          <i className="wire v" aria-hidden="true" />
          <i className="wire l" aria-hidden="true" />
          <i className="wire r" aria-hidden="true" />
        </div>

        <ul className="magi-notes">
          <li>共同＋通識為國文、外文、通識合計。國文最多 6、通識最多 15、兩者合計最多 18。</li>
          <li>溝通表達與職涯發展課程至多充抵通識 6 學分，超出的計入選修。</li>
          <li>線上課程至多採計 6 學分；成績不計入 GPA，畢業學系開授者不得計通識。</li>
          {/* 沒有系內選修門檻的系不要印「至少 0 學分」 */}
          {(req.electiveInMajor ?? 0) > 0 && (
            <li>選修中至少 {req.electiveInMajor} 學分須為本系（含研究所）開的課。</li>
          )}
          <li>體育為必修，但不計入畢業總學分。</li>
        </ul>

        {moduleGaps.length > 0 && (
          <div className="gap-chips">
            {moduleGaps.map((text) => <span key={text} className="gap-chip">{text}未達標</span>)}
          </div>
        )}

        <div className="minors">
          <StatTile
            tone="in" label="系內選修"
            value={result.counted.electiveInMajor} required={req.electiveInMajor}
            delta={d((e) => e.counted.electiveInMajor)}
            info="選修中至少要有這麼多學分是本系（含研究所）開的課"
            {...breakdown('系內選修', ['限本系選修'])}
          />
          <StatTile
            tone="out" label="系外選修"
            value={result.counted.electiveOutside}
            delta={d((e) => e.counted.electiveOutside)}
            info={`${outsideCap !== undefined ? `最多採計 ${outsideCap} 學分。` : ''}含必修抵免餘數與外文超修`}
            {...breakdown('系外選修', ['一般選修'])}
          />
          <StatTile
            tone="pe" label="體育"
            value={result.pe.taken} required={req.pe}
            delta={d((e) => e.pe.taken)}
            info="必修但不計入畢業總學分"
            {...breakdown('體育', ['體育'])}
          />
        </div>

        {panel('系訂必修', ['系訂必修'])}
        {panel('選修合計', ['限本系選修', '一般選修'])}
        {panel('共同＋通識', ['國文', '外文', '通識'])}
        {panel('系內選修', ['限本系選修'])}
        {panel('系外選修', ['一般選修'])}
        {panel('體育', ['體育'])}

        {result.genEd && <DomainRow genEd={result.genEd} gap={genEdGap} />}

        <div className="statusbar">
          <span className="sb-label">
            畢業學分
            {lost > 0 && <Info text={`實修 ${result.totalTaken} 學分，其中 ${lost} 學分因超修上限不計入`} />}
          </span>
          <Segments value={result.totalCounted} total={req.total ?? 0} />
          <span className="sb-num">
            {result.totalCounted}<i>／{req.total ?? '—'}</i>
            <Delta value={d((e) => e.totalCounted)} />
          </span>
        </div>

        {excluded > 0 && (
          <button className="link small" onClick={() => setOpenTile((x) => (x === '不計入' ? null : '不計入'))}>
            {openTile === '不計入' ? '收起' : `查看不計入的 ${excluded} 門課`}
          </button>
        )}
        {panel('不計入', ['不計入'])}
        <Provenance program={program} />
      </div>
    )
  }


  // 有分項方塊時，桌機把概覽與分項並排，不讓右側留一大片空白
  const hasTiles = program.kind !== '學程'
  return (
    <div className={hasTiles ? 'stack progress-layout' : 'stack'}>
      <div className="hero-col">
      <div className="hero">
        <Ring value={subjects ? subjects.count : result.totalCounted} total={subjects ? subjects.target : req.total} />
        <div className="hero-body">
          <div className="hero-label">
            {isMain ? '畢業學分' : subjects ? '學程科目' : `${program.kind}學分`}
            {lost > 0 && <Info text={`實修 ${result.totalTaken} 學分，其中 ${lost} 學分因超修上限不計入`} />}
          </div>
          <div className="hero-value">
            <strong>{subjects ? subjects.count : result.totalCounted}</strong>
            {subjects
              ? <span className="of">/ {subjects.target} 科</span>
              : req.total !== undefined && <span className="of">/ {req.total}</span>}
            <Delta value={d((e) => e.subjects?.count ?? e.totalCounted)} />
          </div>
          {remaining !== undefined && (
            <div className={remaining === 0 && unmetGroups.length === 0 && !program.unverifiedSubjects ? 'hero-remaining ok' : 'hero-remaining'}>
              {remaining > 0
                ? `還差 ${remaining} ${subjects ? '科' : '學分'}`
                : unmetGroups.length > 0 ? (isMain ? '學分夠了，還有規定沒達到' : '學分夠了，模組還沒達標')
                  : program.unverifiedSubjects
                    ? <>學分夠了，科目未驗證<Info text={program.unverifiedSubjects} /></>
                    : <>依本工具計算已達標<Info text="這是依公告規定試算的結果，不是畢業資格審查。實際是否通過以系辦與教務處審查為準。" /></>}
            </div>
          )}
          <Provenance program={program} />
          {chips.length > 0 && (
            <div className="gap-chips">
              {chips.map((text) => <span key={text} className="gap-chip">{text}</span>)}
            </div>
          )}
        </div>
      </div>
      </div>

      {!hasTiles ? null : (
        <div className="progress-detail">
        <div className="tiles">
          {req.major !== undefined && (
            <StatTile
              tone="major" label="系訂必修" value={result.counted.major} required={req.major}
              delta={d((e) => e.counted.major)} {...breakdown('系訂必修', ['系訂必修'])}
            />
          )}
          <StatTile
            tone="in" label="選修課程"
            value={result.counted.electiveInMajor}
            delta={d((e) => e.counted.electiveInMajor)}
            info={program.kind === '輔系'
              ? '該系開的課；依學期先後分給輔系，湊滿門檻後其餘仍算主修選修'
              : '該系開的非必修課，含指定選修'}
            {...breakdown('選修課程', ['限本系選修'])}
          />
        </div>
        {panel('系訂必修', ['系訂必修'])}
        {panel('選修課程', ['限本系選修'])}
        </div>
      )}
    </div>
  )
}

/**
 * 結論旁標出依據：規定是哪一年的、資料什麼時候抓的。
 * 規定每年會改，學生看到的數字可能是別屆的版本 —— 頁尾那行免責聲明離結論太遠，看不到。
 */
function Provenance({ program }: { program: Program }) {
  const source = program.source
  if (!source) return null

  const basis = source.kind === '院學士'
    ? `依《${program.name}修業辦法》${source.year} 版`
    : source.kind === '跨校'
      ? `依 ${source.year} 學年度科目表`
      : source.kind === '學程'
        ? '依學程公告的科目表'
        : source.kind === '領域專長'
          ? `依領域專長查詢系統${source.year ? `（施行學期 ${source.year}）` : ''}`
          : `依 ${source.year} 學年度規定`

  return (
    <div className="provenance muted">
      {basis}
      {source.fetchedAt && ` · 資料抓取於 ${source.fetchedAt.slice(0, 10)}`}
    </div>
  )
}
