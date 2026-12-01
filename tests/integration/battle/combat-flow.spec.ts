import { useBattleStore } from "@/stores/battleStore";
import { useChatStore } from "@/stores/chatStore";
import { useSessionStore } from "@/stores/sessionStore";
import { getPromptPresetRepository } from "@/orchestrator/promptPreset";
import type { BattleParticipant } from "@/types/battle";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function createPlayerParty(): BattleParticipant[] {
  return [
    {
      id: "player-heroine-1",
      side: "player",
      displayName: "鹿目真昼",
      hp: {
        current: 120,
        max: 120,
      },
      mp: {
        current: 48,
        max: 48,
      },
      isDown: false,
      isActive: true,
    },
  ];
}

async function triggerBattle({
  encounterId,
  enemyId,
  narrativeReason,
}: {
  encounterId: string;
  enemyId: string;
  narrativeReason: string;
}) {
  const sessionStore = useSessionStore();

  return sessionStore.executeTriggerBattle({
    tool_name: "trigger_battle",
    request_id: `req-${encounterId}`,
    context_version: 1,
    state_hash: "initial",
    tool_call_id: `tool-${encounterId}`,
    input: {
      encounter_id: encounterId,
      enemies: [{ enemy_id: enemyId, count: 1 }],
      narrative_reason: narrativeReason,
    },
  });
}

describe("combat flow integration", () => {
  beforeEach(async () => {
    setActivePinia(createPinia());
    await getPromptPresetRepository().resetToDefault();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(["minimal", "default", "verbose"] as const)("freezes %s at settlement across a setting change and a second battle", async (level) => {
    const session = useSessionStore();
    const battle = useBattleStore();
    const chat = useChatStore();
    const presets = getPromptPresetRepository();
    const nextLevel = level === "verbose" ? "minimal" : "verbose";
    const settle = async (id: string) => {
      await triggerBattle({ encounterId: id, enemyId: "integration-shadow", narrativeReason: "战报设置测试" });
      await session.startBattle(createPlayerParty());
      for (const participant of battle.activeBattle!.participants) {
        if (participant.side === "enemy") participant.hp = { current: 1, max: 1 };
      }
      battle.selectAction("attack");
      battle.selectTarget("enemy-1");
      return session.completeActiveBattle();
    };
    await presets.saveCurrent({ ...await presets.getCurrent(), battleSummaryLevel: level });
    const first = await settle("summary-first");
    const savedFirst = JSON.parse(JSON.stringify(chat.messages));
    await presets.saveCurrent({ ...await presets.getCurrent(), battleSummaryLevel: nextLevel });
    expect(chat.messages).toEqual(savedFirst);
    const continuation = await session.continuePostCombatStory();
    expect(continuation.ok).toBe(true);
    const firstRequest = continuation.request!.messages;
    for (const report of first.messages) {
      expect(firstRequest.some((message) => message.content === report.content)).toBe(report.summary_level === level);
    }
    const second = await settle("summary-second");
    expect(second.messages.filter((message) => message.ai_visible).map((message) => message.summary_level)).toEqual([nextLevel]);
    const nextContinuation = await session.continuePostCombatStory();
    expect(nextContinuation.ok).toBe(true);
    const reportMessages = nextContinuation.request!.messages.filter((message) => message.content.startsWith("战斗报告（"));
    expect(reportMessages).toEqual([
      { role: "system", content: first.summaries[level] },
      { role: "system", content: second.summaries[nextLevel] },
    ]);
    expect(chat.messages.filter((message) => message.id.startsWith("battle-summary-summary-first-"))).toEqual(savedFirst);
  });

  it("cancels a pending combat encounter back to idle without leaving staged battle state", async () => {
    const sessionStore = useSessionStore();
    const battleStore = useBattleStore();

    const result = await triggerBattle({
      encounterId: "enc-integration-cancel-pending",
      enemyId: "cancel-shadow",
      narrativeReason: "集成测试取消战斗挂起态。",
    });

    expect(result.ok).toBe(true);
    expect(sessionStore.snapshot.sessionState).toBe("COMBAT_PENDING");
    expect(battleStore.pendingBattle).not.toBeNull();

    sessionStore.cancelPendingBattle();

    expect(sessionStore.snapshot.sessionState).toBe("IDLE");
    expect(sessionStore.snapshot.activeRequestId).toBeNull();
    expect(battleStore.pendingBattle).toBeNull();
    expect(battleStore.activeBattle).toBeNull();
  });

  it("runs pending, active combat, result submission, and fake-provider continuation as one state flow", async () => {
    const sessionStore = useSessionStore();
    const battleStore = useBattleStore();
    const chatStore = useChatStore();

    const triggerResult = await triggerBattle({
      encounterId: "enc-integration-combat-flow",
      enemyId: "integration-shadow",
      narrativeReason: "集成测试完整战斗闭环。",
    });

    expect(triggerResult.ok).toBe(true);
    expect(sessionStore.snapshot.sessionState).toBe("COMBAT_PENDING");
    expect(battleStore.pendingBattle?.encounterId).toBe(
      "enc-integration-combat-flow",
    );

    await sessionStore.startBattle(createPlayerParty());

    expect(sessionStore.snapshot.sessionState).toBe("IN_COMBAT");
    expect(battleStore.pendingBattle).toBeNull();
    expect(battleStore.activeBattle?.phase).toBe("PLAYER_COMMAND");
    expect(battleStore.activeBattle?.turnCount).toBe(1);

    battleStore.activeBattle!.participants =
      battleStore.activeBattle!.participants.map((participant) =>
        participant.side === "enemy"
          ? {
              ...participant,
              hp: {
                current: 2,
                max: 2,
              },
            }
          : participant,
      );

    battleStore.selectAction("attack");
    battleStore.selectTarget("enemy-1");

    expect(sessionStore.snapshot.sessionState).toBe("IN_COMBAT");
    expect(battleStore.activeBattle?.lifecycleState).toBe("RESOLVED");
    expect(battleStore.activeBattle?.phase).toBe("RESULT");

    await sessionStore.completeActiveBattle();

    expect(sessionStore.snapshot.sessionState).toBe("POST_COMBAT_READY");
    expect(chatStore.messages.map((message) => message.summary_level)).toEqual([
      "verbose",
      "default",
      "minimal",
    ]);

    const continuationResult = await sessionStore.continuePostCombatStory();

    expect(continuationResult.ok).toBe(true);
    expect(sessionStore.snapshot.sessionState).toBe("IDLE");
    expect(sessionStore.snapshot.activeRequestId).toBeNull();
    expect(continuationResult.request?.promptText).toContain(
      "结果：胜利",
    );
    expect(continuationResult.request?.promptText).not.toContain("战斗报告（普通）");
    expect(continuationResult.request?.messages).toContainEqual({
      role: "system",
      content: expect.stringContaining("结果：胜利"),
    });
    expect(chatStore.messages).toContainEqual(
      expect.objectContaining({
        role: "user",
        content: "请根据最近的战斗摘要继续剧情。",
        user_visible: false,
        ai_visible: true,
      }),
    );
    expect(chatStore.messages).toContainEqual(
      expect.objectContaining({
        role: "assistant",
        content: expect.stringContaining("四周的空气突然变得凝重...暗影中有什么正在靠近。"),
        finalized: true,
      }),
    );
  });
});
