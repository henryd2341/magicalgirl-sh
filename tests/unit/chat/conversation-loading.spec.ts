import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import { render, screen, fireEvent } from '@testing-library/vue';
import { createPinia, setActivePinia } from 'pinia';
import GameConversationPanel from '@/ui/game/GameConversationPanel.vue';
import GameInputDock from '@/ui/game/GameInputDock.vue';
import ConversationLoading from '@/ui/chat/ConversationLoading.vue';
import ChatMessageList from '@/ui/chat/ChatMessageList.vue';
import * as markdown from '@/composables/useMarkdown';
import { useChatStore } from '@/stores/chatStore';
import { useSessionStore } from '@/stores/sessionStore';
import { DbWorkerClient, createInProcessDbWorkerEndpoint } from '@/persistence/dbClient';
import { configureChatPersistenceClient, resetChatPersistenceClient } from '@/persistence/chatRuntime';
import { DbVariableRepository } from '@/persistence/repositories/variableRepository';
import { DbCheckpointRepository } from '@/persistence/repositories/checkpointRepository';
import * as checkpointRestore from '@/persistence/checkpointRestore';
import { VariableEngine } from '@/engine/variableEngine';
import { DbRuntimeSnapshotRepository } from '@/persistence/repositories/runtimeSnapshotRepository';
import { createDbWorkerRuntime } from '@/workers/db.worker';
import { getProviderSettingsRepository, createConfiguredProviderClient } from '@/orchestrator/providerSettings';
import PostCombatPanel from '@/ui/session/PostCombatPanel.vue';

const pending = vi.hoisted(() => ({ wait: Promise.resolve(), error: '' }));
vi.mock('@/orchestrator/providerSettings', async importOriginal => ({
  ...(await importOriginal<typeof import('@/orchestrator/providerSettings')>()),
  createConfiguredProviderClient: vi.fn(async () => {
    await pending.wait;
    if (pending.error === 'config') throw new Error('provider configuration failed');
    return {
      client: {
        stream: async () => {
          if (pending.error === 'stream') throw new Error('provider stream failed');
          return { finishReason: 'stop', toolResults: [] };
        },
      },
      providerInfo: { mode: 'fake', providerName: 'timer-test', hasApiKey: false },
    };
  }),
}));
function defer() {
  let resolve!: () => void;
  pending.wait = new Promise<void>(done => {
    resolve = done;
  });
  return resolve;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-25T00:00:00Z'));
  setActivePinia(createPinia());
  pending.wait = Promise.resolve();
  pending.error = '';
});
afterEach(() => {
  vi.useRealTimers();
  resetChatPersistenceClient();
  vi.restoreAllMocks();
});

