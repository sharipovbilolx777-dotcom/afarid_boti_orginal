"use strict";

require("dotenv").config();

const { Telegraf, Markup } = require("telegraf");
const Database = require("better-sqlite3");

// ================================================================
// 1. CONFIG
// ================================================================

const BOT_TOKEN = process.env.BOT_TOKEN;

const ADMIN_IDS = (process.env.ADMIN_IDS || "867717817")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map(Number);

if (!BOT_TOKEN) {
    console.error("❌ BOT_TOKEN .env faylda mavjud emas.");
    process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

const db = new Database("afarid.db");

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ================================================================
// 2. DATABASE
// ================================================================

db.exec(`
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER UNIQUE NOT NULL,
    username TEXT DEFAULT '',
    first_name TEXT DEFAULT '',
    last_name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    is_blocked INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    model TEXT DEFAULT '',
    price TEXT DEFAULT '',
    age TEXT DEFAULT '',
    sizes TEXT DEFAULT '',
    photo_id TEXT DEFAULT '',
    description TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER NOT NULL,
    product_id INTEGER,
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

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT DEFAULT ''
);
`);

// ================================================================
// 3. CONSTANTS
// ================================================================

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
    ["➕ Yangi Tovar Qo‘shish", "🛍 Tovarlarni Boshqarish"],
    ["📂 Kategoriyalar", "📊 Statistika"],
    ["📣 Barchaga Xabar Yuborish"],
    ["🏠 Asosiy Menyu"]
];

// ================================================================
// 4. SESSION
// ================================================================

const sessions = new Map();

function setSession(userId, state, data = {}) {
    sessions.set(Number(userId), { state, data });
}

function getSession(userId) {
    return sessions.get(Number(userId));
}

function clearSession(userId) {
    sessions.delete(Number(userId));
}

// ================================================================
// 5. HELPERS
// ================================================================

function isAdmin(userId) {
    return ADMIN_IDS.includes(Number(userId));
}

function escapeHtml(value = "") {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function normalizePhone(phone) {
    return String(phone || "")
        .replace(/[\s\-()]/g, "")
        .trim();
}

function isValidPhone(phone) {
    return /^\+?\d{9,15}$/.test(normalizePhone(phone));
}

function isValidQuantity(value) {
    const n = Number(value);
    return Number.isInteger(n) && n > 0;
}

function getUser(userId) {
    return db.prepare("SELECT * FROM users WHERE telegram_id = ?").get(Number(userId));
}

function ensureUser(ctx) {
    const u = ctx.from;

    db.prepare(`
        INSERT INTO users (telegram_id, username, first_name, last_name)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(telegram_id)
        DO UPDATE SET
            username = excluded.username,
            first_name = excluded.first_name,
            last_name = excluded.last_name
    `).run(u.id, u.username || "", u.first_name || "", u.last_name || "");

    return getUser(u.id);
}

function formatStatus(status) {
    const statuses = {
        NEW: "🆕 Yangi",
        IN_PROGRESS: "🔄 Ko‘rib chiqilmoqda",
        CONFIRMED: "✅ Tasdiqlangan",
        CANCELLED: "❌ Bekor qilingan",
        RESOLVED: "✅ Hal qilindi"
    };
    return statuses[status] || status;
}

function mainKeyboard() {
    return Markup.keyboard(MAIN_MENU).resize();
}

function adminKeyboard() {
    return Markup.keyboard(ADMIN_MENU).resize();
}

function backKeyboard() {
    return Markup.keyboard([["🔙 Orqaga"]]).resize();
}

function cancelKeyboard() {
    return Markup.keyboard([["❌ Bekor qilish"]]).resize();
}

function backCancelKeyboard() {
    return Markup.keyboard([["🔙 Orqaga", "❌ Bekor qilish"]]).resize();
}

function phoneKeyboard() {
    return Markup.keyboard([
        [Markup.button.contactRequest("📱 Telefon raqamimni yuborish")]
    ]).resize();
}

function userBackOrCancelKeyboard() {
    return Markup.keyboard([
        ["🔙 Orqaga"],
        ["❌ Bekor qilish"]
    ]).resize();
}

function adminBackKeyboard() {
    return Markup.keyboard([["🔙 Orqaga"]]).resize();
}

function sendToAdmins(text, extra = {}) {
    return Promise.all(
        ADMIN_IDS.map(async (adminId) => {
            try {
                await bot.telegram.sendMessage(adminId, text, { parse_mode: "HTML", ...extra });
            } catch (error) {
                console.error(`Admin ${adminId} ga xabar yuborilmadi:`, error.message);
            }
        })
    );
}

// ================================================================
// 6. USER MAIN MENU
// ================================================================

async function showMainMenu(ctx) {
    clearSession(ctx.from.id);

    await ctx.reply(
        `<b>🏠 A-FARID STYLE TURKEY</b>

━━━━━━━━━━━━━━━━━━━━━━

✨ <b>Assalomu alaykum!</b>

Siz <b>A-FARID STYLE TURKEY</b> rasmiy Telegram botidasiz.

🏛 AFARID | 1998-yildan beri

👦 1–16 yosh
👔 Premium bolalar kiyimlari
📦 Faqat optom savdo
🌍 Butun dunyo bo‘ylab yetkazib berish

━━━━━━━━━━━━━━━━━━━━━━

👇 Kerakli bo‘limni tanlang:`,
        { parse_mode: "HTML", ...mainKeyboard() }
    );
}

// ================================================================
// 7. ADMIN PANEL
// ================================================================

async function showAdminPanel(ctx) {
    if (!isAdmin(ctx.from.id)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearSession(ctx.from.id);

    await ctx.reply(
        `<b>⚙️ A-FARID ADMIN PANEL</b>

━━━━━━━━━━━━━━━━━━━━━━

Kerakli bo‘limni tanlang:`,
        { parse_mode: "HTML", ...adminKeyboard() }
    );
}

// ================================================================
// 8. GLOBAL MIDDLEWARE
// ================================================================

bot.use(async (ctx, next) => {
    if (!ctx.from) {
        return next();
    }

    const user = ensureUser(ctx);

    if (!isAdmin(ctx.from.id)) {
        if (user && user.is_blocked === 1) {
            clearSession(ctx.from.id);
            return ctx.reply(
                `<b>🚫 SIZ BLOKLANGANSIZ</b>

━━━━━━━━━━━━━━━━━━━━━━

Botdan foydalanish imkoniyati cheklangan.

Administrator bilan bog‘laning.`,
                { parse_mode: "HTML" }
            );
        }
    }

    return next();
});

// ================================================================
// 9. START
// ================================================================

bot.start(async (ctx) => {
    const userBefore = getUser(ctx.from.id);
    ensureUser(ctx);
    clearSession(ctx.from.id);

    if (isAdmin(ctx.from.id)) {
        return showAdminPanel(ctx);
    }

    if (userBefore && userBefore.phone) {
        return showMainMenu(ctx);
    }

    await ctx.reply(
        `<b>✨ A-FARID STYLE TURKEY</b>

━━━━━━━━━━━━━━━━━━━━━━

🏛 <b>AFARID | 1998-yildan beri</b>

Premium sifat.
Mukammal uslub.

👦 1–16 yoshdagi bolalar uchun
premium klassik kiyimlar.

📦 Faqat optom savdo

━━━━━━━━━━━━━━━━━━━━━━

👔 Klassik kostyumlar
👖 Shimlar
🧥 Pidjaklar
🎓 Maktab pidjaklari
👔 Kostyum-shimlar
🧒 Detskiy kostyumlar

━━━━━━━━━━━━━━━━━━━━━━

🌍 O‘zbekistondan butun dunyoga
✈️ Yetkazib berish butun dunyo bo‘ylab

━━━━━━━━━━━━━━━━━━━━━━

📞 <b>Botdan foydalanish uchun
telefon raqamingizni yuboring.</b>`,
        { parse_mode: "HTML", ...phoneKeyboard() }
    );

    if (!userBefore) {
        await sendToAdmins(
            `<b>👤 YANGI FOYDALANUVCHI</b>

━━━━━━━━━━━━━━━━━━━━━━

👤 <b>Ism:</b> ${escapeHtml(ctx.from.first_name || "Noma'lum")}
🔗 <b>Username:</b> @${escapeHtml(ctx.from.username || "yo‘q")}
🆔 <b>Telegram ID:</b> ${ctx.from.id}

━━━━━━━━━━━━━━━━━━━━━━

📱 Telefon raqami hali olinmagan.`
        );
    }
});

// ================================================================
// 10. CONTACT
// ================================================================

bot.on("contact", async (ctx) => {
    const contact = ctx.message.contact;

    if (!contact || !contact.phone_number) {
        return;
    }

    if (contact.user_id && Number(contact.user_id) !== Number(ctx.from.id)) {
        return ctx.reply("❌ Iltimos, o‘zingizning telefon raqamingizni yuboring.");
    }

    const phone = normalizePhone(contact.phone_number);

    if (!isValidPhone(phone)) {
        return ctx.reply("❌ Telefon raqami noto‘g‘ri.\n\nIltimos, qaytadan yuboring.", phoneKeyboard());
    }

    ensureUser(ctx);

    db.prepare(`
        UPDATE users
        SET phone = ?
        WHERE telegram_id = ?
    `).run(phone, ctx.from.id);

    const state = getSession(ctx.from.id);

    if (state && state.state === "USER_ORDER_PHONE") {
        state.data.phone = phone;
        setSession(ctx.from.id, "USER_ORDER_QUANTITY", state.data);
        return ctx.reply(`<b>📦 MIQDOR</b>\n\nNecha dona zakaz qilmoqchisiz?`, { parse_mode: "HTML", ...backKeyboard() });
    }

    if (state && state.state === "USER_COMPLAINT_PHONE") {
        state.data.phone = phone;
        setSession(ctx.from.id, "USER_COMPLAINT_STORE", state.data);
        return ctx.reply(`<b>🏪 DO‘KON NOMI</b>\n\nDo‘kon nomini kiriting:`, { parse_mode: "HTML", ...backKeyboard() });
    }

    clearSession(ctx.from.id);

    await ctx.reply(
        `<b>✅ Telefon raqamingiz tasdiqlandi!</b>\n\n✨ A-FARID STYLE TURKEY botiga xush kelibsiz!`,
        { parse_mode: "HTML", ...mainKeyboard() }
    );

    await sendToAdmins(
        `<b>📱 TELEFON RAQAMI OLINDI</b>

━━━━━━━━━━━━━━━━━━━━━━

👤 <b>Ism:</b> ${escapeHtml(ctx.from.first_name || "Noma'lum")}
🔗 <b>Username:</b> @${escapeHtml(ctx.from.username || "yo‘q")}
🆔 <b>Telegram ID:</b> ${ctx.from.id}
📞 <b>Telefon:</b> ${escapeHtml(phone)}`
    );
});

// ================================================================
// 11. USER CATEGORY KEYBOARD
// ================================================================

function userCategoryKeyboard() {
    return Markup.inlineKeyboard([
        [Markup.button.callback("🎓 Maktab pidjaklari", "user_cat_0"), Markup.button.callback("👖 Shimlar", "user_cat_1")],
        [Markup.button.callback("👔 Kostyum-shimlar", "user_cat_2"), Markup.button.callback("🤵 Klassik kostyumlar", "user_cat_3")],
        [Markup.button.callback("🧒 Detskiy kostyumlar", "user_cat_4")]
    ]);
}

// ================================================================
// 12. ADMIN CATEGORY KEYBOARD
// ================================================================

function adminCategoryKeyboard() {
    return Markup.inlineKeyboard([
        [Markup.button.callback("🎓 Maktab pidjaklari", "admin_cat_0")],
        [Markup.button.callback("👖 Shimlar", "admin_cat_1")],
        [Markup.button.callback("👔 Kostyum-shimlar", "admin_cat_2")],
        [Markup.button.callback("🤵 Klassik kostyumlar", "admin_cat_3")],
        [Markup.button.callback("🧒 Detskiy kostyumlar", "admin_cat_4")]
    ]);
}

// ================================================================
// 13. USER BACK (MUHIM: Oddiy user hech qachon admin panelga tushmaydi!)
// ================================================================

bot.hears("🔙 Orqaga", async (ctx) => {
    const userId = ctx.from.id;
    const state = getSession(userId);

    if (isAdmin(userId)) {
        clearSession(userId);
        return showAdminPanel(ctx);
    }

    clearSession(userId);
    return showMainMenu(ctx);
});

// ================================================================
// 14. USER CANCEL
// ================================================================

bot.hears("❌ Bekor qilish", async (ctx) => {
    const userId = ctx.from.id;
    clearSession(userId);

    if (isAdmin(userId)) {
        return showAdminPanel(ctx);
    }

    return showMainMenu(ctx);
});

// ================================================================
// 15. ADMIN HOME
// ================================================================

bot.hears("🏠 Asosiy Menyu", async (ctx) => {
    clearSession(ctx.from.id);

    if (isAdmin(ctx.from.id)) {
        return showAdminPanel(ctx);
    }

    return showMainMenu(ctx);
});

// ================================================================
// 16. ADMIN COMMAND
// ================================================================

bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    return showAdminPanel(ctx);
});

