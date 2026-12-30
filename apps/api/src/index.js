import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { logger } from 'hono/logger'
import notifications from './routes/notifications.js'
import passports from './routes/passports.js'
import users from './routes/users.js'
import registrations from './routes/registrations.js'
import leads, { runInboxCheck, runDayTopUp, runGapFill, runScheduledSends, runAutoFollowUps, runDailySummary } from './routes/leads.js'

const app = new Hono()

app.use('*', logger())
app.use('*', cors({
  origin: ['https://app.bhuiyanworkforce.com', 'http://localhost:5173'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowHeaders: ['Content-Type', 'Authorization'],
}))

app.get('/', (c) => c.json({ status: 'ok', app: 'Bhuiyan Books API', version: '1.0.0' }))
app.get('/api/v1/health', (c) => c.json({ status: 'healthy' }))

app.route('/api/v1/notifications', notifications)
app.route('/api/v1/passports', passports)
app.route('/api/v1/users', users)
app.route('/api/v1/leads', leads)
app.route('/api/v1/registrations', registrations)

export default {
  fetch: app.fetch,
  // Two cron schedules in wrangler.toml:
  //   */15 * * * *  sends scheduled employer emails that are due
  //   5,20,35,50 * * * *  checks the inbox (replies, refusals, bounces), tops each day back up to 20, then fills schedule gaps
  //   30 2 * * *    daily follow-up summary to the owner (08:30 Dhaka)
  //   7,12,17 * * * *  sends due automatic follow-ups (recipient local time 12:00-17:00)
  async scheduled(event, env, ctx) {
    if (event.cron === '*/15 * * * *') {
      ctx.waitUntil(
        runScheduledSends(env)
          .then(r => { if (r.sent || r.cancelled || r.failed || r.waiting || r.error) console.log('[leads] scheduled sends', JSON.stringify(r)) })
          .catch(err => console.error('[leads] scheduled sends failed:', err?.message ?? err))
      )
      return
    }
    if (event.cron === '30 2 * * *') {
      // Once a day: emails the owner a short report on what the follow-up system did.
      ctx.waitUntil(
        runDailySummary(env)
          .then(r => console.log('[leads] daily summary', JSON.stringify(r)))
          .catch(err => console.error('[leads] daily summary failed:', err?.message ?? err))
      )
      return
    }
    if (event.cron === '7,12,17 * * * *') {
      // Three times an hour, just after the inbox check: sends automatic follow-ups whose recipient's local time is 12:00-17:00.
      // The hourly inbox check has already recorded replies and refusals.
      ctx.waitUntil(
        runAutoFollowUps(env)
          .then(r => { if (r.sent || r.failed || r.waiting || r.error || r.noTimezone) console.log('[leads] auto follow-ups', JSON.stringify(r)) })
          .catch(err => console.error('[leads] auto follow-ups failed:', err?.message ?? err))
      )
      return
    }
    ctx.waitUntil(
      runInboxCheck(env)
        .then(r => console.log('[leads] scheduled inbox check', JSON.stringify(r)))
        .catch(err => console.error('[leads] scheduled inbox check failed:', err?.message ?? err))
        .then(() => runDayTopUp(env))
        .then(r => { if (r.moved || r.realigned || r.error) console.log('[leads] day top-up', JSON.stringify(r)) })
        .catch(err => console.error('[leads] day top-up failed:', err?.message ?? err))
        .then(() => runGapFill(env))
        .then(r => { if (r.filled || r.error) console.log('[leads] gap fill', JSON.stringify(r)) })
        .catch(err => console.error('[leads] gap fill failed:', err?.message ?? err))
    )
  },
}
