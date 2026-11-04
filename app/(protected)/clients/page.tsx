'use client'

import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Client } from '@/lib/types'
import { useUserRole } from '@/lib/useUserRole'
import { entityTypeFromLegalForm } from '@/lib/ares-entity'
import { TERMS_ABBR } from '@/lib/terms/names'

const EMPTY_FORM = {
  name: '', ico: '', dic: '', address: '', city: '', zip: '', email: '', phone: '',
  entity_type: '', represented_by: '', contact_name: '', contact_email: '',
}

const COUNTRIES = [
  { code: 'CZ', label: '🇨🇿 Česká republika' },
  { code: 'AT', label: '🇦🇹 Rakousko' },
  { code: 'SK', label: '🇸🇰 Slovensko' },
  { code: 'PL', label: '🇵🇱 Polsko' },
  { code: 'DE', label: '🇩🇪 Německo' },
]

const VAT_PLACEHOLDER: Record<string, string> = {
  AT: 'ATU12345678',
  SK: 'SK1234567890',
  PL: 'PL1234567890',
  DE: 'DE123456789',
}

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<Client | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [country, setCountry] = useState('CZ')
  const [saving, setSaving] = useState(false)
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [isVatPayer, setIsVatPayer] = useState<boolean | null>(null)
  const [typeFromAres, setTypeFromAres] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkResult, setBulkResult] = useState<{ updated: number; failed: number; names: string[] } | null>(null)
  const [bulkError, setBulkError] = useState('')
  const [error, setError] = useState('')
  const supabase = createClient()
  const { role, workspaceId } = useUserRole()
  const isAdmin = role === 'admin'

  const loadClients = useCallback(async () => {
    if (!workspaceId) return
    setLoading(true)
    const { data } = await supabase.from('clients').select('*').eq('workspace_id', workspaceId).order('name')
    setClients(data ?? [])
    setLoading(false)
  }, [workspaceId])

  useEffect(() => { loadClients() }, [loadClients])

  const openAdd = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setCountry('CZ')
    setError('')
    setLookupError('')
    setIsVatPayer(null)
    setTypeFromAres(false)
    setShowModal(true)
  }

  const openEdit = (c: Client) => {
    setEditing(c)
    setTypeFromAres(false)
    setForm({ name: c.name, ico: c.ico ?? '', dic: c.dic ?? '', address: c.address ?? '', city: c.city ?? '', zip: c.zip ?? '', email: c.email ?? '', phone: c.phone ?? '', entity_type: c.entity_type ?? '', represented_by: c.represented_by ?? '', contact_name: c.contact_name ?? '', contact_email: c.contact_email ?? '' })
    setCountry(c.country ?? 'CZ')
    setError('')
    setLookupError('')
    setIsVatPayer(c.dic ? true : null)
    setShowModal(true)
  }

  const lookupCompany = async () => {
    const id = form.ico.trim()
    if (!id) { setLookupError(country === 'CZ' ? 'Zadejte IČO' : 'Zadejte VAT ID'); return }
    setLookupLoading(true)
    setLookupError('')
    setIsVatPayer(null)
    setTypeFromAres(false)
    try {
      const url = country === 'CZ'
        ? `/api/ares/${id}`
        : `/api/vies/${country}/${encodeURIComponent(id)}`
      const res = await fetch(url)
      if (!res.ok) {
        setLookupError(country === 'CZ' ? 'Subjekt nenalezen v ARES' : 'Subjekt nenalezen ve VIES')
        return
      }
      const data = await res.json()
      setIsVatPayer(data.is_vat_payer ?? false)
      const aresType = country === 'CZ' ? entityTypeFromLegalForm(data.legal_form) : null
      if (aresType) setTypeFromAres(true)
      setForm((f) => ({
        ...f,
        ...(aresType ? { entity_type: aresType } : {}),
        name: data.name || f.name,
        ico: data.ico || f.ico,
        dic: data.dic || '',
        address: data.address || f.address,
        city: data.city || f.city,
        zip: data.zip || f.zip,
      }))
    } catch {
      setLookupError('Chyba při dotazu')
    } finally {
      setLookupLoading(false)
    }
  }

  const handleSave = async () => {
    if (!form.name.trim()) { setError('Název je povinný'); return }
    setSaving(true)
    setError('')

    const contactEmail = form.contact_email.trim()
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      setError('E-mail kontaktní osoby nemá platný formát')
      setSaving(false)
      return
    }

    const entityType = form.entity_type === 'firma' || form.entity_type === 'osvc' ? form.entity_type : null
    const payload = {
      ...form,
      entity_type: entityType,
      represented_by: entityType === 'firma' ? form.represented_by.trim() || null : null,
      contact_name: form.contact_name.trim() || null,
      contact_email: contactEmail || null,
      country,
    }

    if (editing) {
      const { error: err } = await supabase.from('clients').update(payload).eq('id', editing.id)
      if (err) { setError(err.message); setSaving(false); return }
    } else {
      if (!workspaceId) { setError('Načítání workspace, zkuste za chvíli'); setSaving(false); return }
      const { data: { user } } = await supabase.auth.getUser()
      const { error: err } = await supabase.from('clients').insert({ ...payload, user_id: user!.id, workspace_id: workspaceId })
      if (err) { setError(err.message); setSaving(false); return }
    }

    setSaving(false)
    setShowModal(false)
    loadClients()
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Opravdu smazat klienta?')) return
    await supabase.from('clients').delete().eq('id', id)
    loadClients()
  }

  const field = (key: keyof typeof EMPTY_FORM) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const missingTypeCount = clients.filter((c) => !c.entity_type && c.ico && (c.country ?? 'CZ') === 'CZ').length

  const runBulk = async () => {
    if (!window.confirm(`Doplnit typ klienta z ARES u ${missingTypeCount} klientů? U jednoho zavolání se zpracuje nejvýše 100 klientů.`)) return
    setBulkBusy(true)
    setBulkError('')
    setBulkResult(null)
    try {
      const res = await fetch('/api/clients/ares-types', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setBulkError(data.error ?? 'Doplnění se nezdařilo'); return }
      setBulkResult({ updated: data.updated ?? 0, failed: data.failed ?? 0, names: data.failed_names ?? [] })
      await loadClients()
    } catch {
      setBulkError('Doplnění se nezdařilo')
    } finally {
      setBulkBusy(false)
    }
  }

  const icoLabel = country === 'CZ' ? 'IČO' : 'VAT ID / UID'
  const icoPlaceholder = country === 'CZ' ? '12345678' : (VAT_PLACEHOLDER[country] ?? '')
  const lookupBtnLabel = country === 'CZ' ? 'Hledat ARES' : 'Hledat VIES'

  return (
    <div className="p-4 md:p-8 max-w-5xl">
      {/* Header */}
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#111111]">Klienti</h1>
          <p className="text-gray-500 text-sm mt-1">{clients.length} klientů</p>
        </div>
        {isAdmin ? (
          <button
            onClick={openAdd}
            className="flex items-center gap-2 bg-[#F04E12] text-white px-4 py-2.5 rounded-lg text-sm font-semibold hover:bg-[#d9430f] transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Přidat klienta
          </button>
        ) : (
          <button
            disabled
            title="Tato akce vyžaduje roli administrátora"
            className="flex items-center gap-2 bg-gray-100 text-gray-400 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-not-allowed"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Přidat klienta
          </button>
        )}
      </div>

      {isAdmin && (missingTypeCount > 0 || bulkResult || bulkError) && (
        <div className="mb-4">
          {missingTypeCount > 0 && (
            <button
              onClick={runBulk}
              disabled={bulkBusy}
              className="px-4 py-2 rounded-lg text-sm font-medium border border-gray-200 hover:border-[#F04E12] hover:text-[#F04E12] disabled:opacity-50 transition-colors"
            >
              {bulkBusy ? 'Doplňuji…' : `Doplnit typ klientů z ARES (${missingTypeCount})`}
            </button>
          )}
          {bulkError && <p className="text-red-500 text-sm mt-2">{bulkError}</p>}
          {bulkResult && (
            <div className="mt-2 rounded-lg bg-gray-50 border border-gray-200 text-sm p-3">
              <p>Doplněno {bulkResult.updated}, nepodařilo se {bulkResult.failed}</p>
              {bulkResult.names.length > 0 && (
                <ul className="list-disc pl-5 mt-1 text-gray-600">
                  {bulkResult.names.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-20 text-center text-gray-400 text-sm">Načítám…</div>
        ) : clients.length === 0 ? (
          <div className="py-20 text-center text-gray-400 text-sm">
            Žádní klienti.{' '}
            {isAdmin && (
              <button onClick={openAdd} className="text-[#F04E12] hover:underline">
                Přidejte prvního.
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile card list */}
            <div className="md:hidden divide-y divide-gray-100">
              {clients.map((c) => (
                <div key={c.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#111111] text-sm truncate">{c.name}</p>
                      {c.city && <p className="text-xs text-gray-500 mt-0.5">{c.city}</p>}
                      {c.email && <p className="text-xs text-gray-500">{c.email}</p>}
                      {c.ico && <p className="text-xs text-gray-400 font-mono mt-1">IČO: {c.ico}</p>}
                    </div>
                    {isAdmin && (
                      <div className="flex gap-2 shrink-0">
                        <button onClick={() => openEdit(c)} className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors">
                          Upravit
                        </button>
                        <button onClick={() => handleDelete(c.id)} className="px-3 py-1.5 border border-red-100 rounded-lg text-xs font-medium text-red-400 hover:bg-red-50 transition-colors">
                          Smazat
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="text-left px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Název</th>
                <th className="text-left px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">IČO / VAT ID</th>
                <th className="text-left px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">DIČ</th>
                <th className="text-left px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Město</th>
                <th className="text-left px-6 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">Email</th>
                <th className="px-6 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {clients.map((c) => (
                <tr key={c.id} className="hover:bg-gray-50/60 transition-colors">
                  <td className="px-6 py-3.5 font-medium text-[#111111]">{c.name}</td>
                  <td className="px-6 py-3.5 text-gray-500 font-mono text-xs">{c.ico ?? '—'}</td>
                  <td className="px-6 py-3.5 text-gray-500 font-mono text-xs">{c.dic ?? '—'}</td>
                  <td className="px-6 py-3.5 text-gray-600">{c.city ?? '—'}</td>
                  <td className="px-6 py-3.5 text-gray-600">{c.email ?? '—'}</td>
                  <td className="px-6 py-3.5 text-right">
                    {isAdmin && (
                      <>
                        <button onClick={() => openEdit(c)} className="text-gray-400 hover:text-[#F04E12] transition-colors mr-3 text-xs font-medium">
                          Upravit
                        </button>
                        <button onClick={() => handleDelete(c.id)} className="text-gray-400 hover:text-red-500 transition-colors text-xs font-medium">
                          Smazat
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
            </div>
          </>
        )}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh] max-h-[90dvh]">
            <div className="h-1 bg-[#F04E12] shrink-0" />
            <div className="flex flex-col min-h-0 flex-1">
              <div className="flex items-center justify-between px-6 pt-6 pb-4 shrink-0">
                <h2 className="text-lg font-bold text-[#111111]">
                  {editing ? 'Upravit klienta' : 'Přidat klienta'}
                </h2>
                <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-600">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-2">
              <div className="space-y-4">
                {/* Country */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Země</label>
                  <select
                    value={country}
                    onChange={(e) => {
                      setCountry(e.target.value)
                      setLookupError('')
                      setIsVatPayer(null)
                    }}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>{c.label}</option>
                    ))}
                  </select>
                </div>

                {/* IČO / VAT ID + lookup */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">{icoLabel}</label>
                  <div className="flex gap-2">
                    <input
                      {...field('ico')}
                      className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                      placeholder={icoPlaceholder}
                    />
                    <button
                      type="button"
                      onClick={lookupCompany}
                      disabled={lookupLoading}
                      className="px-4 py-2 bg-[#F04E12]/10 text-[#F04E12] rounded-lg text-sm font-medium hover:bg-[#F04E12]/20 transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      {lookupLoading ? '…' : lookupBtnLabel}
                    </button>
                  </div>
                  {lookupError && <p className="text-red-500 text-xs mt-1">{lookupError}</p>}
                </div>

                <FormField label="Název *" placeholder="Firma s.r.o." {...field('name')} />

                {/* DIČ with VAT-payer badge */}
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <label className="text-xs font-medium text-gray-600">DIČ</label>
                    {isVatPayer === false && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        Neplátce DPH
                      </span>
                    )}
                    {isVatPayer === true && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-green-50 text-green-700 border border-green-200">
                        Plátce DPH
                      </span>
                    )}
                  </div>
                  <input
                    {...field('dic')}
                    placeholder={country === 'CZ' ? 'CZ12345678' : 'EU VAT number'}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                  />
                </div>

                <FormField label="Ulice a číslo" placeholder="Česká 35" {...field('address')} />

                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Město" placeholder="Praha" {...field('city')} />
                  <FormField label="PSČ" placeholder="110 00" {...field('zip')} />
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Typ klienta</label>
                  <select
                    value={form.entity_type}
                    onChange={(e) => { setTypeFromAres(false); setForm((f) => ({ ...f, entity_type: e.target.value })) }}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                  >
                    <option value="">Neurčeno</option>
                    <option value="firma">Firma (s.r.o., a.s., spolek ...)</option>
                    <option value="osvc">OSVČ (fyzická osoba podnikající)</option>
                  </select>
                  {typeFromAres && <p className="text-xs text-gray-500 mt-1">Určeno podle ARES</p>}
                </div>

                {form.entity_type === 'firma' && (
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">Zástupce (pro {TERMS_ABBR})</label>
                    <textarea
                      value={form.represented_by}
                      onChange={(e) => setForm((f) => ({ ...f, represented_by: e.target.value }))}
                      rows={2}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
                    />
                    <p className="mt-1 text-xs text-gray-500">Pište ve 7. pádu za slovem zastoupená, například: jednatelem Janem Novákem.</p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Email" placeholder="info@firma.cz" {...field('email')} />
                  <FormField label="Telefon" placeholder="+420 000 000 000" {...field('phone')} />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Kontaktní osoba" placeholder="Jméno a příjmení" {...field('contact_name')} />
                  <FormField label="E-mail kontaktní osoby" placeholder="jmeno@firma.cz" {...field('contact_email')} />
                </div>
                <p className="-mt-2 text-xs text-gray-500">Použije se v objednávkách k potvrzení {TERMS_ABBR}. Nepovinné.</p>
              </div>

              {error && <p className="text-red-500 text-sm mt-4">{error}</p>}
              </div>

              <div className="flex gap-3 px-6 py-4 shrink-0 border-t border-gray-100">
                <button
                  onClick={() => setShowModal(false)}
                  className="flex-1 py-2.5 border border-gray-200 rounded-lg text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  Zrušit
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex-1 py-2.5 bg-[#F04E12] text-white rounded-lg text-sm font-semibold hover:bg-[#d9430f] transition-colors disabled:opacity-60"
                >
                  {saving ? 'Ukládám…' : 'Uložit'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function FormField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1.5">{label}</label>
      <input
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
      />
    </div>
  )
}
