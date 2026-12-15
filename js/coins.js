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
 *  - Reihensperre gegen «leichte Reihen sammeln»: Sind innert 15 Minuten mindestens 35 der letzten 40 Antworten in den
 *    Übungen Rechnungen nur aus leichten Reihen, gibt es für diese Reihen 30 Minuten lang keine Münzen. Gezählt wird pro
 *    Rechnung – wer eine schwierigere Reihe dazunimmt, um der Sperre auszuweichen, übt dann auch wirklich diese.
 *    Üben geht ganz normal weiter, andere Reihen bringen weiter Münzen. Die Sperre hebt sich nach 30 Minuten von selbst
 *    auf; die Lehrperson kann sie in der Übersicht auch früher aufheben.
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
/* ---------------- Reihensperre: keine Münzen, wenn eine leichte Reihe ganz oft hintereinander geübt wird ---------------- */
const COIN_EASY_ROWS = [1, 2, 5, 10, 11, 20]; // nur diese Reihen können gesperrt werden und geben weniger Punkte
const EASY_PTS = { 1: 0.25, 10: 0.25, 2: 0.5, 5: 0.5, 11: 0.5, 20: 0.5 }; // Anteil der Punkte, wenn die Rechnung schon sitzt
const COIN_SPAM = { LAST: 40, NEED: 35, WINDOW: 15 * 60e3, LOCK: 30 * 60e3 };
/** Welche Reihen übt das Kind gerade? (Reihen-Treppe: die gewählte Reihe, sonst die Auswahl auf der Startseite) */
const coinRows = () => (typeof ex === 'object' && ex.mode === 'reihen' && ex.reihe ? [ex.reihe] : practiceSettings().reihen);
/** Zu welcher der geübten Reihen gehört eine Rechnung? (3 · 7 bei der Auswahl 7er → 7er; 2 · 7 bei 2er und 7er → beide) */
function taskRows(t, rows = coinRows()) {
  const r = [...new Set([t.a, t.b])].filter((x) => rows.includes(x));
  return r.length ? r : [t.b];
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
  if (!b || gamesFree() || !kidChoseRows()) return b;
  const share = pool?.length ? pool.reduce((s, t) => s + easyShare(t), 0) / pool.length : Math.max(...coinRows().map((r) => EASY_PTS[r] ?? 1));
  return Math.round(b * share * 4) / 4;
}
/** Ab wann hat die Lehrperson die automatischen Sperren dieses Kindes aufgehoben? (Klasseneinstellung autoFree) */
const autoFreeAt = () => (typeof isKid === 'function' && isKid() ? +(kid.settings?.autoFree?.[kid.username] || 0) : 0);
/** Aktive Reihensperren { Reihe: { at, until } } – abgelaufene und von der Lehrperson aufgehobene zählen nicht */
function rowLocks(prog = db.prog) {
  const now = Date.now(), free = autoFreeAt(), out = {};
  Object.entries(prog.rl || {}).forEach(([r, l]) => { if (l && l.until > now && l.at > free) out[r] = l; });
  return out;
}
/** Abgelaufene oder aufgehobene Sperren wegräumen; nach dem Aufheben fängt das Zählen von vorne an */
function rowLocksTidy(prog = db.prog) {
  if (!prog.rl) return;
  const now = Date.now(), free = autoFreeAt();
  let freed = false;
  Object.entries(prog.rl).forEach(([r, l]) => { if (!l || l.until <= now || l.at <= free) { if (l && l.at <= free && l.until > now) freed = true; delete prog.rl[r]; } });
  if (freed) prog.ra = [];
}
/**
 * Jede Antwort in einer Übung vormerken – mit den leichten Reihen, zu denen die Rechnung gehört (3 · 2 bei der Auswahl
 * 2er + 3er → 2er; 2 · 3 gehört auch zur 3er-Reihe und zählt nicht als leicht). Gezählt wird pro Rechnung: Wer eine
 * schwierigere Reihe dazunimmt, weicht der Sperre nur aus, wenn er sie auch wirklich übt.
 * Gibt die Lehrperson die Reihen fest vor oder hat Teilmal sie ausgewählt, zählt es nicht (ausser auf der Reihen-Treppe).
 */
function coinNoteAnswer(t) {
  if (gamesFree() || !t || !kidChoseRows()) return;
  const p = db.prog, now = Date.now(), tr = taskRows(t);
  rowLocksTidy(p);
  const easy = tr.every((r) => COIN_EASY_ROWS.includes(r));
  p.ra = [...(p.ra || []).filter((x) => now - x.t < COIN_SPAM.WINDOW), { t: now, r: easy ? tr : [] }].slice(-COIN_SPAM.LAST);
  if (p.ra.length < COIN_SPAM.LAST || p.ra.filter((x) => x.r.length).length < COIN_SPAM.NEED) return;
  const locks = rowLocks(p);
  const add = COIN_EASY_ROWS.filter((r) => !locks[r] && p.ra.some((x) => x.r.includes(r)));
  if (!add.length) return;
  p.rl = p.rl || {};
  add.forEach((r) => { p.rl[r] = { at: now, until: now + COIN_SPAM.LOCK }; });
  p.ra = [];
  noteCoinLock(add, now + COIN_SPAM.LOCK, true);
  const L = coinLock();
  toast(`🔒 ${coinLockText(L.rows.length ? L : { auto: true, rows: add, until: now + COIN_SPAM.LOCK, all: true })}`);
  coinLockWarned = `auto|${L.until || ''}`;
  updateCoinUI();
}
/** Münzensperre der Lehrperson (aus dem gemeinsamen Münzkonto, js/avatar.js) */
const teacherCoinLock = () => (typeof isKid === 'function' && isKid() && typeof avLock === 'function' ? avLock() : null);
/**
 * Gibt es für diese Reihen gerade Münzen? { locked: alle gesperrt, rows: gesperrte Reihen, until, teacher }
 * locked = false, rows nicht leer: nur ein Teil der Auswahl ist gesperrt (die anderen Reihen bringen weiter Münzen).
 */
