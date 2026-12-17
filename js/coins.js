/* Teilmal – Münzen
 *
 * Münzen gibt es nur in den Übungen, ausgegeben werden sie für die Spiele (1 Münze pro Spiel).
 * Fair für alle: Jede richtige Antwort bringt Punkte, alle paar Punkte gibt es eine Münze.
 *  - Rechnungen, die einem noch Mühe machen, bringen mehr Punkte (1,5 statt 1), schnelle Antworten etwas extra.
 *  - Wie viele Punkte eine Münze kostet, hängt davon ab, wie sicher die geübten Rechnungen schon sitzen:
 *    12 Punkte, wenn noch vieles Mühe macht, bis 20 Punkte, wenn fast alles sitzt.
 *    Starke Kinder müssen also etwas mehr leisten, schwächere kommen schneller zu einer Münze.
 *  - Eine gut gelöste Runde gibt einen Bonus.
 *  - Reihen-Treppe: viel leichter als freies Rechnen (der Reihe nach, immer ± die Reihe) → deutlich weniger Punkte, ohne Extra
 *    für schwierige oder schnelle Rechnungen; bei leichten Reihen noch weniger (siehe STAIR_PTS).
 *  - Leichte Reihen (1er, 2er, 5er, 10er, 11er, 20er) geben weniger: Eine Rechnung, die nur zu leichten Reihen der Auswahl
 *    gehört und schon sitzt, bringt ½ Punkt (1er, 10er: ¼), ohne Extra fürs Tempo; macht sie noch Mühe, zählt sie voll.
 *    Auch der Rundenbonus ist kleiner, wenn nur leichte Reihen ausgewählt sind. (Hat die Lehrperson oder Teilmal die
 *    Reihen ausgewählt, gilt das nicht – dann sammelt das Kind nicht.)
 *  - Münzensperre gegen «leichte Reihen sammeln»: Sind innert 15 Minuten mindestens 35 der letzten 40 Antworten in den
 *    Übungen Rechnungen nur aus leichten Reihen, gibt es 24 Stunden lang gar keine Münzen mehr – für keine Reihe und auch
 *    nicht in den Spielen (das gemeinsame Münzkonto fragt avatarToolLock()). Gezählt wird pro Rechnung – wer eine
 *    schwierigere Reihe dazunimmt, um der Sperre auszuweichen, übt dann auch wirklich diese.
 *    Üben und Spielen geht ganz normal weiter. Die Sperre hebt sich nach 24 Stunden von selbst auf; die Lehrperson kann
 *    sie in der Übersicht auch früher aufheben.
 *  - Münzen nur für bestimmte Reihen (Lehrperson: Klasse → Reihen, für die ganze Klasse oder pro Kind): Rechnungen aus
 *    anderen Reihen geben keine Punkte (auch kein Rundenbonus, keine Treppe) und zählen nicht für die Münzensperre.
 *    In den Spielen gibt es nur Münzen, wenn alle ausgewählten Reihen Münzen geben (avatarToolLock, solange ein Spiel offen ist).
 * Lehrpersonen spielen gratis (zum Ausprobieren).
 */
'use strict';

const GAME_COST = 1;
const coinsOf = (prog = db.prog) => prog.coins || (prog.coins = { c: 0, p: 0, earned: 0, spent: 0 });
const gamesFree = () => typeof cloud === 'object' && !!cloud.uid && !isKid();

