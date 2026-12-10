// Based on https://www.cuttle.cards/rules, with random discards on Four and draw two on Five.
// Cards are suit * 13 + rank - 1. Deck index 0 is the top.
export type Player = 0 | 1
export type Card = number

export type PlayerState = {
  hand: Card[]
  royals: Card[]
}

export type Point = {
  card: Card
  originalPlayer: Player
  jacks: { card: Card; player: Player }[]
}

export type Play =
  | { mode: "points" | "royal"; card: Card; target?: never }
  | { mode: "scuttle" | "jack"; card: Card; target: Card }
  | { mode: "one-off"; card: Card; target?: Card }

export type Action =
  | { type: "draw" | "pass" | "accept"; player: Player }
  | { type: "play"; player: Player; play: Play }
  | { type: "counter" | "retrieve" | "scrap-revealed"; player: Player; card: Card }
  | { type: "discard"; player: Player; cards: Card[] }

type CounterPhase = {
  kind: "counter"
  effect: { card: Card; target?: Card | undefined }
  counters: Card[]
}

export type Phase =
  | { kind: "turn" }
  | { kind: "retrieve" }
  | { kind: "hand-limit" }
  | CounterPhase
  | { kind: "seven"; cards: Card[] }
  | { kind: "finished"; winner: Player | null }

export type State = {
  dealer: Player
  turn: Player
  players: [PlayerState, PlayerState]
  deck: Card[]
  scrap: Card[]
  points: Point[]
  consecutivePasses: number
  randomSeed: number
  phase: Phase
}

type ChoiceAction = Exclude<Action, { type: "discard" }>

export type Prompt =
  | { player: null; actions: []; selection?: never }
  | { player: Player; actions: ChoiceAction[]; selection?: never }
  | { player: Player; selection: { type: "discard"; cards: Card[]; count: number }; actions?: never }

const HAND_LIMIT = 8
const WIN_POINTS = [21, 14, 10, 5, 0]
const other = (player: Player): Player => (player === 0 ? 1 : 0)
const rank = (card: Card) => (card % 13) + 1
const suit = (card: Card) => Math.floor(card / 13)
const royal = (card: Card) => [8, 12, 13].includes(rank(card))
export const pointController = (point: Point): Player => point.jacks.at(-1)?.player ?? point.originalPlayer

export function createGame(deck: readonly Card[], dealer: Player = 1, randomSeed = 0): State {
  if (
    ![0, 1].includes(dealer) ||
    !Array.isArray(deck) ||
    deck.length !== 52 ||
    new Set(deck).size !== 52 ||
    [...deck].some(card => !Number.isInteger(card) || card < 0 || card > 51)
  ) {
    throw new Error("Provide a full deck of cards 0-51 and a dealer of 0 or 1.")
  }

  const drawPile = deck.slice()
  const players: State["players"] = [
    { hand: drawPile.splice(0, dealer === 0 ? 6 : 5), royals: [] },
    { hand: drawPile.splice(0, dealer === 1 ? 6 : 5), royals: [] },
  ]
  return {
    dealer,
    turn: other(dealer),
    players,
    deck: drawPile,
    scrap: [],
    points: [],
    consecutivePasses: 0,
    randomSeed: randomSeed >>> 0,
    phase: { kind: "turn" },
  }
}

export function score(state: State, player: Player) {
  const kings = state.players[player].royals.filter(card => rank(card) === 13).length
  const points = state.points
    .filter(point => pointController(point) === player)
    .reduce((total, point) => total + rank(point.card), 0)
  return { points, goal: WIN_POINTS[kings]! }
}

function protectedByQueen(state: State, player: Player, card: Card) {
  return state.players[player].royals.some(queen => rank(queen) === 12 && queen !== card)
}

