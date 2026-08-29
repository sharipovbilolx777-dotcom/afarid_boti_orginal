require("dotenv").config();

const { Telegraf, Markup } = require("telegraf");
const Database = require("better-sqlite3");

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_IDS = (process.env.ADMIN_IDS || "867717817")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean)
  .map(Number);

if (!BOT_TOKEN) {
  console.error("❌ BOT_TOKEN .env faylda ko‘rsatilmagan.");
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

/* =========================================================
   DATABASE (To'liq struktura)
========================================================= */
const db = new Database("afarid.db");
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER UNIQUE NOT NULL,
    username TEXT DEFAULT '',
    first_name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    is_blocked INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    model TEXT NOT NULL,
    price TEXT NOT NULL,
    age TEXT NOT NULL,
    sizes TEXT NOT NULL,
    photo_id TEXT DEFAULT '',
    description TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    store_name TEXT DEFAULT '',
    manager_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    sizes TEXT NOT NULL,
    region TEXT NOT NULL,
    comment TEXT DEFAULT '',
    status TEXT DEFAULT 'NEW',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS complaints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER NOT NULL,
    username TEXT DEFAULT '',
    store_name TEXT DEFAULT '',
    phone TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT DEFAULT 'NEW',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

/* =========================================================
   KONSTANTALAR
========================================================= */
const CATEGORIES = [
  "🎓 Maktab pidjaklari",
  "👖 Shimlar",
  "👔 Kostyum-shimlar",
  "🤵 Klassik kostyumlar",
  "🧒 Detskiy kostyumlar"
];

const MAIN_MENU = [
  ["💎 Bizda Nimalar Bor", "📰 Kunlik Yangiliklar"],
  ["🏢 Fabrika Haqida", "📦 Mening Zakazlarim"],
  ["📞 Biz bilan Bog‘lanish", "🌐 Rasmiy Tarmoqlar"],
  ["🏬 Toshkent Do‘koni", "🏭 Namangan Fabrika"],
  ["📝 Shikoyat qoldirish"]
];

const ADMIN_MENU = [
  ["👥 Foydalanuvchilar", "🚫 Bloklanganlar"],
  ["📦 Zakazlar", "📝 Shikoyatlar"],
  ["➕ Yangi Tovar Qo‘shish", "📊 Statistika"],
  ["📣 Barchaga Xabar Yuborish"],
  ["🏠 Asosiy Menyu"]
];

const botSession = new Map();

/* =========================================================
   YORDAMCHI FUNKSIYALAR
========================================================= */
function isAdmin(userId) {
  return ADMIN_IDS.includes(Number(userId));
}

function escapeHtml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function setState(userId, state, data = {}) { botSession.set(userId, { state, data }); }
function getState(userId) { return botSession.get(userId); }
function clearState(userId) { botSession.delete(userId); }

function mainKeyboard() { return Markup.keyboard(MAIN_MENU).resize(); }
function adminKeyboard() { return Markup.keyboard(ADMIN_MENU).resize(); }
function backKeyboard() { return Markup.keyboard([["🔙 Orqaga"]]).resize(); }
function cancelKeyboard() { return Markup.keyboard([["❌ Bekor qilish"]]).resize(); }

function getUser(userId) {
  return db.prepare(`SELECT * FROM users WHERE telegram_id = ?`).get(userId);
}

function saveUser(ctx) {
  const u = ctx.from;
  const existing = getUser(u.id);
  db.prepare(`
    INSERT INTO users (telegram_id, username, first_name)
    VALUES (?, ?, ?)
    ON CONFLICT(telegram_id) DO UPDATE SET
      username = excluded.username,
      first_name = excluded.first_name
  `).run(u.id, u.username || "", u.first_name || "");
  return existing;
}

function productText(p) {
  return `<b>✨ A-FARID STYLE TURKEY</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👔 <b>${escapeHtml(p.name)}</b>\n\n🏷 Model: ${escapeHtml(p.model)}\n👦 Yosh: ${escapeHtml(p.age)}\n📏 Razmer: ${escapeHtml(p.sizes)}\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n💰 <b>Optom narxi: ${escapeHtml(p.price)}</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n⚠️ <b>FAQAT OPTOM SAVDO</b>\nDonalab sotilmaydi.`;
}

function formatStatus(status) {
  const map = { NEW: "🆕 Yangi", IN_PROGRESS: "🔄 Ko‘rib chiqilmoqda", CONFIRMED: "✅ Tasdiqlangan", CANCELLED: "❌ Bekor qilingan", RESOLVED: "✅ Hal qilindi" };
  return map[status] || status;
}

async function sendToAdmins(text) {
  for (const adminId of ADMIN_IDS) {
    try { await bot.telegram.sendMessage(adminId, text, { parse_mode: "HTML" }); } catch (_) {}
  }
}

async function showMainMenu(ctx) {
  clearState(ctx.from.id);
  await ctx.reply(
    `<b>🏠 A-FARID STYLE TURKEY</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n✨ <b>Assalomu alaykum!</b>\n\nSiz <b>A-FARID STYLE TURKEY</b> rasmiy Telegram botidasiz.\n\n👦 1–16 yosh\n👔 Premium bolalar kiyimlari\n📦 Faqat optom savdo\n🌍 Butun dunyo bo‘ylab yetkazib berish\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👇 Kerakli bo‘limni tanlang:`,
    { parse_mode: "HTML", ...mainKeyboard() }
  );
}

function showAdminPanel(ctx) {
  clearState(ctx.from.id);
  return ctx.reply(
    `⚙️ A-FARID ADMIN PANEL\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nKerakli bo‘limni tanlang:`,
    { parse_mode: "HTML", ...adminKeyboard() }
  );
}

/* =========================================================
   GLOBAL BLOK TEKSHIRUV
========================================================= */
bot.use(async (ctx, next) => {
  const user = getUser(ctx.from.id);
  if (user && user.is_blocked === 1) {
    return ctx.reply(`🚫 SIZ BLOKLANGANSIZ\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nBotdan foydalanish cheklangan.\nAdministrator bilan bog‘laning.`, { parse_mode: "HTML" });
  }
  return next();
});

/* =========================================================
   START VA TELEFON RAQAM
========================================================= */
bot.start(async (ctx) => {
  const existing = saveUser(ctx);
  clearState(ctx.from.id);

  if (existing && existing.phone) return showMainMenu(ctx);

  await ctx.reply(
    `👋 A-FARID STYLE TURKEY\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nBotdan foydalanish uchun telefon raqamingizni yuboring.\n\n📱 Telefon raqamingiz sizni aniqlash va zakaz bo‘yicha siz bilan bog‘lanish uchun ishlatiladi.\n\n👇 Quyidagi tugmani bosing:`,
    { parse_mode: "HTML", ...Markup.keyboard([[Markup.button.contactRequest("📱 Telefon raqamimni yuborish")]]).resize() }
  );
});

bot.on("contact", async (ctx) => {
  const existing = getUser(ctx.from.id);
  db.prepare(`UPDATE users SET phone = ? WHERE telegram_id = ?`).run(ctx.message.contact.phone_number, ctx.from.id);

  await sendToAdmins(
    `<b>👤 YANGI FOYDALANUVCHI!</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👤 <b>Ism:</b> ${escapeHtml(ctx.from.first_name || "Noma'lum")}\n🔗 <b>Username:</b> @${escapeHtml(ctx.from.username || "yo'q")}\n🆔 <b>Telegram ID:</b> ${ctx.from.id}\n📞 <b>Telefon:</b> ${escapeHtml(ctx.message.contact.phone_number)}\n\n━━━━━━━━━━━━━━━━━━━━━━`
  );

  clearState(ctx.from.id);
  await ctx.reply(`✅ Telefon raqamingiz tasdiqlandi!\n\n✨ A-FARID STYLE TURKEY botiga xush kelibsiz!`, { parse_mode: "HTML", ...mainKeyboard() });
});

/* =========================================================
   🔙 ORQAGA TUGMASI (MUHIM TUZATISH)
========================================================= */
bot.hears("🔙 Orqaga", async (ctx) => {
  const state = getState(ctx.from.id);

  // Admin panelga faqat ADMIN va ADMIN STATE'da bo'lsa tushadi
  if (isAdmin(ctx.from.id) && (state ? state.state.startsWith("ADMIN") : false)) {
    return showAdminPanel(ctx);
  }

  // Oddiy user va admin (oddiy state'da) doim asosiy menyuga tushadi
  clearState(ctx.from.id);
  return showMainMenu(ctx);
});

bot.hears("🏠 Asosiy Menyu", async (ctx) => {
  clearState(ctx.from.id);
  if (isAdmin(ctx.from.id)) return showAdminPanel(ctx);
  return showMainMenu(ctx);
});

/* =========================================================
   ASOSIY MENYU BO'LIMLARI
========================================================= */
bot.hears("💎 Bizda Nimalar Bor", async (ctx) => {
  const buttons = CATEGORIES.map((cat, index) => 
    Markup.button.callback(cat, `cat_${index}`)
  );
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));

  await ctx.reply(
    `<b>💎 BIZDA NIMALAR BOR?</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👦 <b>1 yoshdan 16 yoshgacha:</b>\n\n👇 Kategoriyani tanlang:`,
    { parse_mode: "HTML", ...Markup.inlineKeyboard(rows) }
  );
});