// ================================================================
// 17. USER: BIZDA NIMALAR BOR
// ================================================================

bot.hears("💎 Bizda Nimalar Bor", async (ctx) => {
    await ctx.reply(
        `<b>💎 BIZDA NIMALAR BOR?</b>

━━━━━━━━━━━━━━━━━━━━━━

👦 <b>1 yoshdan 16 yoshgacha:</b>

🎓 Maktab pidjaklari
👖 Shimlar
👔 Kostyum-shimlar
🤵 Klassik kostyumlar
🧒 Detskiy kostyumlar

━━━━━━━━━━━━━━━━━━━━━━

⚠️ <b>FAQAT OPTOM SAVDO</b>

Donalab sotilmaydi.

👇 Kategoriyani tanlang:`,
        { parse_mode: "HTML", ...backKeyboard() }
    );

    await ctx.reply("📂 Mahsulot turini tanlang:", userCategoryKeyboard());
});

// ================================================================
// 18. USER CATEGORY CALLBACK
// ================================================================

for (let i = 0; i < CATEGORIES.length; i++) {
    bot.action(`user_cat_${i}`, async (ctx) => {
        if (isAdmin(ctx.from.id)) {
            await ctx.answerCbQuery();
        } else {
            const user = getUser(ctx.from.id);

            if (!user || !user.phone) {
                await ctx.answerCbQuery("Avval telefon raqamingizni yuboring.", { show_alert: true });
                return ctx.reply("📞 Avval telefon raqamingizni yuboring.", phoneKeyboard());
            }

            if (user.is_blocked === 1) {
                return ctx.answerCbQuery("Siz bloklangansiz.", { show_alert: true });
            }

            await ctx.answerCbQuery();
        }

        const products = db.prepare(`
            SELECT *
            FROM products
            WHERE category = ?
            AND is_active = 1
            ORDER BY id DESC
        `).all(CATEGORIES[i]);

        if (!products.length) {
            return ctx.reply("📭 Ushbu kategoriyada hozircha mahsulot mavjud emas.", backKeyboard());
        }

        for (const product of products) {
            const keyboard = Markup.inlineKeyboard([
                [Markup.button.callback("🛒 OPTOM ZAKAZ BERISH", `order_product_${product.id}`)]
            ]);

            const text = productText(product);

            if (product.photo_id) {
                try {
                    await ctx.replyWithPhoto(product.photo_id, { caption: text, parse_mode: "HTML", ...keyboard });
                } catch {
                    await ctx.reply(text, { parse_mode: "HTML", ...keyboard });
                }
            } else {
                await ctx.reply(text, { parse_mode: "HTML", ...keyboard });
            }
        }
    });
}

// ================================================================
// 19. PRODUCT TEXT
// ================================================================

function productText(product) {
    let text =
        `<b>✨ A-FARID STYLE TURKEY</b>

━━━━━━━━━━━━━━━━━━━━━━

👔 <b>${escapeHtml(product.name)}</b>

🏷 <b>Model:</b> ${escapeHtml(product.model || "-")}
👦 <b>Yosh:</b> ${escapeHtml(product.age || "-")}
📏 <b>Razmer:</b> ${escapeHtml(product.sizes || "-")}

━━━━━━━━━━━━━━━━━━━━━━

💰 <b>Optom narxi:</b> ${escapeHtml(product.price || "-")}`;

    if (product.description) {
        text += `

📝 <b>Tavsif:</b>
${escapeHtml(product.description)}`;
    }

    text += `

━━━━━━━━━━━━━━━━━━━━━━

⚠️ <b>FAQAT OPTOM SAVDO</b>
Donalab sotilmaydi.`;

    return text;
}

// ================================================================
// 20. NEWS
// ================================================================

bot.hears("📰 Kunlik Yangiliklar", async (ctx) => {
    const products = db.prepare(`
        SELECT *
        FROM products
        WHERE is_active = 1
        ORDER BY id DESC
        LIMIT 10
    `).all();

    if (!products.length) {
        return ctx.reply(
            `<b>📰 KUNLIK YANGILIKLAR</b>

━━━━━━━━━━━━━━━━━━━━━━

Hozircha yangi mahsulotlar kiritilmagan.

Tez orada yangi kolleksiyalar shu yerda paydo bo‘ladi. ✨`,
            { parse_mode: "HTML", ...backKeyboard() }
        );
    }

    await ctx.reply(
        `<b>📰 KUNLIK YANGILIKLAR</b>

━━━━━━━━━━━━━━━━━━━━━━

A-FARID STYLE TURKEY yangi mahsulotlari:`,
        { parse_mode: "HTML", ...backKeyboard() }
    );

    for (const product of products) {
        const keyboard = Markup.inlineKeyboard([
            [Markup.button.callback("🛒 ZAKAZ BERISH", `order_product_${product.id}`)]
        ]);

        if (product.photo_id) {
            try {
                await ctx.replyWithPhoto(product.photo_id, { caption: productText(product), parse_mode: "HTML", ...keyboard });
            } catch {
                await ctx.reply(productText(product), { parse_mode: "HTML", ...keyboard });
            }
        } else {
            await ctx.reply(productText(product), { parse_mode: "HTML", ...keyboard });
        }
    }
});

// ================================================================
// 21. FACTORY
// ================================================================

