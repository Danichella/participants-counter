/**
 * LMF 2027 · вступна вечірка: приймає відповіді з сайту,
 * записує їх у Google Таблицю і надсилає запрошення на email.
 *
 * Як встановити: див. vechirka/README.md
 */

// Придумай свій ключ для сторінки результатів (будь-яке слово без пробілів).
const RESULTS_KEY = 'ZMINY-MENE'; // заміни на своє слово у своїй копії скрипта
const SHEET_NAME = 'Відповіді';
const SITE_URL = 'https://danichella.github.io/participants-counter/vechirka/';

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(['Час', 'Імʼя', 'Email', 'Роль у команді', 'Побажання', 'Зручні слоти']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = JSON.parse(e.postData.contents);
    const clean = s => String(s || '').slice(0, 500).replace(/^[=+\-@]/, "'$&");
    const slots = (Array.isArray(d.slots) ? d.slots : []).map(String).filter(s => /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s));
    const email = String(d.email || '').trim().slice(0, 200);
    if (!d.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !slots.length) {
      return json_({ ok: false, error: 'bad input' });
    }
    sheet_().appendRow([new Date(), clean(d.name), clean(email), clean(d.role), clean(d.wish), slots.join(', ')]);
    sendInvite_(String(d.name).trim(), email);
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  if ((e.parameter.key || '') !== RESULTS_KEY) return json_({ ok: false, error: 'wrong key' });
  const rows = sheet_().getDataRange().getValues().slice(1);
  // Остання відповідь з тим самим email перекриває попередні.
  const byEmail = {};
  rows.forEach(r => { byEmail[String(r[2]).toLowerCase()] = r; });
  const people = Object.values(byEmail).map(r => ({
    name: String(r[1]), role: String(r[3]), wish: String(r[4]),
    slots: String(r[5]).split(',').map(s => s.trim()).filter(Boolean),
    at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]),
  }));
  return json_({ ok: true, people });
}

function sendInvite_(name, email) {
  const first = name.split(' ')[0];
  const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `
  <div style="background:#ffffff;padding:32px 16px;font-family:Inter,Arial,sans-serif;color:#000000">
   <div style="max-width:560px;margin:0 auto;padding:8px 4px">
    <p style="font-size:26px;font-weight:700;color:#e25728;margin:0 0 28px;letter-spacing:-1px">LMF <span style="color:#000;font-size:15px;font-weight:400;letter-spacing:0">2027 · вступна вечірка команди</span></p>
    <h1 style="font-size:28px;line-height:1.1;margin:0 0 16px;letter-spacing:-.5px"><span style="color:#e25728">${esc(first)}</span>, класно, що ми збираємося разом!</h1>
    <p style="font-size:16px;line-height:1.55">Пропоную перетворювати нашу втому на колективну спроможність будувати. У нашому випадку будувати найкращу міждисциплінарну конференцію LMF 2027.</p>
    <h2 style="font-size:20px;margin:28px 0 0;padding-bottom:10px;border-bottom:2px solid #000">Запрошуємо тебе на вступну вечірку команди LMF 2027</h2>
    <p style="font-size:16px;line-height:1.55;margin:0;padding:12px 0;border-bottom:1px solid #d9d9d9"><b>Фокусна тема і хто чим займається.</b> Розкажемо про тему LMF 2027 і познайомимо з ролями в команді та design approach.</p>
    <p style="font-size:16px;line-height:1.55;margin:0;padding:12px 0;border-bottom:1px solid #d9d9d9"><b>Як ми працюємо разом.</b> Design approach, спільні правила і з чим до кого звертатися.</p>
    <p style="font-size:16px;line-height:1.55;margin:0;padding:12px 0;border-bottom:1px solid #d9d9d9"><b>Неформальна частина.</b> Розмови, ігри і час просто побути разом.</p>
    <p style="border-left:3px solid #e25728;padding:4px 0 4px 14px;font-size:16px;font-weight:700;margin:20px 0 0">Дату, час і всі подальші інструкції ми надішлемо на цю адресу, щойно всі проголосують.</p>
    <p style="font-size:16px;line-height:1.55;margin:16px 0 0">Якщо в тебе є ідея або ти хочеш долучитися до організації, просто відповідай на цей лист. Я буду дуже-дуже рада тебе бачити, навіть якщо час, який ти можеш на це виділити, обмежений.</p>
    <p style="font-size:14px;color:#6b6b6b;margin:20px 0 0">Змінилися плани? Просто пройди <a href="${SITE_URL}" style="color:#e25728">сторінку</a> ще раз з тим самим email.</p>
   </div>
  </div>`;
  MailApp.sendEmail({
    to: email,
    subject: 'LMF 2027: запрошення на вступну вечірку команди',
    htmlBody: html,
    name: 'Команда LMF 2027',
    body: `${first}, класно, що ми збираємося разом! Запрошуємо тебе на вступну вечірку команди LMF 2027. Дату, час і всі подальші інструкції надішлемо на цю адресу, щойно всі проголосують.`,
  });
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