// User Kategoriyalari (Faqat cat_)
for (let i = 0; i < CATEGORIES.length; i++) {
  bot.action(`cat_${i}`, async (ctx) => {
    await ctx.answerCbQuery();
    const products = db.prepare(`SELECT * FROM products WHERE category = ? AND is_active = 1`).all(CATEGORIES[i]);
    if (!products.length) return ctx.reply("📭 Ushbu kategoriyada hozircha mahsulot mavjud emas.", backKeyboard());
    
    for (const p of products) {
      const kb = Markup.inlineKeyboard([[Markup.button.callback("🛒 OPTOM ZAKAZ BERISH", `order_${p.id}`)]]);
      if (p.photo_id) await ctx.replyWithPhoto(p.photo_id, { caption: productText(p), parse_mode: "HTML", ...kb });
      else await ctx.reply(productText(p), { parse_mode: "HTML", ...kb });
    }
  });
}

bot.hears("📰 Kunlik Yangiliklar", async (ctx) => {
  const products = db.prepare(`SELECT * FROM products WHERE is_active = 1 ORDER BY id DESC LIMIT 10`).all();
  if (!products.length) return ctx.reply(`📰 KUNLIK YANGILIKLAR\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nHozircha yangi mahsulotlar kiritilmagan.\n\nTez orada yangi kolleksiyalar shu yerda paydo bo‘ladi. ✨`, { parse_mode: "HTML", ...backKeyboard() });
  for (const p of products) {
    if (p.photo_id) await ctx.replyWithPhoto(p.photo_id, { caption: productText(p), parse_mode: "HTML", ...Markup.inlineKeyboard([[Markup.button.callback("🛒 OPTOM ZAKAZ BERISH", `order_${p.id}`)]]) });
    else await ctx.reply(productText(p), { parse_mode: "HTML", ...Markup.inlineKeyboard([[Markup.button.callback("🛒 OPTOM ZAKAZ BERISH", `order_${p.id}`)]]) });
  }
});