bot.hears("🏢 Fabrika Haqida", async (ctx) => {
    await ctx.reply(
        `<b>🏢 A-FARID FABRIKASI HAQIDA</b>

━━━━━━━━━━━━━━━━━━━━━━

<b>AFARID | 1998-yildan beri</b>

A-FARID Style Turkey — 1 yoshdan 16 yoshgacha bo‘lgan bolalar uchun premium klassik kiyimlar ishlab chiqaruvchi kompaniya.

Asosiy yo‘nalishlarimiz:

👔 Klassik kostyumlar
👖 Kostyum shimlar
🧥 Pidjaklar
🎓 Maktab pidjaklari
🧒 Detskiy kostyumlar

━━━━━━━━━━━━━━━━━━━━━━

<b>Bizning ustunliklarimiz:</b>

✨ Premium sifat
✂️ Mukammal bichim
🛡 Qulay va chidamli mahsulotlar
👔 Zamonaviy dizayn
🌍 Xalqaro bozorga yo‘naltirilgan ishlab chiqarish
✈️ Butun dunyo bo‘ylab yetkazib berish

━━━━━━━━━━━━━━━━━━━━━━

Sizning ishonchingiz — bizning bosh maqsadimiz! 🤝

⚡️ <b>FAQAT OPTOM SAVDO</b>
Donalab sotilmaydi.`,
        { parse_mode: "HTML", ...backKeyboard() }
    );
});

// ================================================================
// 22. CONTACT INFO
// ================================================================

bot.hears("📞 Biz bilan Bog‘lanish", async (ctx) => {
    await ctx.reply(
        `<b>📞 BIZ BILAN BOG‘LANISH</b>

━━━━━━━━━━━━━━━━━━━━━━

☎️ <b>Telefon raqamlarimiz:</b>

📞 +998 90 798 74 74
📞 +998 91 354 61 61
📞 +998 91 052 74 74
📞 +998 91 341 74 74

━━━━━━━━━━━━━━━━━━━━━━

💬 Menejer bilan bog‘lanish uchun quyidagi tugmalardan foydalaning.

A-FARID STYLE TURKEY jamoasi sizga yordam berishga tayyor. 🤝`,
        { parse_mode: "HTML", ...Markup.inlineKeyboard([
            [Markup.button.url("💬 Menejer 1 bilan yozishish", "https://t.me/afarid_official")],
            [Markup.button.url("💬 Menejer 2 bilan yozishish", "https://t.me/afarid_textile")]
        ]) }
    );
});

// ================================================================
// 23. SOCIAL NETWORKS
// ================================================================

bot.hears("🌐 Rasmiy Tarmoqlar", async (ctx) => {
    await ctx.reply(
        `<b>🌐 RASMIY IJTIMOIY TARMOQLARIMIZ</b>

━━━━━━━━━━━━━━━━━━━━━━

Bizni kuzatib boring! 👇

📱 Telegram — @afarid_fashion
📸 Instagram / Threads — @afarid_0fficial
▶️ YouTube — @AfaridTextil
🛍 Online do‘kon — afarid.uz`,
        { parse_mode: "HTML", ...Markup.inlineKeyboard([
            [Markup.button.url("📱 Telegram", "https://t.me/afarid_fashion")],
            [Markup.button.url("📸 Instagram / Threads", "https://www.threads.com/@afarid_0fficial")],
            [Markup.button.url("▶️ YouTube", "https://www.youtube.com/@AfaridTextil")],
            [Markup.button.url("🛍 Online do‘kon", "https://afarid.uz/")]
        ]) }
    );
});

// ================================================================
// 24. TASHKENT SHOP
// ================================================================

bot.hears("🏬 Toshkent Do‘koni", async (ctx) => {
    await ctx.reply(
        `<b>🏬 TOSHKENT DO‘KONI</b>

━━━━━━━━━━━━━━━━━━━━━━

📞 Telefon: +998 90 798 74 74
👤 Telegram: @afarid_official

📍 <b>Manzil:</b>
Toshkent shahri,
Abu Saxiy savdo markazi,
Gipermarketi,
3-etaj, 318-do‘kon

🕐 Ish vaqti: 03:00 — 17:00
📅 Ish kunlari: Seshanbadan — Yakshanbagacha
🔴 Dam olish: Dushanba`,
        { parse_mode: "HTML", ...Markup.inlineKeyboard([
            [Markup.button.url("💬 @afarid_official", "https://t.me/afarid_official")]
        ]) }
    );
});

// ================================================================
// 25. NAMANGAN FACTORY
// ================================================================

bot.hears("🏭 Namangan Fabrika", async (ctx) => {
    await ctx.reply(
        `<b>🏭 NAMANGAN FABRIKA</b>

━━━━━━━━━━━━━━━━━━━━━━

📍 <b>Manzil:</b>
Namangan shahri,
Sanoatchi ko‘chasi, 3-uy.

📞 +998 91 341 74 74
📞 +998 91 354 61 61

🕐 Ish vaqti: 08:00 — 17:00
📅 Ish kunlari: Dushanbadan — Yakshanbagacha
🔴 Dam olish: Seshanba

━━━━━━━━━━━━━━━━━━━━━━

A-FARID STYLE TURKEY ishlab chiqarish jamoasi. 🇺🇿`,
        { parse_mode: "HTML", ...backKeyboard() }
    );
});

// ================================================================
// 26. ORDER START
// ================================================================

bot.action(/^order_product_(\d+)$/, async (ctx) => {
    const userId = ctx.from.id;

    if (!isAdmin(userId)) {
        const user = getUser(userId);

        if (!user || !user.phone) {
            await ctx.answerCbQuery("Avval telefon raqamingizni yuboring.", { show_alert: true });
            return ctx.reply("📞 Botdan foydalanish uchun avval telefon raqamingizni yuboring.", phoneKeyboard());
        }

        if (user.is_blocked === 1) {
            return ctx.answerCbQuery("Siz bloklangansiz.", { show_alert: true });
        }
    }

    const product = db.prepare(`
        SELECT *
        FROM products
        WHERE id = ?
        AND is_active = 1
    `).get(Number(ctx.match[1]));

    if (!product) {
        return ctx.answerCbQuery("❌ Mahsulot topilmadi.", { show_alert: true });
    }

    await ctx.answerCbQuery();

    setSession(userId, "USER_ORDER_MANAGER", { product });

    await ctx.reply(
        `<b>👤 MAS’UL SHAXS</b>

Ism va familiyangizni kiriting:`,
        { parse_mode: "HTML", ...backCancelKeyboard() }
    );
});

// ================================================================
// 27. ORDER CONFIRM KEYBOARD
// ================================================================

function orderConfirmKeyboard() {
    return Markup.inlineKeyboard([
        [Markup.button.callback("✅ ZAKAZNI TASDIQLASH", "confirm_user_order")],
        [Markup.button.callback("❌ BEKOR QILISH", "cancel_user_order")]
    ]);
}

// ================================================================
// 28. USER ORDER TEXT STATES
// ================================================================

function handleUserOrderText(ctx, state, text) {
    const data = state.data;

    if (state.state === "USER_ORDER_MANAGER") {
        if (text.length < 2) return ctx.reply("❌ Ism va familiyangizni to‘liq kiriting.", backCancelKeyboard());
        data.managerName = text;
        const user = getUser(ctx.from.id);
        if (user && user.phone) {
            data.phone = user.phone;
            setSession(ctx.from.id, "USER_ORDER_QUANTITY", data);
            return ctx.reply(`<b>📦 MIQDOR</b>\n\nNecha dona zakaz qilmoqchisiz?`, { parse_mode: "HTML", ...backKeyboard() });
        }
        setSession(ctx.from.id, "USER_ORDER_PHONE", data);
        return ctx.reply(`<b>📞 TELEFON</b>\n\nTelefon raqamingizni yuboring:`, { parse_mode: "HTML", ...phoneKeyboard() });
    }

    if (state.state === "USER_ORDER_PHONE") {
        const phone = normalizePhone(text);
        if (!isValidPhone(phone)) return ctx.reply("❌ Telefon raqami noto‘g‘ri.\n\nMasalan: +998901234567", phoneKeyboard());
        data.phone = phone;
        db.prepare(`UPDATE users SET phone = ? WHERE telegram_id = ?`).run(phone, ctx.from.id);
        setSession(ctx.from.id, "USER_ORDER_QUANTITY", data);
        return ctx.reply(`<b>📦 MIQDOR</b>\n\nNecha dona zakaz qilmoqchisiz?`, { parse_mode: "HTML", ...backKeyboard() });
    }

    if (state.state === "USER_ORDER_QUANTITY") {
        if (!isValidQuantity(text)) return ctx.reply("❌ Miqdorni faqat musbat son bilan kiriting.", backKeyboard());
        data.quantity = Number(text);
        setSession(ctx.from.id, "USER_ORDER_SIZES", data);
        return ctx.reply(`<b>📏 RAZMER</b>\n\nQaysi razmerlar kerak?\n\nMavjud razmerlar:\n${escapeHtml(data.product.sizes || "Ko‘rsatilmagan")}`, { parse_mode: "HTML", ...backKeyboard() });
    }

    if (state.state === "USER_ORDER_SIZES") {
        if (text.length < 1) return ctx.reply("❌ Razmerlarni kiriting.", backKeyboard());
        data.sizes = text;
        setSession(ctx.from.id, "USER_ORDER_REGION", data);
        return ctx.reply(`<b>📍 HUDUD</b>\n\nQaysi viloyat yoki shahardansiz?`, { parse_mode: "HTML", ...backKeyboard() });
    }

    if (state.state === "USER_ORDER_REGION") {
        if (text.length < 2) return ctx.reply("❌ Hududni kiriting.", backKeyboard());
        data.region = text;
        setSession(ctx.from.id, "USER_ORDER_COMMENT", data);
        return ctx.reply(`<b>📝 IZOH</b>\n\nQo‘shimcha izoh yozing.\n\nIzoh bo‘lmasa:\n<b>Yo‘q</b> deb yozing.`, { parse_mode: "HTML", ...backKeyboard() });
    }

    if (state.state === "USER_ORDER_COMMENT") {
        data.comment = text;
        setSession(ctx.from.id, "USER_ORDER_CONFIRM", data);

        const summary =
            `<b>🛒 ZAKAZNI TEKSHIRISH</b>

━━━━━━━━━━━━━━━━━━━━━━

👔 <b>Mahsulot:</b> ${escapeHtml(data.product.name)}
🏷 <b>Model:</b> ${escapeHtml(data.product.model)}
👦 <b>Yosh:</b> ${escapeHtml(data.product.age)}
📏 <b>Razmer:</b> ${escapeHtml(data.sizes)}
💰 <b>Optom narxi:</b> ${escapeHtml(data.product.price)}

━━━━━━━━━━━━━━━━━━━━━━

👤 <b>Mas’ul:</b> ${escapeHtml(data.managerName)}
📞 <b>Telefon:</b> ${escapeHtml(data.phone)}
📦 <b>Miqdor:</b> ${data.quantity} dona
📍 <b>Hudud:</b> ${escapeHtml(data.region)}
📝 <b>Izoh:</b> ${escapeHtml(data.comment)}

━━━━━━━━━━━━━━━━━━━━━━

⚠️ <b>FAQAT OPTOM SAVDO</b>`;

        return ctx.reply(summary, { parse_mode: "HTML", ...orderConfirmKeyboard() });
    }

    return null;
}

