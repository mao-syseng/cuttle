import { describe, expect, it } from "bun:test"
import { getPrompt } from "../cuttle/engine.ts"
import app from "./app.tsx"
import { getMatch } from "./matches.ts"
import { cardName } from "./views.tsx"

type Jar = { cookie?: string }

async function request(path: string, jar: Jar, body?: Record<string, string>) {
  const res = await app.request(path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(jar.cookie ? { cookie: jar.cookie } : {}),
      ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    ...(body ? { body: new URLSearchParams(body).toString() } : {}),
  })
  const setCookie = res.headers.get("set-cookie")
  if (setCookie) jar.cookie = setCookie.split(";")[0]!
  return res
}

async function startGame() {
  const first: Jar = {}
  const second: Jar = {}
  const created = await request("/games", first, {})
  const path = created.headers.get("location")!
  const id = path.split("/").pop()!
  await request(`${path}/join`, second, {})
  return { first, second, path, match: getMatch(id)! }
}

describe("web play", () => {
  it("seats two players and keeps the opponent's hand hidden", async () => {
    const { first, second, path, match } = await startGame()

    const page = await (await request(path, second)).text()
    expect(page).toContain("You are Player 2")
    for (const card of match.state.players[0].hand) expect(page).not.toContain(cardName(card))
    for (const card of match.state.players[1].hand) expect(page).toContain(cardName(card))
    expect(await (await request(path, first)).text()).toContain("Your move")
  })

  it("only accepts a move from the player whose prompt it is", async () => {
    const { first, second, path, match } = await startGame()
    const form = { version: String(match.version), index: "0" }

    expect((await request(`${path}/act`, second, form)).status).toBe(409)
    expect((await request(`${path}/act`, {}, form)).status).toBe(403)
    expect(match.version).toBe(0)

    const draw = getPrompt(match.state).actions.findIndex(({ type }) => type === "draw")
    expect((await request(`${path}/act`, first, { ...form, index: String(draw) })).status).toBe(303)
    expect(match.version).toBe(1)
    expect(match.state.turn).toBe(1)

    // The same form submitted again is stale.
    expect((await request(`${path}/act`, first, { ...form, index: String(draw) })).status).toBe(409)
    expect(match.version).toBe(1)
  })

  it("does not let a third visitor join a full game", async () => {
    const { path } = await startGame()
    expect((await request(`${path}/join`, {}, {})).status).toBe(409)
  })

  it("does not let anyone move before an opponent has joined", async () => {
    const first: Jar = {}
    const path = (await request("/games", first, {})).headers.get("location")!
    const res = await request(`${path}/act`, first, { version: "0", index: "0" })
    expect(res.status).toBe(409)
  })

  it("renders every phase and offers exactly the engine's actions while playing games to the end", async () => {
    for (let game = 0; game < 10; game++) {
      const { first, second, path, match } = await startGame()
      const jars = [first, second]

      for (let step = 0; match.state.phase.kind !== "finished"; step++) {
        if (step > 2000) throw new Error(`game ${game} did not finish`)
        const prompt = getPrompt(match.state)
        if (prompt.player === null) throw new Error("no prompt")

        for (const seat of [0, 1] as const) {
          const res = await request(path, jars[seat]!)
          expect(res.status).toBe(200)
          const buttons = (await res.text()).match(/name="index"/g)?.length ?? 0
          expect(buttons).toBe(seat === prompt.player ? prompt.actions.length : 0)
        }

        const index = Math.floor(Math.random() * prompt.actions.length)
        const res = await request(`${path}/act`, jars[prompt.player]!, { version: String(match.version), index: String(index) })
        expect(res.status).toBe(303)
      }

      expect(await (await request(path, first)).text()).toMatch(/wins!|draw/)
    }
  })
})
