import type { Child } from "hono/jsx"
import { raw } from "hono/html"
import { getPrompt, getView, pointController, score, type Action, type Card, type Player, type View } from "../cuttle/engine.ts"
import { isFull, type Match } from "./matches.ts"

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
const SUITS = ["♣", "♦", "♥", "♠"]
const ONE_OFF_EFFECTS: Record<number, string> = {
  1: "scrap all point cards",
  2: "scrap a royal, or counter a one-off",
  3: "take a card from the scrap pile",
  4: "opponent discards two random cards",
  5: "draw two cards",
  6: "scrap all royals",
  7: "play one of the top two cards",
  9: "put a card on top of the deck",
}

export const cardName = (card: Card) => `${RANKS[card % 13]}${SUITS[Math.floor(card / 13)]}`
const label = (player: Player) => `Player ${player + 1}`
const otherPlayer = (player: Player): Player => (player === 0 ? 1 : 0)

function CardView({ card }: { card: Card }) {
  const suit = Math.floor(card / 13)
  return <span class={suit === 1 || suit === 2 ? "card red" : "card"}>{cardName(card)}</span>
}

function Cards({ cards, empty = "none" }: { cards: Card[]; empty?: string }) {
  if (!cards.length) return <>{empty}</>
  return (
    <>
      {cards.map(card => (
        <CardView card={card} />
      ))}
    </>
  )
}

export function Layout({ title, refresh, children }: { title: string; refresh?: boolean; children?: Child }) {
  return (
    <>
      {raw("<!DOCTYPE html>")}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          {refresh && <meta http-equiv="refresh" content="3" />}
          <title>{title}</title>
          <style>{`
            body { font-family: system-ui, sans-serif; max-width: 50rem; margin: 1rem auto; padding: 0 1rem; }
            .card { display: inline-block; border: 1px solid #888; border-radius: 4px; padding: 0 .3rem; margin: 0 .2rem .2rem 0; background: #fff; }
            .red { color: #c00; }
            section { border: 1px solid #ccc; border-radius: 6px; padding: .5rem 1rem; margin: .75rem 0; }
            form { display: inline; }
            li { margin: .3rem 0; }
          `}</style>
        </head>
        <body>{children}</body>
      </html>
    </>
  )
}

export function Lobby({ matches }: { matches: Match[] }) {
  return (
    <Layout title="Cuttle">
      <h1>Cuttle</h1>
      <form method="post" action="/games">
        <button type="submit">Start a new game</button>
      </form>
      <h2>Games</h2>
      {matches.length ? (
        <ul>
          {matches.map(({ id, state, tokens }) => (
            <li>
              <a href={`/games/${id}`}>Game {id}</a>{" "}
              {state.phase.kind === "finished" ? "finished" : tokens.includes(null) ? "waiting for an opponent" : "in progress"}
            </li>
          ))}
        </ul>
      ) : (
        <p>No games yet.</p>
      )}
    </Layout>
  )
}

export function Message({ title, children }: { title: string; children?: Child }) {
  return (
    <Layout title={title}>
      <h1>{title}</h1>
      {children}
      <p>
        <a href="/">Back to the lobby</a>
      </p>
    </Layout>
  )
}

export function JoinPage({ match }: { match: Match }) {
  if (isFull(match)) {
    return <Message title="Game full">Both seats in game {match.id} are taken.</Message>
  }
  return (
    <Message title={`Join game ${match.id}`}>
      <form method="post" action={`/games/${match.id}/join`}>
        <button type="submit">Join this game</button>
      </form>
    </Message>
  )
}

function actionLabel(action: Action, view: View): string {
  switch (action.type) {
    case "draw":
      return "Draw a card"
    case "pass":
      return "Pass (the deck is empty)"
    case "accept":
      return "Let it resolve"
    case "counter":
      return `Counter with ${cardName(action.card)}`
    case "retrieve":
      return `Take ${cardName(action.card)} from the scrap pile`
    case "scrap-revealed":
      return view.phase.kind === "seven"
        ? `Scrap ${cardName(action.card)} and put ${view.phase.cards
            .filter(card => card !== action.card)
            .map(cardName)
            .join(", ") || "nothing"} back on the deck`
        : "Scrap"
    case "play": {
      const { mode, card, target } = action.play
      const name = cardName(card)
      switch (mode) {
        case "points":
          return `Play ${name} for points`
        case "royal":
          return `Play ${name} as a royal`
        case "scuttle":
          return `Scuttle ${cardName(target)} with ${name}`
        case "jack":
          return `Play ${name} to steal ${cardName(target)}`
        case "one-off": {
          const effect = ONE_OFF_EFFECTS[card % 13 + 1]
          return `Play ${name} as a one-off (${effect})${target === undefined ? "" : ` on ${cardName(target)}`}`
        }
      }
    }
  }
}

