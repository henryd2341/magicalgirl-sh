import ChatInputBox from "@/ui/chat/ChatInputBox.vue";
import ChatMessageList from "@/ui/chat/ChatMessageList.vue";
import FailedDraftActions from "@/ui/chat/FailedDraftActions.vue";
import { useSkillStore } from "@/stores/skillStore";
import { fireEvent, render, screen } from "@testing-library/vue";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => setActivePinia(createPinia()));

describe("ChatMessageList", () => {
  it("renders user, provisional assistant, and failed draft messages with semantic status labels", () => {
    render(ChatMessageList, {
      props: {
        messages: [
          {
            id: "user-1",
            role: "user",
            kind: "normal",
            content: "我走向天台边缘。",
            user_visible: true,
            ai_visible: true,
            provisional: false,
            finalized: true,
            failed: false,
            created_at: "2026-05-20T00:00:00.000Z",
          },
          {
            id: "assistant-1",
            role: "assistant",
            kind: "normal",
            content: "风把你的裙摆吹成一面旗。",
            user_visible: true,
            ai_visible: true,
            provisional: true,
            finalized: false,
            failed: false,
            request_id: "req-ui-1",
            created_at: "2026-05-20T00:00:01.000Z",
          },
          {
            id: "assistant-2",
            role: "assistant",
            kind: "failed_draft",
            content: "楼梯间的门后传来杂音。",
            user_visible: true,
            ai_visible: true,
            provisional: false,
            finalized: false,
            failed: true,
            request_id: "req-ui-2",
            created_at: "2026-05-20T00:00:02.000Z",
          },
        ],
      },
    });

    expect(screen.getByRole("region", { name: "消息列表" })).toHaveAttribute(
      "id",
      "chat-message-list",
    );
    expect(screen.getByText("我走向天台边缘。")).toBeInTheDocument();
    expect(screen.getByText("风把你的裙摆吹成一面旗。")).toBeInTheDocument();
    expect(screen.getByText("楼梯间的门后传来杂音。")).toBeInTheDocument();
    expect(screen.getByText("生成中")).toBeInTheDocument();
    expect(screen.getByText("失败草稿")).toBeInTheDocument();
  });
});

describe("FailedDraftActions", () => {
  it("emits retry, edit_retry, and rollback actions for failed drafts", async () => {
    const { emitted } = render(FailedDraftActions, {
      props: {
        messageId: "assistant-failed-ui",
      },
    });

    await screen.getByRole("button", { name: "重试本段" }).click();
    await screen.getByRole("button", { name: "编辑后重试" }).click();
    await screen.getByRole("button", { name: "回滚到最近检查点" }).click();

    expect(emitted()).toMatchObject({
      retry: [["assistant-failed-ui"]],
      edit_retry: [["assistant-failed-ui"]],
      rollback: [["assistant-failed-ui"]],
    });
  });
});

describe("ChatInputBox", () => {
  function renderSkillInput() {
    const skills = useSkillStore();
    const metadata = [
      { name: "story-first", description: "优先推进剧情", enabled: true },
      { name: "我的 Skill", description: "调查笔记", enabled: true },
      { name: "hidden", description: "不可选", enabled: false },
    ];
    skills.skills = metadata.map(skill => ({
      ...skill, id: skill.name, source: "user", content: "", createdAt: "", updatedAt: "",
    }));
    const view = render(ChatInputBox);
    return { ...view, input: screen.getByRole<HTMLTextAreaElement>("textbox", { name: "故事输入框" }) };
  }

  it("chooses an enabled skill with the keyboard and sends only on explicit submit", async () => {
    const { input, emitted } = renderSkillInput();
    await fireEvent.update(input, "/");
    expect(screen.getAllByRole("option")).toHaveLength(2);
    await fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { selected: true }).id);
    await fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(input).toHaveValue("/");
    await fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("/我的 Skill ");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(emitted().submitMessage).toBeUndefined();
    await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(emitted().submitMessage).toEqual([["/我的 Skill", expect.any(Function)]]);
  });

  it("filters by description and inserts at the caret without dropping the surrounding draft", async () => {
    const { input } = renderSkillInput();
    input.value = "继续，/剧情 去城堡";
    input.setSelectionRange(6, 6);
    await fireEvent.input(input);
    const choice = screen.getByRole("option");
    expect(choice).toHaveTextContent("/story-first");
    await fireEvent.click(choice);
    expect(input).toHaveValue("继续，/story-first 去城堡");
    expect(input.selectionStart).toBe("继续，/story-first ".length);
    expect(input).toHaveFocus();
  });

  it("keeps URLs and dismissed, blurred or disabled drafts out of the menu", async () => {
    const { input, rerender } = renderSkillInput();
    await fireEvent.update(input, "https://example.com/");
    expect(screen.queryByRole("listbox")).toBeNull();
    await fireEvent.update(input, "/不存在");
    expect(screen.getByRole("status")).toHaveTextContent("没有匹配");
    await fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("/不存在");
    expect(screen.queryByRole("listbox")).toBeNull();
    await fireEvent.update(input, "/STORY");
    expect(screen.getByRole("option")).toHaveTextContent("/story-first");
    await fireEvent.blur(input);
    expect(screen.queryByRole("listbox")).toBeNull();
    await fireEvent.update(input, "/");
    await rerender({ disabled: true });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input).toBeDisabled();
  });

  it("submits trimmed user input and clears the field through internal form controls", async () => {
    const onSubmit = vi.fn((_content: string, accept: () => void) => accept());
    render(ChatInputBox, {
      props: {
        disabled: false,
        onSubmitMessage: onSubmit,
      },
    });

    const textbox = screen.getByRole("textbox", { name: "故事输入框" });
    textbox.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        data: "   帮我继续这段对话。  ",
      }),
    );
    (textbox as HTMLTextAreaElement).value = "   帮我继续这段对话。  ";
    textbox.dispatchEvent(new Event("input", { bubbles: true }));

    await screen.getByRole("button", { name: "发送" }).click();

    expect(onSubmit).toHaveBeenCalledWith("帮我继续这段对话。", expect.any(Function));
    expect((textbox as HTMLTextAreaElement).value).toBe("");
  });
});
