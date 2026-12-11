import app from "./web/app.tsx"

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
}
