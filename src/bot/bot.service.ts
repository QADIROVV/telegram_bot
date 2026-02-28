import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { Bot, BotDocument } from "src/schema/bot.schema";
import TelegramBot from "node-telegram-bot-api";

interface UserSession {
  variant: number;
  questionIndex: number;
  correctAnswers: number;
  timer?: NodeJS.Timeout;
  messageId?: number;
}

@Injectable()
export class BotService {
  private bot: TelegramBot;
  private readonly teacheId: number = Number(process.env.TEACHER_ID as string);

  private sessions = new Map<number, UserSession>();

  private mathQuestions = {
    1: [
      // Oson
      { q: "5 * 5 = ?", a: "25" },
      { q: "12 / 3 = ?", a: "4" },
      { q: "12 + 18 = ?", a: "30" },
      { q: "18 - 18 = ?", a: "0" },
      { q: "40 - 37 = ?", a: "3" },
      { q: "1 * 3 = ?", a: "3" },
      { q: "24 / 8 = ?", a: "3" },
      { q: "12 + 68 = ?", a: "80" },
      { q: "555 - 202 = ?", a: "353" },
      { q: "9 * 6 = ?", a: "54" },
    ],
    2: [
      // ortacha
      { q: "35 + 54 = ?", a: "89" },
      { q: "120 / 60 = ?", a: "4" },
      { q: "8 * 8 = ?", a: "64" },
      { q: "178 - 78 = ?", a: "100" },
      { q: "15 * 3 = ?", a: "45" },
      { q: "55 / 5 = ?", a: "11" },
      { q: "146 + 16 = ?", a: "162" },
      { q: "200 - 148 = ?", a: "52" },
      { q: "8 * 11 = ?", a: "88" },
      { q: "13 * 13 = ?", a: "169" },
    ],
     };

  constructor(@InjectModel(Bot.name) private botModel: Model<BotDocument>) {
    this.bot = new TelegramBot(process.env.BOT_TOKEN as string, { polling: true });

    this.bot.setMyCommands([
      { command: "/start", description: "Botdan ro'yxatdan o'tish" },
      { command: "/commands", description: "Tugmalarni ko'rish" },
    ]);

    this.initHandlers();
  }
  private async startVisualTimer(chatId: number, timeLeft: number) {
    const session = this.sessions.get(chatId);
    if (!session || !session.messageId) return;

    if (timeLeft > 0) {
      session.timer = setTimeout(async () => {
        const nextTime = timeLeft - 1;
        try {
          await this.bot.editMessageReplyMarkup(
            {
              inline_keyboard: [[{ text: ` Qolgan vaqt: ${nextTime}s`, callback_data: "none" }]],
            },
            { chat_id: chatId, message_id: session.messageId },
          );

          this.startVisualTimer(chatId, nextTime);
        } catch (e) {
          if (session.timer) clearTimeout(session.timer);
        }
      }, 1000);
    } else {
      await this.bot.sendMessage(chatId, " **Vaqt tugadi!**");
      this.handleTestLogic(chatId, "");
    }
  }

  private async handleTestLogic(chatId: number, userMessage: string) {
    const session = this.sessions.get(chatId);
    if (!session) return;

    if (session.timer) clearTimeout(session.timer);

    const variantQuestions = this.mathQuestions[session.variant];
    const currentQ = variantQuestions[session.questionIndex];

    if (userMessage.trim() === currentQ.a) {
      session.correctAnswers++;
    }

    session.questionIndex++;

    if (session.questionIndex < variantQuestions.length) {
      const nextIdx = session.questionIndex;
      const nextQ = variantQuestions[nextIdx].q;

      const sentMsg = await this.bot.sendMessage(chatId, `${nextIdx + 1}-savol: ${nextQ}`, {
        reply_markup: {
          inline_keyboard: [[{ text: `⏰ Qolgan vaqt: 20s`, callback_data: "none" }]],
        },
      });

      session.messageId = sentMsg.message_id;
      this.startVisualTimer(chatId, 20);
    } else {
      const total = variantQuestions.length;
      const correct = session.correctAnswers;
      const accuracy = (correct / total) * 100;

      const result = `🏁 **Test yakunlandi!**\n\n✅ To'g'ri: ${correct}/${total}\n🎯 Aniqlik: ${accuracy}%\n\nQaytadan boshlash uchun /commands bosing.`;
      this.sessions.delete(chatId);
      await this.bot.sendMessage(chatId, result, { parse_mode: "Markdown" });
    }
  }

