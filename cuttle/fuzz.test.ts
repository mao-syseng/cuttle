import { describe, expect, it } from "bun:test"
import { createGame, getPrompt, reducer } from "./engine.ts"
import type { Card, State } from "./engine.ts"

const GAMES = 3000
const MAX_STEPS = 2000

// Small seeded generator so a failing game can be replayed from its number.
function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

function shuffled(next: () => number): Card[] {
  const deck = Array.from({ length: 52 }, (_, card) => card)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j]!, deck[i]!]
  }
  return deck
}

// Every card must be in exactly one place, including cards held by a pending phase.
function cardsInPlay(state: State): Card[] {
  const cards = [...state.deck, ...state.scrap]
  for (const { hand, royals } of state.players) cards.push(...hand, ...royals)
  for (const point of state.points) cards.push(point.card, ...point.jacks.map(jack => jack.card))
  if (state.phase.kind === "seven") cards.push(...state.phase.cards)
  if (state.phase.kind === "counter") cards.push(state.phase.effect.card, ...state.phase.counters)
  return cards
}

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(message)
}

describe("random play", () => {
  it(
    `finishes ${GAMES} games without losing cards, getting stuck, or mutating input`,
    () => {
      for (let game = 0; game < GAMES; game++) {
        const next = random(game + 1)
        let state = createGame(shuffled(next), next() < 0.5 ? 0 : 1, game)

        for (let step = 0; state.phase.kind !== "finished"; step++) {
          const where = `game ${game}, step ${step}, phase ${state.phase.kind}`
          check(step < MAX_STEPS, `${where}: did not finish`)

          const prompt = getPrompt(state)
          check(prompt.actions.length > 0, `${where}: no actions available`)

          const before = structuredClone(state)
          const after = reducer(state, prompt.actions[Math.floor(next() * prompt.actions.length)]!)
          check(Bun.deepEquals(state, before), `${where}: input state was mutated`)

          const cards = cardsInPlay(after)
          check(cards.length === 52 && new Set(cards).size === 52, `${where}: cards were lost or duplicated`)
          state = after
        }

        expect(getPrompt(state)).toEqual({ player: null, actions: [] })
      }
    },
    60_000,
  )
})
