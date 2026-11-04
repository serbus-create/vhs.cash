import React from 'react'
import { Page, Text, View, StyleSheet } from '@react-pdf/renderer'
import type { RenderResult } from '@/lib/terms/render'
import { MISSING_PLACEHOLDER } from '@/lib/terms/render'

const ORANGE = '#F04E12'
const DARK = '#111111'

// A4 v bodech; okraje a mezera mezi sloupci
const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN_X = 34
const MARGIN_TOP = 32
const MARGIN_BOTTOM = 46
const COLUMN_GAP = 16
const COLUMN_W = (PAGE_W - 2 * MARGIN_X - COLUMN_GAP) / 2

const LINE_HEIGHT = 1.22
const TITLE_BLOCK_H = 30
// průměrná šířka znaku DejaVu Sans vůči velikosti písma, s rezervou
const CHAR_WIDTH = 0.50

const styles = StyleSheet.create({
  page: {
    fontFamily: 'DejaVu',
    color: '#333333',
    backgroundColor: '#FFFFFF',
    paddingTop: MARGIN_TOP,
    paddingHorizontal: MARGIN_X,
    paddingBottom: MARGIN_BOTTOM,
  },
  title: {
    fontFamily: 'DejaVu-Bold',
    fontSize: 12,
    color: DARK,
    borderLeftWidth: 2.5,
    borderLeftColor: ORANGE,
    paddingLeft: 8,
    marginBottom: 12,
  },
  columns: { flexDirection: 'row', gap: COLUMN_GAP },
  column: { width: COLUMN_W },
  bold: { fontFamily: 'DejaVu-Bold' },
  footer: {
    position: 'absolute',
    bottom: 22,
    left: MARGIN_X,
    right: MARGIN_X,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 7,
    color: '#666666',
    borderTopWidth: 0.5,
    borderTopColor: '#CCCCCC',
    paddingTop: 5,
  },
})

interface Block {
  key: string
  heading?: string
  clauses: { id: string; text: string }[]
  height: number
}

function estimateLines(text: string, fontSize: number): number {
  const perLine = Math.max(1, Math.floor(COLUMN_W / (fontSize * CHAR_WIDTH)))
  let lines = 1
  let len = 0
  for (const word of text.split(/\s+/)) {
    const w = word.length
    if (len === 0) len = w
    else if (len + 1 + w <= perLine) len += 1 + w
    else {
      lines += 1
      len = w
    }
  }
  return lines
}

/** Rozdělí ustanovení do bloků (nadpis článku drží s prvním ustanovením) a odhadne výšku. */
function buildBlocks(result: RenderResult, fontSize: number): Block[] {
  const lh = fontSize * LINE_HEIGHT
  const clauseGap = fontSize * 0.3
  const headingH = fontSize * 1.1 * LINE_HEIGHT + fontSize * 0.7
  const blocks: Block[] = []
  for (const article of result.articles) {
    article.clauses.forEach((clause, i) => {
      const first = i === 0
      blocks.push({
        key: `${article.number}-${clause.id}`,
        heading: first ? `${article.number}. ${article.title}` : undefined,
        clauses: [clause],
        height:
          estimateLines(`${clause.id} ${clause.text}`, fontSize) * lh +
          clauseGap +
          (first ? headingH : 0),
      })
    })
  }
  return blocks
}

/**
 * Rozloží bloky do sloupců. Všechny strany kromě poslední se plní popořadě,
 * poslední se vyváží do dvou stejně vysokých sloupců.
 * `capacity` je výška sloupce na straně (na první straně o nadpis menší).
 */
