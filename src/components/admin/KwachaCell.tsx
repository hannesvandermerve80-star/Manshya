/** List cell for an amount stored in ngwee: shows kwacha, for example K1,250.50. */
export function KwachaCell({ cellData }: { cellData?: unknown }) {
  const ngwee = typeof cellData === 'number' ? cellData : Number(cellData)
  if (cellData === null || cellData === undefined || cellData === '' || !Number.isFinite(ngwee)) return <span>—</span>
  const text = (Math.abs(ngwee) / 100).toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{ngwee < 0 ? '−' : ''}K{text}</span>
}
