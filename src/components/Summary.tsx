import { useState } from 'react'
import { formatKm, scoreEmoji } from '../game/format'
import { MAX_TOTAL } from '../game/scoring'
import { totalScore, type Game } from '../game/state'

interface Props {
  game: Game
  onPlayAgain: () => void
}

export function Summary({ game, onPlayAgain }: Props) {
  const [copyLabel, setCopyLabel] = useState('Copy result')
  const total = totalScore(game)

  const copy = async () => {
    const mode = game.mode === 'classic' ? 'Classic' : 'Confidence'
    const rounds = game.results.map((r) => `${scoreEmoji(r.score)}${r.score}`).join(' ')
    try {
      await navigator.clipboard.writeText(`Geo Mapper · ${mode}\n${rounds}\n${total}/${MAX_TOTAL}`)
      setCopyLabel('Copied')
    } catch {
      setCopyLabel('Could not copy')
    }
  }

  return (
    <div className="overlay">
      <section className="summary" role="dialog" aria-label="Final score">
        <p className="round">Final score</p>
        <p className="total">{total}<small> / {MAX_TOTAL}</small></p>
        <ol>
          {game.results.map((r) => (
            <li key={r.city.id}>
              <span>{scoreEmoji(r.score)}</span>
              <span>
                {r.city.name}, {r.city.country}
                <small>{r.hit ? 'Inside your area' : formatKm(r.distanceKm)}</small>
              </span>
              <span>{r.score * r.multiplier}<small>{r.score} × {r.multiplier}</small></span>
            </li>
          ))}
        </ol>
        <div className="buttons">
          <button onClick={copy}>{copyLabel}</button>
          <button className="primary" onClick={onPlayAgain} autoFocus>Play again</button>
        </div>
      </section>
    </div>
  )
}
