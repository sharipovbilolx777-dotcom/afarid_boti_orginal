"use strict";

require("dotenv").config();

const { Telegraf, Markup, session } = require("telegraf");
const Database = require("better-sqlite3");

// ======================================================
// CONFIG
// ======================================================

const BOT_TOKEN = process.env.BOT_TOKEN;

const ADMIN_IDS = (process.env.ADMIN_IDS || "867717817")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .map(Number);

if (!BOT_TOKEN) {
    console.error("❌ BOT_TOKEN .env faylda topilmadi!");
    process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);

bot.use(session());

// ======================================================
// DATABASE
// ======================================================

const db = new Database("afarid.db");

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id INTEGER UNIQUE NOT NULL,
    first_name TEXT DEFAULT '',
    last_name TEXT DEFAULT '',
    username TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    is_blocked INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    emoji TEXT DEFAULT '📦',
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    model TEXT DEFAULT '',
    price TEXT DEFAULT '',
    age TEXT DEFAULT '',
    sizes TEXT DEFAULT '',
    photo_file_id TEXT DEFAULT '',
    description TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(category_id) REFERENCES categories(id)
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    manager_name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    quantity INTEGER DEFAULT 0,
    sizes TEXT DEFAULT '',
    region TEXT DEFAULT '',
    comment TEXT DEFAULT '',
    status TEXT DEFAULT 'new',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS complaints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    message TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    store_name TEXT DEFAULT '',
    status TEXT DEFAULT 'new',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT DEFAULT ''
);
`);

// ======================================================
// DEFAULT CATEGORIES
// ======================================================

const defaultCategories = [
    ["Maktab pidjaklari", "🎓"],
    ["Shimlar", "👖"],
    ["Kostyum-shimlar", "👔"],
    ["Klassik kostyumlar", "🤵"],
    ["Detskiy kostyumlar", "🧒"]
];

const categoryCount = db
    .prepare("SELECT COUNT(*) AS count FROM categories")
    .get().count;

if (categoryCount === 0) {
    const insertCategory = db.prepare(
        "INSERT INTO categories (name, emoji) VALUES (?, ?)"
    );

    const transaction = db.transaction(() => {
        for (const category of defaultCategories) {
            insertCategory.run(category[0], category[1]);
        }
    });

    transaction();
}

// ======================================================
// HELPERS
// ======================================================

function isAdmin(userId) {
    return ADMIN_IDS.includes(Number(userId));
}

function getUser(telegramId) {
    return db
        .prepare("SELECT * FROM users WHERE telegram_id = ?")
        .get(Number(telegramId));
}

function ensureUser(ctx) {
    if (!ctx.from) return null;

    const telegramId = Number(ctx.from.id);
    const existing = getUser(telegramId);

    if (!existing) {
        db.prepare(`
            INSERT INTO users
            (telegram_id, first_name, last_name, username)
            VALUES (?, ?, ?, ?)
        `).run(
            telegramId,
            ctx.from.first_name || "",
            ctx.from.last_name || "",
            ctx.from.username || ""
        );
    } else {
        db.prepare(`
            UPDATE users
            SET first_name = ?,
                last_name = ?,
                username = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE telegram_id = ?
        `).run(
            ctx.from.first_name || "",
            ctx.from.last_name || "",
            ctx.from.username || "",
            telegramId
        );
    }

    return getUser(telegramId);
}

function isBlocked(ctx) {
    if (!ctx.from) return false;

    if (isAdmin(ctx.from.id)) {
        return false;
    }

    const user = getUser(ctx.from.id);

    return Boolean(user && user.is_blocked);
}

function blockedMessage() {
    return `🚫 SIZ BLOKLANGANSIZ

━━━━━━━━━━━━━━━━━━━━━━

Botdan foydalanish imkoniyati cheklangan.

Administrator bilan bog‘laning.`;
}

function clearState(ctx) {
    if (!ctx.session) {
        ctx.session = {};
    }

    ctx.session.state = null;
    ctx.session.data = {};
}

function setState(ctx, state, data = {}) {
    if (!ctx.session) {
        ctx.session = {};
    }

    ctx.session.state = state;
    ctx.session.data = data;
}

function getState(ctx) {
    if (!ctx.session) {
        ctx.session = {};
    }

    return ctx.session.state || null;
}

function getStateData(ctx) {
    if (!ctx.session) {
        ctx.session = {};
    }

    if (!ctx.session.data) {
        ctx.session.data = {};
    }

    return ctx.session.data;
}

async function safeAnswer(ctx) {
    try {
        await ctx.answerCbQuery();
    } catch (_) {}
}

async function safeEdit(ctx, text, extra = {}) {
    try {
        return await ctx.editMessageText(text, extra);
    } catch (_) {
        try {
            return await ctx.reply(text, extra);
        } catch (_) {}
    }
}

function userMainKeyboard() {
    return Markup.keyboard([
        ["💎 Bizda Nimalar Bor", "📰 Kunlik Yangiliklar"],
        ["🏢 Fabrika Haqida", "📦 Mening Zakazlarim"],
        ["📞 Biz bilan Bog‘lanish", "🌐 Rasmiy Tarmoqlar"],
        ["🏬 Toshkent Do‘koni", "🏭 Namangan Fabrika"],
        ["📝 Shikoyat qoldirish"]
    ]).resize();
}

function adminKeyboard() {
    return Markup.keyboard([
        ["👥 Foydalanuvchilar", "🚫 Bloklanganlar"],
        ["📦 Zakazlar", "📝 Shikoyatlar"],
        ["➕ Yangi Tovar Qo‘shish", "🛍 Tovarlarni Boshqarish"],
        ["📂 Kategoriyalar", "📊 Statistika"],
        ["📣 Barchaga Xabar Yuborish"],
        ["🏠 Asosiy Menyu"]
    ]).resize();
}

function backKeyboard() {
    return Markup.keyboard([
        ["🔙 Orqaga", "❌ Bekor qilish"]
    ]).resize();
}

function adminBackKeyboard() {
    return Markup.keyboard([
        ["🔙 Orqaga", "❌ Bekor qilish"]
    ]).resize();
}

async function replyBlocked(ctx) {
    return ctx.reply(blockedMessage());
}

function formatProduct(product) {
    return `✨ A-FARID STYLE TURKEY

━━━━━━━━━━━━━━━━━━━━━━

👔 Mahsulot: ${product.name}
🏷 Model: ${product.model || "—"}
👦 Yosh: ${product.age || "—"}
📏 Razmer: ${product.sizes || "—"}
💰 Optom narxi: ${product.price || "—"}

📝 Tavsif:
${product.description || "—"}

━━━━━━━━━━━━━━━━━━━━━━`;
}

function formatOrder(order) {
    return `📦 ZAKAZ #${order.id}

━━━━━━━━━━━━━━━━━━━━━━

👤 Mas’ul shaxs: ${order.manager_name}
📞 Telefon: ${order.phone}

👔 Mahsulot: ${order.product_name}
🏷 Model: ${order.model || "—"}

📦 Miqdor: ${order.quantity} dona
📏 Razmer: ${order.sizes || "—"}
📍 Hudud: ${order.region || "—"}

📝 Izoh:
${order.comment || "Yo‘q"}

📊 Status: ${statusText(order.status)}
🕐 Sana: ${order.created_at}

━━━━━━━━━━━━━━━━━━━━━━`;
}

function statusText(status) {
    const map = {
        new: "🆕 Yangi",
        processing: "🔄 Ko‘rib chiqilmoqda",
        confirmed: "✅ Tasdiqlangan",
        cancelled: "❌ Bekor qilingan"
    };

    return map[status] || status;
}

function getCategory(categoryId) {
    return db
        .prepare("SELECT * FROM categories WHERE id = ?")
        .get(categoryId);
}

function getProduct(productId) {
    return db.prepare(`
        SELECT
            p.*,
            c.name AS category_name,
            c.emoji AS category_emoji
        FROM products p
        JOIN categories c ON c.id = p.category_id
        WHERE p.id = ?
    `).get(productId);
}

function productButtons(productId) {
    return Markup.inlineKeyboard([
        [
            Markup.button.callback(
                "🛒 OPTOM ZAKAZ BERISH",
                `order_product_${productId}`
            )
        ],
        [
            Markup.button.callback(
                "🔙 Kategoriyaga qaytish",
                `user_product_back`
            )
        ]
    ]);
}

// ======================================================
// ADMIN SECURITY
// ======================================================

function adminOnly(ctx) {
    return isAdmin(ctx.from?.id);
}

// ======================================================
// GLOBAL START
// ======================================================

bot.start(async (ctx) => {
    ensureUser(ctx);

    clearState(ctx);

    const user = getUser(ctx.from.id);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    if (!user.phone) {
        return ctx.reply(
            `✨ A-FARID STYLE TURKEY