/** Anteil der gerade geübten Rechnungen, die sicher sitzen (0 bis 1) */
function masteryNow(prog = db.prog) {
  const keys = new Set(buildPool(practiceSettings()).map((x) => makeTask(x.a, x.b, x.op).key));
  let sure = 0;
  keys.forEach((k) => { const lv = levelOf(prog.f[k]); if (lv === 'ok' || lv === 'top') sure++; });
  return keys.size ? sure / keys.size : 0;
}
/* ---------------- Münzensperre: 24 Std. keine Münzen, wenn ganz oft hintereinander nur leichte Reihen geübt werden ---------------- */
const COIN_EASY_ROWS = [1, 2, 5, 10, 11, 20]; // nur diese Reihen lösen die Sperre aus und geben weniger Punkte
const EASY_PTS = { 1: 0.25, 10: 0.25, 2: 0.5, 5: 0.5, 11: 0.5, 20: 0.5 }; // Anteil der Punkte, wenn die Rechnung schon sitzt
const COIN_SPAM = { LAST: 40, NEED: 35, WINDOW: 15 * 60e3, LOCK: 24 * 3600e3 }; // LOCK: so lange gibt es dann gar keine Münzen
/** Welche Reihen übt das Kind gerade? (Reihen-Treppe: die gewählte Reihe, sonst die Auswahl auf der Startseite) */
const coinRows = () => (typeof ex === 'object' && ex.mode === 'reihen' && ex.reihe ? [ex.reihe] : practiceSettings().reihen);
/** Zu welcher der geübten Reihen gehört eine Rechnung? (3 · 7 bei der Auswahl 7er → 7er; 2 · 7 bei 2er und 7er → beide) */
function taskRows(t, rows = coinRows()) {
  const r = [...new Set([t.a, t.b])].filter((x) => rows.includes(x));
  return r.length ? r : [t.b];
}
/* ---------------- Münzen nur für bestimmte Reihen (von der Lehrperson eingestellt) ---------------- */
/** Für welche Reihen gibt es Münzen? null = für alle */
function coinRowsAllowed() {
  if (gamesFree() || typeof isKid !== 'function' || !isKid() || typeof kidCoinRowsOf !== 'function') return null;
  const R = kidCoinRowsOf(kid.settings, kid.username);
  return R && !reihenFor(practiceSettings().big).every((r) => R.includes(r)) ? R : null;
}
const coinRowOk = (r) => { const R = coinRowsAllowed(); return !R || R.includes(r); };
/** Gibt diese Rechnung Münzen? (gehört sie zu einer Reihe mit Münzen – unter den Reihen, die gerade geübt werden) */
const coinTaskOk = (t) => !t || taskRows(t).some(coinRowOk);
/** Richtige Antwort ohne Münzen, weil die Reihe keine gibt: einmal pro Übung Bescheid geben. Liefert 0 (Punkte). */
let coinRowWarned = null;
function coinRowMiss(t) {
  const R = coinRowsAllowed();
  if (R && t && coinRowWarned !== ex.t0) {
    coinRowWarned = ex.t0;
    const mine = practiceSettings().reihen.filter((r) => R.includes(r));
    toast(`🪙 Für die ${rowsTxt(taskRows(t))} gibt es bei dir keine Münzen${mine.length ? ` – nur für die ${rowsTxt(mine)}` : ''}. Üben lohnt sich trotzdem!`);
  }
  return 0;
}
/** In den Spielen: Münzen nur, wenn alle ausgewählten Reihen welche geben. Sonst der Grund (Text), sonst null. */
function gameCoinBlockText(gate = false) {
  if (!gate && (typeof ui !== 'object' || ui.view !== 'game')) return null;
  const R = coinRowsAllowed();
  if (!R) return null;
  const rows = practiceSettings().reihen, off = rows.filter((r) => !R.includes(r)), mine = rows.filter((r) => R.includes(r));
  if (!off.length) return null;
  return mine.length ? `In den Spielen gibt es nur Münzen, wenn du nur Reihen mit Münzen auswählst (${R.map((r) => `${r}er`).join(', ')}). Gerade ist auch die ${rowsTxt(off)} dabei.`
    : `Für die ${rowsTxt(off)} gibt es bei dir keine Münzen – darum auch nicht in den Spielen.`;
}
/** Hat das Kind die Reihen selbst ausgewählt? (Nicht, wenn die Lehrperson sie fest vorgibt oder Teilmal sie nach dem
 *  Lernstand ausgewählt hat – ausser auf der Reihen-Treppe, dort wählt das Kind die Reihe immer selbst.) */
