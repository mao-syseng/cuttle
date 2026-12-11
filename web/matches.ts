import { randomInt, randomUUID } from "node:crypto"
import { createGame, getPrompt, reducer, type Player, type State } from "../cuttle/engine.ts"

export type Match = {
  id: string
  state: State
  // Bumped on every move so a stale click on an old page can be rejected.
  version: number
  // Secret cookie value for each seat. Null while the seat is open.
  tokens: [string | null, string | null]
}

const matches = new Map<string, Match>()

function shuffledDeck() {
  const deck = Array.from({ length: 52 }, (_, card) => card)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[deck[i], deck[j]] = [deck[j]!, deck[i]!]
  }
  return deck
}

export function createMatch(): Match {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]!
  const match: Match = {
    id: randomUUID().slice(0, 8),
    state: createGame(shuffledDeck(), 1, seed),
    version: 0,
    tokens: [null, null],
  }
  matches.set(match.id, match)
  return match
}

export const getMatch = (id: string) => matches.get(id)
export const listMatches = () => [...matches.values()].reverse()
export const isFull = (match: Match) => match.tokens.every(token => token !== null)

export function seatOf(match: Match, token: string | undefined): Player | null {
  if (!token) return null
  const seat = match.tokens.indexOf(token)
  return seat === 0 || seat === 1 ? seat : null
}

// Takes the first open seat and returns the secret token for it.
export function join(match: Match): { seat: Player; token: string } | null {
  const seat = match.tokens.indexOf(null)
  if (seat !== 0 && seat !== 1) return null
  const token = randomUUID()
  match.tokens[seat] = token
  return { seat, token }
}

export type ActResult = { ok: true } | { ok: false; reason: string }

// The client only sends an index into the current prompt, never an action, so it cannot act for the other seat.
export function act(match: Match, seat: Player, version: number, index: number): ActResult {
  if (!isFull(match)) return { ok: false, reason: "Waiting for an opponent to join." }
  if (version !== match.version) return { ok: false, reason: "The game has changed since that page loaded." }

  const prompt = getPrompt(match.state)
  if (prompt.player !== seat) return { ok: false, reason: "It is not your move." }
  const action = prompt.actions[index]
  if (!action) return { ok: false, reason: "That action does not exist." }

  match.state = reducer(match.state, action)
  match.version++
  return { ok: true }
}
