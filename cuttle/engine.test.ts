import { describe, expect, it } from "bun:test"
import { createGame, getPrompt, getView, pointController, reducer, score } from "./engine.ts"
import type { Card, Play, Player, Point, State } from "./engine.ts"

const fullDeck = Array.from({ length: 52 }, (_, card) => card)

type Position = {
  hand?: Card[]
  opponent?: Card[]
  deck?: Card[]
  points?: Point[]
  royals?: Card[][]
  scrap?: Card[]
  seed?: number
}

function position({ hand = [], opponent = [], deck = [], points = [], royals = [], scrap = [], seed = 0 }: Position = {}): State {
  return {
    ...createGame(fullDeck, 1, seed),
    players: [
      { hand, royals: royals[0] ?? [] },
      { hand: opponent, royals: royals[1] ?? [] },
    ],
    deck,
    points,
    scrap,
  }
}

function play(state: State, move: Play): State {
  return reducer(state, { type: "play", player: state.turn, play: move })
}

function accept(state: State): State {
  const { player } = getPrompt(state)
  if (player === null) throw new Error("The game has already finished.")
  return reducer(state, { type: "accept", player })
}

function oneOff(state: State, card: Card, target?: Card): State {
  const move: Play = target === undefined ? { mode: "one-off", card } : { mode: "one-off", card, target }
  return accept(play(state, move))
}

describe("turns and results", () => {
  it("draws the top card, passes the turn, and preserves the input state", () => {
    const initial = createGame(fullDeck)
    const before = structuredClone(initial)
    const next = reducer(initial, { type: "draw", player: 0 })

    expect(initial.players.map(({ hand }) => hand.length)).toEqual([5, 6])
    expect(next.players[0].hand).toEqual([0, 1, 2, 3, 4, 11])
    expect(next.deck[0]).toBe(12)
    expect(next.turn).toBe(1)
    expect(initial).toEqual(before)
  })

  it("draws into a hand of eight cards and passes the turn", () => {
    const initial = position({ hand: [0, 1, 2, 3, 4, 5, 6, 7], deck: [8, 9] })
    const next = reducer(initial, { type: "draw", player: 0 })

    expect(next.players[0].hand).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    expect(next.phase).toEqual({ kind: "turn" })
    expect(getPrompt(next).player).toBe(1)
  })

  it("rejects out-of-turn actions and cards outside the player's hand", () => {
    const initial = createGame(fullDeck)
    const before = structuredClone(initial)

    expect(() => reducer(initial, { type: "draw", player: 1 })).toThrow()
    expect(() => play(initial, { mode: "royal", card: 11 })).toThrow()
    expect(initial).toEqual(before)
  })

  it("awards an immediate win when a King lowers the goal to the current score", () => {
    const initial = position({
      hand: [12],
      points: [
        { card: 9, originalPlayer: 0, jacks: [] },
        { card: 3, originalPlayer: 0, jacks: [] },
      ],
    })
    const next = play(initial, { mode: "royal", card: 12 })

    expect(score(next, 0)).toEqual({ points: 14, goal: 14 })
    expect(next.phase).toEqual({ kind: "finished", winner: 0 })
    expect(() => reducer(next, { type: "pass", player: 0 })).toThrow()
  })

  it("ends in a draw after three consecutive passes with an empty deck", () => {
    let state = position()
    for (const player of [0, 1, 0] satisfies Player[]) {
      state = reducer(state, { type: "pass", player })
    }
    expect(state.phase).toEqual({ kind: "finished", winner: null })
    expect(getPrompt(state)).toEqual({ player: null, actions: [] })
  })
})