function kidChoseRows() {
  if (typeof ex === 'object' && ex.mode === 'reihen') return true;
  const cls = typeof kidClassSettings === 'function' ? kidClassSettings() : null;
  return !(cls && cls.choose === false) && !db.settings.autoRows;
}
/** Gehört die Rechnung nur zu leichten Reihen der Auswahl? Dann der Anteil der Punkte (EASY_PTS), sonst 1 */
function easyShare(t) {
  if (!t || gamesFree() || !kidChoseRows()) return 1;
  const rows = taskRows(t);
  return rows.every((r) => COIN_EASY_ROWS.includes(r)) ? Math.max(...rows.map((r) => EASY_PTS[r])) : 1;
}
/** Rundenbonus: so viel kleiner, wie die Runde aus leichten Rechnungen besteht (pool: alle Rechnungen der Runde) */
function roundBonus(b, pool = null) {
  if (!b || gamesFree()) return b;
  const R = coinRowsAllowed(), chose = kidChoseRows();
  if (!R && !chose) return b;
  // nur Rechnungen aus Reihen mit Münzen zählen (Lehrperson), leichte Reihen weniger (wenn das Kind selbst ausgewählt hat)
  const per = (t) => (coinTaskOk(t) ? easyShare(t) : 0);
  const share = pool?.length ? pool.reduce((s, t) => s + per(t), 0) / pool.length
    : Math.max(...coinRows().map((r) => (!coinRowOk(r) ? 0 : chose ? EASY_PTS[r] ?? 1 : 1)));
  return Math.round(b * share * 4) / 4;
}
/** Ab wann hat die Lehrperson die automatischen Sperren dieses Kindes aufgehoben? (Klasseneinstellung autoFree) */
const autoFreeAt = () => (typeof isKid === 'function' && isKid() ? +(kid.settings?.autoFree?.[kid.username] || 0) : 0);
/** Laufende automatische Münzensperre { at, until, rows } – abgelaufen oder von der Lehrperson aufgehoben: null */
function autoLock(prog = db.prog) {
  const l = prog.al;
  return l && l.until > Date.now() && l.at > autoFreeAt() ? l : null;
}
/** Abgelaufene oder aufgehobene Sperre wegräumen (liefert true, wenn die Lehrperson sie aufgehoben hat);
 *  nach dem Aufheben fängt das Zählen von vorne an */
function autoLockTidy(prog = db.prog) {
  delete prog.rl; // Reihensperren der früheren Version (30 Min. pro Reihe) gibt es nicht mehr
  const l = prog.al;
  if (!l || autoLock(prog)) return false;
  const freed = l.until > Date.now();
  if (freed) prog.ra = [];
  delete prog.al;
  return freed;
}
/**
 * Jede Antwort in einer Übung vormerken – mit den leichten Reihen, zu denen die Rechnung gehört (3 · 2 bei der Auswahl
 * 2er + 3er → 2er; 2 · 3 gehört auch zur 3er-Reihe und zählt nicht als leicht). Gezählt wird pro Rechnung: Wer eine
 * schwierigere Reihe dazunimmt, weicht der Sperre nur aus, wenn er sie auch wirklich übt.
 * Gibt die Lehrperson die Reihen fest vor oder hat Teilmal sie ausgewählt, zählt es nicht (ausser auf der Reihen-Treppe).
 */