describe('actual request elapsed time', () => {
  it('keeps decoration and the ticking clock out of the live status', async () => {
    const view = render(ConversationLoading, { props: { startedAt: Date.now() - 61000 } });
    expect(screen.getByRole('status')).toHaveTextContent(/^正在生成回复$/);
    expect(screen.getByText('✦')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('已用时 01:01')).toHaveAttribute('aria-live', 'off');
    await view.rerender({ startedAt: Date.now() });
    expect(screen.getByText('已用时 00:00')).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('disables story input during error recovery', () => {
    const session = useSessionStore();
    session.snapshot.sessionState = 'ERROR_RECOVERY';
    render(GameInputDock);
    expect(screen.getByRole('textbox')).toBeDisabled();
  });

  it('ticks independently of historical Markdown, survives remount and cleans up', async () => {
    const chat = useChatStore();
    await chat.createUserMessage({ id: 'history', content: '**历史**', createdAt: 'now' });
    const session = useSessionStore();
    session.storyTurnStartedAt = Date.now();
    const spy = vi.spyOn(markdown, 'renderMarkdown');
    const Host = defineComponent({
      setup: () => () =>
        h('div', [
          h(ChatMessageList, { messages: chat.messages }),
          h(ConversationLoading, { startedAt: session.storyTurnStartedAt }),
        ]),
    });
    const view = render(Host);
    expect(screen.getByText('已用时 00:00')).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(12000);
    expect(screen.getByText('已用时 00:12')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('正在生成回复');
    expect(screen.getByRole('status')).not.toHaveTextContent('00:12');
    expect(spy).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    const second = render(ConversationLoading, { props: { startedAt: session.storyTurnStartedAt } });
    expect(screen.getByText('已用时 00:12')).toBeInTheDocument();
    await second.rerender({ startedAt: null });
    expect(screen.queryByText(/已用时/)).not.toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['', 'config', 'stream'])(
    'starts before provisional messages and clears on completion/error=%s',
    async error => {
      const session = useSessionStore();
      const chat = useChatStore();
      const release = defer();
      pending.error = error;
      const operation = session.runStoryTurn('继续');
      const observed = operation.catch(cause => cause);
      expect(session.storyTurnStartedAt).toBe(Date.now());
      expect(session.isStoryTurnRunning).toBe(true);
      expect(chat.messages).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(3000);
      expect(session.storyTurnStartedAt).toBe(Date.now() - 3000);
      release();
      const result = await observed;
      if (error === 'config') expect(result).toBeInstanceOf(Error);
      else expect(result.ok).toBe(error !== 'stream');
      expect(session.isStoryTurnRunning).toBe(false);
      expect(session.storyTurnStartedAt).toBeNull();
    },
  );

  it.each(['assistant', 'user'])('retries an old %s from its own variables and history, then persists completion', async role => {
    const client = new DbWorkerClient(createInProcessDbWorkerEndpoint(createDbWorkerRuntime()));
    await client.initialize();
    configureChatPersistenceClient(client);
    const variables = new DbVariableRepository(client);
    const initial = new VariableEngine().createInitialState();
    initial.root.player.money = 11;
    await variables.saveCurrent(initial);
    const chat = useChatStore();
    const session = useSessionStore();
    await chat.configurePersistence({ client });
    await session.configurePersistence({ client });
    await session.runStoryTurn('first');
    const target = chat.messages.find(message => message.role === role)!;
    const checkpoints = new DbCheckpointRepository(client);
    const anchor = (await checkpoints.list())[0];
    await checkpoints.save({ ...anchor, id: 'bad-state', createdAt: 'z1', sessionSnapshot: { ...anchor.sessionSnapshot, sessionState: 'ERROR_RECOVERY' } });
    await checkpoints.save({ ...anchor, id: 'non-request', createdAt: 'z2', reason: 'combat_refresh_idle_checkpoint' });
    if (role === 'assistant') {
      const wrong = structuredClone(anchor);
      wrong.variableValue!.root.player.money = 88;
      await checkpoints.save({ ...wrong, id: 'other-request', createdAt: 'z3', metadata: { requestId: 'other' } });
    }

    const changed = (await variables.getCurrent())!;
    changed.root.player.money = 99;
    await variables.saveCurrent(changed);
    await vi.advanceTimersByTimeAsync(10);
    await session.runStoryTurn('second');
    const version = session.variableVersion;
    await vi.advanceTimersByTimeAsync(10);
    await session.retryFromMessage(target.id);
    expect(chat.messages.map(message => message.role)).toEqual(['user', 'assistant']);
    expect(chat.messages[0].content).toBe('first');
    expect(chat.messages[1].finalized).toBe(true);
    expect((await variables.getCurrent())!.root.player.money).toBe(11);
    expect(session.variableVersion).toBeGreaterThan(version);
    expect((await new DbRuntimeSnapshotRepository(client).getCurrent())!.sessionSnapshot.sessionState).toBe('IDLE');
    expect(session.snapshot.sessionState).toBe('IDLE');
  });

  it.each(['config', 'restore'])('keeps history intact when retry %s preparation fails', async failure => {
    const client = new DbWorkerClient(createInProcessDbWorkerEndpoint(createDbWorkerRuntime()));
    await client.initialize();
    configureChatPersistenceClient(client);
    const chat = useChatStore();
    const session = useSessionStore();
    await chat.configurePersistence({ client });
    await session.configurePersistence({ client });
    await session.runStoryTurn('first');
    const target = chat.messages.find(message => message.role === 'assistant')!;
    const before = await chat.getActiveChatRuntime().repository.list();
    if (failure === 'config') pending.error = 'config';
    else vi.spyOn(checkpointRestore, 'commitCheckpointRestore').mockRejectedValueOnce(new Error('restore failed'));
    const snapshot = { ...session.snapshot };
    const variableVersion = session.variableVersion;
    await expect(session.retryFromMessage(target.id)).rejects.toThrow();
    expect(await chat.getActiveChatRuntime().repository.list()).toEqual(before);
    expect(session.snapshot).toEqual(snapshot);
    expect(session.variableVersion).toBe(variableVersion);
  });

  it('shows retry errors in the conversation instead of rejecting the Vue event', async () => {
    const session = useSessionStore();
    vi.spyOn(session, 'retryFromMessage').mockRejectedValue(new Error('[CHECKPOINT_NOT_FOUND] missing'));
    render(GameConversationPanel, { global: { stubs: {
      ChatMessageList: { template: '<button @click="$emit(\'retry\', \'missing\')">retry</button>' },
    } } });
    await fireEvent.click(screen.getByText('retry'));
    expect(screen.getByRole('alert')).toHaveTextContent('这一轮没有可恢复的检查点，聊天记录未删除');
    vi.mocked(session.retryFromMessage).mockRejectedValueOnce(new Error('disk failed'));
    await fireEvent.click(screen.getByText('retry'));
    expect(screen.getByRole('alert')).toHaveTextContent('重试失败，请检查存储或 API 设置');
  });

  it('does not destroy history when the target turn has no checkpoint', async () => {
    const client = new DbWorkerClient(createInProcessDbWorkerEndpoint(createDbWorkerRuntime()));
    await client.initialize();
    configureChatPersistenceClient(client);
    const chat = useChatStore();
    const session = useSessionStore();
    await chat.configurePersistence({ client });
    await session.configurePersistence({ client });
    await chat.createUserMessage({ id: 'orphan', content: 'preserve', createdAt: 'now' });
    const before = await chat.getActiveChatRuntime().repository.list();
    await expect(session.retryFromMessage('orphan')).rejects.toThrow('CHECKPOINT_NOT_FOUND');
    expect(await chat.getActiveChatRuntime().repository.list()).toEqual(before);
    expect(await new DbCheckpointRepository(client).list()).toEqual([]);
  });

  it.each(['assistant', 'user', 'post-combat'])('keeps one request timestamp through %s continuation', async route => {
    const client = new DbWorkerClient(createInProcessDbWorkerEndpoint(createDbWorkerRuntime()));
    await client.initialize();
    configureChatPersistenceClient(client);
    if (route === 'post-combat')
      await new DbRuntimeSnapshotRepository(client).saveCurrent({
        id: 'current',
        updatedAt: 'now',
        sessionSnapshot: { sessionState: 'POST_COMBAT_READY', pipelineState: null, activeRequestId: null },
        pendingBattle: null,
        activeBattle: null,
      });
    const chat = useChatStore();
    const session = useSessionStore();
    await chat.configurePersistence({ client });
    await session.configurePersistence({ client });
    if (route !== 'post-combat') await session.runStoryTurn('第一回合');
    await vi.advanceTimersByTimeAsync(10);
    const release = defer();
    const id = chat.messages.find(message => message.role === route)?.id;
    const operation = route === 'post-combat' ? session.continuePostCombatStory() : session.retryFromMessage(id!);
    const startedAt = session.storyTurnStartedAt;
    expect(startedAt).toBe(Date.now());
    await vi.advanceTimersByTimeAsync(4000);
    expect(session.storyTurnStartedAt).toBe(startedAt);
    expect(session.isStoryTurnRunning).toBe(true);
    release();
    await operation;
    await nextTick();
    expect(session.storyTurnStartedAt).toBeNull();
    expect(session.isStoryTurnRunning).toBe(false);
  });
  async function useOfflineRemoteProvider() {
    const repo = getProviderSettingsRepository();
    const profile = await repo.getActiveProfile();
    vi.spyOn(repo, 'getActiveProfile').mockResolvedValue({
      ...profile, kind: 'openai-compatible', baseURL: 'https://api.example.com/v1',
    });
    return vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  }

  it('still clears an accepted online draft when the provider later fails', async () => {
    pending.error = 'stream';
    render(GameInputDock);
    const input = screen.getByRole('textbox');
    await fireEvent.update(input, '已经接受的请求');
    await fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(input).toHaveValue('');
    expect(useChatStore().messages.some(message => message.failed)).toBe(true);
  });

  it('retains an offline draft and sends it after reconnection', async () => {
    const online = await useOfflineRemoteProvider();
    const chat = useChatStore();
    render(GameInputDock);
    const input = screen.getByRole('textbox');
    await fireEvent.update(input, '  保留草稿  ');
    await fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(input).toHaveValue('  保留草稿  ');
    expect(screen.getByRole('alert')).toHaveTextContent('离线状态，远程 AI 需要联网');
    expect(chat.messages).toEqual([]);
    online.mockReturnValue(true);
    await fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(input).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(chat.messages.some(message => message.content === '保留草稿')).toBe(true);
  });

  it.each(['assistant', 'user', 'post-combat'])('blocks offline %s before recovery or history writes', async route => {
    const client = new DbWorkerClient(createInProcessDbWorkerEndpoint(createDbWorkerRuntime()));
    await client.initialize();
    configureChatPersistenceClient(client);
    if (route === 'post-combat') {
      await new DbRuntimeSnapshotRepository(client).saveCurrent({
        id: 'current', updatedAt: 'now',
        sessionSnapshot: { sessionState: 'POST_COMBAT_READY', pipelineState: null, activeRequestId: null },
        pendingBattle: null, activeBattle: null,
      });
    }
    const chat = useChatStore();
    const session = useSessionStore();
    await chat.configurePersistence({ client });
    await session.configurePersistence({ client });
    if (route !== 'post-combat') await session.runStoryTurn('保留历史');
    const before = await chat.getActiveChatRuntime().repository.list();
    const checkpoints = await new DbCheckpointRepository(client).list();
    const snapshot = { ...session.snapshot };
    const restore = vi.spyOn(checkpointRestore, 'commitCheckpointRestore');
    const online = await useOfflineRemoteProvider();
    const id = chat.messages.find(message => message.role === route)?.id;
    const run = () => route === 'post-combat' ? session.continuePostCombatStory() : session.retryFromMessage(id!);
    await expect(run()).rejects.toThrow('离线状态');
    expect(restore).not.toHaveBeenCalled();
    expect(await chat.getActiveChatRuntime().repository.list()).toEqual(before);
    expect(await new DbCheckpointRepository(client).list()).toEqual(checkpoints);
    expect(session.snapshot).toEqual(snapshot);
    expect(session.isStoryTurnRunning).toBe(false);
    if (route === 'post-combat') {
      render(PostCombatPanel);
      await fireEvent.click(screen.getByRole('button', { name: '继续剧情' }));
      await vi.advanceTimersByTimeAsync(0);
      expect(screen.getByRole('alert')).toHaveTextContent('离线状态');
    }
    online.mockReturnValue(true);
    await run();
    expect(session.snapshot.sessionState).toBe('IDLE');
  });

  it.each(['fake', 'http://localhost:11434/v1', 'http://127.0.0.1:8080/v1', 'http://[::1]:8080/v1'])('does not block offline local provider %s', async provider => {
    const repo = getProviderSettingsRepository();
    const profile = await repo.getActiveProfile();
    vi.spyOn(repo, 'getActiveProfile').mockResolvedValue({
      ...profile, kind: provider === 'fake' ? 'fake' : 'openai-compatible', baseURL: provider,
    });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const accept = vi.fn();
    const result = await useSessionStore().runStoryTurn('本地请求', accept);
    expect(result.ok).toBe(true);
    expect(accept).toHaveBeenCalledOnce();
    expect(createConfiguredProviderClient).toHaveBeenCalled();
  });

});