━━━━━━━━━━━━━━━━━━━━━━

🏛 AFARID | 1998-yildan beri

Premium sifat.
Mukammal uslub.

👦 1–16 yoshdagi bolalar uchun
premium klassik kiyimlar.

📦 Faqat optom savdo

━━━━━━━━━━━━━━━━━━━━━━

📞 Botdan foydalanish uchun
telefon raqamingizni yuboring.`,
            Markup.keyboard([
                [
                    Markup.button.contactRequest(
                        "📱 Telefon raqamimni yuborish"
                    )
                ]
            ]).resize()
        );
    }

    return ctx.reply(
        `🏠 ASOSIY MENYU

✨ A-FARID STYLE TURKEY

Premium sifat.
Mukammal uslub.

Kerakli bo‘limni tanlang 👇`,
        userMainKeyboard()
    );
});

// ======================================================
// CONTACT
// ======================================================

bot.on("contact", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const contact = ctx.message.contact;

    if (Number(contact.user_id) !== Number(ctx.from.id)) {
        return ctx.reply(
            "⚠️ Iltimos, o‘zingizning telefon raqamingizni yuboring."
        );
    }

    db.prepare(`
        UPDATE users
        SET phone = ?, updated_at = CURRENT_TIMESTAMP
        WHERE telegram_id = ?
    `).run(
        contact.phone_number,
        ctx.from.id
    );

    clearState(ctx);

    await ctx.reply(
        `✅ Telefon raqamingiz muvaffaqiyatli saqlandi.

Endi A-FARID STYLE TURKEY botidan
to‘liq foydalanishingiz mumkin.`,
        userMainKeyboard()
    );
});

// ======================================================
// ADMIN COMMAND
// ======================================================

bot.command("admin", async (ctx) => {
    ensureUser(ctx);
    clearState(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    return ctx.reply(
        `⚙️ A-FARID ADMIN PANEL

━━━━━━━━━━━━━━━━━━━━━━

Kerakli bo‘limni tanlang:`,
        adminKeyboard()
    );
});

// ======================================================
// ADMIN MENU
// ======================================================

bot.hears("🏠 Asosiy Menyu", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    return ctx.reply(
        `🏠 ASOSIY MENYU

✨ A-FARID STYLE TURKEY`,
        userMainKeyboard()
    );
});

// ======================================================
// BACK / CANCEL
// IMPORTANT: admin va user yo‘nalishi state orqali aniqlanadi
// ======================================================

bot.hears("❌ Bekor qilish", async (ctx) => {
    ensureUser(ctx);

    const state = getState(ctx);
    clearState(ctx);

    if (adminOnly(ctx) && state && state.startsWith("ADMIN_")) {
        return ctx.reply(
            `⚙️ A-FARID ADMIN PANEL

Kerakli bo‘limni tanlang:`,
            adminKeyboard()
        );
    }

    if (adminOnly(ctx) && state && state.startsWith("USER_")) {
        return ctx.reply(
            `⚙️ A-FARID ADMIN PANEL

Kerakli bo‘limni tanlang:`,
            adminKeyboard()
        );
    }

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    return ctx.reply(
        `🏠 ASOSIY MENYU`,
        userMainKeyboard()
    );
});

bot.hears("🔙 Orqaga", async (ctx) => {
    ensureUser(ctx);

    const state = getState(ctx);

    // ADMIN bo‘limi
    if (adminOnly(ctx) && state && state.startsWith("ADMIN_")) {
        clearState(ctx);

        return ctx.reply(
            `⚙️ A-FARID ADMIN PANEL

━━━━━━━━━━━━━━━━━━━━━━

Kerakli bo‘limni tanlang:`,
            adminKeyboard()
        );
    }

    // ADMIN user bo‘limlarini ko‘rayotgan bo‘lsa ham
    // orqaga admin panelga qaytadi
    if (adminOnly(ctx) && state && state.startsWith("USER_")) {
        clearState(ctx);

        return ctx.reply(
            `⚙️ A-FARID ADMIN PANEL

━━━━━━━━━━━━━━━━━━━━━━

Kerakli bo‘limni tanlang:`,
            adminKeyboard()
        );
    }

    // Oddiy USER
    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    clearState(ctx);

    return ctx.reply(
        `🏠 ASOSIY MENYU`,
        userMainKeyboard()
    );
});

// ======================================================
// USER MENU — CATALOG
// ======================================================

bot.hears("💎 Bizda Nimalar Bor", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    clearState(ctx);

    const categories = db.prepare(`
        SELECT *
        FROM categories
        WHERE is_active = 1
        ORDER BY id ASC
    `).all();

    const buttons = categories.map((category) => [
        Markup.button.callback(
            `${category.emoji} ${category.name}`,
            `user_cat_${category.id}`
        )
    ]);

    buttons.push([
        Markup.button.callback("🔙 Orqaga", "user_catalog_back")
    ]);

    setState(ctx, "USER_CATALOG");

    return ctx.reply(
        `💎 BIZDA NIMALAR BOR

━━━━━━━━━━━━━━━━━━━━━━

Kategoriyani tanlang:`,
        Markup.inlineKeyboard(buttons)
    );
});

// ======================================================
// USER CATEGORY
// ======================================================

bot.action(/^user_cat_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const categoryId = Number(ctx.match[1]);

    const category = getCategory(categoryId);

    if (!category || !category.is_active) {
        return safeEdit(ctx, "❌ Kategoriya topilmadi.");
    }

    const products = db.prepare(`
        SELECT *
        FROM products
        WHERE category_id = ?
        AND is_active = 1
        ORDER BY id DESC
    `).all(categoryId);

    setState(ctx, "USER_CATEGORY", {
        categoryId
    });

    if (products.length === 0) {
        return safeEdit(
            ctx,
            `📭 ${category.emoji} ${category.name}

Ushbu kategoriyada hozircha mahsulot mavjud emas.`,
            Markup.inlineKeyboard([
                [
                    Markup.button.callback(
                        "🔙 Kategoriyalar",
                        "user_catalog_back"
                    )
                ]
            ])
        );
    }

    const buttons = products.map((product) => [
        Markup.button.callback(
            `${product.name} | ${product.model || "Model yo‘q"}`,
            `user_product_${product.id}`
        )
    ]);

    buttons.push([
        Markup.button.callback(
            "🔙 Kategoriyalar",
            "user_catalog_back"
        )
    ]);

    return safeEdit(
        ctx,
        `${category.emoji} ${category.name}

━━━━━━━━━━━━━━━━━━━━━━

