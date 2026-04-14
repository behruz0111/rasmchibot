require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const crypto = require("crypto");

const token = process.env.BOT_TOKEN;

if (!token) {
    console.error("XATOLIK: .env faylida BOT_TOKEN topilmadi!");
    process.exit(1);
}

/**
 * IPv6 ETIMEDOUT xatosini oldini olish uchun Telegram ulanishini IPv4 ga majburlash.
 * node-telegram-bot-api ichki 'request' kutubxonasidan foydalanadi.
 */
const bot = new TelegramBot(token, {
    polling: true,
    request: {
        agentOptions: {
            family: 4 // IPv4 ni majburiy qilish
        }
    }
});

// Foydalanuvchi cooldown vaqtlarini saqlash uchun (In-memory)
const cooldowns = new Map();
const COOLDOWN_TIME = 15000; // 15 soniya

// --- Yordamchi funksiyalar ---

/**
 * Berilgan millisoniya davomida kutish
 */
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Tasodifiy son (seed) yaratish
 */
const getRandomSeed = () => crypto.randomInt(0, 999999999);

/**
 * Pollinations URL manzili yaratish
 */
function buildImageUrl(prompt) {
    const encodedPrompt = encodeURIComponent(prompt);
    const seed = getRandomSeed();
    return `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&seed=${seed}&nologo=true&enhance=true`;
}

/**
 * Rasm Bufferini yuklab olish (Retry mexanizmi bilan)
 */
async function generateImageBuffer(prompt, retries = 3) {
    const url = buildImageUrl(prompt);
    
    for (let i = 0; i < retries; i++) {
        try {
            // Node.js 18+ built-in fetch
            const response = await fetch(url);
            
            if (!response.ok) {
                throw new Error(`HTTP xatosi! status: ${response.status}`);
            }
            
            const arrayBuffer = await response.arrayBuffer();
            return Buffer.from(arrayBuffer);
        } catch (error) {
            console.error(`Urinish ${i + 1} muvaffaqiyatsiz: ${error.message}`);
            if (i === retries - 1) throw error;
            await sleep(2000 * (i + 1)); // Har urinishda kutish vaqti ortadi
        }
    }
}

/**
 * Cooldown tekshirish
 */
function checkCooldown(userId) {
    const now = Date.now();
    if (cooldowns.has(userId)) {
        const expirationTime = cooldowns.get(userId) + COOLDOWN_TIME;
        if (now < expirationTime) {
            const timeLeft = Math.ceil((expirationTime - now) / 1000);
            return timeLeft;
        }
    }
    cooldowns.set(userId, now);
    return 0;
}

/**
 * Tasvir yaratish va yuborish asosiy logikasi
 */
async function handlePrompt(msg, prompt) {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    // Cooldown tekshiruvi
    const waitTime = checkCooldown(userId);
    if (waitTime > 0) {
        return bot.sendMessage(chatId, `⚠️ Iltimos, biroz kuting. Keyingi rasm uchun ${waitTime} soniya qoldi.`);
    }

    const processingMsg = await bot.sendMessage(chatId, "🎨 Tasvir tayyorlanmoqda, iltimos kuting...");

    try {
        const imageBuffer = await generateImageBuffer(prompt);
        
        await bot.sendPhoto(chatId, imageBuffer, {
            caption: `✅ Tayyor! \nPrompt: ${prompt}`,
            reply_to_message_id: msg.message_id
        });
    } catch (error) {
        console.error("Rasmni yuborishda xatolik:", error);
        bot.sendMessage(chatId, "❌ Kechirasiz, rasmni generatsiya qilishda xatolik yuz berdi. Keyinroq urinib ko'ring.");
    } finally {
        bot.deleteMessage(chatId, processingMsg.message_id).catch(() => {});
    }
}

// --- Bot komandalari va Eventlar ---

bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, "Salom! Men AI orqali rasm yaratuvchi botman. \n\nPrompt yuboring yoki /img komandasidan foydalaning.");
});

bot.onText(/\/help/, (msg) => {
    bot.sendMessage(msg.chat.id, "Botdan foydalanish:\n1. Shunchaki rasm matnini yozib yuboring.\n2. Yoki /img <matn> komandasini ishlating.\n\nHar bir rasm orasida 15 soniya kutish kerak.");
});

// /img komandasi uchun
bot.onText(/\/img (.+)/, (msg, match) => {
    const prompt = match[1];
    handlePrompt(msg, prompt);
});

// Oddiy matnli xabarlar uchun (Agar komanda bo'lmasa)
bot.on('message', (msg) => {
    if (msg.text && !msg.text.startsWith('/')) {
        handlePrompt(msg, msg.text);
    }
});

// Xatoliklarni ushlash
bot.on('polling_error', (error) => {
    console.error(`[Polling Error]: ${error.code} - ${error.message}`);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
    // Muhim xatolikda botni qayta ishga tushirish tavsiya etiladi (masalan PM2 yordamida)
});

console.log("Bot muvaffaqiyatli ishga tushdi...");