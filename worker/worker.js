/**
 * SubWatch API worker (Cloudflare Workers, $0 free tier)
 *
 * Routes:
 *   GET    /api/subs            list user's subscriptions (auth: Bearer Supabase JWT)
 *   POST   /api/subs            create
 *   PUT    /api/subs/:id        update
 *   DELETE /api/subs/:id        delete
 *   GET    /api/prefs           reminder prefs
 *   PUT    /api/prefs           update reminder prefs
 *   GET    /api/cron/remind      (cron trigger, protected by CRON_SECRET) -> emails due renewals via Resend
 *
 * Secrets (wrangler secret put): SUPABASE_URL, SUPABASE_SERVICE_KEY, RESEND_API_KEY, CRON_SECRET
 * Env var (wrangler.toml [vars] or secret): RESEND_FROM — verified sender identity
 *   e.g. "SubWatch <reminders@yourdomain.com>" (defaults to onboarding@resend.dev,
 *   which on Resend's free tier only delivers to your own account email).
 * Schedule via [triggers] crons = ["0 4 * * *"]  (09:30 IST daily)
 */

const CYCLES = ['weekly','monthly','quarterly','halfyearly','yearly'];
const CURS = ['INR','USD','EUR','GBP'];
const SYM = { INR:'₹', USD:'$', EUR:'€', GBP:'£' };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return handleApi(req, env, url);
    return new Response('SubWatch API', { status: 200 });
  },

  // Runs daily: find renewals due within each user's remind window, email them.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendReminders(env));
  },
};

async function sb(env, path, opts = {}) {
  const r = await fetch(env.SUPABASE_URL + '/rest/v1/' + path, {
    ...opts,
    headers: {
      'apikey': env.SUPABASE_SERVICE_KEY,
      'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_KEY,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation',
      ...(opts.headers || {}),
    },
  });
  if (!r.ok) throw new Error('supabase ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.status === 204 ? null : r.json();
}

async function userIdFrom(req, env) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer /i, '');
  if (!tok) return null;
  const r = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
    headers: { 'apikey': env.SUPABASE_SERVICE_KEY, 'Authorization': 'Bearer ' + tok },
  });
  if (!r.ok) return null;
  const u = await r.json();
  return u.id || null;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}
function err(msg, status = 400) { return json({ error: msg }, status); }

function validateSub(b) {
  if (!b.name || String(b.name).length > 80) return 'name required (max 80)';
  const cost = Number(b.cost);
  if (!Number.isFinite(cost) || cost < 0) return 'cost must be >= 0';
  if (!CYCLES.includes(b.cycle)) return 'invalid cycle';
  if (!CURS.includes(b.currency)) return 'invalid currency';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.renewal_date || '')) return 'renewal_date must be YYYY-MM-DD';
  return null;
}