function coinNoteAnswer(t) {
  if (gamesFree() || !t || !kidChoseRows() || !coinTaskOk(t)) return; // Reihen ohne Münzen (Lehrperson) zählen nicht
  const p = db.prog, now = Date.now(), tr = taskRows(t);
  autoLockTidy(p);
  if (autoLock(p)) return; // schon gesperrt: nicht weiterzählen
  const easy = tr.every((r) => COIN_EASY_ROWS.includes(r));
  p.ra = [...(p.ra || []).filter((x) => now - x.t < COIN_SPAM.WINDOW), { t: now, r: easy ? tr : [] }].slice(-COIN_SPAM.LAST);
  if (p.ra.length < COIN_SPAM.LAST || p.ra.filter((x) => x.r.length).length < COIN_SPAM.NEED) return;
  const rows = COIN_EASY_ROWS.filter((r) => p.ra.some((x) => x.r.includes(r)));
  p.al = { at: now, until: now + COIN_SPAM.LOCK, rows };
  p.ra = [];
  noteCoinLock(rows, p.al.until, true);
  coinLockWarned = `auto|${now}`;
  coinLockShow(coinLock());
  updateCoinUI();
  coinLockAvatarUI();
}
/** Neue Sperre: gross Bescheid geben (Dialog, die Übung wartet so lange) */
function coinLockShow(L) {
  if (!L.locked) return;
  if (typeof openModal !== 'function') { toast(`🔒 ${coinLockText(L)}`, 'bad'); return; }
  openModal(`${modalHead('🔒 Pause für Münzen')}
    <p class="coin-lock-big">${esc(coinLockText(L))}</p>
    <footer class="modal-foot"><button type="button" class="btn primary" data-action="close-modal" autofocus>Verstanden</button></footer>`, { label: 'Münzen gesperrt' });
  // das gemeinsame Münzkonto soll denselben Hinweis nicht noch einmal als Fenster zeigen
  try { if (typeof AV_LOCK_SEEN === 'function' && isKid()) localStorage.setItem(AV_LOCK_SEEN(), String(L.at)); } catch { /* */ }
}
/** Schloss an der Münzen-Anzeige oben und Hinweis auf der Startseite nachführen (gemeinsames Münzkonto) */
function coinLockAvatarUI() {
  if (typeof avCoinUI === 'function') avCoinUI();
  if (typeof avLockRefresh === 'function') avLockRefresh();
}
/** Für das gemeinsame Münzkonto (js/avatar.js): Solange die automatische Sperre läuft, gibt es auch in den Spielen
 *  keine Münzen (Labyrinth-Schatz, Kristalle im Welten-Lauf, Punkt fürs fertige Spiel). */
function avatarToolLock() {
  if (typeof isKid !== 'function' || !isKid()) return null;
  const A = autoLock();
  if (A) return { at: A.at, until: new Date(A.until).toISOString(), auto: true, text: coinLockText({ auto: true, ...A }) };
  // im Spiel mit Reihen ohne Münzen (Lehrperson): keine Münzen in diesem Spiel
  const g = gameCoinBlockText();
  return g ? { at: 'reihen', rows: true, text: g } : null;
}
/** Münzensperre der Lehrperson (aus dem gemeinsamen Münzkonto, js/avatar.js) */
const teacherCoinLock = () => (typeof isKid === 'function' && isKid() && typeof avTeacherLock === 'function' ? avTeacherLock() : null);
/** Gibt es gerade Münzen? { locked, teacher: Sperre der Lehrperson | auto: automatische Sperre mit at, until, rows } */
function coinLock() {
  const T = teacherCoinLock();
  if (T) return { locked: true, teacher: T, rows: [] };
  const A = gamesFree() ? null : autoLock();
  return A ? { locked: true, auto: true, at: A.at, until: A.until, rows: A.rows || [] } : { locked: false, rows: [] };
}
const clockTxt = (ts) => new Date(ts).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
/** «heute um 14:35 Uhr», «morgen um 9:10 Uhr», «Mittwoch um …» (short: «14:35», «morgen 9:10») */
function untilTxt(ts, short = false) {
  const d = new Date(ts), t1 = new Date(); t1.setDate(t1.getDate() + 1);
  const day = d.toDateString() === new Date().toDateString() ? '' : d.toDateString() === t1.toDateString() ? 'morgen'
    : d.toLocaleDateString('de-CH', { weekday: short ? 'short' : 'long' });
  return short ? `${day ? `${day} ` : ''}${clockTxt(ts)}` : `${day || 'heute'} um ${clockTxt(ts)} Uhr`;
}
const coinLockText = (L) => (L.teacher ? avLockText(L.teacher)
  : `Du hast ganz oft hintereinander nur leichte Reihen geübt${L.rows?.length ? ` (${L.rows.map((r) => `${r}er`).join(', ')})` : ''}. Darum gibt es bis ${untilTxt(L.until)} keine Münzen – auch nicht in den Spielen. Üben und spielen kannst du trotzdem ganz normal.`);

