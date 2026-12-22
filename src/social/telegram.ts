/**
 * The few Telegram Bot API calls the social bot needs: long polling for the owner's messages and
 * button presses, and sending a draft as a photo with buttons. Only one chat is ever answered; the
 * bot (social/bot.ts) drops updates from anyone else.
 */

export interface TelegramButton {
  text: string;
  callback_data: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: { id: number };
  from?: { id: number };
  text?: string;
  reply_to_message?: { message_id: number };
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: { id: string; from: { id: number }; data?: string; message?: TelegramMessage };
}

/** What the bot needs from Telegram; tests give a fake one. */
export interface TelegramApi {
  updates(offset: number, timeoutS: number): Promise<TelegramUpdate[]>;
  sendText(chatId: string, text: string, replyTo?: number): Promise<number>;
  sendPhoto(chatId: string, png: Uint8Array, caption: string, buttons: TelegramButton[][]): Promise<number>;
  dropButtons(chatId: string, messageId: number): Promise<void>;
  answer(callbackId: string, text: string): Promise<void>;
}

export class TelegramError extends Error {}

export function telegramApi(token: string): TelegramApi {
  const base = `https://api.telegram.org/bot${token}`;
  async function call<T>(method: string, body: object | FormData, timeoutMs = 30_000): Promise<T> {
    const response = await fetch(`${base}/${method}`, {
      method: 'POST',
      ...(body instanceof FormData ? { body } : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await response.json()) as { ok: boolean; result?: T; description?: string };
    // The token is in the address: never put the address in an error.
    if (!json.ok) throw new TelegramError(`Telegram ${method}: ${json.description ?? response.status}`);
    return json.result as T;
  }
  return {
    updates: (offset, timeoutS) => call<TelegramUpdate[]>('getUpdates', { offset, timeout: timeoutS, allowed_updates: ['message', 'callback_query'] }, (timeoutS + 15) * 1000),
    sendText: async (chatId, text, replyTo) => (await call<TelegramMessage>('sendMessage', { chat_id: chatId, text: text.slice(0, 4096), link_preview_options: { is_disabled: true }, ...(replyTo ? { reply_parameters: { message_id: replyTo } } : {}) })).message_id,
    sendPhoto: async (chatId, png, caption, buttons) => {
      const form = new FormData();
      form.set('chat_id', chatId);
      form.set('caption', caption.slice(0, 1024));
      form.set('reply_markup', JSON.stringify({ inline_keyboard: buttons }));
      form.set('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'post.png');
      return (await call<TelegramMessage>('sendPhoto', form, 60_000)).message_id;
    },
    dropButtons: async (chatId, messageId) => {
      await call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId });
    },
    answer: async (callbackId, text) => {
      await call('answerCallbackQuery', { callback_query_id: callbackId, text: text.slice(0, 200) });
    },
  };
}