bot.hears("🏢 Fabrika Haqida", async (ctx) => {
  await ctx.reply(`<b>🏢 A-FARID FABRIKASI HAQIDA</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nAFARID | 1998-yildan beri\n\nA-FARID Style Turkey — 1 yoshdan 16 yoshgacha bo‘lgan bolalar uchun premium klassik kiyimlar ishlab chiqaruvchi kompaniya.\n\nBizning asosiy yo‘nalishlarimiz:\n\n👔 Klassik kostyumlar\n👖 Kostyum shimlar\n🧥 Pidjaklar\n🎓 Maktab pidjaklari\n🧒 Detskiy kostyumlar\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nBizning ustunliklarimiz:\n\n✨ Premium sifat\n✂️ Mukammal bichim\n🛡 Qulay va chidamli mahsulotlar\n👔 Zamonaviy dizayn\n🌍 Xalqaro bozorga yo‘naltirilgan ishlab chiqarish\n✈️ Butun dunyo bo‘ylab yetkazib berish\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nSizning ishonchingiz — bizning bosh maqsadimiz! 🤝\n\n⚡️ FAQAT OPTOM SAVDO\nDonalab sotilmaydi.`, { parse_mode: "HTML", ...backKeyboard() });
});

bot.hears("📞 Biz bilan Bog‘lanish", async (ctx) => {
  await ctx.reply(`<b>📞 BIZ BILAN BOG‘LANISH</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n☎️ Telefon raqamlarimiz:\n\n📞 +998 90 798 74 74\n📞 +998 91 354 61 61\n📞 +998 91 052 74 74\n📞 +998 91 341 74 74\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n💬 Menejer bilan bog‘lanish uchun quyidagi tugmalardan foydalaning.\n\nA-FARID STYLE TURKEY jamoasi sizga yordam berishga tayyor. 🤝`, { parse_mode: "HTML", protect_content: true, ...Markup.inlineKeyboard([
    [Markup.button.url("💬 Menejer 1 bilan yozishish", "https://t.me/afarid_official")],
    [Markup.button.url("💬 Menejer 2 bilan yozishish", "https://t.me/afarid_textile")]
  ]) });
});

bot.hears("🌐 Rasmiy Tarmoqlar", async (ctx) => {
  await ctx.reply(`<b>🌐 RASMIY IJTIMOIY TARMOQLARIMIZ</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nBizni kuzatib boring! 👇\n\n📱 Telegram — @afarid_fashion\n📸 Instagram / Threads — @afarid_0fficial\n▶️ YouTube — @AfaridTextil\n🛍 Online do‘kon — afarid.uz`, { parse_mode: "HTML", ...Markup.inlineKeyboard([
    [Markup.button.url("📱 Telegram", "https://t.me/afarid_fashion")],
    [Markup.button.url("📸 Instagram / Threads", "https://www.threads.com/@afarid_0fficial")],
    [Markup.button.url("▶️ YouTube", "https://www.youtube.com/@AfaridTextil")],
    [Markup.button.url("🛍 Online do‘kon", "https://afarid.uz/")]
  ]) });
});

bot.hears("🏬 Toshkent Do‘koni", async (ctx) => {
  await ctx.reply(`<b>🏬 TOSHKENT DO‘KONI</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n📞 Telefon: +998 90 798 74 74\n👤 Telegram: @afarid_official\n📍 Manzil:\nToshkent shahri,\nAbu Saxiy savdo markazi,\nGipermarketi,\n3-etaj, 318-do‘kon\n\n🕐 Ish vaqti: 03:00 — 17:00\n📅 Ish kunlari: Seshanbadan — Yakshanbagacha\n🔴 Dam olish: Dushanba`, { parse_mode: "HTML", ...Markup.inlineKeyboard([[Markup.button.url("💬 @afarid_official", "https://t.me/afarid_official")]]) });
});

bot.hears("🏭 Namangan Fabrika", async (ctx) => {
  await ctx.reply(`<b>🏭 NAMANGAN FABRIKA</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n📍 Manzil:\nNamangan shahri,\nSanoatchi ko‘chasi, 3-uy.\n\n📞 Telefon: +998 91 341 74 74\n📞 Telefon: +998 91 354 61 61\n\n🕐 Ish vaqti: 08:00 — 17:00\n📅 Ish kunlari: Dushanbadan — Yakshanbagacha\n🔴 Dam olish: Seshanba\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nA-FARID STYLE TURKEY ishlab chiqarish jamoasi. 🇺🇿`, { parse_mode: "HTML", ...backKeyboard() });
});

