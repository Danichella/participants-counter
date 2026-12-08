// Оновлює data.json: бере кількість учасників з API Aditum (квоти події)
// і кількість іноземців з foreigners.json (вносимо вручну).
// Запускається GitHub Action'ом (.github/workflows/update-data.yml).
//
// Секрети репозиторію (Settings → Secrets and variables → Actions → Secrets):
//   ADITUM_CLIENT_ID      — client_id застосунку "participants_counter" у кабінеті Aditum
//   ADITUM_CLIENT_SECRET  — його секрет
// Змінні (Settings → Secrets and variables → Actions → Variables), необов'язкові:
//   ADITUM_EVENT_ID       — id події (за замовчуванням LMF 2027)
//   ADITUM_COUNT_FIELD    — яке число вважати "зареєстровано": used | registered | confirmed (за замовч. registered)
//   ADITUM_CATEGORIES     — коди категорій через кому (за замовч. "participant,guest,military");
//                           "all" = вся подія
//
//   ADITUM_EXCLUDE        — скільки тестових заявок відняти від підсумку (за замовч. 1:
//                           станом на 08.12.2026 серед тестових записів до «TEST TEST» включно
//                           лише одна підтверджена заявка Participant потрапляє в лічильник)
//
// Аргумент --foreign=N  — записати N у foreigners.json на сьогодні (ручне внесення).
// Аргумент --check      — лише перевірити доступ і надрукувати квоти, нічого не змінюючи.

import { readFile, writeFile } from "node:fs/promises";

const env = (k, d = "") => (process.env[k] || "").trim() || d;
const API = "https://app.aditum.id";
const EVENT_ID = env("ADITUM_EVENT_ID", "01a1df8c-83bd-726c-8df0-37ca7565ec9a");
const FIELD = env("ADITUM_COUNT_FIELD", "registered");
const CATEGORIES = env("ADITUM_CATEGORIES", "participant,guest,military").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
const EXCLUDE = Number(env("ADITUM_EXCLUDE", "1")) || 0;
const DATA_FILE = new URL("../data.json", import.meta.url);
const FOREIGN_FILE = new URL("../foreigners.json", import.meta.url);
const args = process.argv.slice(2);
const CHECK = args.includes("--check");
const foreignArg = args.find(a => a.startsWith("--foreign="))?.split("=")[1]?.trim();

const todayKyiv = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(new Date());
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = async (url, fallback) => { try { return JSON.parse(await readFile(url, "utf8")); } catch { return fallback; } };
const writeJson = (url, obj) => writeFile(url, JSON.stringify(obj, null, 2) + "\n");

async function request(url, init = {}, attempt = 1) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  if (res.status === 429 && attempt <= 3) {
    const wait = Number(res.headers.get("retry-after")) || 30;
    console.log(`429: чекаю ${wait} с`);
    await sleep(wait * 1000);
    return request(url, init, attempt + 1);
  }
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const hint = { 401: "невірні client_id/секрет або токен протерміновано",
                   403: "застосунку бракує права quotas.read або його вимкнено",
                   404: "подію не знайдено: перевірте ADITUM_EVENT_ID" }[res.status] || "";
    throw new Error(`${res.status} ${url.replace(API, "")} ${hint}\n${(json?.message || text).slice(0, 300)}`);
  }
  return json;
}

async function getToken() {
  const id = env("ADITUM_CLIENT_ID"), secret = env("ADITUM_CLIENT_SECRET");
  if (!id || !secret) throw new Error("Не задано секрети ADITUM_CLIENT_ID / ADITUM_CLIENT_SECRET");
  const json = await request(`${API}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
  });
  if (!json?.access_token) throw new Error("Aditum не повернув access_token");
  return json.access_token;
}

async function getTotal() {
  const token = await getToken();
  const q = await request(`${API}/api/v1/events/${EVENT_ID}/quotas`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const cats = (q.categories || []).map(c => ({ code: c.code, name: c.name?.en || c.name?.uk, used: c.used, registered: c.registered, confirmed: c.confirmed }));
  console.log("Подія:", { used: q.event.used, registered: q.event.registered, confirmed: q.event.confirmed });
  console.table(cats);
  if (!["used", "registered", "confirmed"].includes(FIELD)) throw new Error(`Невідоме ADITUM_COUNT_FIELD=${FIELD}`);
  if (!CATEGORIES.length || CATEGORIES.includes("all")) return q.event[FIELD];
  // збіг за кодом категорії або її назвою (uk/en), без урахування регістру
  const keys = c => [c.code, ...Object.values(c.name || {})].map(v => String(v).trim().toLowerCase());
  const matches = (c, want) => keys(c).includes(want);
  const picked = (q.categories || []).filter(c => CATEGORIES.some(w => matches(c, w)));
  const missing = CATEGORIES.filter(w => !(q.categories || []).some(c => matches(c, w)));
  if (missing.length) throw new Error(`Не знайдено категорій: ${missing.join(", ")}. Доступні коди: ${(q.categories || []).map(c => c.code).join(", ")}. Вкажіть правильні в змінній ADITUM_CATEGORIES.`);
  return picked.reduce((sum, c) => sum + (c[FIELD] || 0), 0);
}

async function main() {
  const today = todayKyiv();

  // 1. Ручне внесення кількості іноземців
  if (foreignArg !== undefined && foreignArg !== "") {
    const n = Number(foreignArg);
    if (!Number.isInteger(n) || n < 0) throw new Error(`«Іноземців» має бути цілим числом, отримано: ${foreignArg}`);
    const f = await readJson(FOREIGN_FILE, {});
    await writeJson(FOREIGN_FILE, { ...f, date: today, foreign: n });
    console.log(`Іноземців на ${today}: ${n}`);
  }

  // 2. Загальна кількість з Aditum
  const raw = await getTotal();
  const total = Math.max(0, raw - EXCLUDE);
  if (EXCLUDE) console.log(`Мінус тестові заявки: ${raw} − ${EXCLUDE}`);
  console.log(`Зареєстровано (${FIELD}${CATEGORIES.length ? ", " + CATEGORIES.join("+") : ""}): ${total}`);
  if (CHECK) return;

  // 3. Знімок за сьогодні
  const f = await readJson(FOREIGN_FILE, {});
  const foreign = Number.isInteger(f.foreign) ? f.foreign : null; // остання внесена цифра
  const data = await readJson(DATA_FILE, { eventDate: "2027-05-13", history: [] });
  const history = (data.history || []).filter(h => h.date !== today);
  history.push({ date: today, total, foreign });
  history.sort((a, b) => a.date.localeCompare(b.date));
  await writeJson(DATA_FILE, { ...data, updatedAt: new Date().toISOString(), history });
  console.log(`Записано ${today}: ${total} / іноземців ${foreign ?? "—"}`);
}

main().catch(e => { console.error("Помилка:", e.message); process.exit(1); });