async function handleApi(req, env, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api','subs',':id'?]
  const resource = parts[1];

  // Cron endpoint (no user auth; shared secret instead)
  if (resource === 'cron' && parts[2] === 'remind') {
    if (url.searchParams.get('secret') !== env.CRON_SECRET) return err('forbidden', 403);
    const r = await sendReminders(env);
    return json({ reminded: r.sent, failed: r.failed, email_configured: !!env.RESEND_API_KEY });
  }

  const uid = await userIdFrom(req, env);
  if (!uid) return err('unauthorized', 401);

  if (resource === 'subs') {
    const id = parts[2];
    if (req.method === 'GET' && !id) {
      const rows = await sb(env, `subscriptions?user_id=eq.${uid}&order=renewal_date.asc`);
      return json(rows);
    }
    if (req.method === 'POST' && !id) {
      const b = await req.json().catch(() => ({}));
      const v = validateSub(b); if (v) return err(v);
      const rows = await sb(env, 'subscriptions', {
        method: 'POST',
        body: JSON.stringify({ user_id: uid, name: b.name.trim(), cost: Number(b.cost), currency: b.currency, cycle: b.cycle, renewal_date: b.renewal_date, category: b.category || 'Other', cancel_url: b.cancel_url || null, notes: (b.notes || '').slice(0, 140), is_trial: !!b.is_trial }),
      });
      return json(rows[0], 201);
    }
    if (!id) return err('not found', 404);
    if (req.method === 'PUT') {
      const b = await req.json().catch(() => ({}));
      const v = validateSub(b); if (v) return err(v);
      const rows = await sb(env, `subscriptions?id=eq.${id}&user_id=eq.${uid}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: b.name.trim(), cost: Number(b.cost), currency: b.currency, cycle: b.cycle, renewal_date: b.renewal_date, category: b.category || 'Other', cancel_url: b.cancel_url || null, notes: (b.notes || '').slice(0, 140), is_trial: !!b.is_trial, updated_at: new Date().toISOString() }),
      });
      if (!rows.length) return err('not found', 404);
      return json(rows[0]);
    }
    if (req.method === 'DELETE') {
      await sb(env, `subscriptions?id=eq.${id}&user_id=eq.${uid}`, { method: 'DELETE' });
      return json({ ok: true });
    }
    return err('method not allowed', 405);
  }

  if (resource === 'prefs') {
    if (req.method === 'GET') {
      const rows = await sb(env, `reminder_prefs?user_id=eq.${uid}`);
      return json(rows[0] || { remind_days: 3, email: null });
    }
    if (req.method === 'PUT') {
      const b = await req.json().catch(() => ({}));
      const days = Math.max(0, Math.min(30, parseInt(b.remind_days ?? 3, 10) || 3));
      const email = (b.email || '').trim().slice(0, 120) || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err('invalid email');
      const rows = await sb(env, 'reminder_prefs', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({ user_id: uid, email, remind_days: days }),
      });
      return json(rows[0]);
    }
    return err('method not allowed', 405);
  }

  return err('not found', 404);
}

async function sendReminders(env) {
  // Pull every subscription renewing in the next 30 days + prefs, group per user.
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const horizon = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);
  const subs = await sb(env, `subscriptions?renewal_date=lte.${horizon}&order=renewal_date.asc&select=id,user_id,name,cost,currency,renewal_date,is_trial`);
  const prefs = await sb(env, 'reminder_prefs?select=user_id,email,remind_days');
  const prefMap = Object.fromEntries(prefs.map(p => [p.user_id, p]));

  const perUser = {};
  for (const s of subs) {
    const p = prefMap[s.user_id];
    if (!p || !p.email) continue; // no email configured -> skip (browser reminders cover it)
    const d = Math.round((new Date(s.renewal_date + 'T00:00:00Z') - today) / 86400000);
    if (d < 0 || d > (p.remind_days ?? 3)) continue;
    (perUser[s.user_id] ||= { email: p.email, items: [] }).items.push({ ...s, days: d });
  }

  let sent = 0, failed = 0;
  for (const { email, items } of Object.values(perUser)) {
    const lines = items.map(s => {
      const when = s.days === 0 ? 'TODAY' : `in ${s.days} day${s.days > 1 ? 's' : ''}`;
      return `• ${s.name} — ${SYM[s.currency] || ''}${s.cost} renews ${when} (${s.renewal_date})${s.is_trial ? ' [TRIAL converts!]' : ''}`;
    }).join('\n');
    const ok = await sendEmail(env, email,
      `SubWatch: ${items.length} subscription renewal${items.length > 1 ? 's' : ''} coming up`,
      `Hi,\n\nHeads up from SubWatch — these renewals are coming up:\n\n${lines}\n\nOpen SubWatch to review or cancel before you're charged.\n\n— SubWatch (no bank login, ever)`);
    if (ok) sent++; else failed++;
  }
  return { sent, failed };
}

/* Real Resend send. Returns true ONLY when Resend accepts the email.
   Never pretends: missing key / API error / network failure all log an
   honest error and return false. */
async function sendEmail(env, to, subject, text) {
  if (!env.RESEND_API_KEY) {
    console.error(`SubWatch: RESEND_API_KEY is not set — email to ${to} NOT sent`);
    return false;
  }
  // RESEND_FROM must be a sender identity verified in your Resend account
  // (e.g. "SubWatch <reminders@yourdomain.com>"). The default only delivers
  // to the Resend account owner's own address on the free tier.
  const from = env.RESEND_FROM || 'SubWatch <onboarding@resend.dev>';
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!r.ok) {
      console.error(`SubWatch: Resend rejected email to ${to}: ${r.status} ${(await r.text()).slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.error(`SubWatch: email send to ${to} failed: ${(e && e.message) || e}`);
    return false;
  }
}

// Named export for the smoke test (tests/smoke.mjs); harmless at runtime.
export { validateSub };