// ================================================================
// 29. CONFIRM ORDER
// ================================================================

bot.action("confirm_user_order", async (ctx) => {
    const state = getSession(ctx.from.id);
    if (!state || state.state !== "USER_ORDER_CONFIRM") return ctx.answerCbQuery("Zakaz sessiyasi topilmadi.");
    const data = state.data;

    try {
        const result = db.prepare(`
            INSERT INTO orders (telegram_id, product_id, manager_name, phone, quantity, sizes, region, comment, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NEW')
        `).run(ctx.from.id, data.product.id, data.managerName, data.phone, data.quantity, data.sizes, data.region, data.comment);

        clearSession(ctx.from.id);
        await ctx.answerCbQuery("Zakaz qabul qilindi!");
        try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}

        await ctx.reply(
            `<b>✅ ZAKAZINGIZ QABUL QILINDI!</b>

━━━━━━━━━━━━━━━━━━━━━━

🆔 <b>Zakaz:</b> #${result.lastInsertRowid}

Menejerimiz tez orada siz bilan bog‘lanadi.

🤝 A-FARID STYLE TURKEY`,
            { parse_mode: "HTML", ...mainKeyboard() }
        );

        await sendToAdmins(
            `<b>🚨 YANGI ZAKAZ</b>

━━━━━━━━━━━━━━━━━━━━━━

🆔 <b>Zakaz:</b> #${result.lastInsertRowid}

👔 <b>Mahsulot:</b> ${escapeHtml(data.product.name)}
🏷 <b>Model:</b> ${escapeHtml(data.product.model)}
📏 <b>Razmer:</b> ${escapeHtml(data.sizes)}
📦 <b>Miqdor:</b> ${data.quantity} dona

👤 <b>Mas’ul:</b> ${escapeHtml(data.managerName)}
📞 <b>Telefon:</b> ${escapeHtml(data.phone)}
📍 <b>Hudud:</b> ${escapeHtml(data.region)}
📝 <b>Izoh:</b> ${escapeHtml(data.comment)}

🆔 <b>Telegram ID:</b> ${ctx.from.id}`
        );
    } catch (error) {
        console.error("ORDER INSERT ERROR:", error);
        return ctx.answerCbQuery("❌ Zakazni saqlashda xatolik.", { show_alert: true });
    }
});

// ================================================================
// 30. CANCEL ORDER
// ================================================================

bot.action("cancel_user_order", async (ctx) => {
    clearSession(ctx.from.id);
    try {
        await ctx.answerCbQuery("Zakaz bekor qilindi.");
        await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch {}

    if (isAdmin(ctx.from.id)) return showAdminPanel(ctx);
    return ctx.reply("❌ Zakaz bekor qilindi.", mainKeyboard());
});

// ================================================================
// 31. MY ORDERS
// ================================================================

bot.hears("📦 Mening Zakazlarim", async (ctx) => {
    const orders = db.prepare(`
        SELECT orders.*, products.name AS product_name, products.model AS product_model
        FROM orders
        LEFT JOIN products ON products.id = orders.product_id
        WHERE orders.telegram_id = ?
        ORDER BY orders.id DESC
    `).all(ctx.from.id);

    if (!orders.length) {
        return ctx.reply(
            `<b>📦 MENING ZAKAZLARIM</b>

━━━━━━━━━━━━━━━━━━━━━━

Sizda hozircha zakazlar mavjud emas.`,
            { parse_mode: "HTML", ...backKeyboard() }
        );
    }

    let message = `<b>📦 MENING ZAKAZLARIM</b>\n\n`;
    for (const order of orders) {
        message +=
            `━━━━━━━━━━━━━━━━━━━━━━

🆔 <b>Zakaz #${order.id}</b>

👔 ${escapeHtml(order.product_name || "Mahsulot")}
🏷 Model: ${escapeHtml(order.product_model || "-")}
📦 Miqdor: ${order.quantity} dona
📏 Razmer: ${escapeHtml(order.sizes)}
📍 Hudud: ${escapeHtml(order.region)}
📊 Status: ${formatStatus(order.status)}
🕐 Sana: ${escapeHtml(order.created_at)}

`;
    }
    await ctx.reply(message, { parse_mode: "HTML", ...backKeyboard() });
});

// ================================================================
// 32. COMPLAINT START
// ================================================================

bot.hears("📝 Shikoyat qoldirish", async (ctx) => {
    setSession(ctx.from.id, "USER_COMPLAINT_MESSAGE", {});
    await ctx.reply(
        `<b>📝 SHIKOYAT QOLDIRISH</b>

━━━━━━━━━━━━━━━━━━━━━━

Muammo yoki shikoyatingizni yozing:`,
        { parse_mode: "HTML", ...backCancelKeyboard() }
    );
});

// ================================================================
// 33. COMPLAINT TEXT
// ================================================================

function handleComplaintText(ctx, state, text) {
    const data = state.data;

    if (state.state === "USER_COMPLAINT_MESSAGE") {
        if (text.length < 3) return ctx.reply("❌ Shikoyat matnini batafsilroq yozing.", backCancelKeyboard());
        data.message = text;
        const user = getUser(ctx.from.id);
        if (user && user.phone) {
            data.phone = user.phone;
            setSession(ctx.from.id, "USER_COMPLAINT_STORE", data);
            return ctx.reply(`<b>🏪 DO‘KON NOMI</b>\n\nDo‘kon nomini kiriting:`, { parse_mode: "HTML", ...backKeyboard() });
        }
        setSession(ctx.from.id, "USER_COMPLAINT_PHONE", data);
        return ctx.reply(`<b>📞 TELEFON</b>\n\nTelefon raqamingizni yuboring:`, { parse_mode: "HTML", ...phoneKeyboard() });
    }

    if (state.state === "USER_COMPLAINT_PHONE") {
        const phone = normalizePhone(text);
        if (!isValidPhone(phone)) return ctx.reply("❌ Telefon raqami noto‘g‘ri.", phoneKeyboard());
        data.phone = phone;
        db.prepare(`UPDATE users SET phone = ? WHERE telegram_id = ?`).run(phone, ctx.from.id);
        setSession(ctx.from.id, "USER_COMPLAINT_STORE", data);
        return ctx.reply(`<b>🏪 DO‘KON NOMI</b>\n\nDo‘kon nomini kiriting:`, { parse_mode: "HTML", ...backKeyboard() });
    }

    if (state.state === "USER_COMPLAINT_STORE") {
        if (text.length < 2) return ctx.reply("❌ Do‘kon nomini kiriting.", backKeyboard());
        data.storeName = text;
        const result = db.prepare(`
            INSERT INTO complaints (telegram_id, username, store_name, phone, message, status)
            VALUES (?, ?, ?, ?, ?, 'NEW')
        `).run(ctx.from.id, ctx.from.username || "", data.storeName, data.phone, data.message);

        clearSession(ctx.from.id);
        await ctx.reply(
            `<b>✅ SHIKOYATINGIZ QABUL QILINDI</b>

━━━━━━━━━━━━━━━━━━━━━━

🆔 <b>Murojaat:</b> #${result.lastInsertRowid}

Murojaatingiz mas’ullarimizga yuborildi.

Tez orada siz bilan bog‘lanamiz. 🤝`,
            { parse_mode: "HTML", ...mainKeyboard() }
        );

        await sendToAdmins(
            `<b>🚨 YANGI SHIKOYAT</b>

━━━━━━━━━━━━━━━━━━━━━━

🆔 <b>Murojaat:</b> #${result.lastInsertRowid}

👤 <b>Foydalanuvchi:</b> @${escapeHtml(ctx.from.username || "yo‘q")}
🆔 <b>Telegram ID:</b> ${ctx.from.id}
🏪 <b>Do‘kon:</b> ${escapeHtml(data.storeName)}
📞 <b>Telefon:</b> ${escapeHtml(data.phone)}

📝 <b>Shikoyat:</b>
${escapeHtml(data.message)}`
        );
        return;
    }

    return null;
}

// ================================================================
// 34. ADMIN ADD PRODUCT START
// ================================================================

bot.hears("➕ Yangi Tovar Qo‘shish", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    clearSession(ctx.from.id);
    setSession(ctx.from.id, "ADMIN_PRODUCT_CATEGORY", {});

    await ctx.reply(
        `<b>➕ YANGI TOVAR QO‘SHISH</b>

━━━━━━━━━━━━━━━━━━━━━━

📂 <b>KATEGORIYANI TANLANG:</b>`,
        { parse_mode: "HTML", ...adminBackKeyboard() }
    );

    await ctx.reply("📂 Kategoriya:", adminCategoryKeyboard());
});

