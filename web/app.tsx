import { Hono, type Context } from "hono"
import { getCookie, setCookie } from "hono/cookie"
import { act, createMatch, getMatch, join, listMatches, seatOf, type Match } from "./matches.ts"
import { JoinPage, Lobby, MatchPage, Message } from "./views.tsx"

const app = new Hono()

const cookieName = (match: Match) => `seat-${match.id}`

function takeSeat(c: Context, match: Match) {
  const seat = join(match)
  if (!seat) return false
  // Lax keeps the cookie off cross-site POSTs, which is the only CSRF protection these forms need.
  setCookie(c, cookieName(match), seat.token, { httpOnly: true, sameSite: "Lax", path: "/" })
  return true
}

app.get("/", c => c.html(<Lobby matches={listMatches()} />))

app.post("/games", c => {
  const match = createMatch()
  takeSeat(c, match)
  return c.redirect(`/games/${match.id}`, 303)
})

app.get("/games/:id", c => {
  const match = getMatch(c.req.param("id"))
  if (!match) return c.html(<Message title="Game not found" />, 404)

  const seat = seatOf(match, getCookie(c, cookieName(match)))
  if (seat === null) return c.html(<JoinPage match={match} />)
  return c.html(<MatchPage match={match} seat={seat} />)
})

app.post("/games/:id/join", c => {
  const match = getMatch(c.req.param("id"))
  if (!match) return c.html(<Message title="Game not found" />, 404)

  const alreadySeated = seatOf(match, getCookie(c, cookieName(match))) !== null
  if (!alreadySeated && !takeSeat(c, match)) {
    return c.html(<Message title="Game full">Both seats are taken.</Message>, 409)
  }
  return c.redirect(`/games/${match.id}`, 303)
})

app.post("/games/:id/act", async c => {
  const match = getMatch(c.req.param("id"))
  if (!match) return c.html(<Message title="Game not found" />, 404)

  const seat = seatOf(match, getCookie(c, cookieName(match)))
  if (seat === null) return c.html(<Message title="You are not in this game" />, 403)

  const form = await c.req.parseBody()
  const result = act(match, seat, Number(form.version), Number(form.index))
  if (!result.ok) {
    return c.html(
      <Message title="Move rejected">
        <p>{result.reason}</p>
        <p>
          <a href={`/games/${match.id}`}>Back to the game</a>
        </p>
      </Message>,
      409,
    )
  }
  return c.redirect(`/games/${match.id}`, 303)
})

export default app
