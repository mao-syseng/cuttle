import { useState } from "react"
import { Game } from "./Game"

type Match = {
  id: number
  deck: number[]
  seed: number
}

function shuffleDeck(): number[] {
  const deck = Array.from({ length: 52 }, (_, card) => card)

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }

  return deck
}

function App() {
  const [match, setMatch] = useState<Match | null>(null)

  function startGame() {
    const deck = shuffleDeck()
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!

    setMatch(previous => ({
      id: (previous?.id ?? 0) + 1,
      deck,
      seed,
    }))
  }

  return (
    <>
      <button type="button" onClick={startGame}>
        {match ? "New game" : "Start"}
      </button>

      {match && <Game key={match.id} deck={match.deck} seed={match.seed} />}
    </>
  )
}

export default App