// ================================================================
// 35. ADMIN CATEGORY CALLBACK
// ================================================================

for (let i = 0; i < CATEGORIES.length; i++) {
    bot.action(`admin_cat_${i}`, async (ctx) => {
        if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
        const state = getSession(ctx.from.id);
        if (!state || state.state !== "ADMIN_PRODUCT_CATEGORY") return ctx.answerCbQuery("❌ Mahsulot qo‘shish sessiyasi topilmadi.");

        state.data.category = CATEGORIES[i];
        setSession(ctx.from.id, "ADMIN_PRODUCT_NAME", state.data);

        await ctx.answerCbQuery();
        try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}

        await ctx.reply(
            `<b>✍️ MAHSULOT NOMI</b>

Mahsulot nomini kiriting:

Masalan:
Klassik Kostyum`,
            { parse_mode: "HTML", ...adminBackKeyboard() }
        );
    });
}

// ================================================================
// 36. PRODUCT PREVIEW AND SAVE KEYBOARD
// ================================================================

function productPreview(data) {
    return `<b>✨ A-FARID STYLE TURKEY</b>

━━━━━━━━━━━━━━━━━━━━━━

👔 <b>Mahsulot:</b> ${escapeHtml(data.name)}
🏷 <b>Model:</b> ${escapeHtml(data.model)}
💰 <b>Optom narxi:</b> ${escapeHtml(data.price)}
👦 <b>Yosh:</b> ${escapeHtml(data.age)}
📏 <b>Razmer:</b> ${escapeHtml(data.sizes)}

━━━━━━━━━━━━━━━━━━━━━━

📝 <b>Tavsif:</b>
${escapeHtml(data.description || "Tavsif kiritilmagan")}

━━━━━━━━━━━━━━━━━━━━━━

📂 <b>Kategoriya:</b>
${escapeHtml(data.category)}

━━━━━━━━━━━━━━━━━━━━━━`;
}

function saveProductKeyboard() {
    return Markup.inlineKeyboard([
        [Markup.button.callback("✅ SAQLASH", "admin_save_product")],
        [Markup.button.callback("✏️ O‘ZGARTIRISH", "admin_edit_product")],
        [Markup.button.callback("❌ BEKOR QILISH", "admin_cancel_product")]
    ]);
}

// ================================================================
// 37. ADMIN PHOTO
// ================================================================

bot.on("photo", async (ctx, next) => {
    if (!isAdmin(ctx.from.id)) return next();

    const state = getSession(ctx.from.id);
    if (!state || state.state !== "ADMIN_PRODUCT_PHOTO") return next();

    const photos = ctx.message.photo;
    if (!photos || !photos.length) return ctx.reply("❌ Rasm olinmadi. Qaytadan yuboring.", adminBackKeyboard());

    const photo = photos[photos.length - 1];
    state.data.photo_id = photo.file_id;
    setSession(ctx.from.id, "ADMIN_PRODUCT_DESCRIPTION", state.data);

    await ctx.reply(
        `<b>📝 TAVSIF</b>

Mahsulot haqida qisqacha ma’lumot kiriting:

Masalan:
Premium sifatli klassik kostyum.
Zamonaviy bichim va qulay mato.`,
        { parse_mode: "HTML", ...adminBackKeyboard() }
    );
});

// ================================================================
// 38. ADMIN PRODUCT TEXT STATES
// ================================================================

function handleAdminProductText(ctx, state, text) {
    if (!isAdmin(ctx.from.id)) return null;
    const data = state.data;

    if (state.state === "ADMIN_PRODUCT_NAME") {
        if (text.length < 2) return ctx.reply("❌ Mahsulot nomini kiriting.", adminBackKeyboard());
        data.name = text;
        setSession(ctx.from.id, "ADMIN_PRODUCT_MODEL", data);
        return ctx.reply(`<b>🏷 MODEL</b>\n\nModel raqamini kiriting:`, { parse_mode: "HTML", ...adminBackKeyboard() });
    }

    if (state.state === "ADMIN_PRODUCT_MODEL") {
        if (text.length < 1) return ctx.reply("❌ Model raqamini kiriting.", adminBackKeyboard());
        data.model = text;
        setSession(ctx.from.id, "ADMIN_PRODUCT_PRICE", data);
        return ctx.reply(`<b>💰 NARX</b>\n\nOptom narxini kiriting:\n\nMasalan:\n250 000 so‘m\n$25`, { parse_mode: "HTML", ...adminBackKeyboard() });
    }

    if (state.state === "ADMIN_PRODUCT_PRICE") {
        if (text.length < 1) return ctx.reply("❌ Narxni kiriting.", adminBackKeyboard());
        data.price = text;
        setSession(ctx.from.id, "ADMIN_PRODUCT_AGE", data);
        return ctx.reply(`<b>👦 YOSH</b>\n\nYosh oralig‘ini kiriting:\n\nMasalan:\n3–5 yosh\n6–8 yosh`, { parse_mode: "HTML", ...adminBackKeyboard() });
    }

    if (state.state === "ADMIN_PRODUCT_AGE") {
        if (text.length < 1) return ctx.reply("❌ Yosh oralig‘ini kiriting.", adminBackKeyboard());
        data.age = text;
        setSession(ctx.from.id, "ADMIN_PRODUCT_SIZES", data);
        return ctx.reply(`<b>📏 RAZMER</b>\n\nRazmerlarni kiriting:\n\nMasalan:\n28, 30, 32, 34`, { parse_mode: "HTML", ...adminBackKeyboard() });
    }

    if (state.state === "ADMIN_PRODUCT_SIZES") {
        if (text.length < 1) return ctx.reply("❌ Razmerlarni kiriting.", adminBackKeyboard());
        data.sizes = text;
        setSession(ctx.from.id, "ADMIN_PRODUCT_PHOTO", data);
        return ctx.reply(`<b>📸 MAHSULOT RASMI</b>\n\nMahsulot rasmini yuboring:\n\n⚠️ Rasmni Telegramga oddiy <b>photo</b> sifatida yuboring.`, { parse_mode: "HTML", ...adminBackKeyboard() });
    }

    if (state.state === "ADMIN_PRODUCT_DESCRIPTION") {
        if (text.length < 1) return ctx.reply("❌ Tavsif kiriting.", adminBackKeyboard());
        data.description = text;
        setSession(ctx.from.id, "ADMIN_PRODUCT_PREVIEW", data);

        const preview = productPreview(data);

        if (data.photo_id) {
            return ctx.replyWithPhoto(data.photo_id, { caption: preview, parse_mode: "HTML", ...saveProductKeyboard() });
        }
        return ctx.reply(preview, { parse_mode: "HTML", ...saveProductKeyboard() });
    }

    return null;
}

// ================================================================
// 39. ADMIN SAVE PRODUCT
// ================================================================

bot.action("admin_save_product", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const state = getSession(ctx.from.id);
    if (!state || state.state !== "ADMIN_PRODUCT_PREVIEW") return ctx.answerCbQuery("❌ Mahsulot ma’lumotlari topilmadi.", { show_alert: true });

    const data = state.data;

    try {
        const result = db.prepare(`
            INSERT INTO products (category, name, model, price, age, sizes, photo_id, description, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
        `).run(data.category, data.name, data.model, data.price, data.age, data.sizes, data.photo_id || "", data.description || "");

        clearSession(ctx.from.id);
        await ctx.answerCbQuery("✅ Mahsulot saqlandi!");
        try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}

        await ctx.reply(
            `<b>✅ MAHSULOT MUVAFFAQIYATLI SAQLANDI</b>

━━━━━━━━━━━━━━━━━━━━━━

🆔 <b>ID:</b> ${result.lastInsertRowid}

👔 <b>Nomi:</b> ${escapeHtml(data.name)}
🏷 <b>Model:</b> ${escapeHtml(data.model)}
💰 <b>Narxi:</b> ${escapeHtml(data.price)}
👦 <b>Yosh:</b> ${escapeHtml(data.age)}
📏 <b>Razmer:</b> ${escapeHtml(data.sizes)}

━━━━━━━━━━━━━━━━━━━━━━

📂 <b>Kategoriya:</b>
${escapeHtml(data.category)}`,
            { parse_mode: "HTML", ...adminKeyboard() }
        );
    } catch (error) {
        console.error("PRODUCT SAVE ERROR:", error);
        return ctx.answerCbQuery("❌ Saqlashda xatolik.", { show_alert: true });
    }
});