function coinLock(rows = coinRows()) {
  const T = teacherCoinLock();
  if (T) return { locked: true, teacher: T, rows: [] };
  const lk = rowLocks(), locked = rows.filter((r) => lk[r]);
  if (!locked.length || gamesFree()) return { locked: false, rows: [] };
  const until = Math.max(...locked.map((r) => lk[r].until));
  return { locked: locked.length === rows.length, auto: true, rows: locked, until, all: locked.length === rows.length };
}
const coinRowsTxt = (rows) => (rows.length === 1 ? `die ${rows[0]}er-Reihe` : `die ${rows.slice(0, -1).map((r) => `${r}er-`).join(', ')} und ${rows[rows.length - 1]}er-Reihe`);
const clockTxt = (ts) => new Date(ts).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
const coinLockText = (L) => (L.teacher ? avLockText(L.teacher)
  : `${coinRowsTxt(L.rows).replace(/^die/, 'Die')} hast du gerade ganz oft hintereinander geübt. Bis ${clockTxt(L.until)} Uhr gibt es dafür keine Münzen – üben kannst du sie trotzdem.${L.all ? ' Mit anderen Reihen verdienst du weiter Münzen.' : ' Die anderen Reihen bringen weiter Münzen.'}`);

/** Punkte für eine Münze: 12 (vieles macht noch Mühe) bis 20 (fast alles sitzt) */
const coinThreshold = () => Math.round(12 + 8 * masteryNow());

/** Punkte für eine Antwort in einer Übung. before: Stand der Rechnung vor der Antwort, t: die Rechnung */
function pointsFor(before, ms, ok, factor = 1, t = null) {
  if (!ok) return 0;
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
  const per = stairPoints(b);
  if (per <= 0.1) return 0;
  if (per <= 0.2) return acc >= 1 ? 1 : 0;
  return acc >= 1 ? 2 : acc >= 0.8 ? 1 : 0;
}
/** Punkte einer ganzen fehlerfreien Treppe (für den Hinweis vor dem Start) */
const stairFull = (b) => Math.round(stairPoints(b) * 20 + stairBonus(b, 1));

/** Punkte gutschreiben; liefert die Zahl neuer Münzen */
function earnPoints(pts, from = null, task = null) {
  if (!pts) return 0;
  // gesperrt? Lehrperson: alles. Reihensperre: diese Rechnung (bzw. beim Rundenbonus die ganze Auswahl) gehört nur zu gesperrten Reihen
  const L = coinLock(task ? taskRows(task) : coinRows());
  if (L.locked) {   // üben geht weiter, aber ohne Münzen – einmal Bescheid geben
    if (!L.teacher) { noteCoinLock(L.rows, L.until, false); coinLockPoll(); }
    const key = L.teacher ? 'teacher' : `auto|${coinLock().until || L.until}`; // pro Sperre nur einmal Bescheid geben
    if (coinLockWarned !== key) { coinLockWarned = key; const S = L.teacher ? L : coinLock(); toast(`🔒 ${coinLockText(S.rows.length || S.teacher ? S : L)}`); }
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
 * Reihensperre im Übungsstand vermerken (wird mit der Klasse synchronisiert → Übersicht der Lehrperson).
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
    if (Object.keys(rowLocks()).length < Object.keys(db.prog.rl || {}).length) { rowLocksTidy(); saveDB(); toast('🔓 Deine Lehrperson hat die Reihensperre aufgehoben – es gibt wieder Münzen.'); updateCoinUI(); }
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
  if (L.locked) return `<span class="ex-coin locked" id="ex-coin" title="${esc(coinLockText(L))}">🔒${COIN_SVG}<b>${playCoins()}</b><small>${L.teacher ? 'keine Münzen' : `bis ${clockTxt(L.until)}`}</small></span>`;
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
      <li><b>Keine Münzen fürs «Leichte-Reihen-Sammeln»:</b> Wer ganz oft hintereinander nur Rechnungen aus leichten Reihen übt, bekommt dafür eine halbe Stunde lang keine Münzen. Üben geht trotzdem, und andere Reihen bringen weiter Münzen.</li>
      <li><b>Ein Spiel kostet ${GAME_COST} Münze.</b></li>
    </ul>
    <p class="muted small">Bisher verdient: ${c.earned} · ausgegeben: ${c.spent}</p>
    <footer class="modal-foot"><button class="btn primary" data-action="open-ex" data-id="trainer">${icon('keypad')} Jetzt üben</button></footer>`, { label: 'Meine Münzen', cls: 'coins-modal' });
}