/** Punkte für eine Münze: 12 (vieles macht noch Mühe) bis 20 (fast alles sitzt) */
const coinThreshold = () => Math.round(12 + 8 * masteryNow());

/** Punkte für eine Antwort in einer Übung. before: Stand der Rechnung vor der Antwort, t: die Rechnung */
function pointsFor(before, ms, ok, factor = 1, t = null) {
  if (!ok) return 0;
  if (!coinTaskOk(t)) return coinRowMiss(t); // Reihe ohne Münzen (Lehrperson)
  const lv = levelOf(before), hard = lv === 'weak' || lv === 'shaky';
  const easy = easyShare(t);
  if (easy < 1 && !hard) return easy * factor; // leichte Reihe, sitzt schon: wenig Punkte, kein Extra fürs Tempo
  let p = 1;
  if (hard) p += 0.5;
  if (ms < 3000) p += 0.25;
  return p * factor;
}
/* ---------------- Reihen-Treppe: weniger Punkte ----------------
   Auf der Treppe rechnet man der Reihe nach (1·7, 2·7, 3·7 …) – jede Stufe ist nur «plus die Reihe». Das ist viel leichter als
   gemischte Rechnungen im Trainer. Darum: pro richtige Stufe (auf Anhieb) nur ein Bruchteil eines Punkts, ohne Extra für
   schwierige oder schnelle Rechnungen, und ein kleinerer Rundenbonus. Bei den leichten Reihen noch weniger.
   Fehlerfreie Treppe (20 Stufen): 3er–9er und 12er–19er 10 Punkte · 2er, 5er, 11er, 20er 5 Punkte · 1er, 10er 2 Punkte.
   (Zum Vergleich: 20 Rechnungen im Trainer ohne Fehler ≈ 25–35 Punkte.) */
const STAIR_PTS = { 1: 0.1, 10: 0.1, 2: 0.2, 5: 0.2, 11: 0.2, 20: 0.2 }; // alle anderen Reihen: 0,4
const stairPoints = (b) => STAIR_PTS[b] ?? 0.4;
/** Rundenbonus der Treppe: schwierige Reihen 2 (alles richtig) bzw. 1 (ab 80 %), leichte 1 (alles richtig), 1er/10er keiner */
function stairBonus(b, acc) {
  if (!coinRowOk(b)) return 0;
  const per = stairPoints(b);
  if (per <= 0.1) return 0;
  if (per <= 0.2) return acc >= 1 ? 1 : 0;
  return acc >= 1 ? 2 : acc >= 0.8 ? 1 : 0;
}
/** Punkte einer ganzen fehlerfreien Treppe (für den Hinweis vor dem Start) */
const stairFull = (b) => (coinRowOk(b) ? Math.round(stairPoints(b) * 20 + stairBonus(b, 1)) : 0);
/** Punkte für eine Stufe der Treppe (Reihe ohne Münzen: keine) */
const stairPointsFor = (t, b) => (coinTaskOk(t) ? stairPoints(b) : coinRowMiss(t));