// ================================================================
// 40. ADMIN EDIT PRODUCT
// ================================================================

bot.action("admin_edit_product", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const state = getSession(ctx.from.id);
    if (!state || state.state !== "ADMIN_PRODUCT_PREVIEW") return ctx.answerCbQuery("❌ Sessiya topilmadi.");

    await ctx.answerCbQuery();
    setSession(ctx.from.id, "ADMIN_PRODUCT_NAME", state.data);
    await ctx.reply(`<b>✏️ MAHSULOTNI O‘ZGARTIRISH</b>\n\nYangi mahsulot nomini kiriting:`, { parse_mode: "HTML", ...adminBackKeyboard() });
});

// ================================================================
// 41. ADMIN CANCEL PRODUCT
// ================================================================

bot.action("admin_cancel_product", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.");
    clearSession(ctx.from.id);
    await ctx.answerCbQuery("Bekor qilindi.");
    try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}
    return ctx.reply("❌ Mahsulot qo‘shish bekor qilindi.", adminKeyboard());
});

// ================================================================
// 42. ADMIN PRODUCTS MANAGEMENT
// ================================================================

bot.hears("🛍 Tovarlarni Boshqarish", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    clearSession(ctx.from.id);

    const products = db.prepare(`SELECT * FROM products ORDER BY id DESC LIMIT 50`).all();

    if (!products.length) {
        return ctx.reply(
            `<b>🛍 TOVARLARNI BOSHQARISH</b>

━━━━━━━━━━━━━━━━━━━━━━

Hozircha mahsulotlar mavjud emas.

➕ Yangi mahsulot qo‘shing.`,
            { parse_mode: "HTML", ...adminKeyboard() }
        );
    }

    await ctx.reply(
        `<b>🛍 TOVARLARNI BOSHQARISH</b>

━━━━━━━━━━━━━━━━━━━━━━

Jami ko‘rsatilayotgan mahsulotlar: ${products.length}`,
        { parse_mode: "HTML", ...adminKeyboard() }
    );

    for (const product of products) {
        const status = product.is_active ? "🟢 AKTIV" : "🔴 DEAKTIV";

        await ctx.reply(
            `<b>🛍 #${product.id}</b>

👔 ${escapeHtml(product.name)}
🏷 Model: ${escapeHtml(product.model)}
📂 ${escapeHtml(product.category)}
💰 ${escapeHtml(product.price)}
📊 ${status}`,
            { parse_mode: "HTML", ...Markup.inlineKeyboard([
                [Markup.button.callback("👁 Ko‘rish", `admin_product_view_${product.id}`)],
                [Markup.button.callback("🟢/🔴 Aktiv", `admin_product_toggle_${product.id}`), Markup.button.callback("🗑 O‘chirish", `admin_product_delete_${product.id}`)]
            ]) }
        );
    }
});

// ================================================================
// 43. ADMIN PRODUCT VIEW
// ================================================================

bot.action(/^admin_product_view_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const product = db.prepare(`SELECT * FROM products WHERE id = ?`).get(Number(ctx.match[1]));
    if (!product) return ctx.answerCbQuery("❌ Mahsulot topilmadi.", { show_alert: true });

    await ctx.answerCbQuery();
    const text = productText(product);

    if (product.photo_id) {
        try { return ctx.replyWithPhoto(product.photo_id, { caption: text, parse_mode: "HTML", ...adminBackKeyboard() }); } catch {}
    }
    return ctx.reply(text, { parse_mode: "HTML", ...adminBackKeyboard() });
});

// ================================================================
// 44. TOGGLE PRODUCT
// ================================================================

bot.action(/^admin_product_toggle_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const productId = Number(ctx.match[1]);
    const product = db.prepare(`SELECT * FROM products WHERE id = ?`).get(productId);
    if (!product) return ctx.answerCbQuery("Mahsulot topilmadi.");

    const newStatus = product.is_active ? 0 : 1;
    db.prepare(`UPDATE products SET is_active = ? WHERE id = ?`).run(newStatus, productId);

    await ctx.answerCbQuery(newStatus ? "🟢 Aktiv qilindi" : "🔴 Deaktiv qilindi");
    await ctx.reply(`🛍 Mahsulot #${productId}\n\n📊 Yangi status:\n${newStatus ? "🟢 AKTIV" : "🔴 DEAKTIV"}`, adminKeyboard());
});

// ================================================================
// 45. DELETE PRODUCT
// ================================================================

bot.action(/^admin_product_delete_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const productId = Number(ctx.match[1]);
    const product = db.prepare(`SELECT * FROM products WHERE id = ?`).get(productId);
    if (!product) return ctx.answerCbQuery("Mahsulot topilmadi.");

    await ctx.answerCbQuery();
    await ctx.reply(
        `<b>⚠️ MAHSULOTNI O‘CHIRISH</b>

━━━━━━━━━━━━━━━━━━━━━━

🆔 ID: ${product.id}
👔 ${escapeHtml(product.name)}

Mahsulotni o‘chirishni tasdiqlaysizmi?`,
        { parse_mode: "HTML", ...Markup.inlineKeyboard([
            [Markup.button.callback("🗑 HA, O‘CHIRISH", `admin_product_delete_confirm_${productId}`)],
            [Markup.button.callback("❌ YO‘Q", "admin_product_delete_cancel")]
        ]) }
    );
});

bot.action(/^admin_product_delete_confirm_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const productId = Number(ctx.match[1]);
    const result = db.prepare(`DELETE FROM products WHERE id = ?`).run(productId);

    await ctx.answerCbQuery(result.changes ? "🗑 O‘chirildi" : "Mahsulot topilmadi.");
    try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}

    await ctx.reply(result.changes ? `✅ Mahsulot #${productId} o‘chirildi.` : `❌ Mahsulot #${productId} topilmadi.`, adminKeyboard());
});

bot.action("admin_product_delete_cancel", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.");
    await ctx.answerCbQuery("Bekor qilindi.");
    try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}
});

// ================================================================
// 46. ADMIN CATEGORIES
// ================================================================

bot.hears("📂 Kategoriyalar", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");

    let text = `<b>📂 KATEGORIYALAR</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n`;
    for (let i = 0; i < CATEGORIES.length; i++) {
        const count = db.prepare(`SELECT COUNT(*) AS count FROM products WHERE category = ?`).get(CATEGORIES[i]).count;
        text += `${i + 1}. ${CATEGORIES[i]}\n   🛍 Mahsulotlar: ${count}\n\n`;
    }
    await ctx.reply(text, { parse_mode: "HTML", ...adminKeyboard() });
});

// ================================================================
// 47. ADMIN USERS
// ================================================================

function adminUserButtons(userId) {
    return Markup.inlineKeyboard([
        [Markup.button.callback("🚫 BLOCK", `admin_block_${userId}`), Markup.button.callback("🔓 BLOKDAN CHIQARISH", `admin_unblock_${userId}`)]
    ]);
}

function usersPagination(page, totalPages) {
    const buttons = [];
    if (page > 1) buttons.push(Markup.button.callback("⬅️ Oldingi", `admin_users_page_${page - 1}`));
    buttons.push(Markup.button.callback(`${page} / ${totalPages}`, "admin_noop"));
    if (page < totalPages) buttons.push(Markup.button.callback("➡️ Keyingi", `admin_users_page_${page + 1}`));
    return Markup.inlineKeyboard([buttons]);
}

async function showUsersPage(ctx, page = 1) {
    const perPage = 10;
    const total = db.prepare(`SELECT COUNT(*) AS count FROM users`).get().count;
    const totalPages = Math.max(1, Math.ceil(total / perPage));

    if (page < 1) page = 1;
    if (page > totalPages) page = totalPages;

    const users = db.prepare(`SELECT * FROM users ORDER BY id DESC LIMIT ? OFFSET ?`).all(perPage, (page - 1) * perPage);

    if (!users.length) return ctx.reply("👥 Hozircha foydalanuvchilar mavjud emas.", adminKeyboard());

    for (const user of users) {
        const status = user.is_blocked ? "🚫 BLOKLANGAN" : "🟢 FAOL";
        await ctx.reply(
            `<b>👤 FOYDALANUVCHI</b>

━━━━━━━━━━━━━━━━━━━━━━

👤 <b>Ism:</b> ${escapeHtml(user.first_name || "Noma'lum")}
🔗 <b>Username:</b> @${escapeHtml(user.username || "yo‘q")}
🆔 <b>Telegram ID:</b> ${user.telegram_id}
📞 <b>Telefon:</b> ${escapeHtml(user.phone || "Yo‘q")}
🕐 <b>Ro‘yxatdan o‘tgan:</b> ${escapeHtml(user.created_at)}
📊 <b>Status:</b> ${status}`,
            { parse_mode: "HTML", ...adminUserButtons(user.telegram_id) }
        );
    }

    await ctx.reply(`📄 <b>Sahifa:</b> ${page} / ${totalPages}`, { parse_mode: "HTML", ...usersPagination(page, totalPages) });
}