function plays(state: State, cards: readonly Card[]): ChoiceAction[] {
  const player = state.turn
  const opponent = other(player)
  const points = state.points.filter(point => pointController(point) === opponent)
  const royals = [...state.players[opponent].royals, ...points.flatMap(point => point.jacks.slice(-1).map(jack => jack.card))]
  const actions: ChoiceAction[] = []

  for (const card of cards) {
    const value = rank(card)
    const add = (play: Play) => actions.push({ type: "play", player, play })

    if (value <= 10) {
      add({ mode: "points", card })
      for (const point of points) {
        const target = point.card
        if (value > rank(target) || (value === rank(target) && suit(card) > suit(target))) {
          add({ mode: "scuttle", card, target })
        }
      }
    }

    if (royal(card)) add({ mode: "royal", card })
    if (value === 11) {
      for (const point of points) {
        if (!protectedByQueen(state, opponent, point.card)) add({ mode: "jack", card, target: point.card })
      }
    }

    switch (value) {
      case 1:
      case 4:
      case 6:
        add({ mode: "one-off", card })
        break
      case 3:
        if (state.scrap.some(scrapped => rank(scrapped) !== 3)) add({ mode: "one-off", card })
        break
      case 5:
      case 7:
        // A Seven reveal puts the unchosen card back before the chosen card resolves.
        if (state.deck.length || (state.phase.kind === "seven" && cards.length > 1)) add({ mode: "one-off", card })
        break
      case 2:
      case 9: {
        const targets = value === 2 ? royals : [...royals, ...points.map(point => point.card)]
        for (const target of targets) {
          if (!protectedByQueen(state, opponent, target)) add({ mode: "one-off", card, target })
        }
        break
      }
    }
  }
  return actions
}

// Returns actions the current player can take, or a request to choose a set of cards.
export function getPrompt(state: State): Prompt {
  const { phase, turn, players, deck } = state
  const hand = players[turn].hand
  switch (phase.kind) {
    case "finished":
      return { player: null, actions: [] }
    case "turn":
      return {
        player: turn,
        actions: [{ type: deck.length ? "draw" : "pass", player: turn }, ...plays(state, hand)],
      }
    case "counter": {
      const player = phase.counters.length % 2 === 0 ? other(turn) : turn
      const pending = phase.counters.at(-1) ?? phase.effect.card
      const twos = protectedByQueen(state, other(player), pending) ? [] : players[player].hand.filter(card => rank(card) === 2)
      return {
        player,
        actions: [{ type: "accept", player }, ...twos.map<ChoiceAction>(card => ({ type: "counter", player, card }))],
      }
    }
    case "retrieve":
      return {
        player: turn,
        actions: state.scrap.filter(card => rank(card) !== 3).map(card => ({ type: "retrieve", player: turn, card })),
      }
    case "seven": {
      const actions = plays(state, phase.cards)
      return {
        player: turn,
        actions: actions.length ? actions : phase.cards.map(card => ({ type: "scrap-revealed", player: turn, card })),
      }
    }
    case "hand-limit":
      return {
        player: turn,
        selection: {
          type: "discard",
          cards: hand.slice(),
          count: hand.length - HAND_LIMIT,
        },
      }
  }
}

function sameAction(a: Action, b: ChoiceAction): boolean {
  if (a.type !== b.type || a.player !== b.player) return false
  const cardA = "card" in a ? a.card : undefined
  const cardB = "card" in b ? b.card : undefined
  if (cardA !== cardB) return false
  if (a.type === "play" && b.type === "play") {
    return a.play?.mode === b.play.mode && a.play.card === b.play.card && a.play.target === b.play.target
  }
  return true
}

function validate(state: State, action: Action) {
  const { player, actions, selection } = getPrompt(state)
  if (selection && action?.player === player && action.type === selection.type) {
    const { cards } = action
    if (
      Array.isArray(cards) &&
      cards.length === selection.count &&
      new Set(cards).size === cards.length &&
      [...cards].every(card => selection.cards.includes(card))
    ) {
      return
    }
  }
  if (action && actions?.some(candidate => sameAction(action, candidate))) return
  throw new Error("That action is not available in the current phase.")
}

function remove(cards: Card[], card: Card) {
  cards.splice(cards.indexOf(card), 1)
}

function endTurn(state: State) {
  for (const player of [state.turn, other(state.turn)]) {
    const { points, goal } = score(state, player)
    if (points >= goal) {
      state.phase = { kind: "finished", winner: player }
      return
    }
  }
  if (state.consecutivePasses === 3) {
    state.phase = { kind: "finished", winner: null }
  } else if (state.players[state.turn].hand.length > HAND_LIMIT) {
    state.phase = { kind: "hand-limit" }
  } else {
    state.turn = other(state.turn)
    state.phase = { kind: "turn" }
  }
}