/* =========================================================
   ZAKAZ TIZIMI (Yagona FSM)
========================================================= */
bot.action(/^order_(\d+)$/, async (ctx) => {
  const p = db.prepare(`SELECT * FROM products WHERE id = ? AND is_active = 1`).get(ctx.match[1]);
  if (!p) return ctx.answerCbQuery("❌ Mahsulot topilmadi.");
  await ctx.answerCbQuery();
  setState(ctx.from.id, "USER_ORDER_MANAGER", { product: p });
  await ctx.reply(`👤 <b>Mas’ul shaxs</b>\n\nIsm va familiyangizni kiriting:`, { parse_mode: "HTML", ...cancelKeyboard() });
});

bot.on("text", async (ctx, next) => {
  const state = getState(ctx.from.id);
  if (!state) return next();
  const text = ctx.message.text.trim();

  if (text === "❌ Bekor qilish" || text === "🔙 Orqaga") return next();

  // User Zakaz FSM
  if (state.state === "USER_ORDER_MANAGER") {
    state.data.managerName = text;
    const user = getUser(ctx.from.id);
    if (user && user.phone) {
      state.data.phone = user.phone;
      setState(ctx.from.id, "USER_ORDER_QUANTITY", state.data);
      return ctx.reply(`📦 <b>NECHA POCHKA?</b>\n\nNecha pochka zakaz qilmoqchisiz?`, { parse_mode: "HTML", ...backKeyboard() });
    } else {
      setState(ctx.from.id, "USER_ORDER_PHONE", state.data);
      return ctx.reply(`📞 <b>Telefon raqamingizni yuboring:</b>`, { parse_mode: "HTML", ...Markup.keyboard([[Markup.button.contactRequest("📱 Telefon raqamni yuborish")], ["🔙 Orqaga"]]).resize() });
    }
  }

  if (state.state === "USER_ORDER_PHONE") {
    state.data.phone = text;
    setState(ctx.from.id, "USER_ORDER_QUANTITY", state.data);
    return ctx.reply(`📦 <b>NECHA POCHKA?</b>\n\nNecha pochka zakaz qilmoqchisiz?`, { parse_mode: "HTML", ...backKeyboard() });
  }

  if (state.state === "USER_ORDER_QUANTITY") {
    const qty = Number(text);
    if (!Number.isInteger(qty) || qty <= 0) return ctx.reply("❌ Iltimos, musbat son kiriting.", backKeyboard());
    state.data.quantity = qty;
    setState(ctx.from.id, "USER_ORDER_SIZES", state.data);
    return ctx.reply(`📏 <b>RAZMER</b>\n\nKerakli razmerni kiriting:`, { parse_mode: "HTML", ...backKeyboard() });
  }

  if (state.state === "USER_ORDER_SIZES") {
    state.data.sizes = text;
    setState(ctx.from.id, "USER_ORDER_REGION", state.data);
    return ctx.reply(`📍 <b>HUDUD</b>\n\nQaysi viloyat yoki shahardansiz?`, { parse_mode: "HTML", ...backKeyboard() });
  }

  if (state.state === "USER_ORDER_REGION") {
    state.data.region = text;
    setState(ctx.from.id, "USER_ORDER_COMMENT", state.data);
    return ctx.reply(`📝 <b>IZOH</b>\n\nQo‘shimcha izoh bo‘lsa yozing. Bo‘lmasa "Yo'q" deb yozing.`, { parse_mode: "HTML", ...backKeyboard() });
  }

  if (state.state === "USER_ORDER_COMMENT") {
    state.data.comment = text;
    const d = state.data;
    const summary = `<b>━━━━━━━━━━━━━━━━━━━━━━</b>\n<b>🛒 ZAKAZNI TEKSHIRISH</b>\n<b>━━━━━━━━━━━━━━━━━━━━━━</b>\n\n👔 Mahsulot: ${escapeHtml(d.product.name)}\n🏷 Model: ${escapeHtml(d.product.model)}\n👦 Yosh: ${escapeHtml(d.product.age)}\n📏 Razmer: ${escapeHtml(d.sizes)}\n💰 Optom narxi: ${escapeHtml(d.product.price)}\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👤 Mas’ul: ${escapeHtml(d.managerName)}\n📞 Telefon: ${escapeHtml(d.phone)}\n📦 Miqdor: ${d.quantity} dona\n📍 Hudud: ${escapeHtml(d.region)}\n📝 Izoh: ${escapeHtml(d.comment)}\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n⚠️ FAQAT OPTOM SAVDO`;
    setState(ctx.from.id, "USER_ORDER_CONFIRM", d);
    return ctx.reply(summary, { parse_mode: "HTML", ...Markup.inlineKeyboard([
      [Markup.button.callback("✅ ZAKAZNI TASDIQLASH", "confirm_order")],
      [Markup.button.callback("❌ BEKOR QILISH", "cancel_order")]
    ]) });
  }

  // Shikoyat FSM
  if (state.state === "USER_COMPLAINT_MESSAGE") {
    state.data.message = text;
    setState(ctx.from.id, "USER_COMPLAINT_PHONE", state.data);
    return ctx.reply("📞 <b>Telefon raqamingizni kiriting:</b>", { parse_mode: "HTML", ...Markup.keyboard([[Markup.button.contactRequest("📱 Telefon raqamni yuborish")]]).resize() });
  }
  if (state.state === "USER_COMPLAINT_PHONE") {
    state.data.phone = text;
    setState(ctx.from.id, "USER_COMPLAINT_STORE", state.data);
    return ctx.reply("🏪 <b>Do‘kon nomini kiriting:</b>", { parse_mode: "HTML", ...backKeyboard() });
  }
  if (state.state === "USER_COMPLAINT_STORE") {
    state.data.storeName = text;
    const result = db.prepare(`INSERT INTO complaints (telegram_id, username, store_name, phone, message) VALUES (?, ?, ?, ?, ?)`).run(ctx.from.id, ctx.from.username || "", state.data.storeName, state.data.phone, state.data.message);
    clearState(ctx.from.id);
    await ctx.reply(`✅ SHIKOYATINGIZ QABUL QILINDI\n\n🆔 Murojaat #${result.lastInsertRowid}\n\nMurojaatingiz mas’ullarimizga yuborildi.`, mainKeyboard());
    await sendToAdmins(`🚨 YANGI SHIKOYAT\n\n🆔 Murojaat #${result.lastInsertRowid}\n👤 @${escapeHtml(ctx.from.username || "yo'q")}\n🏪 Do‘kon: ${escapeHtml(state.data.storeName)}\n📞 Telefon: ${escapeHtml(state.data.phone)}\n📝 Shikoyat: ${escapeHtml(state.data.message)}`);
    return;
  }

  // Admin Mahsulot FSM (Faqat Admin)
  if (isAdmin(ctx.from.id)) {
    if (state.state === "ADMIN_NAME") {
      state.data.name = text;
      setState(ctx.from.id, "ADMIN_MODEL", state.data);
      return ctx.reply("🏷 MODEL\n\nModel kodini kiriting:\n\nMasalan: AF-101", backKeyboard());
    }
    if (state.state === "ADMIN_MODEL") {
      state.data.model = text;
      setState(ctx.from.id, "ADMIN_PRICE", state.data);
      return ctx.reply("💰 OPTOM NARXI\n\nMasalan: $45", backKeyboard());
    }
    if (state.state === "ADMIN_PRICE") {
      state.data.price = text;
      setState(ctx.from.id, "ADMIN_AGE", state.data);
      return ctx.reply("👦 YOSH\n\nMasalan: 7–10 yosh", backKeyboard());
    }
    if (state.state === "ADMIN_AGE") {
      state.data.age = text;
      setState(ctx.from.id, "ADMIN_SIZES", state.data);
      return ctx.reply("📏 RAZMER\n\nMasalan: 28–44", backKeyboard());
    }
    if (state.state === "ADMIN_SIZES") {
      state.data.sizes = text;
      setState(ctx.from.id, "ADMIN_PHOTO", state.data);
      return ctx.reply("📸 MAHSULOT RASMI\n\nMahsulot rasmini PHOTO ko‘rinishida yuboring.", backKeyboard());
    }
    if (state.state === "ADMIN_DESCRIPTION") {
      state.data.description = text;
      const d = state.data;
      const preview = `<b>━━━━━━━━━━━━━━━━━━━━━━</b>\n<b>✨ YANGI MAHSULOT</b>\n<b>━━━━━━━━━━━━━━━━━━━━━━</b>\n\n📂 Kategoriya: ${escapeHtml(d.category)}\n👔 Nomi: ${escapeHtml(d.name)}\n🏷 Model: ${escapeHtml(d.model)}\n💰 Narx: ${escapeHtml(d.price)}\n👦 Yosh: ${escapeHtml(d.age)}\n📏 Razmer: ${escapeHtml(d.sizes)}\n\n📝 Tavsif: ${escapeHtml(d.description)}\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n⚠️ FAQAT OPTOM SAVDO\nDonalab sotilmaydi.`;
      setState(ctx.from.id, "ADMIN_PREVIEW", d);
      return ctx.reply(preview, { parse_mode: "HTML", ...Markup.inlineKeyboard([
        [Markup.button.callback("✅ SAQLASH", "save_product")],
        [Markup.button.callback("❌ BEKOR QILISH", "cancel_product")]
      ]) });
    }
  }

  return next();
});

