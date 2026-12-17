import { randomInt, randomUUID } from "node:crypto"
import { Hono, type Context } from "hono"
import { getCookie, setCookie } from "hono/cookie"
import { createGame, getPrompt, reducer, type Player, type State } from "../cuttle/engine.ts"
import { GamePage, Lobby } from "./views.tsx"

type Game = {
  state: State
  // Secret cookie value for each seat. Null while the seat is still open.
  seatTokens: [string | null, string | null]
}

// Games live in memory only, so they are lost when the server restarts.
const games = new Map<string, Game>()

function shuffledDeck() {
  const deck = Array.from({ length: 52 }, (_, card) => card)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[deck[i], deck[j]] = [deck[j]!, deck[i]!]
  }
  return deck
}

const seatCookieName = (gameId: string) => `seat-${gameId}`

// The seat this browser already has in the game, if any.
function findSeat(c: Context, gameId: string, game: Game): Player | null {
  const token = getCookie(c, seatCookieName(gameId))
  const seat = token ? game.seatTokens.indexOf(token) : -1
  return seat === 0 || seat === 1 ? seat : null
}

// Gives this browser the first open seat, if there is one.
function claimSeat(c: Context, gameId: string, game: Game): Player | null {
  const seat = game.seatTokens.indexOf(null)
  if (seat !== 0 && seat !== 1) return null

  const token = randomUUID()
  game.seatTokens[seat] = token
  setCookie(c, seatCookieName(gameId), token, { httpOnly: true, sameSite: "Lax", path: "/" })
  return seat
}

const app = new Hono()

app.get("/", c => c.html(<Lobby />))

app.post("/games", c => {
  const id = randomUUID().slice(0, 8)
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]!
  games.set(id, { state: createGame(shuffledDeck(), 1, seed), seatTokens: [null, null] })
  return c.redirect(`/games/${id}`, 303)
})

// Opening the link takes a seat, so the creator becomes Player 1 and the first friend to open it Player 2.
app.get("/games/:id", c => {
  const id = c.req.param("id")
  const game = games.get(id)
  if (!game) return c.text("Game not found", 404)

  const seat = findSeat(c, id, game) ?? claimSeat(c, id, game)
  if (seat === null) return c.text("This game is full", 403)

  const waitingForOpponent = game.seatTokens.includes(null)
  return c.html(<GamePage id={id} state={game.state} seat={seat} waitingForOpponent={waitingForOpponent} />)
})

// The form only sends an index into the current prompt, never an action, so nobody can act for the other seat.
app.post("/games/:id/act", async c => {
  const id = c.req.param("id")
  const game = games.get(id)
  if (!game) return c.text("Game not found", 404)

  const seat = findSeat(c, id, game)
  if (seat === null) return c.text("You are not in this game", 403)
  if (game.seatTokens.includes(null)) return c.text("Waiting for an opponent to join", 400)

  const prompt = getPrompt(game.state)
  if (prompt.player !== seat) return c.text("It is not your move", 400)

  const { index } = await c.req.parseBody()
  const action = prompt.actions[Number(index)]
  if (!action) return c.text("That action does not exist", 400)

  game.state = reducer(game.state, action)
  return c.redirect(`/games/${id}`, 303)
})

export default app