Mahsulotni tanlang:`,
        Markup.inlineKeyboard(buttons)
    );
});

// ======================================================
// USER PRODUCT
// ======================================================

bot.action(/^user_product_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const productId = Number(ctx.match[1]);

    const product = getProduct(productId);

    if (!product || !product.is_active) {
        return safeEdit(ctx, "❌ Mahsulot topilmadi yoki faol emas.");
    }

    setState(ctx, "USER_PRODUCT", {
        productId,
        categoryId: product.category_id
    });

    const text = formatProduct(product);

    if (product.photo_file_id) {
        try {
            await ctx.replyWithPhoto(
                product.photo_file_id,
                {
                    caption: text,
                    ...productButtons(product.id)
                }
            );

            try {
                await ctx.deleteMessage();
            } catch (_) {}

            return;
        } catch (_) {}
    }

    return safeEdit(
        ctx,
        text,
        productButtons(product.id)
    );
});

bot.action("user_product_back", async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const data = getStateData(ctx);

    const categoryId = data.categoryId;

    if (!categoryId) {
        clearState(ctx);

        return safeEdit(
            ctx,
            "💎 KATEGORIYALAR",
            Markup.inlineKeyboard([
                [
                    Markup.button.callback(
                        "🔙 Asosiy menyu",
                        "user_catalog_back"
                    )
                ]
            ])
        );
    }

    const category = getCategory(categoryId);

    if (!category) {
        clearState(ctx);
        return safeEdit(ctx, "❌ Kategoriya topilmadi.");
    }

    const products = db.prepare(`
        SELECT *
        FROM products
        WHERE category_id = ?
        AND is_active = 1
        ORDER BY id DESC
    `).all(categoryId);

    const buttons = products.map((product) => [
        Markup.button.callback(
            `${product.name} | ${product.model || "Model yo‘q"}`,
            `user_product_${product.id}`
        )
    ]);

    buttons.push([
        Markup.button.callback(
            "🔙 Kategoriyalar",
            "user_catalog_back"
        )
    ]);

    setState(ctx, "USER_CATEGORY", {
        categoryId
    });

    return safeEdit(
        ctx,
        `${category.emoji} ${category.name}

━━━━━━━━━━━━━━━━━━━━━━

Mahsulotni tanlang:`,
        Markup.inlineKeyboard(buttons)
    );
});

bot.action("user_catalog_back", async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const categories = db.prepare(`
        SELECT *
        FROM categories
        WHERE is_active = 1
        ORDER BY id ASC
    `).all();

    const buttons = categories.map((category) => [
        Markup.button.callback(
            `${category.emoji} ${category.name}`,
            `user_cat_${category.id}`
        )
    ]);

    buttons.push([
        Markup.button.callback("🔙 Orqaga", "user_main_back")
    ]);

    setState(ctx, "USER_CATALOG");

    return safeEdit(
        ctx,
        `💎 BIZDA NIMALAR BOR

━━━━━━━━━━━━━━━━━━━━━━

Kategoriyani tanlang:`,
        Markup.inlineKeyboard(buttons)
    );
});

bot.action("user_main_back", async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    clearState(ctx);

    return ctx.reply(
        "🏠 ASOSIY MENYU",
        userMainKeyboard()
    );
});

// ======================================================
// ORDER START
// ======================================================

bot.action(/^order_product_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const productId = Number(ctx.match[1]);

    const product = getProduct(productId);

    if (!product || !product.is_active) {
        return ctx.reply("❌ Mahsulot topilmadi.");
    }

    setState(ctx, "USER_ORDER_MANAGER", {
        productId,
        categoryId: product.category_id,
        productName: product.name,
        model: product.model
    });

    return ctx.reply(
        `🛒 OPTOM ZAKAZ BERISH

━━━━━━━━━━━━━━━━━━━━━━

👔 ${product.name}
🏷 ${product.model || "—"}

👤 MAS’UL SHAXS

Ism va familiyangizni kiriting:`,
        backKeyboard()
    );
});

// ======================================================
// USER ORDER FSM
// ======================================================

async function processUserOrderText(ctx, text) {
    const state = getState(ctx);
    const data = getStateData(ctx);

    if (!state || !state.startsWith("USER_ORDER_")) {
        return false;
    }

    if (isBlocked(ctx)) {
        await replyBlocked(ctx);
        return true;
    }

    if (state === "USER_ORDER_MANAGER") {
        if (text.length < 2) {
            await ctx.reply("⚠️ Ism va familiyangizni to‘g‘ri kiriting.");
            return true;
        }

        data.managerName = text;

        setState(ctx, "USER_ORDER_PHONE", data);

        await ctx.reply(
            `📞 TELEFON

Telefon raqamingizni yuboring:`,
            Markup.keyboard([
                [
                    Markup.button.contactRequest(
                        "📱 Telefon raqamimni yuborish"
                    )
                ],
                ["🔙 Orqaga", "❌ Bekor qilish"]
            ]).resize()
        );

        return true;
    }

    if (state === "USER_ORDER_QUANTITY") {
        const quantity = Number(text.replace(/[^\d]/g, ""));

        if (!quantity || quantity <= 0) {
            await ctx.reply("⚠️ Miqdorni faqat raqam bilan kiriting.");
            return true;
        }

        data.quantity = quantity;

        setState(ctx, "USER_ORDER_SIZES", data);

        await ctx.reply(
            `📏 RAZMER

Qaysi razmerlar kerakligini yozing:

Masalan:
28, 30, 32, 34`,
            backKeyboard()
        );

        return true;
    }

    if (state === "USER_ORDER_SIZES") {
        if (text.length < 1) {
            await ctx.reply("⚠️ Razmerlarni kiriting.");
            return true;
        }

        data.sizes = text;

        setState(ctx, "USER_ORDER_REGION", data);

        await ctx.reply(
            `📍 HUDUD

Qaysi viloyat yoki shahardansiz?`,
            backKeyboard()
        );

        return true;
    }

    if (state === "USER_ORDER_REGION") {
        data.region = text;

        setState(ctx, "USER_ORDER_COMMENT", data);

        await ctx.reply(
            `📝 IZOH

Qo‘shimcha izoh yozing.

Izoh bo‘lmasa:
Yo‘q`,
            backKeyboard()
        );

        return true;
    }

    if (state === "USER_ORDER_COMMENT") {
        data.comment = text;

        const product = getProduct(data.productId);

        if (!product) {
            clearState(ctx);
            await ctx.reply(
                "❌ Mahsulot topilmadi.",
                userMainKeyboard()
            );
            return true;
        }

        const preview = `📦 ZAKAZNI TEKSHIRISH

━━━━━━━━━━━━━━━━━━━━━━

👔 Mahsulot: ${product.name}
🏷 Model: ${product.model || "—"}

👤 Mas’ul shaxs: ${data.managerName}
📞 Telefon: ${data.phone}

📦 Miqdor: ${data.quantity} dona
📏 Razmer: ${data.sizes}
📍 Hudud: ${data.region}

📝 Izoh:
${data.comment || "Yo‘q"}

━━━━━━━━━━━━━━━━━━━━━━

Zakazni tasdiqlaysizmi?`;

        setState(ctx, "USER_ORDER_CONFIRM", data);

        await ctx.reply(
            preview,
            Markup.inlineKeyboard([
                [
                    Markup.button.callback(
                        "✅ ZAKAZNI TASDIQLASH",
                        "user_order_confirm"
                    )
                ],
                [
                    Markup.button.callback(
                        "❌ BEKOR QILISH",
                        "user_order_cancel"
                    )
                ]
            ])
        );

        return true;
    }

    return false;
}

// ======================================================
// ORDER CONTACT
// ======================================================

bot.on("contact", async (ctx, next) => {
    const state = getState(ctx);

    if (state !== "USER_ORDER_PHONE") {
        return next();
    }

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const contact = ctx.message.contact;

    if (Number(contact.user_id) !== Number(ctx.from.id)) {
        return ctx.reply(
            "⚠️ Iltimos, o‘zingizning telefon raqamingizni yuboring."
        );
    }

    const data = getStateData(ctx);

    data.phone = contact.phone_number;

    db.prepare(`
        UPDATE users
        SET phone = ?, updated_at = CURRENT_TIMESTAMP
        WHERE telegram_id = ?
    `).run(
        contact.phone_number,
        ctx.from.id
    );

    setState(ctx, "USER_ORDER_QUANTITY", data);

    return ctx.reply(
        `📦 MIQDOR