bot.on("contact", async (ctx) => {
  const state = getState(ctx.from.id);
  if (!state) return;
  const phone = ctx.message.contact.phone_number;

  if (state.state === "USER_ORDER_PHONE") {
    state.data.phone = phone;
    setState(ctx.from.id, "USER_ORDER_QUANTITY", state.data);
    return ctx.reply(`📦 <b>NECHA POCHKA?</b>\n\nNecha pochka zakaz qilmoqchisiz?`, { parse_mode: "HTML", ...backKeyboard() });
  }
  if (state.state === "USER_COMPLAINT_PHONE") {
    state.data.phone = phone;
    setState(ctx.from.id, "USER_COMPLAINT_STORE", state.data);
    return ctx.reply("🏪 <b>Do‘kon nomini kiriting:</b>", { parse_mode: "HTML", ...backKeyboard() });
  }
});

bot.action("confirm_order", async (ctx) => {
  const state = getState(ctx.from.id);
  if (!state || state.state !== "USER_ORDER_CONFIRM") return;
  const d = state.data;
  const result = db.prepare(`INSERT INTO orders (telegram_id, product_id, manager_name, phone, quantity, sizes, region, comment) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(ctx.from.id, d.product.id, d.managerName, d.phone, d.quantity, d.sizes, d.region, d.comment);
  clearState(ctx.from.id);
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
  await ctx.reply(`✅ ZAKAZINGIZ QABUL QILINDI!\n\n🆔 Zakaz #${result.lastInsertRowid}\n\nMenejerimiz tez orada siz bilan bog‘lanadi.\n\n🤝 A-FARID STYLE TURKEY`, mainKeyboard());
  await sendToAdmins(`🚨 YANGI ZAKAZ\n\n🆔 Zakaz #${result.lastInsertRowid}\n\n👔 ${escapeHtml(d.product.name)}\n📏 ${escapeHtml(d.sizes)}\n📦 ${d.quantity} dona\n\n👤 ${escapeHtml(d.managerName)}\n📞 ${escapeHtml(d.phone)}\n📍 ${escapeHtml(d.region)}\n📝 ${escapeHtml(d.comment)}`);
});

bot.action("cancel_order", async (ctx) => {
  clearState(ctx.from.id);
  await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
  await ctx.reply("❌ Amal bekor qilindi.", mainKeyboard());
});

bot.hears("📦 Mening Zakazlarim", async (ctx) => {
  const orders = db.prepare(`SELECT orders.*, products.name, products.model FROM orders LEFT JOIN products ON products.id = orders.product_id WHERE orders.telegram_id = ? ORDER BY orders.id DESC`).all(ctx.from.id);
  if (!orders.length) return ctx.reply(`📦 MENING ZAKAZLARIM\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nSizda hozircha zakazlar mavjud emas.`, { parse_mode: "HTML", ...backKeyboard() });
  let message = `<b>📦 MENING ZAKAZLARIM</b>\n\n`;
  for (const order of orders) {
    message += `━━━━━━━━━━━━━━━━━━━━━━\n🆔 Zakaz #${order.id}\n👔 ${escapeHtml(order.name || "Mahsulot")}\n🏷 Model: ${escapeHtml(order.model || "-")}\n📦 Miqdor: ${order.quantity} dona\n📏 Razmer: ${escapeHtml(order.sizes)}\n📍 Hudud: ${escapeHtml(order.region)}\n📊 Status: ${formatStatus(order.status)}\n\n`;
  }
  await ctx.reply(message, { parse_mode: "HTML", ...backKeyboard() });
});

bot.hears("📝 Shikoyat qoldirish", async (ctx) => {
  setState(ctx.from.id, "USER_COMPLAINT_MESSAGE");
  await ctx.reply(`📝 SHIKOYAT QOLDIRISH\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nMuammo yoki shikoyatingizni yozing:`, { parse_mode: "HTML", ...cancelKeyboard() });
});

/* =========================================================
   ADMIN TIZIMI (FAQAT ADMIN)
========================================================= */
bot.command("admin", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
  return showAdminPanel(ctx);
});

