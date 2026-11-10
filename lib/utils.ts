import { TERMS_NAME } from '@/lib/terms/names'
export function monthLabel(year: number, month: number): string {
  const raw = new Date(year, month - 1, 1).toLocaleDateString('cs-CZ', {
    month: 'long',
    year: 'numeric',
  })
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

export const formatCurrency = (amount: number, currency = 'CZK') =>
  new Intl.NumberFormat('cs-CZ', { style: 'currency', currency }).format(amount)

export const formatDate = (date: string | null | undefined) => {
  if (!date) return '-'
  return new Date(date).toLocaleDateString('cs-CZ', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  })
}

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Koncept',
  issued: 'Vydáno',
  sent: 'Odesláno',
  paid: 'Zaplaceno',
  overdue: 'Po splatnosti',
  cancelled: 'Stornováno',
  confirmed: 'Potvrzeno',
  expired: 'Vypršelo',
}

export const TYPE_LABELS: Record<string, string> = {
  faktura: 'Faktura',
  nabidka: 'Cenová nabídka',
  objednavka: 'Objednávka',
  podminky: TERMS_NAME,
  vyuctovani: 'Vyúčtování',
}

export const STATUS_COLORS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-500',
  issued: 'bg-gray-200 text-gray-700',
  sent: 'bg-blue-100 text-blue-700',
  paid: 'bg-green-100 text-green-700',
  overdue: 'bg-[#FEE9E2] text-[#F04E12]',
  cancelled: 'bg-red-100 text-red-700',
  confirmed: 'bg-green-100 text-green-700',
  expired: 'bg-gray-100 text-gray-500',
}

const FINAL_STATUSES = new Set(['paid', 'cancelled', 'storno', 'confirmed', 'expired'])

export function getDisplayStatus(status: string, dueDate: string | null | undefined): string {
  if (!FINAL_STATUSES.has(status) && dueDate) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    if (new Date(dueDate) < today) return 'overdue'
  }
  return status
}

export const TYPE_PREFIX: Record<string, string> = {
  faktura: 'FA',
  nabidka: 'CN',
  objednavka: 'OB',
  vyuctovani: 'VY',
}

export interface LineItemForCalc {
  quantity: number
  unitPrice: number
  vatRate: number
  discountPercent: number
}

export function calcDocumentTotals(
  items: LineItemForCalc[],
  docDiscountPercent: number,
): {
  subtotalBeforeDocDiscount: number
  totalWithoutVat: number
  vatAmount: number
  totalWithVat: number
} {
  const docFactor = 1 - docDiscountPercent / 100
  let subtotalBeforeDocDiscount = 0
  let totalWithoutVat = 0
  let vatAmount = 0

  for (const item of items) {
    const baseAfterItemDiscount = item.quantity * item.unitPrice * (1 - item.discountPercent / 100)
    subtotalBeforeDocDiscount += baseAfterItemDiscount
    const baseAfterAllDiscounts = baseAfterItemDiscount * docFactor
    totalWithoutVat += baseAfterAllDiscounts
    vatAmount += baseAfterAllDiscounts * (item.vatRate / 100)
  }

  return {
    subtotalBeforeDocDiscount,
    totalWithoutVat,
    vatAmount,
    totalWithVat: totalWithoutVat + vatAmount,
  }
}

// Cenová nabídka nemá vlastní sloupec platnosti, platí 30 dní od vystavení
export const QUOTE_VALIDITY_DAYS = 30

/** Konec platnosti nabídky jako YYYY-MM-DD (vystaveno + 30 dní). */
export function quoteValidUntil(issueDate: string): string {
  const [y, m, d] = issueDate.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + QUOTE_VALIDITY_DAYS)).toISOString().slice(0, 10)
}

// ── Pravidlo pro součty a přehledy ──
// Do příjmů, pohledávek a počtů se počítají jen vystavené faktury: type = 'faktura'
// a stav jiný než koncept a zrušená. Nabídky, objednávky, podmínky a vyúčtování se nepočítají.
export const COUNTED_DOCUMENT_TYPE = 'faktura'
export const UNCOUNTED_INVOICE_STATUSES = ['draft', 'cancelled'] as const
/** Pohledávky (nezaplacené) a upomínky: jen vystavená, odeslaná a po splatnosti. */
export const RECEIVABLE_STATUSES = ['issued', 'sent', 'overdue'] as const

/** Hodnota pro Supabase `.not('status', 'in', ...)`. */
export const UNCOUNTED_INVOICE_STATUS_FILTER = `(${UNCOUNTED_INVOICE_STATUSES.map((s) => `"${s}"`).join(',')})`

/** Je doklad vystavená faktura? Dokumenty bez načteného `type` (dotaz už filtruje typ) se berou podle stavu. */
export function isCountedInvoice(doc: { type?: string | null; status: string }): boolean {
  if (doc.type != null && doc.type !== COUNTED_DOCUMENT_TYPE) return false
  return !(UNCOUNTED_INVOICE_STATUSES as readonly string[]).includes(doc.status)
}

export const isReceivableStatus = (status: string): boolean =>
  (RECEIVABLE_STATUSES as readonly string[]).includes(status)

// ── Forma úhrady faktury ──
/**
 * Limit na hotovostní platbu v Kč: zákon č. 254/2004 Sb. (o omezení plateb v hotovosti).
 * Od 7/2027 se očekává změna limitu na 10 000 eur.
 */
export const CASH_LIMIT_CZK = 270000

export const PAYMENT_METHOD_LABELS = {
  prevod: 'Převodem na účet',
  hotove: 'Hotově',
} as const
