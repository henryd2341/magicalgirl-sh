/* eslint-disable no-unused-vars */

import type { DbWorkerClient } from "@/persistence/dbClient";
import type { ChatMessage } from "@/types/chat";

export interface ChatHistoryRepository {
  save(message: ChatMessage): Promise<void>;
  commitSummary(message: ChatMessage, hiddenMessageIds: string[]): Promise<void>;
  getById(id: string): Promise<ChatMessage | null>;
  list(): Promise<ChatMessage[]>;
  replaceAll(messages: ChatMessage[]): Promise<void>;
  bulkUpdateVisibility(ids: string[], aiVisible: boolean): Promise<number>;
}

export class InMemoryChatHistoryRepository implements ChatHistoryRepository {
  private readonly records = new Map<string, ChatMessage>();

  public async save(message: ChatMessage): Promise<void> {
    this.records.set(message.id, { ...message });
  }

  public async commitSummary(message: ChatMessage, hiddenMessageIds: string[]): Promise<void> {
    const updates = hiddenMessageIds.map((id) => {
      const source = this.records.get(id);
      if (!source || id === message.id) throw new Error(`Invalid summary source message: ${id}`);
      return { ...source, ai_visible: false };
    });
    this.records.set(message.id, { ...message });
    for (const source of updates) this.records.set(source.id, source);
  }

  public async getById(id: string): Promise<ChatMessage | null> {
    const message = this.records.get(id);
    return message ? { ...message } : null;
  }

  public async list(): Promise<ChatMessage[]> {
    return [...this.records.values()].map((message) => ({ ...message }));
  }

  public async replaceAll(messages: ChatMessage[]): Promise<void> {
    this.records.clear();
    for (const message of messages) {
      this.records.set(message.id, { ...message });
    }
  }

  public async bulkUpdateVisibility(
    ids: string[],
    aiVisible: boolean,
  ): Promise<number> {
    let updatedCount = 0;
    for (const id of ids) {
      const message = this.records.get(id);
      if (!message) continue;
      this.records.set(id, { ...message, ai_visible: aiVisible });
      updatedCount++;
    }
    return updatedCount;
  }

  public clear(): void {
    this.records.clear();
  }
}

export class DbChatHistoryRepository implements ChatHistoryRepository {
  private readonly client: DbWorkerClient;

  public constructor(client: DbWorkerClient) {
    this.client = client;
  }

  public async save(message: ChatMessage): Promise<void> {
    await this.client.saveChatMessage(message);
  }

  public async commitSummary(message: ChatMessage, hiddenMessageIds: string[]): Promise<void> {
    await this.client.commitChatSummary(message, hiddenMessageIds);
  }

  public async getById(id: string): Promise<ChatMessage | null> {
    return this.client.getChatMessageById(id);
  }

  public async list(): Promise<ChatMessage[]> {
    return this.client.listChatMessages();
  }

  public async replaceAll(messages: ChatMessage[]): Promise<void> {
    await this.client.replaceChatMessages(messages);
  }

  public async bulkUpdateVisibility(
    ids: string[],
    aiVisible: boolean,
  ): Promise<number> {
    return this.client.updateChatMessagesVisibility(ids, aiVisible);
  }
}