bot.hears("👥 Foydalanuvchilar", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const users = db.prepare(`SELECT * FROM users ORDER BY id DESC`).all();
  for (const u of users) {
    const status = u.is_blocked === 1 ? "🚫 BLOKLANGAN" : "🟢 Faol";
    await ctx.reply(`━━━━━━━━━━━━━━━━━━━━━━\n👤 ${escapeHtml(u.first_name || "Noma'lum")}\n🔗 @${escapeHtml(u.username || "yo'q")}\n🆔 ID: ${u.telegram_id}\n📞 ${escapeHtml(u.phone || "Yo'q")}\n📊 Status: ${status}\n━━━━━━━━━━━━━━━━━━━━━━`, { parse_mode: "HTML", ...Markup.inlineKeyboard([[Markup.button.callback("🚫 BLOCK", `blk_${u.telegram_id}`), Markup.button.callback("🔓 BLOKDAN CHIQARISH", `unblk_${u.telegram_id}`)]]) });
  }
});

bot.action(/^blk_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const targetId = Number(ctx.match[1]);
  if (isAdmin(targetId)) return ctx.answerCbQuery("Adminni bloklab bo'lmaydi!");
  db.prepare(`UPDATE users SET is_blocked = 1 WHERE telegram_id = ?`).run(targetId);
  await ctx.answerCbQuery("✅ Bloklandi");
  await ctx.reply(`🚫 Foydalanuvchi bloklandi.`, adminKeyboard());
});

bot.action(/^unblk_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const targetId = Number(ctx.match[1]);
  db.prepare(`UPDATE users SET is_blocked = 0 WHERE telegram_id = ?`).run(targetId);
  await ctx.answerCbQuery("✅ Blokdan chiqarildi");
  await ctx.reply(`🔓 Foydalanuvchi blokdan chiqarildi.`, adminKeyboard());
});

