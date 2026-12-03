'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter, useParams } from 'next/navigation'
import InvoiceRemindersInfo from '@/components/invoice-reminders-info'
import { createClient } from '@/lib/supabase/client'
import type { Client, CompanyProfile, DocumentItem, DocumentStatus, DocumentType } from '@/lib/types'
import { formatCurrency, TYPE_LABELS, STATUS_LABELS, calcDocumentTotals } from '@/lib/utils'
import { useUserRole } from '@/lib/useUserRole'
import OrderTermsSection from '@/components/order-terms-section'
import PaymentMethodField from '@/components/payment-method-field'
import OrderLinkSelect from '@/components/order-link-select'
import { applyClientContact, initialOrderTerms, parseOrderTerms, isPriced, validateOrderTerms, buildOrderTermsPayload, missingLabel } from '@/lib/order-terms'

interface LineItem {
  id: string
  description: string
  quantity: number
  unitPrice: number
  vatRate: number
  discountPercent: number
  discountNote: string
}

const newItem = (): LineItem => ({
  id: Math.random().toString(36).slice(2),
  description: '',
  quantity: 1,
  unitPrice: 0,
  vatRate: 21,
  discountPercent: 0,
  discountNote: '',
})

const STATUS_OPTIONS: { value: DocumentStatus; label: string }[] = [
  { value: 'draft', label: 'Koncept' },
  { value: 'issued', label: 'Vydáno' },
  { value: 'sent', label: 'Odesláno' },
  { value: 'paid', label: 'Zaplaceno' },
  { value: 'cancelled', label: 'Storno' },
]