Necha dona zakaz qilmoqchisiz?`,
        backKeyboard()
    );
});

// ======================================================
// ORDER CONFIRM
// ======================================================

bot.action("user_order_confirm", async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const state = getState(ctx);

    if (state !== "USER_ORDER_CONFIRM") {
        return ctx.reply("❌ Zakaz sessiyasi topilmadi.");
    }

    const data = getStateData(ctx);

    const product = getProduct(data.productId);

    if (!product) {
        clearState(ctx);
        return ctx.reply(
            "❌ Mahsulot topilmadi.",
            userMainKeyboard()
        );
    }

    const user = getUser(ctx.from.id);

    const result = db.prepare(`
        INSERT INTO orders
        (
            user_id,
            product_id,
            manager_name,
            phone,
            quantity,
            sizes,
            region,
            comment,
            status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new')
    `).run(
        user.id,
        product.id,
        data.managerName,
        data.phone,
        data.quantity,
        data.sizes,
        data.region,
        data.comment
    );

    const orderId = result.lastInsertRowid;

    clearState(ctx);

    await ctx.reply(
        `✅ ZAKAZ MUVAFFAQIYATLI QABUL QILINDI

━━━━━━━━━━━━━━━━━━━━━━

🆔 Zakaz #${orderId}

👔 ${product.name}
🏷 Model: ${product.model || "—"}

📦 Miqdor: ${data.quantity} dona
📏 Razmer: ${data.sizes}
📍 Hudud: ${data.region}

📊 Status: 🆕 Yangi

Tez orada menejerimiz siz bilan bog‘lanadi.`,
        userMainKeyboard()
    );

    const adminText = `🚨 YANGI ZAKAZ

━━━━━━━━━━━━━━━━━━━━━━

🆔 Zakaz #${orderId}

👤 Mijoz: ${data.managerName}
📞 Telefon: ${data.phone}
🆔 Telegram ID: ${ctx.from.id}

👔 Mahsulot: ${product.name}
🏷 Model: ${product.model || "—"}

📦 Miqdor: ${data.quantity} dona
📏 Razmer: ${data.sizes}
📍 Hudud: ${data.region}

📝 Izoh:
${data.comment || "Yo‘q"}

━━━━━━━━━━━━━━━━━━━━━━`;

    for (const adminId of ADMIN_IDS) {
        try {
            await bot.telegram.sendMessage(
                adminId,
                adminText,
                Markup.inlineKeyboard([
                    [
                        Markup.button.callback(
                            "🔄 Ko‘rib chiqilmoqda",
                            `order_status_${orderId}_processing`
                        )
                    ],
                    [
                        Markup.button.callback(
                            "✅ Tasdiqlash",
                            `order_status_${orderId}_confirmed`
                        ),
                        Markup.button.callback(
                            "❌ Bekor qilish",
                            `order_status_${orderId}_cancelled`
                        )
                    ]
                ])
            );
        } catch (error) {
            console.error(
                `Admin ${adminId} ga zakaz yuborilmadi:`,
                error.message
            );
        }
    }
});

bot.action("user_order_cancel", async (ctx) => {
    await safeAnswer(ctx);

    ensureUser(ctx);

    clearState(ctx);

    if (isAdmin(ctx.from.id)) {
        return ctx.reply(
            "⚙️ A-FARID ADMIN PANEL",
            adminKeyboard()
        );
    }

    return ctx.reply(
        "❌ Zakaz bekor qilindi.",
        userMainKeyboard()
    );
});

// ======================================================
// MY ORDERS
// ======================================================

bot.hears("📦 Mening Zakazlarim", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    clearState(ctx);

    const user = getUser(ctx.from.id);

    const orders = db.prepare(`
        SELECT
            o.*,
            p.name AS product_name,
            p.model
        FROM orders o
        JOIN products p ON p.id = o.product_id
        WHERE o.user_id = ?
        ORDER BY o.id DESC
    `).all(user.id);

    if (orders.length === 0) {
        return ctx.reply(
            `📦 MENING ZAKAZLARIM

━━━━━━━━━━━━━━━━━━━━━━

Sizda hozircha zakazlar mavjud emas.`,
            userMainKeyboard()
        );
    }

    for (const order of orders.slice(0, 20)) {
        await ctx.reply(
            formatOrder(order)
        );
    }

    return ctx.reply(
        "🏠 Asosiy menyu",
        userMainKeyboard()
    );
});

// ======================================================
// COMPLAINT START
// ======================================================

bot.hears("📝 Shikoyat qoldirish", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    setState(ctx, "USER_COMPLAINT_MESSAGE");

    return ctx.reply(
        `📝 SHIKOYAT QOLDIRISH

━━━━━━━━━━━━━━━━━━━━━━

Shikoyatingizni yozing:`,
        backKeyboard()
    );
});

// ======================================================
// COMPLAINT FSM
// ======================================================

async function processComplaintText(ctx, text) {
    const state = getState(ctx);
    const data = getStateData(ctx);

    if (!state || !state.startsWith("USER_COMPLAINT_")) {
        return false;
    }

    if (isBlocked(ctx)) {
        await replyBlocked(ctx);
        return true;
    }

    if (state === "USER_COMPLAINT_MESSAGE") {
        data.message = text;

        setState(ctx, "USER_COMPLAINT_PHONE", data);

        await ctx.reply(
            `📞 TELEFON RAQAMINGIZNI YUBORING`,
            Markup.keyboard([
                [
                    Markup.button.contactRequest(
                        "📱 Telefon raqamimni yuborish"
                    )
                ],
                ["🔙 Orqaga", "❌ Bekor qilish"]
            ]).resize()
        );

        return true;
    }

    if (state === "USER_COMPLAINT_STORE") {
        data.storeName = text;

        const user = getUser(ctx.from.id);

        const result = db.prepare(`
            INSERT INTO complaints
            (
                user_id,
                message,
                phone,
                store_name,
                status
            )
            VALUES (?, ?, ?, ?, 'new')
        `).run(
            user.id,
            data.message,
            data.phone,
            data.storeName
        );

        const complaintId = result.lastInsertRowid;

        clearState(ctx);

        await ctx.reply(
            `✅ SHIKOYATINGIZ QABUL QILINDI

🆔 Shikoyat #${complaintId}

Administratorlarimiz ko‘rib chiqadi.`,
            userMainKeyboard()
        );

        const adminText = `📝 YANGI SHIKOYAT

━━━━━━━━━━━━━━━━━━━━━━

🆔 Shikoyat #${complaintId}

👤 Mijoz: ${ctx.from.first_name || "—"}
🆔 Telegram ID: ${ctx.from.id}

📞 Telefon: ${data.phone}
🏪 Do‘kon: ${data.storeName}

📝 Shikoyat:
${data.message}

━━━━━━━━━━━━━━━━━━━━━━`;

        for (const adminId of ADMIN_IDS) {
            try {
                await bot.telegram.sendMessage(
                    adminId,
                    adminText
                );
            } catch (error) {
                console.error(
                    `Admin ${adminId} ga shikoyat yuborilmadi:`,
                    error.message
                );
            }
        }

        return true;
    }

    return false;
}

// Complaint contact
bot.on("contact", async (ctx, next) => {
    const state = getState(ctx);

    if (state !== "USER_COMPLAINT_PHONE") {
        return next();
    }

    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    const contact = ctx.message.contact;

    if (Number(contact.user_id) !== Number(ctx.from.id)) {
        return ctx.reply(
            "⚠️ Iltimos, o‘zingizning telefon raqamingizni yuboring."
        );
    }

    const data = getStateData(ctx);

    data.phone = contact.phone_number;

    db.prepare(`
        UPDATE users
        SET phone = ?, updated_at = CURRENT_TIMESTAMP
        WHERE telegram_id = ?
    `).run(
        contact.phone_number,
        ctx.from.id
    );

    setState(ctx, "USER_COMPLAINT_STORE", data);

    return ctx.reply(
        `🏪 DO‘KON NOMI

Do‘kon nomini kiriting:`,
        backKeyboard()
    );
});

// ======================================================
// INFO MENUS
// ======================================================

bot.hears("🏢 Fabrika Haqida", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    return ctx.reply(
        `🏢 FABRIKA HAQIDA

━━━━━━━━━━━━━━━━━━━━━━

🏛 A-FARID STYLE TURKEY

AFARID | 1998-yildan beri

Premium sifat.
Mukammal uslub.

👦 1–16 yoshdagi bolalar uchun
premium klassik kiyimlar.

📦 Faqat optom savdo.`,
        userMainKeyboard()
    );
});

bot.hears("📰 Kunlik Yangiliklar", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    return ctx.reply(
        `📰 KUNLIK YANGILIKLAR

━━━━━━━━━━━━━━━━━━━━━━

Yangiliklar va yangi mahsulotlar
tez orada shu bo‘limda e’lon qilinadi.`,
        userMainKeyboard()
    );
});

bot.hears("📞 Biz bilan Bog‘lanish", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    return ctx.reply(
        `📞 BIZ BILAN BOG‘LANISH

━━━━━━━━━━━━━━━━━━━━━━

☎️ Telefon raqamlarimiz:

📞 +998 90 798 74 74
📞 +998 91 354 61 61
📞 +998 91 052 74 74
📞 +998 91 341 74 74`,
        Markup.inlineKeyboard([
            [
                Markup.button.url(
                    "💬 Telegram",
                    "https://t.me/afarid_official"
                )
            ],
            [
                Markup.button.callback(
                    "🔙 Orqaga",
                    "user_main_back"
                )
            ]
        ])
    );
});

bot.hears("🌐 Rasmiy Tarmoqlar", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    return ctx.reply(
        `🌐 RASMIY TARMOQLAR

━━━━━━━━━━━━━━━━━━━━━━

A-FARID STYLE TURKEY rasmiy sahifalari:`,
        Markup.inlineKeyboard([
            [
                Markup.button.url(
                    "💬 Telegram",
                    "https://t.me/afarid_official"
                )
            ],
            [
                Markup.button.url(
                    "📸 Instagram",
                    "https://instagram.com/"
                )
            ],
            [
                Markup.button.url(
                    "▶️ YouTube",
                    "https://youtube.com/"
                )
            ],
            [
                Markup.button.url(
                    "🛒 Online do‘kon",
                    "https://afarid.uz/"
                )
            ],
            [
                Markup.button.callback(
                    "🔙 Orqaga",
                    "user_main_back"
                )
            ]
        ])
    );
});

bot.hears("🏬 Toshkent Do‘koni", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    return ctx.reply(
        `🏬 TOSHKENT DO‘KONI

━━━━━━━━━━━━━━━━━━━━━━

📞 Telefon: +998 90 798 74 74
👤 Telegram: @afarid_official

📍 Manzil:
Toshkent shahri,
Abu Saxiy savdo markazi,
Gipermarketi,
3-etaj, 318-do‘kon

🕐 Ish vaqti: 03:00 — 17:00
📅 Seshanba — Yakshanba
🔴 Dam olish: Dushanba`,
        userMainKeyboard()
    );
});

bot.hears("🏭 Namangan Fabrika", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    return ctx.reply(
        `🏭 NAMANGAN FABRIKA

━━━━━━━━━━━━━━━━━━━━━━

📍 Namangan shahri,
Sanoatchi ko‘chasi, 3-uy.

📞 +998 91 341 74 74
📞 +998 91 354 61 61

🕐 08:00 — 17:00
📅 Dushanba — Yakshanba
🔴 Dam olish: Seshanba`,
        userMainKeyboard()
    );
});

// ======================================================
// ADMIN — USERS
// ======================================================

bot.hears("👥 Foydalanuvchilar", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    setState(ctx, "ADMIN_USERS", {
        page: 0
    });

    return showAdminUsers(ctx, 0);
});

async function showAdminUsers(ctx, page = 0) {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const limit = 8;
    const offset = page * limit;

    const users = db.prepare(`
        SELECT *
        FROM users
        ORDER BY id DESC
        LIMIT ? OFFSET ?
    `).all(limit, offset);

    const total = db
        .prepare("SELECT COUNT(*) AS count FROM users")
        .get().count;

    if (users.length === 0) {
        return ctx.reply(
            "👥 Foydalanuvchilar topilmadi.",
            adminBackKeyboard()
        );
    }

    for (const user of users) {
        const status = user.is_blocked
            ? "🚫 Bloklangan"
            : "🟢 Aktiv";

        const text = `👤 FOYDALANUVCHI

━━━━━━━━━━━━━━━━━━━━━━

👤 Ism: ${user.first_name || "—"} ${user.last_name || ""}
🔗 Username: ${user.username ? "@" + user.username : "—"}
🆔 Telegram ID: ${user.telegram_id}
📞 Telefon: ${user.phone || "—"}
🕐 Ro‘yxatdan o‘tgan: ${user.created_at}
📊 Status: ${status}`;

        const buttons = [];

        if (user.is_blocked) {
            buttons.push([
                Markup.button.callback(
                    "🔓 BLOKDAN CHIQARISH",
                    `unblock_user_${user.telegram_id}`
                )
            ]);
        } else {
            buttons.push([
                Markup.button.callback(
                    "🚫 BLOCK",
                    `block_user_${user.telegram_id}`
                )
            ]);
        }

        await ctx.reply(
            text,
            Markup.inlineKeyboard(buttons)
        );
    }

    const nav = [];

    if (page > 0) {
        nav.push(
            Markup.button.callback(
                "⬅️ Oldingi",
                `admin_users_page_${page - 1}`
            )
        );
    }

    if (offset + users.length < total) {
        nav.push(
            Markup.button.callback(
                "Keyingi ➡️",
                `admin_users_page_${page + 1}`
            )
        );
    }

    if (nav.length) {
        await ctx.reply(
            `📄 Sahifa: ${page + 1}`,
            Markup.inlineKeyboard([nav])
        );
    }

    return ctx.reply(
        "⚙️ Admin panelga qaytish:",
        adminBackKeyboard()
    );
}

bot.action(/^admin_users_page_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    return showAdminUsers(ctx, Number(ctx.match[1]));
});

// ======================================================
// BLOCK
// ======================================================

bot.action(/^block_user_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const telegramId = Number(ctx.match[1]);

    if (isAdmin(telegramId)) {
        return ctx.reply("❌ Adminni bloklash mumkin emas.");
    }

    const user = getUser(telegramId);

    if (!user) {
        return ctx.reply("❌ Foydalanuvchi topilmadi.");
    }

    db.prepare(`
        UPDATE users
        SET is_blocked = 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE telegram_id = ?
    `).run(telegramId);

    await ctx.reply(
        `🚫 FOYDALANUVCHI BLOKLANDI

🆔 Telegram ID: ${telegramId}`
    );

    try {
        await bot.telegram.sendMessage(
            telegramId,
            blockedMessage()
        );
    } catch (_) {}

    return;
});

bot.action(/^unblock_user_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const telegramId = Number(ctx.match[1]);

    db.prepare(`
        UPDATE users
        SET is_blocked = 0,
            updated_at = CURRENT_TIMESTAMP
        WHERE telegram_id = ?
    `).run(telegramId);

    await ctx.reply(
        `🔓 FOYDALANUVCHI BLOKDAN CHIQARILDI

🆔 Telegram ID: ${telegramId}`
    );
});

// ======================================================
// BLOCKED USERS
// ======================================================

bot.hears("🚫 Bloklanganlar", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    const users = db.prepare(`
        SELECT *
        FROM users
        WHERE is_blocked = 1
        ORDER BY id DESC
    `).all();

    if (users.length === 0) {
        return ctx.reply(
            `🚫 BLOKLANGANLAR

Hozircha bloklangan foydalanuvchi yo‘q.`,
            adminBackKeyboard()
        );
    }

    for (const user of users.slice(0, 50)) {
        await ctx.reply(
            `🚫 ${user.first_name || "Noma’lum"}

🆔 ${user.telegram_id}
📞 ${user.phone || "—"}`,
            Markup.inlineKeyboard([
                [
                    Markup.button.callback(
                        "🔓 BLOKDAN CHIQARISH",
                        `unblock_user_${user.telegram_id}`
                    )
                ]
            ])
        );
    }

    return ctx.reply(
        "⚙️ Admin panel:",
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN ADD PRODUCT
// ======================================================

bot.hears("➕ Yangi Tovar Qo‘shish", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    const categories = db.prepare(`
        SELECT *
        FROM categories
        WHERE is_active = 1
        ORDER BY id ASC
    `).all();

    const buttons = categories.map((category) => [
        Markup.button.callback(
            `${category.emoji} ${category.name}`,
            `admin_add_cat_${category.id}`
        )
    ]);

    buttons.push([
        Markup.button.callback(
            "❌ Bekor qilish",
            "admin_add_cancel"
        )
    ]);

    setState(ctx, "ADMIN_PRODUCT_CATEGORY");

    return ctx.reply(
        `➕ YANGI TOVAR QO‘SHISH

━━━━━━━━━━━━━━━━━━━━━━

📂 KATEGORIYA TANLANG`,
        Markup.inlineKeyboard(buttons)
    );
});

// ======================================================
// ADMIN CATEGORY
// ======================================================

bot.action(/^admin_add_cat_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const categoryId = Number(ctx.match[1]);
    const category = getCategory(categoryId);

    if (!category || !category.is_active) {
        return ctx.reply("❌ Kategoriya topilmadi.");
    }

    setState(ctx, "ADMIN_PRODUCT_NAME", {
        categoryId
    });

    return ctx.reply(
        `✍️ MAHSULOT NOMI

Mahsulot nomini kiriting:`,
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN PRODUCT FSM TEXT
// ======================================================

async function processAdminProductText(ctx, text) {
    if (!adminOnly(ctx)) {
        return false;
    }

    const state = getState(ctx);
    const data = getStateData(ctx);

    if (!state || !state.startsWith("ADMIN_PRODUCT_")) {
        return false;
    }

    if (state === "ADMIN_PRODUCT_NAME") {
        if (text.length < 2) {
            await ctx.reply("⚠️ Mahsulot nomini to‘g‘ri kiriting.");
            return true;
        }

        data.name = text;

        setState(ctx, "ADMIN_PRODUCT_MODEL", data);

        await ctx.reply(
            `🏷 MODEL

Model raqamini kiriting:`,
            adminBackKeyboard()
        );

        return true;
    }

    if (state === "ADMIN_PRODUCT_MODEL") {
        data.model = text;

        setState(ctx, "ADMIN_PRODUCT_PRICE", data);

        await ctx.reply(
            `💰 NARX

Optom narxini kiriting:`,
            adminBackKeyboard()
        );

        return true;
    }

    if (state === "ADMIN_PRODUCT_PRICE") {
        if (text.length < 1) {
            await ctx.reply("⚠️ Narxni kiriting.");
            return true;
        }

        data.price = text;

        setState(ctx, "ADMIN_PRODUCT_AGE", data);

        await ctx.reply(
            `👦 YOSH

Yosh oralig‘ini kiriting:

Masalan:
3–5 yosh
6–8 yosh`,
            adminBackKeyboard()
        );

        return true;
    }

    if (state === "ADMIN_PRODUCT_AGE") {
        data.age = text;

        setState(ctx, "ADMIN_PRODUCT_SIZES", data);

        await ctx.reply(
            `📏 RAZMER

Razmerlarni kiriting:

Masalan:
28, 30, 32, 34`,
            adminBackKeyboard()
        );

        return true;
    }

    if (state === "ADMIN_PRODUCT_SIZES") {
        data.sizes = text;

        setState(ctx, "ADMIN_PRODUCT_PHOTO", data);

        await ctx.reply(
            `📸 MAHSULOT RASMI

Mahsulot rasmini yuboring:

Faqat rasm yuboring.`,
            adminBackKeyboard()
        );

        return true;
    }

    if (state === "ADMIN_PRODUCT_DESCRIPTION") {
        data.description = text;

        return sendAdminProductPreview(ctx);
    }

    return false;
}

// ======================================================
// ADMIN PHOTO
// ======================================================

bot.on("photo", async (ctx, next) => {
    const state = getState(ctx);

    if (state !== "ADMIN_PRODUCT_PHOTO") {
        return next();
    }

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const photos = ctx.message.photo;

    if (!photos || photos.length === 0) {
        return ctx.reply("❌ Rasm olinmadi.");
    }

    const largestPhoto = photos[photos.length - 1];

    const data = getStateData(ctx);

    data.photoFileId = largestPhoto.file_id;

    setState(ctx, "ADMIN_PRODUCT_DESCRIPTION", data);

    return ctx.reply(
        `📝 TAVSIF

Mahsulot haqida ma’lumot kiriting:`,
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN PRODUCT PREVIEW
// ======================================================

async function sendAdminProductPreview(ctx) {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const data = getStateData(ctx);

    const category = getCategory(data.categoryId);

    const text = `✨ A-FARID STYLE TURKEY

━━━━━━━━━━━━━━━━━━━━━━

👔 Mahsulot: ${data.name}
🏷 Model: ${data.model || "—"}
👦 Yosh: ${data.age || "—"}
📏 Razmer: ${data.sizes || "—"}
💰 Optom narxi: ${data.price || "—"}

📝 Tavsif:
${data.description || "—"}

━━━━━━━━━━━━━━━━━━━━━━

📂 Kategoriya:
${category ? category.emoji + " " + category.name : "—"}

Saqlaysizmi?`;

    setState(ctx, "ADMIN_PRODUCT_PREVIEW", data);

    if (data.photoFileId) {
        try {
            return await ctx.replyWithPhoto(
                data.photoFileId,
                {
                    caption: text,
                    ...Markup.inlineKeyboard([
                        [
                            Markup.button.callback(
                                "✅ SAQLASH",
                                "admin_product_save"
                            )
                        ],
                        [
                            Markup.button.callback(
                                "✏️ O‘ZGARTIRISH",
                                "admin_product_edit"
                            )
                        ],
                        [
                            Markup.button.callback(
                                "❌ BEKOR QILISH",
                                "admin_add_cancel"
                            )
                        ]
                    ])
                }
            );
        } catch (_) {}
    }

    return ctx.reply(
        text,
        Markup.inlineKeyboard([
            [
                Markup.button.callback(
                    "✅ SAQLASH",
                    "admin_product_save"
                )
            ],
            [
                Markup.button.callback(
                    "✏️ O‘ZGARTIRISH",
                    "admin_product_edit"
                )
            ],
            [
                Markup.button.callback(
                    "❌ BEKOR QILISH",
                    "admin_add_cancel"
                )
            ]
        ])
    );
}

// ======================================================
// ADMIN SAVE PRODUCT
// ======================================================

bot.action("admin_product_save", async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const state = getState(ctx);

    if (state !== "ADMIN_PRODUCT_PREVIEW") {
        return ctx.reply("❌ Mahsulot saqlash sessiyasi topilmadi.");
    }

    const data = getStateData(ctx);

    if (!data.categoryId || !data.name) {
        return ctx.reply(
            "❌ Mahsulot ma’lumotlari to‘liq emas."
        );
    }

    const result = db.prepare(`
        INSERT INTO products
        (
            category_id,
            name,
            model,
            price,
            age,
            sizes,
            photo_file_id,
            description,
            is_active
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
        data.categoryId,
        data.name,
        data.model || "",
        data.price || "",
        data.age || "",
        data.sizes || "",
        data.photoFileId || "",
        data.description || ""
    );

    const productId = result.lastInsertRowid;

    clearState(ctx);

    return ctx.reply(
        `✅ MAHSULOT MUVAFFAQIYATLI SAQLANDI

━━━━━━━━━━━━━━━━━━━━━━

🆔 ID: ${productId}
👔 Nomi: ${data.name}
🏷 Model: ${data.model || "—"}

━━━━━━━━━━━━━━━━━━━━━━`,
        adminKeyboard()
    );
});