bot.hears("👥 Foydalanuvchilar", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    clearSession(ctx.from.id);
    return showUsersPage(ctx, 1);
});

bot.action(/^admin_users_page_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    await ctx.answerCbQuery();
    return showUsersPage(ctx, Number(ctx.match[1]));
});

bot.action("admin_noop", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.");
    return ctx.answerCbQuery();
});

// ================================================================
// 48. BLOCK & UNBLOCK
// ================================================================

bot.action(/^admin_block_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const targetId = Number(ctx.match[1]);
    if (isAdmin(targetId)) return ctx.answerCbQuery("❌ Adminni bloklab bo‘lmaydi!", { show_alert: true });

    const result = db.prepare(`UPDATE users SET is_blocked = 1 WHERE telegram_id = ?`).run(targetId);
    await ctx.answerCbQuery(result.changes ? "🚫 Foydalanuvchi bloklandi." : "Foydalanuvchi topilmadi.");
    if (result.changes) {
        try { await bot.telegram.sendMessage(targetId, `<b>🚫 SIZ BLOKLANGANSIZ</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nBotdan foydalanish imkoniyati cheklangan.\n\nAdministrator bilan bog‘laning.`, { parse_mode: "HTML" }); } catch {}
    }
    await ctx.reply(result.changes ? `🚫 Foydalanuvchi ${targetId} bloklandi.` : `❌ Foydalanuvchi ${targetId} topilmadi.`, adminKeyboard());
});

bot.action(/^admin_unblock_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const targetId = Number(ctx.match[1]);
    const result = db.prepare(`UPDATE users SET is_blocked = 0 WHERE telegram_id = ?`).run(targetId);
    await ctx.answerCbQuery(result.changes ? "🔓 Blokdan chiqarildi." : "Foydalanuvchi topilmadi.");
    if (result.changes) {
        try { await bot.telegram.sendMessage(targetId, `<b>🔓 BLOKDAN CHIQARILDINGIZ</b>\n\nBotdan foydalanishingiz mumkin.\n\n✨ A-FARID STYLE TURKEY`, { parse_mode: "HTML" }); } catch {}
    }
    await ctx.reply(result.changes ? `🔓 Foydalanuvchi ${targetId} blokdan chiqarildi.` : `❌ Foydalanuvchi ${targetId} topilmadi.`, adminKeyboard());
});

// ================================================================
// 49. BLOCKED USERS
// ================================================================

bot.hears("🚫 Bloklanganlar", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    const users = db.prepare(`SELECT * FROM users WHERE is_blocked = 1 ORDER BY id DESC`).all();
    if (!users.length) return ctx.reply(`<b>🚫 BLOKLANGANLAR</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nHozircha bloklangan foydalanuvchilar yo‘q.`, { parse_mode: "HTML", ...adminKeyboard() });

    await ctx.reply(`<b>🚫 BLOKLANGANLAR</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nJami: ${users.length}`, { parse_mode: "HTML", ...adminKeyboard() });
    for (const user of users) {
        await ctx.reply(`🚫 <b>${escapeHtml(user.first_name || "Noma'lum")}</b>\n\n🆔 ID: ${user.telegram_id}\n🔗 @${escapeHtml(user.username || "yo‘q")}\n📞 ${escapeHtml(user.phone || "Yo‘q")}`, { parse_mode: "HTML", ...Markup.inlineKeyboard([
            [Markup.button.callback("🔓 BLOKDAN CHIQARISH", `admin_unblock_${user.telegram_id}`)]
        ]) });
    }
});

// ================================================================
// 50. ADMIN ORDERS
// ================================================================

bot.hears("📦 Zakazlar", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    clearSession(ctx.from.id);

    const orders = db.prepare(`SELECT orders.*, users.first_name, users.username, products.name AS product_name, products.model AS product_model FROM orders LEFT JOIN users ON users.telegram_id = orders.telegram_id LEFT JOIN products ON products.id = orders.product_id ORDER BY orders.id DESC LIMIT 50`).all();

    if (!orders.length) return ctx.reply(`<b>📦 ZAKAZLAR</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nHozircha zakazlar mavjud emas.`, { parse_mode: "HTML", ...adminKeyboard() });

    await ctx.reply(`<b>📦 ADMIN ZAKAZLARI</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nOxirgi ${orders.length} ta zakaz ko‘rsatilmoqda.`, { parse_mode: "HTML", ...adminKeyboard() });

    for (const order of orders) {
        await ctx.reply(`<b>🛒 ZAKAZ #${order.id}</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👤 <b>Mijoz:</b> ${escapeHtml(order.first_name || "Noma'lum")}\n🔗 <b>Username:</b> @${escapeHtml(order.username || "yo‘q")}\n🆔 <b>Telegram ID:</b> ${order.telegram_id}\n📞 <b>Telefon:</b> ${escapeHtml(order.phone)}\n\n👔 <b>Mahsulot:</b> ${escapeHtml(order.product_name || "Mahsulot o‘chirilgan")}\n🏷 <b>Model:</b> ${escapeHtml(order.product_model || "-")}\n\n📦 <b>Miqdor:</b> ${order.quantity} dona\n📏 <b>Razmer:</b> ${escapeHtml(order.sizes)}\n📍 <b>Hudud:</b> ${escapeHtml(order.region)}\n📝 <b>Izoh:</b> ${escapeHtml(order.comment)}\n\n📊 <b>Status:</b> ${formatStatus(order.status)}\n🕐 <b>Sana:</b> ${escapeHtml(order.created_at)}`, { parse_mode: "HTML", ...Markup.inlineKeyboard([
            [Markup.button.callback("🔄 Jarayonda", `admin_order_status_${order.id}_IN_PROGRESS`)],
            [Markup.button.callback("✅ Tasdiqlash", `admin_order_status_${order.id}_CONFIRMED`), Markup.button.callback("❌ Bekor qilish", `admin_order_status_${order.id}_CANCELLED`)]
        ]) });
    }
});

// ================================================================
// 51. ORDER STATUS
// ================================================================

bot.action(/^admin_order_status_(\d+)_(IN_PROGRESS|CONFIRMED|CANCELLED)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const orderId = Number(ctx.match[1]);
    const status = ctx.match[2];
    const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId);
    if (!order) return ctx.answerCbQuery("❌ Zakaz topilmadi.", { show_alert: true });

    db.prepare(`UPDATE orders SET status = ? WHERE id = ?`).run(status, orderId);
    await ctx.answerCbQuery("✅ Status yangilandi.");
    await ctx.reply(`<b>📦 ZAKAZ #${orderId}</b>\n\n📊 Yangi status:\n${formatStatus(status)}`, { parse_mode: "HTML", ...adminKeyboard() });

    let userMessage = "";
    if (status === "IN_PROGRESS") userMessage = `🔄 Zakazingiz ko‘rib chiqilmoqda.`;
    if (status === "CONFIRMED") userMessage = `✅ Zakazingiz tasdiqlandi!\n\nMenejerimiz tez orada siz bilan bog‘lanadi.`;
    if (status === "CANCELLED") userMessage = `❌ Zakazingiz bekor qilindi.\n\nQo‘shimcha ma’lumot uchun menejer bilan bog‘lanishingiz mumkin.`;

    try { await bot.telegram.sendMessage(order.telegram_id, `<b>🛒 ZAKAZ #${orderId}</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n📊 <b>Status:</b>\n${userMessage}\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n🤝 A-FARID STYLE TURKEY`, { parse_mode: "HTML" }); } catch {}
});

// ================================================================
// 52. ADMIN COMPLAINTS
// ================================================================

bot.hears("📝 Shikoyatlar", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    const complaints = db.prepare(`SELECT * FROM complaints ORDER BY id DESC LIMIT 50`).all();
    if (!complaints.length) return ctx.reply(`<b>📝 SHIKOYATLAR</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nHozircha shikoyatlar mavjud emas.`, { parse_mode: "HTML", ...adminKeyboard() });

    for (const complaint of complaints) {
        await ctx.reply(`<b>📝 MUROJAAT #${complaint.id}</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n👤 @${escapeHtml(complaint.username || "yo‘q")}\n🆔 Telegram ID: ${complaint.telegram_id}\n🏪 <b>Do‘kon:</b> ${escapeHtml(complaint.store_name)}\n📞 <b>Telefon:</b> ${escapeHtml(complaint.phone)}\n\n📝 <b>Shikoyat:</b>\n${escapeHtml(complaint.message)}\n\n📊 <b>Status:</b> ${formatStatus(complaint.status)}\n🕐 ${escapeHtml(complaint.created_at)}`, { parse_mode: "HTML", ...Markup.inlineKeyboard([
            [Markup.button.callback("🔄 Ko‘rib chiqilmoqda", `admin_complaint_status_${complaint.id}_IN_PROGRESS`)],
            [Markup.button.callback("✅ Hal qilindi", `admin_complaint_status_${complaint.id}_RESOLVED`)]
        ]) });
    }
});