/** Punkte gutschreiben; liefert die Zahl neuer Münzen */
function earnPoints(pts, from = null) {
  if (!pts) return 0;
  // gesperrt (von der Lehrperson oder automatisch)? Üben geht weiter, aber ohne Münzen – pro Sperre einmal Bescheid geben
  const L = coinLock();
  if (L.locked) {
    if (L.auto) { noteCoinLock(L.rows, L.until, false); coinLockPoll(); }
    const key = L.teacher ? 'teacher' : `auto|${L.at}`;
    if (coinLockWarned !== key) { coinLockWarned = key; toast(`🔒 ${coinLockText(L)}`); }
    updateCoinUI();
    return 0;
  }
  const c = coinsOf();
  c.p += pts;
  const th = coinThreshold();
  let gained = 0;
  while (c.p >= th) { c.p -= th; c.c++; c.earned++; gained++; }
  c.p = Math.round(c.p * 100) / 100;
  saveDB();
  updateCoinUI();
  // Tageslimit der Lehrperson schon erreicht? Dann keine fliegende Münze – sie käme nicht im Konto an (das Konto meldet es einmal)
  const capped = gained && kidWallet() && typeof avatarCapped === 'function' && avatarCapped();
  if (gained && !capped) coinGainFx(gained, from);
  if (gained && typeof avatarEarnCoins === 'function') avatarEarnCoins(gained); // auch fürs Avatar-Konto (gemeinsam mit Vokaboom)
  return gained;
}
/**
 * Automatische Münzensperre im Übungsstand vermerken (wird mit der Klasse synchronisiert → Übersicht der Lehrperson).
 * fresh = neue Sperre; sonst eine Antwort, die wegen der Sperre keine Punkte gab (n zählt mit).
 */
function noteCoinLock(rows, until, fresh) {
  if (typeof isKid !== 'function' || !isKid()) return;
  const old = db.prog.lock, d = today();
  const same = old && old.day === d;
  db.prog.lock = { at: Date.now(), day: d, n: (same ? old.n : 0) + (fresh ? 0 : 1), cnt: old ? old.cnt + (same ? 0 : 1) : 1,
    rows: [...new Set([...(fresh || !same ? [] : old.rows || []), ...rows])].sort((x, y) => x - y), until };
  saveDB();
}
/** Während einer Sperre ab und zu nachsehen, ob die Lehrperson sie aufgehoben hat (ohne die Übung zu stören) */
let coinPollAt = 0;
function coinLockPoll() {
  if (typeof isKid !== 'function' || !isKid() || Date.now() - coinPollAt < 40e3) return;
  coinPollAt = Date.now();
  cloudClient().then((c) => c.rpc('einmaleins_student_data', { p_token: kid.token })).then(({ data, error }) => {
    if (error || !data?.class) return;
    kid.settings = cleanClassSettings(data.class.settings);
    if (autoLockTidy()) { saveDB(); toast('🔓 Deine Lehrperson hat die Münzensperre aufgehoben – es gibt wieder Münzen.'); updateCoinUI(); coinLockAvatarUI(); }
  }).catch(() => { /* offline */ });
}
/** Ein Spiel bezahlen. Liefert true, wenn gespielt werden darf. */
function payForGame() {
  if (gamesFree()) return true;
  const c = coinsOf();
  if (c.c < GAME_COST) return false;
  c.c -= GAME_COST; c.spent += GAME_COST;
  saveDB();
  updateCoinUI();
  return true;
}
/** Angemeldete Kinder spielen mit den Münzen aus dem gemeinsamen Konto (js/shop3d.js), alle anderen mit denen auf dem Gerät */
const kidWallet = () => typeof isKid === 'function' && isKid() && typeof avatarOn === 'function' && avatarOn() && (typeof avCfg !== 'function' || avCfg().coins !== false);
const playCoins = () => (kidWallet() && typeof AV === 'object' && AV.state ? AV.state.coins : coinsOf().c);
let coinLockWarned = '';
const canPlay = () => gamesFree() || playCoins() >= GAME_COST;

