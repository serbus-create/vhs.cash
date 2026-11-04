import { renderToBuffer } from '@react-pdf/renderer'
import React from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import InvoiceTemplate from '@/components/pdf/invoice-template'
import QuoteTermsPages from '@/components/pdf/quote-terms-page'
// Import zároveň registruje písma DejaVu (stejná jako u faktury a objednávky)
import { buildOrderTerms, loadOrderPdfInput } from '@/lib/pdf/generate-order'
import { quoteValidUntil } from '@/lib/utils'
import { TERMS_TEMPLATE_VERSION } from '@/lib/terms/template'
import { TERMS_NAME } from '@/lib/terms/names'

// Výchozí záloha z ceny bez DPH, stejně jako u pevné ceny objednávky
const QUOTE_DEPOSIT_PERCENT = '40'

function formatValidUntil(issueDate: string): string {
  const [y, m, d] = quoteValidUntil(issueDate).split('-')
  return `${d}.${m}.${y}`
}

/**
 * PDF cenové nabídky: strana nabídky (InvoiceTemplate bez platebních údajů) a za ní
 * Podmínky spolupráce malým písmem. Nic se neukládá, podmínky se vždy berou z aktuální šablony.
 */
export async function generateQuotePdf(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any, any, any>,
  documentId: string,
): Promise<Buffer> {
  const { doc, client, companyProfile } = await loadOrderPdfInput(supabase, documentId)

  // Podmínky se skládají stejně jako u objednávky; nabídka nemá terms_values,
  // proto se dosadí pevná cena se zálohou 40 % (u nabídky bez cen bez částky zálohy).
  const priced = (doc.total_without_vat ?? 0) > 0
  const built = buildOrderTerms({
    doc: {
      ...doc,
      terms_values: priced
        ? { cena_rezim: 'pevna', zaloha_objednavka_procent: QUOTE_DEPOSIT_PERCENT }
        : { cena_rezim: 'bez_ceny' },
    },
    client,
    companyProfile,
  })

  const label = `Cenová nabídka ${doc.number}`
  const pdf: Buffer = await renderToBuffer(
    React.createElement(InvoiceTemplate, {
      doc,
      client,
      companyProfile,
      qrCodeUrl: null,
      clientCountry: client?.country ?? null,
      quote: { validUntil: formatValidUntil(doc.issue_date), footerLabel: label },
      extraPages: React.createElement(QuoteTermsPages, {
        result: built.result,
        footerLabel: `${label} | ${TERMS_NAME} v${TERMS_TEMPLATE_VERSION}`,
      }),
    }) as unknown as React.ReactElement,
  )
  return pdf
}
