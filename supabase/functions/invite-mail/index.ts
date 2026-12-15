// Vokaboom & Teilmal – Einladung einer Lehrperson direkt per E-Mail verschicken (Supabase Edge Function „invite-mail“)
// (gleiche Datei in beiden Repositories)
//
// Die Lehrperson, der die Klasse gehört, erstellt eine Einladung (…_invite_create) und schickt dann { app, token }.
// Adresse, Klassenname und Link holt die Funktion selbst aus der Datenbank – die App kann also weder eine andere
// Adresse noch einen anderen Link unterschieben. Antworten auf die E-Mail gehen an die einladende Lehrperson.
//
// Einrichten (siehe supabase/ANLEITUNG.md, Abschnitt „Einladungen per E-Mail“):
//   supabase/einladung-mail.sql ausführen (Spalten für die Versand-Grenzen)
//   Versand über ein eigenes Postfach (SMTP, z. B. Infomaniak) – empfohlen:
//     Secrets SMTP_HOST (mail.infomaniak.com), SMTP_PORT (465), SMTP_USER (Login des Postfachs), SMTP_PASS (sein Passwort)
//     Supabase sperrt ausgehende Verbindungen auf Port 25 und 587 – darum Port 465 (SSL/TLS).
//   oder über einen E-Mail-Dienst: Secret BREVO_API_KEY (Brevo, EU) oder RESEND_API_KEY (Resend)
//   Secret MAIL_FROM = Absender-Adresse, z. B. noreply@fabulousteaching.ch (bei SMTP: das Postfach selbst oder eine
//     Adresse/ein Alias davon; bei Brevo/Resend: auf einer dort bestätigten Domain)
//   Secret MAIL_FROM_TEILMAL (freiwillig) = eigene Absender-Adresse für Einladungen aus Teilmal, z. B. teilmal@fabulousteaching.ch;
//     fehlt sie (oder ist sie ungültig), verschickt auch Teilmal mit MAIL_FROM
// Reihenfolge: SMTP (wenn SMTP_HOST, SMTP_USER und SMTP_PASS gesetzt sind), sonst Brevo, sonst Resend.
// An den E-Mail-Anbieter gehen nur die Adressen der beiden Lehrpersonen, der Klassenname und der Link – keine Daten der Kinder.

import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6';

const APPS: Record<string, { invites: string; classes: string; name: string; other: string; url: string; color: string }> = {
  vokaboom: { invites: 'vokaboom_class_invites', classes: 'vokaboom_classes', name: 'Vokaboom', other: 'Teilmal', url: 'https://vokaboom.fabulousteaching.ch/', color: '#7c5cff' },
  einmaleins: { invites: 'einmaleins_class_invites', classes: 'einmaleins_classes', name: 'Teilmal', other: 'Vokaboom', url: 'https://teilmal.fabulousteaching.ch/', color: '#0f766e' },
};
const DAYS = 30;            // so lange gilt eine Einladung (gleich wie in der Datenbank)
const PER_INVITE = 5;       // höchstens so oft dieselbe Einladung verschicken
const GAP_S = 60;           // und frühestens nach so vielen Sekunden nochmals
const PER_TEACHER_DAY = 20; // höchstens so viele E-Mails pro Lehrperson und Tag (je Tool)
const ALL_DAY = 250;        // und insgesamt pro Tag (Gratis-Kontingent des Anbieters)

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'content-type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const emailOk = (s: string) => /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(s) && s.length <= 200;

/** eigenes Postfach (SMTP), falls eingerichtet */
function smtpCfg() {
  const host = (Deno.env.get('SMTP_HOST') ?? '').trim(), user = (Deno.env.get('SMTP_USER') ?? '').trim(), pass = Deno.env.get('SMTP_PASS') ?? '';
  if (!host || !user || !pass) return null;
  const port = Number((Deno.env.get('SMTP_PORT') ?? '').trim() || 465) || 465;
  return { host, port, user, pass };
}
const mailReady = () => !!(smtpCfg() || Deno.env.get('BREVO_API_KEY') || Deno.env.get('RESEND_API_KEY'));