export default function EditDocumentPage() {
  const router = useRouter()
  const params = useParams()
  const docId = params.id as string
  const supabase = createClient()

  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [docType, setDocType] = useState<DocumentType>('faktura')
  // nabídka zatím nemá vlastní seznam → vrací se na faktury
  const backHref = docType === 'objednavka' ? '/objednavky' : docType === 'nabidka' ? '/nabidky' : '/faktury'
  const [status, setStatus] = useState<DocumentStatus>('draft')
  const [number, setNumber] = useState('')
  const [clientId, setClientId] = useState('')
  const [companyProfileId, setCompanyProfileId] = useState('')
  const [subject, setSubject] = useState('')
  const [issueDate, setIssueDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [taxDate, setTaxDate] = useState('')
  const [variableSymbol, setVariableSymbol] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'prevod' | 'hotove'>('prevod')
  const [exchangeRate, setExchangeRate] = useState<number | null>(null)
  const [items, setItems] = useState<LineItem[]>([newItem()])
  const [clients, setClients] = useState<Client[]>([])
  const [companyProfiles, setCompanyProfiles] = useState<CompanyProfile[]>([])
  const [currency, setCurrency] = useState('CZK')
  const [docDiscountPercent, setDocDiscountPercent] = useState(0)
  const [docDiscountNote, setDocDiscountNote] = useState('')
  const [hasExchangeRate, setHasExchangeRate] = useState(false)
  const [paidAmount, setPaidAmount] = useState<number | null>(null)
  const [orderId, setOrderId] = useState('')
  const [orderTerms, setOrderTerms] = useState(initialOrderTerms)
  const [existingTermsValues, setExistingTermsValues] = useState<Record<string, string> | null>(null)
  const [saving, setSaving] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const [pdfError, setPdfError] = useState('')
  const [pdfMissing, setPdfMissing] = useState<string[]>([])
  const [saved, setSaved] = useState(false)

  // Derive profile type for DUZP field visibility
  const selectedProfile = companyProfiles.find((p) => p.id === companyProfileId)
  const isSro = selectedProfile?.profile_type === 'sro'

  const { role, workspaceId } = useUserRole()
  const isReadOnly = role === 'accountant'
  // Odeslaná, potvrzená a vypršelá objednávka je zamčená (stav mění jen Podpisovna)
  const lockedOrder = docType === 'objednavka' && ['sent', 'confirmed', 'expired'].includes(status)
  const statusOptions = lockedOrder
    ? [{ value: status, label: STATUS_LABELS[status] ?? status }]
    : docType === 'objednavka'
      ? STATUS_OPTIONS.filter((o) => o.value !== 'sent' && o.value !== 'paid')
      : docType === 'nabidka'
        ? STATUS_OPTIONS.filter((o) => o.value !== 'paid')
        : STATUS_OPTIONS

  useEffect(() => {
    if (!workspaceId) return
    Promise.all([
      supabase.from('clients').select('*').eq('workspace_id', workspaceId).order('name'),
      supabase.from('company_profiles').select('*').eq('workspace_id', workspaceId).order('is_default', { ascending: false }).order('name'),
      supabase.from('documents').select('*, document_items(*)').eq('id', docId).single(),
    ]).then(([clientsRes, profilesRes, docRes]) => {
      setClients(clientsRes.data ?? [])
      setCompanyProfiles(profilesRes.data ?? [])

      if (!docRes.data) {
        setNotFound(true)
        setLoading(false)
        return
      }

      const doc = docRes.data
      setDocType(doc.type as DocumentType)
      setStatus(doc.status as DocumentStatus)
      setNumber(doc.number ?? '')
      setClientId(doc.client_id ?? '')
      setCompanyProfileId(doc.company_profile_id ?? '')
      setSubject(doc.subject ?? '')
      setIssueDate(doc.issue_date ?? '')
      setDueDate(doc.due_date ?? '')
      setTaxDate(doc.tax_date ?? '')
      setVariableSymbol(doc.variable_symbol ?? '')
      setPaymentMethod(doc.payment_method === 'hotove' ? 'hotove' : 'prevod')
      setExchangeRate(doc.exchange_rate ?? null)
      setCurrency(doc.currency ?? 'CZK')
      setDocDiscountPercent(doc.discount_percent ?? 0)
      setDocDiscountNote(doc.discount_note ?? '')
      setHasExchangeRate(doc.exchange_rate != null)
      setPaidAmount(doc.paid_amount ?? null)
      setOrderId(doc.order_id ?? '')
      setOrderTerms(parseOrderTerms(doc))
      setExistingTermsValues(doc.terms_values ?? null)

      const fetchedItems: DocumentItem[] = doc.document_items ?? []
      setItems(
        fetchedItems.length > 0
          ? fetchedItems.map((i) => ({
              id: i.id,
              description: i.description,
              quantity: i.quantity,
              unitPrice: i.unit_price,
              vatRate: i.vat_rate,
              discountPercent: i.discount_percent ?? 0,
              discountNote: i.discount_note ?? '',
            }))
          : [newItem()]
      )
      setLoading(false)
    })
  }, [docId, workspaceId])

  // Computed totals (with discounts)
  // Objednávka s hodinovou sazbou / bez ceny: bez cen, slev a součtů
  const isOrder = docType === 'objednavka'
  const priced = !isOrder || isPriced(orderTerms.cenaRezim)
  const { subtotalBeforeDocDiscount, totalWithoutVat, vatAmount, totalWithVat } =
    priced ? calcDocumentTotals(items, docDiscountPercent) : { subtotalBeforeDocDiscount: 0, totalWithoutVat: 0, vatAmount: 0, totalWithVat: 0 }
  const hasAnyDiscount = items.some((i) => i.discountPercent > 0) || docDiscountPercent > 0

  const updateItem = (id: string, key: keyof LineItem, value: string | number) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, [key]: value } : it)))
  }

  const removeItem = (id: string) => {
    if (items.length === 1) return
    setItems((prev) => prev.filter((it) => it.id !== id))
  }

  const handleUpdate = async () => {
    if (lockedOrder) return
    if (!number.trim()) { setError('Číslo dokumentu je povinné'); return }
    if (items.some((i) => !i.description.trim())) { setError('Každá položka musí mít popis'); return }
    if (isOrder) {
      const termsErr = validateOrderTerms(orderTerms, ['issued', 'sent'].includes(status))
      if (termsErr) { setError(termsErr); return }
    }

    setSaving(true)
    setError('')
    setSaved(false)

    // Při každém uložení vystavené/odeslané faktury přepočítat amount_czk z aktuální částky.
    // Kurz se drží ke dni vystavení – existující se nemění, jinak se stáhne.
    const exchangeFields: { exchange_rate?: number; amount_czk?: number } = {}
    if (!priced) {
      exchangeFields.amount_czk = 0
    } else if (['issued', 'sent'].includes(status)) {
      if (currency === 'EUR') {
        let rate: number | null = exchangeRate != null && exchangeRate !== 1 ? exchangeRate : null
        if (rate == null && issueDate) {
          try {
            const rateRes = await fetch(`/api/exchange-rate/${issueDate}`)
            if (rateRes.ok) {
              rate = (await rateRes.json() as { rate: number }).rate
            }
          } catch { /* nekritická chyba */ }
        }
        if (rate != null) {
          exchangeFields.exchange_rate = rate
          exchangeFields.amount_czk = Math.round(totalWithVat * rate * 100) / 100
        }
      } else if (currency === 'CZK') {
        exchangeFields.exchange_rate = 1
        exchangeFields.amount_czk = Math.round(totalWithVat * 100) / 100
      }
    }

    const { error: docErr } = await supabase
      .from('documents')
      .update({
        type: docType,
        status,
        number,
        client_id: clientId || null,
        company_profile_id: companyProfileId || null,
        subject: subject || null,
        issue_date: issueDate,
        due_date: docType === 'faktura' ? (dueDate || null) : null,
        tax_date: (docType === 'faktura' && isSro) ? (taxDate || null) : null,
        variable_symbol: variableSymbol || null,
        ...(docType === 'faktura' ? { payment_method: paymentMethod } : {}),
        currency,
        total_without_vat: Math.round(totalWithoutVat * 100) / 100,
        total_with_vat: Math.round(totalWithVat * 100) / 100,
        discount_percent: priced ? docDiscountPercent : 0,
        discount_note: priced ? (docDiscountNote || null) : null,
        paid_amount: paidAmount,
        ...(docType === 'faktura' ? { order_id: orderId || null } : {}),
        ...(isOrder ? buildOrderTermsPayload(orderTerms, existingTermsValues) : {}),
        ...exchangeFields,
      })
      .eq('id', docId)

    if (docErr) { setError(docErr.message); setSaving(false); return }
    if (exchangeFields.exchange_rate !== undefined) {
      setExchangeRate(exchangeFields.exchange_rate)
      setHasExchangeRate(true)
    }
    if (isOrder) {
      const saved = buildOrderTermsPayload(orderTerms, existingTermsValues)
      setExistingTermsValues(saved.terms_values)
    }
    if (!priced) {
      // ceny a slevy jsou uloženy jako 0 → stav formuláře odpovídá databázi
      setItems((prev) => prev.map((i) => ({ ...i, unitPrice: 0, discountPercent: 0, discountNote: '' })))
      setDocDiscountPercent(0)
      setDocDiscountNote('')
    }

    // Replace items atomically
    await supabase.from('document_items').delete().eq('document_id', docId)
    const { error: itemsErr } = await supabase.from('document_items').insert(
      items.map((i) => ({
        document_id: docId,
        description: i.description,
        quantity: i.quantity,
        unit_price: priced ? i.unitPrice : 0,
        vat_rate: i.vatRate,
        discount_percent: priced ? i.discountPercent : 0,
        discount_note: priced ? (i.discountNote || null) : null,
      }))
    )

    if (itemsErr) { setError(itemsErr.message); setSaving(false); return }

    if (docType === 'nabidka') { router.push('/nabidky'); return }

    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  const handleDownloadPdf = async () => {
    setDownloading(true)
    setPdfError('')
    setPdfMissing([])
    try {
      const res = await fetch(`/api/pdf?id=${docId}`)
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.detail ?? body.error ?? `HTTP ${res.status}`)
      }
      const missingHeader = res.headers.get('X-Terms-Missing')
      if (missingHeader) setPdfMissing(missingHeader.split(',').filter(Boolean))
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${TYPE_LABELS[docType] ?? docType}-${number}.pdf`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      setPdfError(String(err))
    } finally {
      setDownloading(false)
    }
  }

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center h-64">
        <div className="text-gray-400 text-sm">Načítám…</div>
      </div>
    )
  }

  if (notFound) {
    return (
      <div className="p-8">
        <p className="text-gray-500">Dokument nenalezen.</p>
        <button onClick={() => router.push(backHref)} className="text-[#F04E12] mt-2 text-sm hover:underline">
          ← Zpět na seznam
        </button>
      </div>
    )
  }

  // Vyúčtování vzniká systémově (upomínky); tady se neupravuje ani nepřepíná jeho typ
  if (docType === 'vyuctovani') {
    return (
      <div className="p-8">
        <p className="text-gray-500">{number} · {TYPE_LABELS.vyuctovani}: tento doklad vzniká systémově a nejde zde upravit.</p>
        <button onClick={() => router.push(backHref)} className="text-[#F04E12] mt-2 text-sm hover:underline">
          ← Zpět na seznam
        </button>
      </div>
    )
  }

  return (
    <div className="p-8 max-w-4xl">
      {/* Header */}
      <div className="mb-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button onClick={() => router.push(backHref)} className="text-gray-400 hover:text-gray-600 transition-colors">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-2xl font-bold text-[#111111]">{number}</h1>
            <p className="text-gray-500 text-sm mt-0.5">{TYPE_LABELS[docType]}</p>
          </div>
        </div>

        <button
          onClick={handleDownloadPdf}
          disabled={downloading}
          className="flex items-center gap-2 px-4 py-2.5 border border-gray-200 rounded-lg text-sm font-medium text-gray-600 hover:border-[#F04E12] hover:text-[#F04E12] transition-colors disabled:opacity-50"
        >
          {downloading ? (
            <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
          )}
          Stáhnout PDF
        </button>
      </div>

      {pdfError && (
        <div className="mb-4 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg flex items-start justify-between gap-3">
          <span><strong>Chyba PDF:</strong> {pdfError}</span>
          <button onClick={() => setPdfError('')} className="shrink-0 text-red-400 hover:text-red-600">✕</button>
        </div>
      )}

      {docType === 'faktura' && <InvoiceRemindersInfo invoiceId={docId} workspaceId={workspaceId} />}

      {pdfMissing.length > 0 && (
        <div className="mb-4 bg-yellow-50 border border-yellow-200 text-yellow-800 text-sm px-4 py-3 rounded-lg flex items-start justify-between gap-3">
          <span><strong>V PDF chybí údaje:</strong> {pdfMissing.map(missingLabel).join(', ')}</span>
          <button onClick={() => setPdfMissing([])} className="shrink-0 text-yellow-500 hover:text-yellow-700">✕</button>
        </div>
      )}

      {lockedOrder && (
        <div className="mb-4 bg-yellow-50 border border-yellow-200 text-yellow-800 text-sm px-4 py-3 rounded-lg">
          {status === 'sent' && 'Objednávka je odeslaná klientovi k potvrzení a nejde upravit. Pro úpravy zrušte odeslání v Podpisovně.'}
          {status === 'confirmed' && 'Objednávka je potvrzená a nejde upravit.'}
          {status === 'expired' && 'Odkaz k potvrzení vypršel. Vytvořte nový v Podpisovně.'}
        </div>
      )}

      <div className="space-y-6">
        <fieldset disabled={lockedOrder} className="space-y-6 min-w-0 m-0 p-0 border-0">
        {/* Basic info */}
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
          <h2 className="text-sm font-semibold text-[#111111] mb-4 uppercase tracking-wide">Základní informace</h2>
          <div className="grid grid-cols-2 gap-4">

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Typ dokumentu</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as DocumentType)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              >
                <option value="faktura">Faktura</option>
                <option value="nabidka">Cenová nabídka</option>
                <option value="objednavka">Objednávka</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as DocumentStatus)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              >
                {statusOptions.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Číslo dokumentu</label>
              <input
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">
                Dodavatel
              </label>
              <select
                value={companyProfileId}
                onChange={(e) => setCompanyProfileId(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              >
                <option value="">— Bez profilu —</option>
                {companyProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.is_default ? ' ★' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Klient</label>
              <select
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value)
                  if (isOrder) setOrderTerms((s) => applyClientContact(s, clients.find((c) => c.id === e.target.value)))
                }}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              >
                <option value="">— Vyberte klienta —</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Měna</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              >
                <option value="CZK">CZK — Česká koruna</option>
                <option value="EUR">EUR — Euro</option>
                <option value="PLN">PLN — Polský zlotý</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Objednávka</label>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Popis zakázky"
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">Datum vystavení</label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
              />
            </div>

            {docType === 'faktura' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Datum splatnosti</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                  />
                </div>

                <PaymentMethodField
                  value={paymentMethod}
                  onChange={setPaymentMethod}
                  amountCzk={currency === 'CZK' ? totalWithVat : exchangeRate != null ? totalWithVat * exchangeRate : null}
                  disabled={isReadOnly}
                />

                {isSro && (
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">
                      DUZP
                      <span className="ml-1.5 text-gray-400 font-normal normal-case">datum uskutečnění zdanitelného plnění</span>
                    </label>
                    <input
                      type="date"
                      value={taxDate}
                      onChange={(e) => setTaxDate(e.target.value)}
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Variabilní symbol</label>
                  <input
                    value={variableSymbol}
                    onChange={(e) => setVariableSymbol(e.target.value)}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">
                    Zaplaceno
                    <span className="ml-1.5 text-gray-400 font-normal normal-case">částečná úhrada v Kč</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paidAmount ?? ''}
                    onChange={(e) => setPaidAmount(e.target.value === '' ? null : parseFloat(e.target.value))}
                    placeholder="—"
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                  />
                </div>

                <OrderLinkSelect
                  workspaceId={workspaceId}
                  clientId={clientId}
                  value={orderId}
                  disabled={isReadOnly || status === 'paid' || status === 'cancelled'}
                  onChange={(id, order) => {
                    setOrderId(id)
                    if (order && !clientId && order.client_id) setClientId(order.client_id)
                  }}
                />
              </>
            )}
          </div>
        </div>

        {isOrder && (
          <OrderTermsSection
            value={orderTerms}
            onChange={setOrderTerms}
            hasClient={!!clientId}
            hasPricedData={items.some((i) => i.unitPrice > 0 || i.discountPercent > 0) || docDiscountPercent > 0}
            disabled={isReadOnly || lockedOrder}
          />
        )}

        {/* Line items */}
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-[#111111] uppercase tracking-wide">Položky</h2>
          </div>

          <div className={`grid ${priced ? 'grid-cols-[2fr_72px_110px_60px_64px_100px_36px]' : 'grid-cols-[2fr_72px_36px]'} gap-2 px-6 py-2 bg-gray-50 border-b border-gray-100 text-xs font-medium text-gray-500 uppercase tracking-wide`}>
            <span>Popis</span>
            <span>Počet</span>
            {priced && <span>Cena/ks (bez DPH)</span>}
            {priced && <span>DPH %</span>}
            {priced && <span>Sleva %</span>}
            {priced && <span className="text-right">Celkem s DPH</span>}
            <span />
          </div>

          <div className="divide-y divide-gray-50">
            {items.map((item, idx) => {
              const lineTotal = item.quantity * item.unitPrice * (1 - item.discountPercent / 100) * (1 + item.vatRate / 100)
              return (
                <div key={item.id}>
                  <div className={`grid ${priced ? 'grid-cols-[2fr_72px_110px_60px_64px_100px_36px]' : 'grid-cols-[2fr_72px_36px]'} gap-2 px-6 py-3 items-center`}>
                    <input
                      value={item.description}
                      onChange={(e) => updateItem(item.id, 'description', e.target.value)}
                      placeholder={`Položka ${idx + 1}`}
                      className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                    />
                    <input
                      type="number" min="0" step="0.001"
                      value={item.quantity}
                      onChange={(e) => updateItem(item.id, 'quantity', parseFloat(e.target.value) || 0)}
                      className="px-3 py-2 border border-gray-200 rounded-lg text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                    />
                    {priced && (<>
                    <input
                      type="number" min="0" step="0.01"
                      value={item.unitPrice}
                      onChange={(e) => updateItem(item.id, 'unitPrice', parseFloat(e.target.value) || 0)}
                      className="px-3 py-2 border border-gray-200 rounded-lg text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                    />
                    <select
                      value={item.vatRate}
                      onChange={(e) => updateItem(item.id, 'vatRate', parseFloat(e.target.value))}
                      className="px-2 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                    >
                      <option value={0}>0 %</option>
                      <option value={12}>12 %</option>
                      <option value={21}>21 %</option>
                    </select>
                    <input
                      type="number" min="0" max="100" step="0.01"
                      value={item.discountPercent}
                      onChange={(e) => updateItem(item.id, 'discountPercent', parseFloat(e.target.value) || 0)}
                      disabled={isReadOnly}
                      className={`px-3 py-2 border border-gray-200 rounded-lg text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#F04E12] ${isReadOnly ? 'opacity-60 cursor-not-allowed bg-gray-50' : ''}`}
                      placeholder="0"
                    />
                    <span className="text-right text-sm font-medium text-[#111111]">
                      {formatCurrency(lineTotal, currency)}
                    </span>
                    </>)}
                    <button
                      onClick={() => removeItem(item.id)}
                      disabled={items.length === 1}
                      className="flex items-center justify-center text-gray-300 hover:text-red-400 transition-colors disabled:opacity-20"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  {priced && item.discountPercent > 0 && (
                    <div className="px-6 pb-3 -mt-1">
                      <input
                        value={item.discountNote}
                        onChange={(e) => updateItem(item.id, 'discountNote', e.target.value)}
                        disabled={isReadOnly}
                        placeholder="Popis slevy (např. Věrnostní sleva)"
                        className={`w-2/3 px-3 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:ring-2 focus:ring-[#F04E12] ${isReadOnly ? 'opacity-60 cursor-not-allowed bg-gray-50' : ''}`}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div className="px-6 py-4 border-t border-gray-100">
            <button
              onClick={() => setItems((prev) => [...prev, newItem()])}
              className="flex items-center gap-2 text-sm text-[#F04E12] font-medium hover:text-[#d9430f] transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Přidat položku
            </button>
          </div>
        </div>

        {/* Totals */}
        {priced && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
          <div className="flex flex-col sm:flex-row gap-6 justify-between items-start">
            {/* Doc-level discount input */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium text-gray-600 whitespace-nowrap">Celková sleva na dokument</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number" min="0" max="100" step="0.01"
                    value={docDiscountPercent}
                    onChange={(e) => setDocDiscountPercent(parseFloat(e.target.value) || 0)}
                    disabled={isReadOnly}
                    className={`w-20 px-2 py-1.5 border border-gray-200 rounded-lg text-sm text-right focus:outline-none focus:ring-2 focus:ring-[#F04E12] ${isReadOnly ? 'opacity-60 cursor-not-allowed bg-gray-50' : ''}`}
                    placeholder="0"
                  />
                  <span className="text-xs text-gray-500">%</span>
                </div>
              </div>
              {docDiscountPercent > 0 && (
                <input
                  value={docDiscountNote}
                  onChange={(e) => setDocDiscountNote(e.target.value)}
                  disabled={isReadOnly}
                  placeholder="Popis slevy (např. Věrnostní sleva)"
                  className={`px-3 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:ring-2 focus:ring-[#F04E12] ${isReadOnly ? 'opacity-60 cursor-not-allowed bg-gray-50' : ''}`}
                />
              )}
            </div>
            {/* Totals breakdown */}
            <div className="w-full sm:max-w-xs space-y-2 text-sm">
              {hasAnyDiscount && (
                <div className="flex justify-between text-gray-500">
                  <span>Mezisoučet</span>
                  <span>{formatCurrency(subtotalBeforeDocDiscount, currency)}</span>
                </div>
              )}
              {docDiscountPercent > 0 && (
                <div className="flex justify-between text-[#F04E12]">
                  <span>Sleva ({docDiscountPercent} %)</span>
                  <span>−{formatCurrency(subtotalBeforeDocDiscount - totalWithoutVat, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-500">
                <span>Základ DPH</span>
                <span>{formatCurrency(totalWithoutVat, currency)}</span>
              </div>
              <div className="flex justify-between text-gray-500">
                <span>DPH</span>
                <span>{formatCurrency(vatAmount, currency)}</span>
              </div>
              <div className="flex justify-between font-bold text-base text-[#111111] border-t border-gray-100 pt-2 mt-2">
                <span>Celkem s DPH</span>
                <span className="text-[#F04E12]">{formatCurrency(totalWithVat, currency)}</span>
              </div>
            </div>
          </div>
        </div>
        )}

        </fieldset>

        {error && (
          <div className="bg-red-50 text-red-600 text-sm px-4 py-3 rounded-lg">{error}</div>
        )}

        {/* Actions */}
        <div className="flex gap-3 justify-end items-center">
          {saved && (
            <span className="text-green-600 text-sm font-medium flex items-center gap-1.5">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              Uloženo
            </span>
          )}
          <button
            onClick={() => router.push(backHref)}
            className="px-5 py-2.5 border border-gray-200 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors"
          >
            Zpět
          </button>
          <button
            onClick={handleUpdate}
            disabled={saving || lockedOrder}
            className="px-5 py-2.5 bg-[#F04E12] text-white rounded-lg text-sm font-semibold hover:bg-[#d9430f] transition-colors disabled:opacity-60"
          >
            {saving ? 'Ukládám…' : 'Uložit změny'}
          </button>
        </div>
      </div>
    </div>
  )
}
