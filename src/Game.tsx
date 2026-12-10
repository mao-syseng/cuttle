import { useReducer } from "react"
import { createGame, getPrompt, reducer, type Card } from "./cuttle/engine.ts"

export function Game({ deck, seed }: { deck: Card[]; seed: number }) {
  const [state, dispatch] = useReducer(reducer, { deck, seed }, ({ deck, seed }) => createGame(deck, 1, seed))

  const prompt = getPrompt(state)
  return (
    <>
      <p>player:{prompt.player}</p>
      <ul>
        actions:
        {prompt.actions?.map(a => (
          <li>
            player: {a.player} - type: {a.type}
          </li>
        ))}
      </ul>
      <p>selection cards: {prompt.selection?.cards.join(", ")}</p>
    </>
  )
}
