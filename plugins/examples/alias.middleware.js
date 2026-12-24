// Middleware example: model alias + reply model rename back.
// Copy to plugins/ or enable via plugins.json to activate.
export function onRequest(body, ctx) {
  ctx.state.asked = body.model
  if (body.model === 'fast') body.model = 'deepseek/deepseek-chat'
  return body
}

export function onEvent(ev, ctx) {
  if (ev?.model && ctx.state.asked) ev.model = ctx.state.asked
  return ev
}
