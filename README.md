# cuttle

To install dependencies:

```bash
bun install
```

To run:

```bash
bun start
```

Then open <http://localhost:3000> (set `PORT` to change it). One player starts a game and sends the `/games/<id>` link to the other; opening the link takes the free seat. Each player is identified by a cookie, so use two browsers (or a private window) to try it on one machine. Pages refresh every few seconds while it is the other player's turn. Games are kept in memory and are lost when the server restarts.

The engine in [`cuttle/`](./cuttle/readme.md) holds all the rules. [`web/app.tsx`](./web/app.tsx) is a thin Hono server on top of it: every move is a plain HTML form that posts an index into the current prompt, and each page is rendered from `getView` so hidden cards are never sent to the other player.

To run the tests:

```bash
bun test
```

To type check:

```bash
bun check
```

Run `bun fmt` to format the code.

This project was created using `bun init` in bun v1.4.5. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.