bot.hears("🚫 Bloklanganlar", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const users = db.prepare(`SELECT * FROM users WHERE is_blocked = 1`).all();
  if (!users.length) return ctx.reply("Hozircha bloklanganlar yo‘q.", adminKeyboard());
  for (const u of users) await ctx.reply(`🚫 ${escapeHtml(u.first_name)} | ID: ${u.telegram_id}`, { parse_mode: "HTML", ...Markup.inlineKeyboard([[Markup.button.callback("🔓 BLOKDAN CHIQARISH", `unblk_${u.telegram_id}`)]]) });
});

bot.hears("➕ Yangi Tovar Qo‘shish", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  setState(ctx.from.id, "ADMIN_CATEGORY", {});
  await ctx.reply(`➕ YANGI TOVAR QO‘SHISH\n\n📂 KATEGORIYANI TANLANG`, { parse_mode: "HTML", ...Markup.inlineKeyboard(CATEGORIES.map((c, i) => Markup.button.callback(c, `admin_cat_${i}`)).reduce((rows, btn) => {
    if (rows.length === 0 || rows[rows.length - 1].length >= 2) rows.push([]);
    rows[rows.length - 1].push(btn);
    return rows;
  }, [])) });
});

// Admin kategoriyalari (Faqat admin_cat_)
for (let i = 0; i < CATEGORIES.length; i++) {
  bot.action(`admin_cat_${i}`, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const state = getState(ctx.from.id);
    if (!state || state.state !== "ADMIN_CATEGORY") return;
    state.data.category = CATEGORIES[i];
    setState(ctx.from.id, "ADMIN_NAME", state.data);
    await ctx.answerCbQuery();
    await ctx.reply("✍️ MAHSULOT NOMI\n\nMahsulot nomini kiriting:\n\nMasalan: Klassik Kostyum", backKeyboard());
  });
}

bot.on("photo", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const state = getState(ctx.from.id);
  if (!state || state.state !== "ADMIN_PHOTO") return;
  state.data.photo_id = ctx.message.photo[ctx.message.photo.length - 1].file_id;
  setState(ctx.from.id, "ADMIN_DESCRIPTION", state.data);
  await ctx.reply("📝 TAVSIF\n\nMahsulot haqida qisqacha ma’lumot kiriting:", backKeyboard());
});

bot.action("save_product", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const state = getState(ctx.from.id);
  if (!state || state.state !== "ADMIN_PREVIEW") return;
  const d = state.data;
  db.prepare(`INSERT INTO products (category, name, model, price, age, sizes, photo_id, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(d.category, d.name, d.model, d.price, d.age, d.sizes, d.photo_id, d.description);
  clearState(ctx.from.id);
  await ctx.answerCbQuery("✅ Saqlandi!");
  await ctx.reply("✅ Mahsulot muvaffaqiyatli qo‘shildi!", adminKeyboard());
});

bot.action("cancel_product", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  clearState(ctx.from.id);
  await ctx.answerCbQuery("Bekor qilindi");
  await ctx.reply("❌ Amal bekor qilindi.", adminKeyboard());
});

bot.hears("📦 Zakazlar", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const orders = db.prepare(`SELECT * FROM orders ORDER BY id DESC LIMIT 20`).all();
  if (!orders.length) return ctx.reply("📦 Hozircha zakazlar mavjud emas.", adminKeyboard());
  for (const o of orders) {
    await ctx.reply(`🛒 ZAKAZ #${o.id}\n\n👤 ${escapeHtml(o.manager_name)}\n📞 ${escapeHtml(o.phone)}\n📦 ${o.quantity} dona\n📍 ${escapeHtml(o.region)}\n📝 ${escapeHtml(o.comment)}\n\n📊 Status: ${formatStatus(o.status)}`, { parse_mode: "HTML", ...Markup.inlineKeyboard([
      [Markup.button.callback("🔄 Ko‘rib chiqilmoqda", `os_${o.id}_IN_PROGRESS`), Markup.button.callback("✅ Tasdiqlangan", `os_${o.id}_CONFIRMED`)],
      [Markup.button.callback("❌ Bekor", `os_${o.id}_CANCELLED`)]
    ]) });
  }
});

bot.action(/^os_(\d+)_(IN_PROGRESS|CONFIRMED|CANCELLED)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const id = ctx.match[1];
  const status = ctx.match[2];
  const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(id);
  db.prepare(`UPDATE orders SET status = ? WHERE id = ?`).run(status, id);
  await ctx.answerCbQuery("Status yangilandi");
  await ctx.reply(`✅ Zakaz #${id} statusi: ${formatStatus(status)}`, adminKeyboard());
  if (order) {
    let msg = "";
    if (status === "CONFIRMED") msg = "✅ Tasdiqlangan";
    if (status === "IN_PROGRESS") msg = "🔄 Ko‘rib chiqilmoqda";
    if (status === "CANCELLED") msg = "❌ Bekor qilingan";
    try { await bot.telegram.sendMessage(order.telegram_id, `<b>🛒 Zakazingiz #${order.id}</b>\n\n📊 Statusi o‘zgardi:\n\n${msg}`, { parse_mode: "HTML" }); } catch (_) {}
  }
});

