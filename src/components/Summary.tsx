import { useState } from 'react'
import { formatKm, scoreEmoji } from '../game/format'
import { copyText, MODE_LABELS, shareText, whatsAppUrl } from '../game/share'
import { maxScore, totalScore, type Game, type RoundResult } from '../game/state'

function detail(r: RoundResult): string {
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
        <p className="round">{MODE_LABELS[game.mode]} · final score</p>
        <p className="total">{totalScore(game)}<small> / {maxScore(game)}</small></p>
        <ol>
          {game.results.map((r) => (
            <li key={r.city.id}>
              <span>{scoreEmoji(r.score)}</span>
              <span>
                {r.city.name}, {r.city.country}
                <small>{detail(r)}</small>
              </span>
              <span>
                {r.score * r.multiplier}
                {r.multiplier > 1 && <small>{r.score} × {r.multiplier}</small>}
              </span>
            </li>
          ))}
        </ol>
        <div className="actions">
          <a className="button whatsapp" href={whatsAppUrl(text)} target="_blank" rel="noreferrer">
            Share on WhatsApp
          </a>
          <button onClick={async () => setCopyLabel((await copyText(text)) ? 'Copied' : 'Could not copy')}>
            {copyLabel}
          </button>
          <button className="primary" onClick={onPlayAgain}>Play again</button>
        </div>
        <p className="credits">
          Imagery: NASA GIBS and <a href="https://s2maps.eu" target="_blank" rel="noreferrer">Sentinel-2 cloudless</a> by
          EOX (modified Copernicus data 2016 &amp; 2017). Cities:{' '}
          <a href="https://www.geonames.org" target="_blank" rel="noreferrer">GeoNames</a>, CC BY 4.0.
          Populations: Wikipedia and Wikidata.
        </p>
      </section>
    </div>
  )
}