function takeFromField(state: State, card: Card) {
  const index = state.points.findIndex(point => point.card === card)
  if (index !== -1) {
    const [point] = state.points.splice(index, 1)
    state.scrap.push(...point!.jacks.map(jack => jack.card))
    return
  }
  const point = state.points.find(point => point.jacks.at(-1)?.card === card)
  if (point) {
    point.jacks.pop()
    return
  }
  const owner = state.players.find(player => player.royals.includes(card))
  remove(owner!.royals, card)
}

function discard(state: State, player: Player, cards: readonly Card[]) {
  for (const card of cards) {
    remove(state.players[player].hand, card)
    state.scrap.push(card)
  }
}

function resolveOneOff(state: State, { effect, counters }: CounterPhase) {
  const { card, target } = effect
  const hand = state.players[state.turn].hand

  state.scrap.push(...counters, card)
  if (counters.length % 2 === 0) {
    switch (rank(card)) {
      case 1:
        for (const point of state.points) {
          state.scrap.push(point.card, ...point.jacks.map(jack => jack.card))
        }
        state.points = []
        break
      case 2:
        takeFromField(state, target!)
        state.scrap.push(target!)
        break
      case 3:
        state.phase = { kind: "retrieve" }
        return
      case 4: {
        const opponentHand = state.players[other(state.turn)].hand
        // Take two random cards without replacement. Keep the seed in state for replay.
        for (let drawn = 0; drawn < 2 && opponentHand.length; drawn++) {
          state.randomSeed = (Math.imul(state.randomSeed, 1664525) + 1013904223) >>> 0
          const index = Math.floor((state.randomSeed / 2 ** 32) * opponentHand.length)
          const [discarded] = opponentHand.splice(index, 1)
          state.scrap.push(discarded!)
        }
        break
      }
      case 5:
        hand.push(...state.deck.splice(0, 2))
        break
      case 6:
        for (const player of state.players) state.scrap.push(...player.royals.splice(0))
        for (const point of state.points) {
          state.scrap.push(...point.jacks.splice(0).map(jack => jack.card))
        }
        break
      case 7:
        state.phase = { kind: "seven", cards: state.deck.splice(0, 2) }
        return
      case 9:
        takeFromField(state, target!)
        state.deck.unshift(target!)
        break
    }
  }
  endTurn(state)
}

function play(state: State, { mode, card, target }: Play) {
  const { turn, phase } = state
  if (phase.kind === "seven") {
    state.deck.unshift(...phase.cards.filter(revealed => revealed !== card))
  } else {
    remove(state.players[turn].hand, card)
  }

  switch (mode) {
    case "points":
      state.points.push({ card, originalPlayer: turn, jacks: [] })
      break
    case "royal":
      state.players[turn].royals.push(card)
      break
    case "scuttle":
      takeFromField(state, target)
      state.scrap.push(target, card)
      break
    case "jack":
      state.points.find(point => point.card === target)!.jacks.push({ card, player: turn })
      break
    case "one-off":
      state.phase = { kind: "counter", effect: { card, target }, counters: [] }
      return
  }
  endTurn(state)
}

// Returns a new state. Invalid actions throw and leave the input state untouched.
export function reducer(state: State, action: Action): State {
  validate(state, action)
  const next = structuredClone(state)
  const { player, type } = action
  const hand = next.players[player].hand

  if (state.phase.kind === "turn") next.consecutivePasses = 0
  switch (type) {
    case "draw":
      hand.push(next.deck.shift()!)
      break
    case "pass":
      next.consecutivePasses = state.consecutivePasses + 1
      break
    case "play":
      play(next, action.play)
      return next
    case "counter":
      if (next.phase.kind !== "counter") throw new Error("No effect to counter.")
      remove(hand, action.card)
      next.phase.counters.push(action.card)
      return next
    case "accept":
      if (next.phase.kind !== "counter") throw new Error("No effect to resolve.")
      resolveOneOff(next, next.phase)
      return next
    case "retrieve":
      remove(next.scrap, action.card)
      hand.push(action.card)
      break
    case "discard":
      discard(next, player, action.cards)
      break
    case "scrap-revealed":
      if (next.phase.kind !== "seven") throw new Error("No revealed cards to scrap.")
      next.scrap.push(action.card)
      next.deck.unshift(...next.phase.cards.filter(revealed => revealed !== action.card))
      break
  }
  endTurn(next)
  return next
}
