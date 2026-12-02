export type ChannelName = "telegram" | "whatsapp";

export interface IncomingBotMessage {
  channel: ChannelName;
  externalChatId: string;
  text: string;
}
