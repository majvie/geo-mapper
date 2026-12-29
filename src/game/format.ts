const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const rough = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 })

export const formatKm = (km: number) => `${number.format(km)} km`
export const formatArea = (km2: number) => `${rough.format(km2)} km²`
export const formatPercent = (share: number) => `${Math.round(share * 100)}%`
export const formatCount = (n: number) => number.format(n)

export function scoreEmoji(score: number): string {
  if (score >= 95) return '🎯'
  if (score >= 80) return '🟢'
  if (score >= 55) return '🟡'
  if (score >= 30) return '🟠'
  return '🔴'
}