  private initHandlers() {
    this.bot.onText(/\/start/, async (msg) => {
      const chatId = msg.from?.id as number;
      if (chatId === this.teacheId) await this.bot.sendMessage(chatId, "Siz ustoz sifatida belgilangansiz.");

      const foundUser = await this.botModel.findOne({ chatId });
      if (!foundUser) {
        await this.botModel.create({ name: msg.from?.first_name || "unknown", chatId });
        await this.bot.sendMessage(chatId, "Botdan foydalanishingiz mumkin.");
        return this.bot.sendMessage(this.teacheId, `Yangi foydalanuvchi: ${msg.from?.first_name}`);
      }
      await this.bot.sendMessage(chatId, "Siz botdan oldin ro'yxatdan o'tgansiz.");
    });

    this.bot.on("message", async (msg) => {
      const chatId = msg.from?.id as number;
      if (!chatId || !msg.text) return;

      const session = this.sessions.get(chatId);

      // 1. BUYRUQLAR
      if (msg.text === "/commands") {
        const buttons: any[][] = [
          [
            { text: "Kontakt ulashish", request_contact: true },
            { text: "Lokatsiya ulashish", request_location: true },
          ],
          [{ text: "Matematik savollar" }],
        ];
        if (chatId === this.teacheId) buttons.push([{ text: "Jami foydalanuvchilarni ko'rish" }]);

        return this.bot.sendMessage(chatId, "Amalni tanlang:", {
          reply_markup: { keyboard: buttons, resize_keyboard: true, one_time_keyboard: true },
        });
      }

      if (msg.text === "Matematik savollar") {
        return this.bot.sendMessage(chatId, "Variantni tanlang:", {
          reply_markup: {
            keyboard: [
              [{ text: "1-Variant" }, { text: "2-Variant" }],
              [{ text: "3-Variant" }, { text: "4-Variant" }],
              [{ text: "5-Variant" }, { text: "6-Variant" }],
              [{ text: "7-Variant" }, { text: "8-Variant" }],
              [{ text: "9-Variant" }, { text: "10-Variant" }],
            ],
            resize_keyboard: true,
          },
        });
      }

      if (msg.text.includes("-Variant")) {
        const varNum = parseInt(msg.text.split("-")[0]);
        if (isNaN(varNum) || !this.mathQuestions[varNum]) return;

        const firstQ = this.mathQuestions[varNum][0].q;

        const sentMsg = await this.bot.sendMessage(chatId, `🚀 Test boshlandi!\n\n1-savol: ${firstQ}`, {
          reply_markup: {
            inline_keyboard: [[{ text: `⏰ Qolgan vaqt: 20s`, callback_data: "none" }]],
          },
        });

        this.sessions.set(chatId, {
          variant: varNum,
          questionIndex: 0,
          correctAnswers: 0,
          messageId: sentMsg.message_id,
        });

        return this.startVisualTimer(chatId, 20);
      }

      // 2. TEST JAVOBI
      if (session && !msg.text.startsWith("/")) {
        return this.handleTestLogic(chatId, msg.text);
      }

      // 3. Statistika, kontakt, lokatsiya va chat
      if (msg.text === "Jami foydalanuvchilarni ko'rish" && chatId === this.teacheId) {
        const users = await this.botModel.find({});
        let report = `📊 Jami a'zolar: ${users.length}\n\n`;
        users.forEach((u) => (report += `\`${u.chatId}\` - ${u.name}\n`));
        return this.bot.sendMessage(chatId, report || "Bo'sh", { parse_mode: "Markdown" });
      }

      if (msg.contact) {
        await this.bot.sendContact(this.teacheId, msg.contact.phone_number, msg.contact.first_name);
        return this.bot.sendMessage(this.teacheId, `${chatId}-${msg.from?.first_name} kontakt yubordi.`);
      }

      if (msg.location) {
        await this.bot.sendLocation(this.teacheId, msg.location.latitude, msg.location.longitude);
        return this.bot.sendMessage(this.teacheId, `${chatId}-${msg.from?.first_name} lokatsiya yubordi.`);
      }

      if (msg.text && !msg.text.startsWith("/")) {
        if (chatId !== this.teacheId) {
          this.bot.sendMessage(this.teacheId, `${chatId}-${msg.from?.first_name}:\n${msg.text}`);
        }
        if (chatId === this.teacheId && msg.reply_to_message) {
          const studentId = parseInt(msg.reply_to_message.text?.split("-")[0] as string);
          if (!isNaN(studentId)) this.bot.sendMessage(studentId, msg.text);
        }
      }
    });
  }
}