// ======================================================
// ADMIN PRODUCT EDIT START
// ======================================================

bot.action("admin_product_edit", async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const data = getStateData(ctx);

    setState(ctx, "ADMIN_PRODUCT_NAME", data);

    return ctx.reply(
        `✏️ MAHSULOTNI TAHRIRLASH

Yangi mahsulot nomini kiriting:`,
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN ADD CANCEL
// ======================================================

bot.action("admin_add_cancel", async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    return ctx.reply(
        `❌ Mahsulot qo‘shish bekor qilindi.

⚙️ ADMIN PANEL`,
        adminKeyboard()
    );
});

// ======================================================
// ADMIN PRODUCTS
// ======================================================

bot.hears("🛍 Tovarlarni Boshqarish", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    const products = db.prepare(`
        SELECT
            p.*,
            c.name AS category_name,
            c.emoji AS category_emoji
        FROM products p
        JOIN categories c ON c.id = p.category_id
        ORDER BY p.id DESC
    `).all();

    if (products.length === 0) {
        return ctx.reply(
            `🛍 TOVARLARNI BOSHQARISH

📭 Hozircha mahsulot mavjud emas.

➕ Yangi tovar qo‘shishingiz mumkin.`,
            adminBackKeyboard()
        );
    }

    for (const product of products.slice(0, 50)) {
        const status = product.is_active
            ? "🟢 Aktiv"
            : "🔴 Deaktiv";

        await ctx.reply(
            `🛍 MAHSULOT #${product.id}

👔 ${product.name}
🏷 Model: ${product.model || "—"}
📂 ${product.category_emoji} ${product.category_name}
💰 ${product.price || "—"}
📊 ${status}`,
            Markup.inlineKeyboard([
                [
                    Markup.button.callback(
                        "✏️ Tahrirlash",
                        `admin_edit_product_${product.id}`
                    )
                ],
                [
                    Markup.button.callback(
                        "🗑 O‘chirish",
                        `admin_delete_product_${product.id}`
                    )
                ],
                [
                    Markup.button.callback(
                        product.is_active
                            ? "🔴 Deaktiv qilish"
                            : "🟢 Aktiv qilish",
                        `admin_toggle_product_${product.id}`
                    )
                ]
            ])
        );
    }

    return ctx.reply(
        "⚙️ Admin panel:",
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN TOGGLE PRODUCT
// ======================================================

bot.action(/^admin_toggle_product_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const id = Number(ctx.match[1]);

    const product = db.prepare(
        "SELECT * FROM products WHERE id = ?"
    ).get(id);

    if (!product) {
        return ctx.reply("❌ Mahsulot topilmadi.");
    }

    const newStatus = product.is_active ? 0 : 1;

    db.prepare(`
        UPDATE products
        SET is_active = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(newStatus, id);

    return ctx.reply(
        newStatus
            ? `🟢 Mahsulot #${id} aktivlashtirildi.`
            : `🔴 Mahsulot #${id} deaktiv qilindi.`
    );
});

// ======================================================
// ADMIN DELETE PRODUCT
// ======================================================

bot.action(/^admin_delete_product_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const id = Number(ctx.match[1]);

    const product = getProduct(id);

    if (!product) {
        return ctx.reply("❌ Mahsulot topilmadi.");
    }

    return ctx.reply(
        `⚠️ MAHSULOTNI O‘CHIRISH

🆔 ID: ${id}
👔 ${product.name}

Haqiqatan o‘chirmoqchimisiz?`,
        Markup.inlineKeyboard([
            [
                Markup.button.callback(
                    "🗑 HA, O‘CHIRISH",
                    `admin_confirm_delete_${id}`
                )
            ],
            [
                Markup.button.callback(
                    "❌ Yo‘q",
                    "admin_delete_cancel"
                )
            ]
        ])
    );
});

bot.action(/^admin_confirm_delete_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const id = Number(ctx.match[1]);

    db.prepare(
        "DELETE FROM products WHERE id = ?"
    ).run(id);

    return ctx.reply(
        `✅ Mahsulot #${id} o‘chirildi.`
    );
});