/* ---------------- Anzeige ---------------- */
const COIN_SVG = `<svg class="coin-svg" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#F4B400"/><circle cx="20" cy="20" r="14.5" fill="#FFCF3F" stroke="#E09A00" stroke-width="1.6"/><path d="M14.5 14.5l11 11M25.5 14.5l-11 11" stroke="#C27C00" stroke-width="3.2" stroke-linecap="round"/><path d="M9 14a12 12 0 0 1 9-7" stroke="#fff" stroke-width="2.2" stroke-linecap="round" fill="none" opacity=".75"/></svg>`;
function coinPillHTML() {
  if (gamesFree() || kidWallet()) return ''; // Kinder: die Münzen stehen oben beim Avatar
  const c = coinsOf();
  const th = coinThreshold();
  return `<button class="coin-pill" data-action="coins-info" title="Meine Münzen" aria-label="${c.c} Münzen">
    ${COIN_SVG}<b id="coin-count">${c.c}</b><i class="coin-prog" aria-hidden="true"><i style="width:${Math.min(100, (c.p / th) * 100)}%"></i></i></button>`;
}
function updateCoinUI() {
  const slot = document.getElementById('coin-slot');
  if (slot) slot.innerHTML = coinPillHTML();
  const bar = document.getElementById('ex-coin');
  if (bar) bar.outerHTML = exCoinHTML();
}
/** Kleine Anzeige in den Übungen: Fortschritt bis zur nächsten Münze */
function exCoinHTML() {
  if (gamesFree()) return '<span id="ex-coin" hidden></span>';
  const L = coinLock();
  if (L.locked) return `<span class="ex-coin locked" id="ex-coin" title="${esc(coinLockText(L))}">🔒${COIN_SVG}<b>${playCoins()}</b><small>${L.teacher ? 'keine Münzen' : `bis ${untilTxt(L.until, true)}`}</small></span>`;
  const R = coinRowsAllowed();
  if (R && !coinRows().some((r) => R.includes(r))) return `<span class="ex-coin locked" id="ex-coin" title="Für ${esc(rowsTxt(coinRows()))} gibt es bei dir keine Münzen.">${COIN_SVG}<b>${playCoins()}</b><small>keine Münzen</small></span>`;
  if (kidWallet() && typeof avatarCapped === 'function' && avatarCapped()) return `<span class="ex-coin locked" id="ex-coin" title="Für heute hast du in Teilmal alle Münzen gesammelt. Morgen gibt es neue!">${COIN_SVG}<b>${playCoins()}</b><small>heute voll</small></span>`;
  const c = coinsOf(), th = coinThreshold();
  return `<span class="ex-coin" id="ex-coin" title="Noch ${Math.max(0, Math.ceil((th - c.p) * 10) / 10)} Punkte bis zur nächsten Münze">${COIN_SVG}<b>${playCoins()}</b><i class="coin-prog"><i style="width:${Math.min(100, (c.p / th) * 100)}%"></i></i></span>`;
}
function coinGainFx(n, from) {
  tone([1318, 1760, 2093], 0.09, 'triangle', 0.12);
  const target = document.querySelector('.coin-pill') || document.getElementById('ex-coin');
  const tr = target?.getBoundingClientRect();
  const fr = from?.getBoundingClientRect?.() || { left: innerWidth / 2 - 30, top: innerHeight / 2 - 30, width: 60, height: 60 };
  for (let i = 0; i < Math.min(n, 5); i++) {
    const el = document.createElement('div');
    el.className = 'coin-fly';
    el.innerHTML = COIN_SVG;
    document.body.appendChild(el);
    const x0 = fr.left + fr.width / 2 - 22, y0 = fr.top + fr.height / 2 - 22;
    const x1 = tr ? tr.left + 6 : innerWidth - 80, y1 = tr ? tr.top + tr.height / 2 - 22 : 10;
    const mx = (x0 + x1) / 2 + (Math.random() - 0.5) * 120, my = Math.min(y0, y1) - 120;
    el.animate([
      { transform: `translate(${x0}px, ${y0}px) scale(.4) rotateY(0)`, opacity: 0 },
      { transform: `translate(${x0}px, ${y0 - 40}px) scale(1.4) rotateY(360deg)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${mx}px, ${my}px) scale(1.1) rotateY(720deg)`, offset: 0.6 },
      { transform: `translate(${x1}px, ${y1}px) scale(.7) rotateY(1080deg)`, opacity: 1 },
    ], { duration: reduceMotion() ? 1 : 1300, delay: i * 140, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' }).finished.then(() => {
      el.remove();
      const p = document.querySelector('.coin-pill, #ex-coin');
      p?.classList.remove('bump'); void p?.offsetWidth; p?.classList.add('bump');
    });
  }
  toast(n === 1 ? 'Du hast eine Münze verdient!' : `Du hast ${n} Münzen verdient!`);
}
function openCoinsInfo() {
  const c = coinsOf(), th = coinThreshold();
  const left = Math.max(0, Math.ceil((th - c.p) * 10) / 10);
  openModal(`${modalHead('Meine Münzen')}
    <div class="coins-hero">${COIN_SVG}<b>${c.c}</b><span>${c.c === 1 ? 'Münze' : 'Münzen'}</span></div>
    <div class="coin-next"><span>Nächste Münze</span><i class="coin-prog big"><i style="width:${Math.min(100, (c.p / th) * 100)}%"></i></i><small>noch ${String(left).replace('.', ',')} Punkte</small></div>
    <ul class="coin-rules">
      <li><b>Üben bringt Punkte:</b> Jede richtige Antwort in den Übungen gibt 1 Punkt.</li>
      <li><b>Schwierige Rechnungen zählen mehr:</b> Rechnungen, die dir noch Mühe machen, geben 1,5 Punkte. Schnelle Antworten etwas extra.</li>
      <li><b>Gute Runde = Bonus:</b> Mindestens 80 % richtig gibt 2 Punkte dazu, alles richtig 4 – mit leichten Reihen weniger.</li>
      <li><b>Reihen-Treppe gibt weniger:</b> Der Reihe nach rechnen ist leichter. Eine fehlerfreie Treppe bringt 10 Punkte, mit der 2er-, 5er-, 11er- oder 20er-Reihe 5 Punkte, mit der 1er- oder 10er-Reihe nur 2.</li>
      <li><b>Eine Münze = ${th} Punkte.</b> Je sicherer du schon rechnest, desto mehr Punkte braucht eine Münze.</li>
      <li><b>Leichte Reihen geben weniger:</b> Rechnungen aus der 1er-, 2er-, 5er-, 10er-, 11er- oder 20er-Reihe, die du schon kannst, geben nur ½ Punkt (1er und 10er ¼). Was dir noch Mühe macht, zählt voll.</li>
      ${(() => { const R = coinRowsAllowed(); return R ? `<li><b>Münzen nur für bestimmte Reihen:</b> Deine Lehrperson hat eingestellt, dass es bei dir nur für die ${esc(rowsTxt(R))} Münzen gibt – auch in den Spielen.</li>` : ''; })()}
      <li><b>Keine Münzen fürs «Leichte-Reihen-Sammeln»:</b> Wer ganz oft hintereinander nur Rechnungen aus leichten Reihen übt, bekommt 24 Stunden lang gar keine Münzen – auch nicht in den Spielen. Üben und spielen geht trotzdem.</li>
      <li><b>Ein Spiel kostet ${GAME_COST} Münze.</b></li>
    </ul>
    <p class="muted small">Bisher verdient: ${c.earned} · ausgegeben: ${c.spent}</p>
    <footer class="modal-foot"><button class="btn primary" data-action="open-ex" data-id="trainer">${icon('keypad')} Jetzt üben</button></footer>`, { label: 'Meine Münzen', cls: 'coins-modal' });
}
