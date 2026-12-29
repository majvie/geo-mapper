import { isDaily } from './atlas'
import { scoreEmoji } from './format'
import { maxScore, totalScore, type Game, type Mode } from './state'

export const MODE_LABELS: Record<Mode, string> = {
  classic: 'Classic',
  confidence: 'Confidence',
  population: 'Population',
  budget: 'Budget',
  encircle: 'Encircle',
  atlas: 'Atlas',
  constellations: 'Constellations',
}

/** Atlas games of the day are named after their date. */
export const gameTitle = ({ mode, seed }: Game) =>
  MODE_LABELS[mode] + (mode === 'atlas' && isDaily(seed) ? ` ${seed}` : '')

/** Link that starts the same mode with the same five rounds. */
export function challengeUrl(game: Game, page: string): string {
  const url = new URL(page)
  url.hash = ''
  url.search = new URLSearchParams({ mode: game.mode, seed: game.seed }).toString()
  return url.toString()
}

/** Leaves out all names so that friends can still play the same game. */
export function shareText(game: Game, page: string): string {
  const lines = [
    `🌍 Geo Mapper · ${gameTitle(game)}`,
    game.results.map((r) => `${scoreEmoji(r.score)} ${r.score}`).join('    '),
    `Total: ${totalScore(game)}/${maxScore(game)}`,
  ]
  // A link to a computer at home would not work for anyone else.
  if (new URL(page).protocol === 'https:') lines.push(`Can you beat me? ${challengeUrl(game, page)}`)
  return lines.join('\n')
}

export const whatsAppUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // The clipboard API needs https; this older way also works on a local address.
    const area = document.createElement('textarea')
    area.value = text
    area.style.cssText = 'position:fixed;opacity:0'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}