bot.action("admin_delete_cancel", async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    return ctx.reply("❌ O‘chirish bekor qilindi.");
});

// ======================================================
// ADMIN EDIT PRODUCT
// ======================================================

bot.action(/^admin_edit_product_(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);

    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    const id = Number(ctx.match[1]);

    const product = getProduct(id);

    if (!product) {
        return ctx.reply("❌ Mahsulot topilmadi.");
    }

    setState(ctx, "ADMIN_EDIT_PRODUCT_NAME", {
        productId: id
    });

    return ctx.reply(
        `✏️ MAHSULOT TAHRIRLASH

🆔 ID: ${id}
👔 Hozirgi nom: ${product.name}

Yangi nomni kiriting:`,
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN CATEGORIES
// ======================================================

bot.hears("📂 Kategoriyalar", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    const categories = db.prepare(`
        SELECT
            c.*,
            COUNT(p.id) AS product_count
        FROM categories c
        LEFT JOIN products p
            ON p.category_id = c.id
        GROUP BY c.id
        ORDER BY c.id ASC
    `).all();

    let text = `📂 KATEGORIYALAR

━━━━━━━━━━━━━━━━━━━━━━
`;

    for (const category of categories) {
        text += `
${category.emoji} ${category.name}
🆔 ID: ${category.id}
🛍 Mahsulotlar: ${category.product_count}
📊 ${category.is_active ? "🟢 Aktiv" : "🔴 Deaktiv"}

`;
    }

    return ctx.reply(
        text,
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN ORDERS
// ======================================================

bot.hears("📦 Zakazlar", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    const orders = db.prepare(`
        SELECT
            o.*,
            p.name AS product_name,
            p.model,
            u.telegram_id
        FROM orders o
        JOIN products p ON p.id = o.product_id
        JOIN users u ON u.id = o.user_id
        ORDER BY o.id DESC
        LIMIT 50
    `).all();

    if (orders.length === 0) {
        return ctx.reply(
            `📦 ZAKAZLAR

📭 Hozircha zakaz mavjud emas.`,
            adminBackKeyboard()
        );
    }

    for (const order of orders) {
        await ctx.reply(
            formatOrder(order),
            Markup.inlineKeyboard([
                [
                    Markup.button.callback(
                        "🔄 Ko‘rib chiqilmoqda",
                        `order_status_${order.id}_processing`
                    )
                ],
                [
                    Markup.button.callback(
                        "✅ Tasdiqlash",
                        `order_status_${order.id}_confirmed`
                    ),
                    Markup.button.callback(
                        "❌ Bekor qilish",
                        `order_status_${order.id}_cancelled`
                    )
                ]
            ])
        );
    }

    return ctx.reply(
        "⚙️ Admin panel:",
        adminBackKeyboard()
    );
});

// ======================================================
// ORDER STATUS
// ======================================================

bot.action(
    /^order_status_(\d+)_(processing|confirmed|cancelled)$/,
    async (ctx) => {
        await safeAnswer(ctx);

        if (!adminOnly(ctx)) {
            return ctx.reply("❌ Sizda admin huquqi yo‘q.");
        }

        const orderId = Number(ctx.match[1]);
        const status = ctx.match[2];

        const order = db.prepare(`
            SELECT
                o.*,
                p.name AS product_name,
                p.model,
                u.telegram_id
            FROM orders o
            JOIN products p ON p.id = o.product_id
            JOIN users u ON u.id = o.user_id
            WHERE o.id = ?
        `).get(orderId);

        if (!order) {
            return ctx.reply("❌ Zakaz topilmadi.");
        }

        db.prepare(`
            UPDATE orders
            SET status = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(status, orderId);

        const statusMessage = `📦 ZAKAZ #${orderId}

Zakazingiz holati yangilandi:

📊 ${statusText(status)}

👔 ${order.product_name}
🏷 Model: ${order.model || "—"}

Rahmat. A-FARID STYLE TURKEY.`;

        try {
            await bot.telegram.sendMessage(
                order.telegram_id,
                statusMessage
            );
        } catch (error) {
            console.error(
                "Userga status yuborilmadi:",
                error.message
            );
        }

        return ctx.reply(
            `✅ Zakaz #${orderId}

Yangi status:
${statusText(status)}`
        );
    }
);

// ======================================================
// ADMIN COMPLAINTS
// ======================================================

bot.hears("📝 Shikoyatlar", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    const complaints = db.prepare(`
        SELECT
            c.*,
            u.telegram_id,
            u.first_name,
            u.last_name
        FROM complaints c
        JOIN users u ON u.id = c.user_id
        ORDER BY c.id DESC
        LIMIT 50
    `).all();

    if (complaints.length === 0) {
        return ctx.reply(
            `📝 SHIKOYATLAR

📭 Hozircha shikoyatlar mavjud emas.`,
            adminBackKeyboard()
        );
    }

    for (const complaint of complaints) {
        await ctx.reply(
            `📝 SHIKOYAT #${complaint.id}

━━━━━━━━━━━━━━━━━━━━━━

👤 Mijoz:
${complaint.first_name || ""} ${complaint.last_name || ""}

🆔 Telegram ID: ${complaint.telegram_id}
📞 Telefon: ${complaint.phone || "—"}
🏪 Do‘kon: ${complaint.store_name || "—"}

📝 Shikoyat:
${complaint.message}

📊 Status: ${complaint.status}
🕐 Sana: ${complaint.created_at}`,
            adminBackKeyboard()
        );
    }
});

// ======================================================
// STATISTICS
// ======================================================

bot.hears("📊 Statistika", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    clearState(ctx);

    const totalUsers = db
        .prepare("SELECT COUNT(*) AS count FROM users")
        .get().count;

    const activeUsers = db
        .prepare("SELECT COUNT(*) AS count FROM users WHERE is_blocked = 0")
        .get().count;

    const blockedUsers = db
        .prepare("SELECT COUNT(*) AS count FROM users WHERE is_blocked = 1")
        .get().count;

    const totalProducts = db
        .prepare("SELECT COUNT(*) AS count FROM products")
        .get().count;

    const totalOrders = db
        .prepare("SELECT COUNT(*) AS count FROM orders")
        .get().count;

    const newOrders = db
        .prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'new'")
        .get().count;

    const processingOrders = db
        .prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'processing'")
        .get().count;

    const confirmedOrders = db
        .prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'confirmed'")
        .get().count;

    const cancelledOrders = db
        .prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'cancelled'")
        .get().count;

    const complaints = db
        .prepare("SELECT COUNT(*) AS count FROM complaints")
        .get().count;

    return ctx.reply(
        `📊 A-FARID STATISTIKA

━━━━━━━━━━━━━━━━━━━━━━

👥 Jami foydalanuvchilar: ${totalUsers}
🟢 Aktiv: ${activeUsers}
🚫 Bloklangan: ${blockedUsers}

🛍 Jami mahsulotlar: ${totalProducts}

📦 Jami zakazlar: ${totalOrders}

🆕 Yangi: ${newOrders}
🔄 Jarayonda: ${processingOrders}
✅ Tasdiqlangan: ${confirmedOrders}
❌ Bekor qilingan: ${cancelledOrders}

📝 Shikoyatlar: ${complaints}

━━━━━━━━━━━━━━━━━━━━━━`,
        adminBackKeyboard()
    );
});

// ======================================================
// BROADCAST
// ======================================================

bot.hears("📣 Barchaga Xabar Yuborish", async (ctx) => {
    if (!adminOnly(ctx)) {
        return ctx.reply("❌ Sizda admin huquqi yo‘q.");
    }

    setState(ctx, "ADMIN_BROADCAST");

    return ctx.reply(
        `📣 XABAR MATNINI YUBORING

━━━━━━━━━━━━━━━━━━━━━━

Admin yozgan xabar aktiv foydalanuvchilarga yuboriladi.

Xabarni yozing:`,
        adminBackKeyboard()
    );
});

// ======================================================
// ADMIN TEXT FSM
// ======================================================

async function processAdminText(ctx, text) {
    if (!adminOnly(ctx)) {
        return false;
    }

    const state = getState(ctx);

    if (!state) {
        return false;
    }

    if (state === "ADMIN_BROADCAST") {
        const users = db.prepare(`
            SELECT telegram_id
            FROM users
            WHERE is_blocked = 0
        `).all();

        let delivered = 0;
        let failed = 0;

        for (const user of users) {
            try {
                await bot.telegram.sendMessage(
                    user.telegram_id,
                    text
                );

                delivered++;
            } catch (_) {
                failed++;
            }
        }

        clearState(ctx);

        await ctx.reply(
            `📊 XABAR NATIJASI

━━━━━━━━━━━━━━━━━━━━━━

✅ Yetkazildi: ${delivered}
❌ Yetkazilmadi: ${failed}`,
            adminKeyboard()
        );

        return true;
    }

    if (state === "ADMIN_EDIT_PRODUCT_NAME") {
        const data = getStateData(ctx);

        const productId = Number(data.productId);

        db.prepare(`
            UPDATE products
            SET name = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(
            text,
            productId
        );

        clearState(ctx);

        await ctx.reply(
            `✅ Mahsulot nomi yangilandi.

🆔 ID: ${productId}
👔 Yangi nom: ${text}`,
            adminKeyboard()
        );

        return true;
    }

    if (state.startsWith("ADMIN_PRODUCT_")) {
        return processAdminProductText(ctx, text);
    }

    return false;
}

// ======================================================
// CENTRAL TEXT HANDLER
// ======================================================

bot.on("text", async (ctx, next) => {
    ensureUser(ctx);

    const text = ctx.message.text;

    // maxsus menu tugmalari
    if (
        text === "🔙 Orqaga" ||
        text === "❌ Bekor qilish" ||
        text === "🏠 Asosiy Menyu"
    ) {
        return next();
    }

    // Admin state
    if (adminOnly(ctx)) {
        const adminState = getState(ctx);

        if (
            adminState &&
            (
                adminState.startsWith("ADMIN_") ||
                adminState.startsWith("USER_ORDER_") ||
                adminState.startsWith("USER_COMPLAINT_")
            )
        ) {
            const handledAdmin = await processAdminText(ctx, text);

            if (handledAdmin) {
                return;
            }
        }
    }

    // Block
    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    // User order
    const orderHandled = await processUserOrderText(ctx, text);

    if (orderHandled) {
        return;
    }

    // User complaint
    const complaintHandled = await processComplaintText(ctx, text);

    if (complaintHandled) {
        return;
    }

    return next();
});

// ======================================================
// ADMIN MENU SECURITY FOR HEARS
// ======================================================

const adminMenuTexts = [
    "👥 Foydalanuvchilar",
    "🚫 Bloklanganlar",
    "📦 Zakazlar",
    "📝 Shikoyatlar",
    "➕ Yangi Tovar Qo‘shish",
    "🛍 Tovarlarni Boshqarish",
    "📂 Kategoriyalar",
    "📊 Statistika",
    "📣 Barchaga Xabar Yuborish"
];

// Agar admin tugmalarini oddiy user qo‘lda yuborsa,
// hech qanday admin funksiyasi ishlamaydi.
for (const adminText of adminMenuTexts) {
    bot.hears(adminText, async (ctx) => {
        if (!adminOnly(ctx)) {
            return ctx.reply("❌ Sizda admin huquqi yo‘q.");
        }
    });
}

// ======================================================
// UNKNOWN MESSAGE
// ======================================================

bot.on("message", async (ctx) => {
    ensureUser(ctx);

    if (isBlocked(ctx)) {
        return replyBlocked(ctx);
    }

    if (ctx.message?.text) {
        const text = ctx.message.text;

        if (text.startsWith("/")) {
            return;
        }

        const state = getState(ctx);

        if (state) {
            return;
        }

        return ctx.reply(
            `⚠️ Iltimos, menyudagi kerakli bo‘limni tanlang.`,
            isAdmin(ctx.from.id)
                ? adminKeyboard()
                : userMainKeyboard()
        );
    }
});

// ======================================================
// ERROR HANDLER
// ======================================================

bot.catch((error, ctx) => {
    console.error(
        "❌ BOT ERROR:",
        error
    );

    try {
        if (ctx?.chat?.id) {
            ctx.telegram.sendMessage(
                ctx.chat.id,
                "❌ Texnik xatolik yuz berdi. Iltimos, qaytadan urinib ko‘ring."
            );
        }
    } catch (_) {}
});

// ======================================================
// LAUNCH
// ======================================================

(async () => {
    try {
        await bot.telegram.getMe();

        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        console.log("🔥 A-FARID STYLE TURKEY BOT");
        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        console.log("✅ Bot ishga tushmoqda...");
        console.log(
            "👑 Adminlar:",
            ADMIN_IDS.join(", ")
        );
        console.log("🗄 Database: afarid.db");
        console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

        await bot.launch();

        console.log("✅ BOT ISHLADI!");
    } catch (error) {
        console.error(
            "❌ BOTNI ISHGA TUSHIRISHDA XATOLIK:",
            error
        );

        process.exit(1);
    }
})();

process.once("SIGINT", () => {
    console.log("🛑 Bot to‘xtatildi.");
    db.close();
    bot.stop("SIGINT");
});

process.once("SIGTERM", () => {
    console.log("🛑 Bot to‘xtatildi.");
    db.close();
    bot.stop("SIGTERM");
});