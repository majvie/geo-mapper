import { useState } from 'react'
import { formatKm, formatPercent, scoreEmoji } from '../game/format'
import { isDaily } from '../game/atlas'
import { sentence } from '../game/reveal'
import { copyText, gameTitle, shareText, whatsAppUrl } from '../game/share'
import { maxScore, totalScore, type Game, type RoundResult } from '../game/state'

function title({ task }: RoundResult): string {
  switch (task.kind) {
    case 'city': return `${task.city.name}, ${task.city.country}`
    case 'feature': return sentence(task.feature.name)
    case 'group': return task.group.include.map((c) => c.name).join(', ')
    case 'formation': return task.formation.cities.map((c) => c.name).join(', ')
  }
}

function detail(r: RoundResult): string {
  if (r.task.kind === 'group' && r.guess.kind === 'circle') {
    const inside = r.task.group.exclude.filter((c) => r.wrong!.includes(c.id)).length
    return `${formatPercent(r.overlap!)} overlap${inside ? ` · ${inside} should be outside` : ''}`
  }
  if (r.task.kind === 'formation') return `${formatPercent(r.overlap!)} overlap · ${formatKm(r.distanceKm)} off on average`
  if (r.task.kind === 'feature' && r.hit) return 'You hit it'
  if (r.guess.kind === 'circle') return `${r.hit ? 'Inside' : `${formatKm(r.distanceKm)} outside`} your ${formatKm(r.guess.circle.radiusKm)} circle`
  if (r.hit) return 'Inside your area'
  if (r.parts) return `${formatKm(r.distanceKm)} · location ${r.parts.location}, population ${r.parts.population}`
  return formatKm(r.distanceKm)
}

interface Props {
  game: Game
  onPlayAgain: () => void
}

export function Summary({ game, onPlayAgain }: Props) {
  const [copyLabel, setCopyLabel] = useState('Copy result')
  const text = shareText(game, window.location.href)

  return (
    <div className="overlay">
      <section className="summary" role="dialog" aria-label="Final score">
        <p className="round">{gameTitle(game)} · final score</p>
        <p className="total">{totalScore(game)}<small> / {maxScore(game)}</small></p>
        <ol>
          {game.results.map((r, i) => (
            <li key={i}>
              <span>{scoreEmoji(r.score)}</span>
              <span>
                {title(r)}
                <small>{detail(r)}</small>
              </span>
              <span>
                {r.score * r.multiplier}
                {r.multiplier > 1 && <small>{r.score} × {r.multiplier}</small>}
              </span>
            </li>
          ))}
        </ol>
        <figure className="preview">
          <figcaption>Your message</figcaption>
          <pre>{text}</pre>
        </figure>
        <div className="actions">
          <a className="button whatsapp" href={whatsAppUrl(text)} target="_blank" rel="noreferrer">
            Share on WhatsApp
          </a>
          <button onClick={async () => setCopyLabel((await copyText(text)) ? 'Copied' : 'Could not copy')}>
            {copyLabel}
          </button>
          <button className="primary" onClick={onPlayAgain}>
            {game.mode === 'atlas' && isDaily(game.seed) ? 'Practice game' : 'Play again'}
          </button>
        </div>
        {game.mode === 'atlas' && isDaily(game.seed) && <p className="credits">A new daily Atlas starts at midnight.</p>}
        <p className="credits">
          Imagery: NASA GIBS and <a href="https://s2maps.eu" target="_blank" rel="noreferrer">Sentinel-2 cloudless</a> by
          EOX (modified Copernicus data 2016 &amp; 2017). Cities:{' '}
          <a href="https://www.geonames.org" target="_blank" rel="noreferrer">GeoNames</a>, CC BY 4.0.
          Populations: Wikipedia and Wikidata. Rivers, lakes and other shapes: Natural Earth.
        </p>
      </section>
    </div>
  )
}