describe("one-offs", () => {
  it("resolves Four only when the counter chain leaves it active", () => {
    const initial = position({ hand: [3, 1], opponent: [14, 17, 18, 19, 20] })
    const pending = play(initial, { mode: "one-off", card: 3 })
    expect(pending.turn).toBe(0)
    expect(getPrompt(pending).player).toBe(1)
    const blocked = reducer(pending, { type: "counter", player: 1, card: 14 })
    expect(getPrompt(blocked).player).toBe(0)
    expect(accept(blocked).players[1].hand).toEqual([17, 18, 19, 20])

    const restored = reducer(blocked, { type: "counter", player: 0, card: 1 })
    const resolved = accept(restored)
    expect(resolved.players[1].hand).toHaveLength(2)
    expect(resolved.scrap).toHaveLength(5)
    expect(resolved.phase.kind).toBe("turn")
    expect(resolved.turn).toBe(1)
  })

  it("uses the seed to scrap two distinct opposing cards reproducibly", () => {
    const opponent = [17, 18, 19, 20]
    const initial = position({ hand: [3], opponent, seed: 42 })
    const next = oneOff(initial, 3)
    const discarded = next.scrap.slice(1)

    expect(next).toEqual(oneOff(initial, 3))
    expect(new Set(discarded).size).toBe(2)
    expect(opponent).toEqual(expect.arrayContaining(discarded))
    expect(next.players[1].hand).toEqual(opponent.filter(card => !discarded.includes(card)))
    expect(oneOff(position({ hand: [3], opponent, seed: 1000 }), 3).scrap).not.toEqual(next.scrap)
  })

  it.each([[], [17]].map(opponent => ({ opponent })))(
    "scraps the entire opposing hand when it has fewer than two cards ($opponent)",
    ({ opponent }) => {
      const next = oneOff(position({ hand: [3], opponent }), 3)
      expect(next.players[1].hand).toEqual([])
      expect(next.scrap).toEqual([3, ...opponent])
    },
  )

  it("keeps both cards drawn by Five even when the hand grows to nine", () => {
    const next = oneOff(position({ hand: [4, 0, 1, 2, 3, 5, 6, 7], deck: [11, 12, 13] }), 4)
    expect(next.players[0].hand).toEqual([0, 1, 2, 3, 5, 6, 7, 11, 12])
    expect(next.deck).toEqual([13])
    expect(next.scrap).toEqual([4])
    expect(next.phase).toEqual({ kind: "turn" })
    expect(getPrompt(next).player).toBe(1)
  })

  it("draws the last card for Five when only one remains", () => {
    const next = oneOff(position({ hand: [4], deck: [12] }), 4)
    expect(next.players[0].hand).toEqual([12])
    expect(next.deck).toEqual([])
    expect(next.turn).toBe(1)
  })

  it("puts the unplayed Seven reveal back on top of the deck", () => {
    const revealed = oneOff(position({ hand: [6], deck: [9, 12, 13] }), 6)
    expect(revealed.phase).toEqual({ kind: "seven", cards: [9, 12] })

    const next = play(revealed, { mode: "points", card: 9 })
    expect(next.points[0]?.card).toBe(9)
    expect(next.deck).toEqual([12, 13])
  })

  it("puts an opposing point card on top of the deck with Nine", () => {
    const field: Point[] = [{ card: 9, originalPlayer: 1, jacks: [] }]
    const next = oneOff(position({ hand: [8], deck: [12], points: field }), 8, 9)

    expect(next.points).toEqual([])
    expect(next.deck).toEqual([9, 12])
    expect(reducer(next, { type: "draw", player: 1 }).players[1].hand).toEqual([9])
  })

  it("restores control of a point card when Nine removes the opposing Jack", () => {
    const field: Point[] = [{ card: 9, originalPlayer: 0, jacks: [{ card: 10, player: 1 }] }]
    const next = oneOff(position({ hand: [8], deck: [12], points: field }), 8, 10)

    expect(next.deck).toEqual([10, 12])
    const [point] = next.points
    if (!point) throw new Error("Expected the point card to remain in play.")
    expect(point.jacks).toEqual([])
    expect(pointController(point)).toBe(0)
  })
})

describe("views", () => {
  it("hides the opponent's hand, the deck, and the seed", () => {
    const view = getView(position({ hand: [0, 1], opponent: [17, 18, 19], deck: [30, 31], seed: 7 }), 0)

    expect(view.players[0]).toMatchObject({ hand: [0, 1], handSize: 2 })
    expect(view.players[1]).toMatchObject({ hand: null, handSize: 3 })
    expect(view.deckSize).toBe(2)
    expect(JSON.stringify(view)).not.toMatch(/30|31|17|18|19|randomSeed|"deck"/)
  })

  it("shows the opponent's hand only to the player controlling an Eight", () => {
    const state = position({ hand: [0], opponent: [17, 18], royals: [[7], []] })

    expect(getView(state, 0).players[1].hand).toEqual([17, 18])
    expect(getView(state, 1).players[0].hand).toBeNull()
  })

  it("does not reveal a hand for an Eight played as a point", () => {
    const state = position({ opponent: [17], points: [{ card: 7, originalPlayer: 0, jacks: [] }] })
    expect(getView(state, 0).players[1].hand).toBeNull()
  })

  it("shows cards revealed by a Seven to both players", () => {
    const revealed = oneOff(position({ hand: [6], deck: [9, 12, 13] }), 6)

    for (const viewer of [0, 1] as const) {
      expect(getView(revealed, viewer).phase).toEqual({ kind: "seven", cards: [9, 12] })
    }
  })

  it("returns a copy that cannot change the state", () => {
    const state = position({ hand: [0], scrap: [5] })
    getView(state, 0).scrap.push(9)
    expect(state.scrap).toEqual([5])
  })
})
