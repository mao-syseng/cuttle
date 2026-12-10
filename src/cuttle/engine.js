// Based on https://www.cuttle.cards/rules, with random discards on Four and draw two on Five.
// Cards are suit * 13 + rank - 1. Deck index 0 is the top.
const HAND_LIMIT = 8
const WIN_POINTS = [21, 14, 10, 5, 0]
const other = player => 1 - player
const rank = card => (card % 13) + 1
const suit = card => Math.floor(card / 13)
const royal = card => [8, 12, 13].includes(rank(card))
export const pointController = point => point.jacks.at(-1)?.player ?? point.originalPlayer

export function createGame(deck, dealer = 1, randomSeed = 0) {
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
  const players = [0, 1].map(player => ({
    hand: drawPile.splice(0, player === dealer ? 6 : 5),
    royals: [],
  }))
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

export function score(state, player) {
  const kings = state.players[player].royals.filter(card => rank(card) === 13).length
  const points = state.points
    .filter(point => pointController(point) === player)
    .reduce((total, point) => total + rank(point.card), 0)
  return { points, goal: WIN_POINTS[kings] }
}

function protectedByQueen(state, player, card) {
  return state.players[player].royals.some(queen => rank(queen) === 12 && queen !== card)
}

function plays(state, cards) {
  const player = state.turn
  const opponent = other(player)
  const points = state.points.filter(point => pointController(point) === opponent)
  const royals = [...state.players[opponent].royals, ...points.flatMap(point => point.jacks.slice(-1).map(jack => jack.card))]
  const actions = []

  for (const card of cards) {
    const value = rank(card)
    const add = (mode, target) => {
      const play = target === undefined ? { mode, card } : { mode, card, target }
      actions.push({ type: "play", player, play })
    }

    if (value <= 10) {
      add("points")
      for (const point of points) {
        const target = point.card
        if (value > rank(target) || (value === rank(target) && suit(card) > suit(target))) {
          add("scuttle", target)
        }
      }
    }

    if (royal(card)) add("royal")
    if (value === 11) {
      for (const point of points) {
        if (!protectedByQueen(state, opponent, point.card)) add("jack", point.card)
      }
    }

    switch (value) {
      case 1:
      case 4:
      case 6:
        add("one-off")
        break
      case 3:
        if (state.scrap.some(scrapped => rank(scrapped) !== 3)) add("one-off")
        break
      case 5:
      case 7:
        // A Seven reveal puts the unchosen card back before the chosen card resolves.
        if (state.deck.length || (state.phase.kind === "seven" && cards.length > 1)) add("one-off")
        break
      case 2:
      case 9: {
        const targets = value === 2 ? royals : [...royals, ...points.map(point => point.card)]
        for (const target of targets) {
          if (!protectedByQueen(state, opponent, target)) add("one-off", target)
        }
        break
      }
    }
  }
  return actions
}

// Returns actions the current player can take, or a request to choose a set of cards.
export function getPrompt(state) {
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
        actions: [{ type: "accept", player }, ...twos.map(card => ({ type: "counter", player, card }))],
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

function sameAction(a, b) {
  if (a.type !== b.type || a.player !== b.player || a.card !== b.card) return false
  return a.type !== "play" || (a.play?.mode === b.play.mode && a.play.card === b.play.card && a.play.target === b.play.target)
}

function validate(state, action) {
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

function remove(cards, card) {
  cards.splice(cards.indexOf(card), 1)
}

function endTurn(state) {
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

function takeFromField(state, card) {
  const index = state.points.findIndex(point => point.card === card)
  if (index !== -1) {
    const [point] = state.points.splice(index, 1)
    state.scrap.push(...point.jacks.map(jack => jack.card))
    return
  }
  const point = state.points.find(point => point.jacks.at(-1)?.card === card)
  if (point) {
    point.jacks.pop()
    return
  }
  const owner = state.players.find(player => player.royals.includes(card))
  remove(owner.royals, card)
}

function discard(state, player, cards) {
  for (const card of cards) {
    remove(state.players[player].hand, card)
    state.scrap.push(card)
  }
}

function resolveOneOff(state) {
  const { effect, counters } = state.phase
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
        takeFromField(state, target)
        state.scrap.push(target)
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
          state.scrap.push(discarded)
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
        takeFromField(state, target)
        state.deck.unshift(target)
        break
    }
  }
  endTurn(state)
}

function play(state, { mode, card, target }) {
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
      state.points.find(point => point.card === target).jacks.push({ card, player: turn })
      break
    case "one-off":
      state.phase = { kind: "counter", effect: { card, target }, counters: [] }
      return
  }
  endTurn(state)
}

// Returns a new state. Invalid actions throw and leave the input state untouched.
export function reducer(state, action) {
  validate(state, action)
  const next = structuredClone(state)
  const { player, type, card, cards } = action
  const hand = next.players[player].hand

  if (state.phase.kind === "turn") next.consecutivePasses = 0
  switch (type) {
    case "draw":
      hand.push(next.deck.shift())
      break
    case "pass":
      next.consecutivePasses = state.consecutivePasses + 1
      break
    case "play":
      play(next, action.play)
      return next
    case "counter":
      remove(hand, card)
      next.phase.counters.push(card)
      return next
    case "accept":
      resolveOneOff(next)
      return next
    case "retrieve":
      remove(next.scrap, card)
      hand.push(card)
      break
    case "discard":
      discard(next, player, cards)
      break
    case "scrap-revealed":
      next.scrap.push(card)
      next.deck.unshift(...next.phase.cards.filter(revealed => revealed !== card))
      break
  }
  endTurn(next)
  return next
}