function Side({ match, view, player }: { match: Match; view: View; player: Player }) {
  const { points, goal } = score(match.state, player)
  const { hand, handSize, royals } = view.players[player]
  const owned = view.points.filter(point => pointController(point) === player)
  const you = player === view.viewer

  return (
    <section>
      <h2>
        {label(player)}
        {you ? " (you)" : ""} — {points} / {goal} points
      </h2>
      <p>
        Hand ({handSize}): {hand ? <Cards cards={hand} empty="empty" /> : "hidden"}
      </p>
      <p>
        Royals: <Cards cards={royals} />
      </p>
      <p>Points:</p>
      {owned.length ? (
        <ul>
          {owned.map(point => (
            <li>
              <CardView card={point.card} />
              {point.jacks.length > 0 && (
                <>
                  {" "}
                  with Jacks <Cards cards={point.jacks.map(jack => jack.card)} />
                </>
              )}
              {pointController(point) !== point.originalPlayer && ` (stolen from ${label(point.originalPlayer)})`}
            </li>
          ))}
        </ul>
      ) : (
        <p>none</p>
      )}
    </section>
  )
}

function Pending({ view }: { view: View }) {
  const { phase, turn } = view
  switch (phase.kind) {
    case "counter": {
      const { effect, counters } = phase
      return (
        <p>
          {label(turn)} played <CardView card={effect.card} /> as a one-off ({ONE_OFF_EFFECTS[effect.card % 13 + 1]})
          {effect.target === undefined ? "" : " targeting "}
          {effect.target !== undefined && <CardView card={effect.target} />}.
          {counters.map((card, i) => (
            <>
              {" "}
              {label(i % 2 === 0 ? otherPlayer(turn) : turn)} countered with <CardView card={card} />.
            </>
          ))}
        </p>
      )
    }
    case "seven":
      return (
        <p>
          {label(turn)} revealed <Cards cards={phase.cards} /> with a Seven.
        </p>
      )
    case "retrieve":
      return <p>{label(turn)} is choosing a card from the scrap pile.</p>
    case "finished":
      return <p>{phase.winner === null ? "The game is a draw." : `${label(phase.winner)} wins!`}</p>
    case "turn":
      return <p>{label(turn)}'s turn.</p>
  }
}

export function MatchPage({ match, seat }: { match: Match; seat: Player }) {
  const view = getView(match.state, seat)
  const opponent = otherPlayer(seat)
  const waiting = !isFull(match)
  const prompt = getPrompt(match.state)
  const myMove = !waiting && prompt.player === seat
  const finished = view.phase.kind === "finished"

  return (
    <Layout title={`Cuttle ${match.id}`} refresh={!myMove && !finished}>
      <p>
        <a href="/">Lobby</a> · Game {match.id} · You are {label(seat)}
      </p>

      {waiting ? (
        <p>
          Waiting for an opponent. Send them <a href={`/games/${match.id}`}>/games/{match.id}</a> to join.
        </p>
      ) : (
        <>
          <Pending view={view} />
          <Side match={match} view={view} player={opponent} />
          <section>
            <p>Deck: {view.deckSize} cards</p>
            <p>
              Scrap pile: <Cards cards={view.scrap} empty="empty" />
            </p>
          </section>
          <Side match={match} view={view} player={seat} />

          {myMove && prompt.player === seat && (
            <section>
              <h2>Your move</h2>
              <ul>
                {prompt.actions.map((action, index) => (
                  <li>
                    <form method="post" action={`/games/${match.id}/act`}>
                      <input type="hidden" name="version" value={match.version} />
                      <button type="submit" name="index" value={index}>
                        {actionLabel(action, view)}
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!myMove && !finished && (
            <p>
              Waiting for {label(prompt.player ?? opponent)} (this page refreshes automatically).
            </p>
          )}
        </>
      )}
    </Layout>
  )
}