bot.hears("📝 Shikoyatlar", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const complaints = db.prepare(`SELECT * FROM complaints ORDER BY id DESC LIMIT 20`).all();
  if (!complaints.length) return ctx.reply("Hozircha shikoyatlar mavjud emas.", adminKeyboard());
  for (const c of complaints) {
    await ctx.reply(`📝 MUROJAAT #${c.id}\n\n👤 @${escapeHtml(c.username)}\n🏪 ${escapeHtml(c.store_name)}\n📞 ${escapeHtml(c.phone)}\n\n📝 ${escapeHtml(c.message)}`, { parse_mode: "HTML", ...Markup.inlineKeyboard([
      [Markup.button.callback("👀 Ko‘rib chiqilmoqda", `cs_${c.id}_IN_PROGRESS`), Markup.button.callback("✅ Hal qilindi", `cs_${c.id}_RESOLVED`)]
    ]) });
  }
});

bot.action(/^cs_(\d+)_(IN_PROGRESS|RESOLVED)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const id = ctx.match[1];
  const status = ctx.match[2];
  db.prepare(`UPDATE complaints SET status = ? WHERE id = ?`).run(status, id);
  await ctx.answerCbQuery("Status yangilandi");
  await ctx.reply(`✅ Murojaat #${id} statusi: ${formatStatus(status)}`, adminKeyboard());
});

bot.hears("📊 Statistika", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const users = db.prepare(`SELECT COUNT(*) as c FROM users`).get().c;
  const products = db.prepare(`SELECT COUNT(*) as c FROM products`).get().c;
  const orders = db.prepare(`SELECT COUNT(*) as c FROM orders`).get().c;
  const newOrders = db.prepare(`SELECT COUNT(*) as c FROM orders WHERE status = 'NEW'`).get().c;
  const complaints = db.prepare(`SELECT COUNT(*) as c FROM complaints`).get().c;
  await ctx.reply(`📊 A-FARID STATISTIKA\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👥 Jami foydalanuvchilar: ${users}\n\n👔 Jami mahsulotlar: ${products}\n\n📦 Jami zakazlar: ${orders}\n🆕 Yangi zakazlar: ${newOrders}\n\n📝 Jami shikoyatlar: ${complaints}\n\n━━━━━━━━━━━━━━━━━━━━━━\n💾 Ma’lumotlar real SQLite bazadan olinmoqda.`, { parse_mode: "HTML" });
});

bot.hears("📣 Barchaga Xabar Yuborish", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  setState(ctx.from.id, "ADMIN_BROADCAST");
  await ctx.reply("📣 Yubormoqchi bo'lgan xabaringizni yozing:");
});

bot.on("text", async (ctx, next) => {
  const state = getState(ctx.from.id);
  if (!state || state.state !== "ADMIN_BROADCAST") return next();
  const msg = ctx.message.text;
  const users = db.prepare(`SELECT telegram_id FROM users WHERE is_blocked = 0`).all();
  let sent = 0, failed = 0;
  for (const u of users) {
    try { await bot.telegram.sendMessage(u.telegram_id, msg); sent++; } catch (_) { failed++; }
  }
  clearState(ctx.from.id);
  await ctx.reply(`📊 XABAR NATIJASI\n\n✅ Yetkazildi: ${sent}\n❌ Yetkazilmadi: ${failed}`, adminKeyboard());
});

/* =========================================================
   XATOLAR VA YAKUNIY QISM
========================================================= */
bot.on("text", async (ctx) => {
  if (isAdmin(ctx.from.id)) return ctx.reply("⚙️ Admin paneldan kerakli bo‘limni tanlang.", adminKeyboard());
  return ctx.reply("👇 Iltimos, menyudagi kerakli bo‘limni tanlang.", mainKeyboard());
});

bot.catch(async (err, ctx) => {
  console.error("BOT ERROR:", err);
  try { await ctx.reply("❌ Kutilmagan xatolik yuz berdi. Iltimos, qaytadan urinib ko‘ring."); } catch (_) {}
});

process.once("SIGINT", () => { db.close(); bot.stop("SIGINT"); });
process.once("SIGTERM", () => { db.close(); bot.stop("SIGTERM"); });

(async () => {
  try {
    await bot.telegram.deleteWebhook({ drop_pending_updates: true });

    // /admin oddiy foydalanuvchilarga ko'rinmasligi uchun
    await bot.telegram.setMyCommands([{ command: 'start', description: 'Botni ishga tushirish' }], { scope: { type: 'default' } });
    await bot.telegram.setMyCommands([
      { command: 'start', description: 'Botni ishga tushirish' },
      { command: 'admin', description: 'Admin panel' }
    ], { scope: { type: 'chat', chat_id: ADMIN_IDS[0] } });

    console.log("======================================");
    console.log("✨ A-FARID STYLE TURKEY BOT");
    console.log("======================================");
    console.log("💾 Database: afarid.db");
    console.log("👨‍💼 Admin IDs:", ADMIN_IDS);
    console.log("🚀 Bot ishga tushmoqda...");
    await bot.launch();
    console.log("✅ BOT ISHLAYAPTI!");
  } catch (err) {
    console.error("❌ BOTNI ISHGA TUSHIRISHDA XATOLIK:", err);
    process.exit(1);
  }
})();