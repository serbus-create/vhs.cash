'use client'

import { CASH_LIMIT_CZK, PAYMENT_METHOD_LABELS } from '@/lib/utils'

interface Props {
  value: 'prevod' | 'hotove'
  onChange: (value: 'prevod' | 'hotove') => void
  /** celková částka faktury v Kč; null, pokud ji nelze určit (cizí měna bez kurzu) */
  amountCzk: number | null
  disabled?: boolean
}

/** Výběr formy úhrady faktury. Hlášky o limitu jsou jen upozornění, uložení neblokují. */
export default function PaymentMethodField({ value, onChange, amountCzk, disabled }: Props) {
  const overLimit = value === 'hotove' && amountCzk != null && amountCzk > CASH_LIMIT_CZK
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1.5">Forma úhrady</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value === 'hotove' ? 'hotove' : 'prevod')}
        disabled={disabled}
        className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#F04E12]"
      >
        <option value="prevod">{PAYMENT_METHOD_LABELS.prevod}</option>
        <option value="hotove">{PAYMENT_METHOD_LABELS.hotove}</option>
      </select>
      {value === 'hotove' && (
        <p className="mt-1.5 text-xs text-gray-500">
          Na faktuře se nebude zobrazovat QR kód ani číslo účtu. Po přijetí platby fakturu označte jako zaplacenou.
        </p>
      )}
      {overLimit && (
        <p className="mt-1.5 text-xs rounded-md border border-yellow-300 bg-yellow-50 text-yellow-800 px-2.5 py-1.5">
          Hotovostní platba nad 270 000 Kč je podle zákona č. 254/2004 Sb. zakázaná. Zvolte platbu převodem.
        </p>
      )}
    </div>
  )
}