/** E-Mail über SMTP, Brevo oder Resend verschicken; liefert '' oder einen Fehlertext */
async function send(m: { fromName: string; from: string; to: string; replyTo: string; subject: string; text: string; html: string }): Promise<string> {
  const smtp = smtpCfg();
  if (smtp) {
    const t = nodemailer.createTransport({
      host: smtp.host, port: smtp.port, secure: smtp.port === 465, // 465: gleich verschlüsselt; sonst STARTTLS
      auth: { user: smtp.user, pass: smtp.pass },
      name: m.from.split('@')[1], // Rechnername beim Gruss (EHLO)
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    });
    try {
      await t.sendMail({ from: { name: m.fromName, address: m.from }, to: m.to, replyTo: m.replyTo, subject: m.subject, text: m.text, html: m.html });
      return '';
    } catch (e) {
      // nur Fehlercode loggen (z. B. EAUTH = Login/Passwort falsch, ETIMEDOUT/ESOCKET/ECONNECTION = Server/Port), nie Zugangsdaten
      const x = e as { code?: string; responseCode?: number; command?: string };
      console.error('Mail SMTP', x.code ?? 'Fehler', x.responseCode ?? '', x.command ?? '');
      return 'send_failed';
    } finally { t.close(); }
  }
  const brevo = Deno.env.get('BREVO_API_KEY') ?? '', resend = Deno.env.get('RESEND_API_KEY') ?? '';
  let r: Response;
  if (brevo) {
    r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': brevo, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: m.fromName, email: m.from }, to: [{ email: m.to }], replyTo: { email: m.replyTo }, subject: m.subject, textContent: m.text, htmlContent: m.html }),
    });
  } else if (resend) {
    r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${resend}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: `${m.fromName} <${m.from}>`, to: [m.to], reply_to: m.replyTo, subject: m.subject, text: m.text, html: m.html }),
    });
  } else return 'no_key';
  if (r.ok) return '';
  console.error('Mail', r.status, (await r.text().catch(() => '')).slice(0, 300));
  return 'send_failed';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    // Server-Schlüssel: alte Bezeichnung (service_role) oder neue Secret Keys (sb_secret_…)
    let svc = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY') ?? '';
    if (!svc) { try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}'); svc = String(Object.values(k)[0] ?? ''); } catch { /* */ } }
    if (!svc) return json({ error: 'no_service_key' }, 500);
    const from = (Deno.env.get('MAIL_FROM') ?? '').trim();
    if (!emailOk(from) || !mailReady()) return json({ error: 'no_key' }, 500);
    const admin = createClient(url, svc, { auth: { persistSession: false } });

    // nur angemeldete Lehrpersonen
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await admin.auth.getUser(jwt);
    const user = u?.user;
    if (!user?.email) return json({ error: 'login' }, 401);

    const body = await req.json().catch(() => ({}));
    const A = APPS[String(body.app ?? '')];
    const token = String(body.token ?? '');
    if (!A || !/^[0-9a-f-]{36}$/i.test(token)) return json({ error: 'bad_input' }, 400);

    // Einladung und Klasse – nur die Lehrperson, der die Klasse gehört, darf verschicken
    const { data: inv, error: e1 } = await admin.from(A.invites).select('token,email,class_id,created_at,accepted_at,both_tools,mailed_at,mail_n').eq('token', token).maybeSingle();
    if (e1) { console.error(e1); return json({ error: /mailed_at|mail_n/.test(e1.message) ? 'setup' : 'db' }, 500); }
    if (!inv || inv.accepted_at) return json({ error: 'invite_unknown' }, 404);
    if (Date.parse(inv.created_at) < Date.now() - DAYS * 864e5) return json({ error: 'invite_expired' }, 410);
    const { data: cls } = await admin.from(A.classes).select('id,name,teacher_id').eq('id', inv.class_id).maybeSingle();
    if (!cls || cls.teacher_id !== user.id) return json({ error: 'not_allowed' }, 403);
    if (!emailOk(inv.email)) return json({ error: 'bad_email' }, 400);

    // Grenzen
    const n = inv.mail_n ?? 0, last = inv.mailed_at ? Date.parse(inv.mailed_at) : 0;
    if (n >= PER_INVITE) return json({ error: 'too_often' }, 429);
    if (Date.now() - last < GAP_S * 1000) return json({ error: 'too_soon' }, 429);
    const dayAgo = new Date(Date.now() - 864e5).toISOString();
    const { count: mine } = await admin.from(A.invites).select('token', { count: 'exact', head: true }).eq('created_by', user.id).gt('mailed_at', dayAgo);
    if ((mine ?? 0) >= PER_TEACHER_DAY) return json({ error: 'limit' }, 429);
    let all = 0;
    for (const x of Object.values(APPS)) { const { count } = await admin.from(x.invites).select('token', { count: 'exact', head: true }).gt('mailed_at', dayAgo); all += count ?? 0; }
    if (all >= ALL_DAY) return json({ error: 'limit' }, 429);

    // vormerken (zwei Klicks kurz hintereinander verschicken nur einmal)
    const now = new Date().toISOString();
    let claim = admin.from(A.invites).update({ mailed_at: now, mail_n: n + 1 }).eq('token', token);
    claim = inv.mailed_at ? claim.eq('mailed_at', inv.mailed_at) : claim.is('mailed_at', null);
    const { data: got } = await claim.select('token');
    if (!got?.length) return json({ error: 'too_soon' }, 429);

    // E-Mail
    const who = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? '').replace(/[\r\n<>]/g, '').trim().slice(0, 60);
    const inviter = who ? `${who} (${user.email})` : user.email;
    const where = inv.both_tools ? `${A.name} und ${A.other}` : A.name;
    const link = `${A.url}#invite=${token}`;
    const until = new Date(Date.parse(inv.created_at) + DAYS * 864e5).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Zurich' });
    const cname = String(cls.name ?? '').replace(/\s+/g, ' ').trim();
    const subject = `Einladung zur Klasse «${cname}» in ${where}`;
    const text = `Hallo\n\n${inviter} lädt dich ein, in ${where} die Klasse «${cname}» mitzubetreuen.\n\n`
      + `Klick auf diesen Link und melde dich mit dieser E-Mail-Adresse (${inv.email}) an – oder erstelle damit ein Konto:\n${link}\n\n`
      + `Der Link gilt bis ${until}.\n\nLiebe Grüsse\n${who || user.email}\n\n--\n`
      + `Diese E-Mail hat ${A.name} im Auftrag von ${user.email} verschickt. Wenn du antwortest, geht die Antwort direkt an ${user.email}.`;
    const html = `<!doctype html><html lang="de"><body style="margin:0;padding:24px;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2230">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:28px">
<p style="margin:0 0 6px;font-size:13px;color:#6b6f80;font-weight:600;letter-spacing:.04em;text-transform:uppercase">${esc(where)}</p>
<h1 style="margin:0 0 16px;font-size:22px">Einladung zur Klasse «${esc(cname)}»</h1>
<p style="font-size:16px;line-height:1.5">${esc(inviter)} lädt dich ein, in ${esc(where)} die Klasse «${esc(cname)}» mitzubetreuen.</p>
<p style="margin:24px 0"><a href="${esc(link)}" style="display:inline-block;background:${A.color};color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:12px">Einladung annehmen</a></p>
<p style="font-size:14px;line-height:1.5;color:#44485a">Melde dich mit dieser E-Mail-Adresse an (<b>${esc(inv.email)}</b>) – oder erstelle damit ein Konto. Der Link gilt bis ${esc(until)}.</p>
<p style="font-size:13px;line-height:1.5;color:#6b6f80;word-break:break-all">Falls der Knopf nicht geht: ${esc(link)}</p>
<hr style="border:none;border-top:1px solid #e6e7ee;margin:22px 0">
<p style="font-size:12px;line-height:1.5;color:#8a8ea0;margin:0">Diese E-Mail hat ${esc(A.name)} im Auftrag von ${esc(user.email)} verschickt. Wenn du antwortest, geht die Antwort direkt an ${esc(user.email)}.</p>
</div></body></html>`;

    const fromTm = (Deno.env.get('MAIL_FROM_TEILMAL') ?? '').trim();
    const sender = A === APPS.einmaleins && emailOk(fromTm) ? fromTm : from;
    const err = await send({ fromName: A.name, from: sender, to: inv.email, replyTo: user.email, subject, text, html });
    if (err) { // nicht verschickt: Vormerkung zurücknehmen, damit man es gleich nochmals versuchen kann
      await admin.from(A.invites).update({ mailed_at: inv.mailed_at, mail_n: n }).eq('token', token);
      return json({ error: err }, 502);
    }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