bot.action(/^admin_complaint_status_(\d+)_(IN_PROGRESS|RESOLVED)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("❌ Ruxsat yo‘q.", { show_alert: true });
    const complaintId = Number(ctx.match[1]);
    const status = ctx.match[2];
    const complaint = db.prepare(`SELECT * FROM complaints WHERE id = ?`).get(complaintId);
    if (!complaint) return ctx.answerCbQuery("❌ Murojaat topilmadi.", { show_alert: true });

    db.prepare(`UPDATE complaints SET status = ? WHERE id = ?`).run(status, complaintId);
    await ctx.answerCbQuery("✅ Status yangilandi.");
    await ctx.reply(`📝 Murojaat #${complaintId}\n\n📊 Status:\n${formatStatus(status)}`, adminKeyboard());

    try { await bot.telegram.sendMessage(complaint.telegram_id, `<b>📝 MUROJAAT #${complaintId}</b>\n\n📊 Status:\n${formatStatus(status)}`, { parse_mode: "HTML" }); } catch {}
});

// ================================================================
// 53. STATISTICS
// ================================================================

bot.hears("📊 Statistika", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");

    const totalUsers = db.prepare(`SELECT COUNT(*) AS count FROM users`).get().count;
    const activeUsers = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE is_blocked = 0`).get().count;
    const blockedUsers = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE is_blocked = 1`).get().count;
    const totalProducts = db.prepare(`SELECT COUNT(*) AS count FROM products`).get().count;
    const activeProducts = db.prepare(`SELECT COUNT(*) AS count FROM products WHERE is_active = 1`).get().count;
    const totalOrders = db.prepare(`SELECT COUNT(*) AS count FROM orders`).get().count;
    const newOrders = db.prepare(`SELECT COUNT(*) AS count FROM orders WHERE status = 'NEW'`).get().count;
    const processingOrders = db.prepare(`SELECT COUNT(*) AS count FROM orders WHERE status = 'IN_PROGRESS'`).get().count;
    const confirmedOrders = db.prepare(`SELECT COUNT(*) AS count FROM orders WHERE status = 'CONFIRMED'`).get().count;
    const cancelledOrders = db.prepare(`SELECT COUNT(*) AS count FROM orders WHERE status = 'CANCELLED'`).get().count;
    const totalComplaints = db.prepare(`SELECT COUNT(*) AS count FROM complaints`).get().count;
    const newComplaints = db.prepare(`SELECT COUNT(*) AS count FROM complaints WHERE status = 'NEW'`).get().count;

    await ctx.reply(`<b>📊 A-FARID STATISTIKA</b>

━━━━━━━━━━━━━━━━━━━━━━

👥 <b>FOYDALANUVCHILAR</b>

👥 Jami: ${totalUsers}
🟢 Aktiv: ${activeUsers}
🚫 Bloklangan: ${blockedUsers}

━━━━━━━━━━━━━━━━━━━━━━

🛍 <b>MAHSULOTLAR</b>

🛍 Jami: ${totalProducts}
🟢 Aktiv: ${activeProducts}

━━━━━━━━━━━━━━━━━━━━━━

📦 <b>ZAKAZLAR</b>

📦 Jami: ${totalOrders}
🆕 Yangi: ${newOrders}
🔄 Jarayonda: ${processingOrders}
✅ Tasdiqlangan: ${confirmedOrders}
❌ Bekor qilingan: ${cancelledOrders}

━━━━━━━━━━━━━━━━━━━━━━

📝 <b>SHIKOYATLAR</b>

📝 Jami: ${totalComplaints}
🚨 Yangi: ${newComplaints}

━━━━━━━━━━━━━━━━━━━━━━

💾 Ma’lumotlar real SQLite bazadan olinmoqda.`, { parse_mode: "HTML", ...adminKeyboard() });
});

// ================================================================
// 54. BROADCAST
// ================================================================

bot.hears("📣 Barchaga Xabar Yuborish", async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    setSession(ctx.from.id, "ADMIN_BROADCAST", {});
    await ctx.reply(`<b>📣 XABAR YUBORISH</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\nYubormoqchi bo‘lgan xabaringizni yozing.\n\nXabar barcha <b>aktiv</b> foydalanuvchilarga yuboriladi.\n\nBekor qilish uchun:\n❌ Bekor qilish`, { parse_mode: "HTML", ...cancelKeyboard() });
});

// ================================================================
// 55. CENTRAL TEXT FSM
// ================================================================

bot.on("text", async (ctx, next) => {
    const userId = ctx.from.id;
    const text = ctx.message.text;

    if (text === "🔙 Orqaga" || text === "❌ Bekor qilish" || text === "🏠 Asosiy Menyu") return next();

    const state = getSession(userId);
    if (!state) return next();

    // ADMIN BROADCAST
    if (state.state === "ADMIN_BROADCAST") {
        if (!isAdmin(userId)) { clearSession(userId); return ctx.reply("❌ Sizda admin huquqi yo‘q."); }
        const users = db.prepare(`SELECT telegram_id FROM users WHERE is_blocked = 0`).all();
        let sent = 0, failed = 0;
        clearSession(userId);
        await ctx.reply("📣 Xabar yuborish boshlandi...", adminKeyboard());
        for (const user of users) {
            try { await bot.telegram.sendMessage(user.telegram_id, text); sent++; } catch { failed++; }
        }
        return ctx.reply(`<b>📊 XABAR NATIJASI</b>\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n✅ Yetkazildi: ${sent}\n❌ Yetkazilmadi: ${failed}`, { parse_mode: "HTML", ...adminKeyboard() });
    }

    // ADMIN PRODUCT
    if (state.state.startsWith("ADMIN_PRODUCT_")) {
        const result = handleAdminProductText(ctx, state, text);
        if (result) return result;
    }

    // USER ORDER
    if (state.state.startsWith("USER_ORDER_")) {
        const result = handleUserOrderText(ctx, state, text);
        if (result) return result;
    }

    // USER COMPLAINT
    if (state.state.startsWith("USER_COMPLAINT_")) {
        const result = handleComplaintText(ctx, state, text);
        if (result) return result;
    }

    return next();
});

// ================================================================
// 56. UNKNOWN TEXT
// ================================================================

bot.on("text", async (ctx) => {
    const userId = ctx.from.id;
    if (isAdmin(userId)) return ctx.reply("⚙️ Admin paneldan kerakli bo‘limni tanlang.", adminKeyboard());

    const user = getUser(userId);
    if (!user || !user.phone) return ctx.reply(`<b>📞 Telefon raqamingiz kerak.</b>\n\nBotdan foydalanish uchun telefon raqamingizni yuboring.`, { parse_mode: "HTML", ...phoneKeyboard() });

    return ctx.reply("👇 Iltimos, menyudagi kerakli bo‘limni tanlang.", mainKeyboard());
});

// ================================================================
// 57. UNKNOWN CALLBACK
// ================================================================

bot.on("callback_query", async (ctx, next) => {
    try { await ctx.answerCbQuery(); } catch {}
    return next();
});

// ================================================================
// 58. ERROR HANDLING
// ================================================================

bot.catch(async (error, ctx) => {
    console.error("======================================");
    console.error("BOT ERROR:", error);
    console.error("======================================");
    try { await ctx.reply("❌ Kutilmagan xatolik yuz berdi.\n\nIltimos, qaytadan urinib ko‘ring."); } catch {}
});

// ================================================================
// 59. PROCESS
// ================================================================

process.once("SIGINT", () => { try { db.close(); } catch {} bot.stop("SIGINT"); });
process.once("SIGTERM", () => { try { db.close(); } catch {} bot.stop("SIGTERM"); });

// ================================================================
// 60. COMMANDS
// ================================================================

async function configureCommands() {
    await bot.telegram.setMyCommands([{ command: "start", description: "Botni ishga tushirish" }], { scope: { type: "default" } });
    for (const adminId of ADMIN_IDS) {
        await bot.telegram.setMyCommands([
            { command: "start", description: "Botni ishga tushirish" },
            { command: "admin", description: "Admin panel" }
        ], { scope: { type: "chat", chat_id: adminId } });
    }
}

// ================================================================
// 61. LAUNCH
// ================================================================

(async () => {
    try {
        await bot.telegram.deleteWebhook({ drop_pending_updates: true });
        await configureCommands();
        console.log("==========================================");
        console.log("✨ A-FARID STYLE TURKEY");
        console.log("==========================================");
        console.log("💾 Database: afarid.db");
        console.log("👨‍💼 Admin IDs:", ADMIN_IDS.join(", "));
        console.log("🔐 Admin security: ACTIVE");
        console.log("🚫 Block system: ACTIVE");
        console.log("📱 Phone verification: ACTIVE");
        console.log("📦 Order system: ACTIVE");
        console.log("🛍 Product system: ACTIVE");
        console.log("📣 Broadcast: ACTIVE");
        console.log("📊 Statistics: ACTIVE");
        console.log("==========================================");
        console.log("🚀 Bot ishga tushmoqda...");
        await bot.launch();
        console.log("✅ BOT ISHLAYAPTI!");
        console.log("==========================================");
    } catch (error) {
        console.error("❌ BOTNI ISHGA TUSHIRISHDA XATOLIK:");
        console.error(error);
        try { db.close(); } catch {}
        process.exit(1);
    }
})();