function paginate(blocks: Block[], capacity: number): Block[][][] {
  const filled: Block[][] = [[]]
  let used = 0
  for (const block of blocks) {
    const cap = (filled.length === 1 ? capacity - TITLE_BLOCK_H : capacity)
    if (used + block.height > cap && used > 0) {
      filled.push([])
      used = 0
    }
    filled[filled.length - 1].push(block)
    used += block.height
  }
  // filled[i] je sloupec; po dvou sloupcích tvoří stranu, poslední (nebo osamocený) se vyvažuje
  const pages: Block[][][] = []
  let i = 0
  while (i < filled.length) {
    const remaining = filled.length - i
    if (remaining <= 2) {
      const rest = filled.slice(i).flat()
      const total = rest.reduce((sum, b) => sum + b.height, 0)
      const left: Block[] = []
      let acc = 0
      for (const block of rest) {
        if (acc + block.height / 2 > total / 2 && left.length > 0) break
        left.push(block)
        acc += block.height
      }
      pages.push([left, rest.slice(left.length)])
      break
    }
    pages.push([filled[i], filled[i + 1]])
    i += 2
  }
  return pages
}

// Velikosti písma od největší; první, se kterou se podmínky vejdou na jednu stranu, vyhrává.
const FONT_SIZES = [7, 6.8, 6.6, 6.5]
// rezerva proti nepřesnosti odhadu výšky
const SAFETY = 0.96

function layout(result: RenderResult, forcedSize?: number): { fontSize: number; pages: Block[][][] } {
  const capacity = (PAGE_H - MARGIN_TOP - MARGIN_BOTTOM) * SAFETY
  if (forcedSize) return { fontSize: forcedSize, pages: paginate(buildBlocks(result, forcedSize), capacity) }
  for (const fontSize of FONT_SIZES) {
    const pages = paginate(buildBlocks(result, fontSize), capacity)
    if (pages.length === 1) return { fontSize, pages }
  }
  // nevejde se na jednu stranu: dvě strany se středním písmem
  const fontSize = 6.8
  return { fontSize, pages: paginate(buildBlocks(result, fontSize), capacity) }
}

function ClauseText({ text }: { text: string }) {
  const parts = text.split(MISSING_PLACEHOLDER)
  return (
    <>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {i > 0 && <Text style={styles.bold}>{MISSING_PLACEHOLDER}</Text>}
          {part}
        </React.Fragment>
      ))}
    </>
  )
}

/**
 * Všeobecné obchodní podmínky malým písmem ve dvou sloupcích na jedné až dvou stránkách A4.
 * Vrací jen <Page> (bez <Document>), aby šly za stranu nabídky s jedním číslováním stran.
 */
export default function QuoteTermsPages({
  result,
  footerLabel,
  fontSize,
}: {
  result: RenderResult
  /** levá část patičky, např. "Cenová nabídka CN-2026-001 | Všeobecné obchodní podmínky v1.2" */
  footerLabel: string
  /** vynucená velikost písma; jinak se zvolí 7 až 6,5 pt podle délky textu */
  fontSize?: number
}) {
  const { fontSize: size, pages } = layout(result, fontSize)
  const headingStyle = {
    fontFamily: 'DejaVu-Bold',
    fontSize: size * 1.1,
    color: DARK,
    marginTop: size * 0.4,
    marginBottom: size * 0.3,
  }
  const clauseStyle = { fontSize: size, lineHeight: LINE_HEIGHT, marginBottom: size * 0.3 }

  return (
    <>
      {pages.map((columns, pageIdx) => (
        <Page key={pageIdx} size="A4" style={styles.page}>
          {pageIdx === 0 && <Text style={styles.title}>{result.title}</Text>}
          <View style={styles.columns}>
            {columns.map((col, colIdx) => (
              <View key={colIdx} style={styles.column}>
                {col.map((block) => (
                  <View key={block.key}>
                    {block.heading && <Text style={headingStyle}>{block.heading}</Text>}
                    {block.clauses.map((clause) => (
                      <Text key={clause.id} style={clauseStyle}>
                        <Text style={styles.bold}>{clause.id}</Text> <ClauseText text={clause.text} />
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            ))}
          </View>
          <View style={styles.footer} fixed>
            <Text>{footerLabel}</Text>
            <Text render={({ pageNumber, totalPages }) => `Strana ${pageNumber} z ${totalPages}`} />
          </View>
        </Page>
      ))}
    </>
  )
}
