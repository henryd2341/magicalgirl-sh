<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useSkillStore } from "@/stores/skillStore";

const props = defineProps<{
  disabled?: boolean;
}>();

const emit = defineEmits<{
  submitMessage: [content: string, accept: () => void];
}>();

const draft = ref("");
const skillStore = useSkillStore();
const input = ref<HTMLTextAreaElement | null>(null);
const query = ref<string | null>(null);
const active = ref(0);
const choices = computed(() => {
  const needle = query.value?.toLowerCase();
  return needle ? skillStore.enabledSkills.filter(skill =>
    skill.name.toLowerCase().includes(needle) || skill.description.toLowerCase().includes(needle),
  ) : skillStore.enabledSkills;
});
const activeId = computed(() => query.value !== null && choices.value[active.value]
  ? `story-skill-${active.value}` : undefined);

function closeMenu() {
  query.value = null;
}

watch(() => props.disabled, closeMenu);

function updateMenu() {
  const field = input.value;
  if (!field || props.disabled || field.selectionStart !== field.selectionEnd) return closeMenu();
  const before = field.value.slice(0, field.selectionStart);
  query.value = before.match(/(?:^|[\s\p{Script=Han}，。！？；：、])\/([^\s/]*)$/u)?.[1] ?? null;
  active.value = 0;
}

function choose(name: string) {
  const field = input.value;
  if (!field || query.value === null || props.disabled) return;
  const end = field.selectionStart;
  const start = end - query.value.length - 1;
  if (field.selectionEnd !== end || field.value.slice(start, end) !== `/${query.value}`) return closeMenu();
  // Reuse the space after a token when completing in the middle of a draft.
  const replaceEnd = field.value[end] === " " ? end + 1 : end;
  field.setRangeText(`/${name} `, start, replaceEnd, "end");
  draft.value = field.value;
  closeMenu();
  field.focus();
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    submitDraft();
    return;
  }
  if (query.value === null) return;
  const count = choices.value.length;
  if (event.key === "Escape") {
    event.preventDefault();
    closeMenu();
  } else if (!event.shiftKey && count && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    active.value = (active.value + (event.key === "ArrowDown" ? 1 : -1) + count) % count;
    if (activeId.value) document.getElementById(activeId.value)?.scrollIntoView?.({ block: "nearest" });
  } else if (event.key === "Enter" && !event.shiftKey && choices.value[active.value]) {
    event.preventDefault();
    choose(choices.value[active.value].name);
  } else if (["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
    closeMenu();
  }
}

function submitDraft(): void {
  const trimmed = draft.value.trim();
  if (!trimmed || props.disabled) {
    return;
  }

  const submittedDraft = draft.value;
  emit("submitMessage", trimmed, () => {
    if (draft.value === submittedDraft) draft.value = "";
  });
  closeMenu();
}
</script>

<template>
  <section
    id="chat-input-box"
    class="chat-input-box mg-panel"
    aria-label="输入框区域"
  >
    <form class="chat-input-box__form" @submit.prevent="submitDraft">
      <div v-if="query !== null && !props.disabled" class="skill-menu" @mousedown.prevent>
        <div class="skill-menu__heading">
          <strong id="story-skills-label">选择 Skill</strong>
          <span>选中后填入草稿</span>
        </div>
        <ul id="story-skills" role="listbox" aria-labelledby="story-skills-label" class="mg-scroll">
          <li
            v-for="(skill, index) in choices"
            :id="`story-skill-${index}`"
            :key="skill.id"
            role="option"
            :aria-selected="index === active"
            @click="choose(skill.name)"
          >
            <strong>/{{ skill.name }}</strong>
            <span>{{ skill.description }}</span>
          </li>
        </ul>
        <p v-if="!choices.length" role="status">
          {{ skillStore.enabledSkills.length ? "没有匹配的 Skill" : "暂无已启用的 Skill，可在设置中启用。" }}
        </p>
      </div>
      <textarea
        id="story-input-box"
        ref="input"
        v-model="draft"
        class="chat-input-box__textarea mg-scroll"
        name="story-input"
        aria-label="故事输入框"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        :aria-controls="query !== null ? 'story-skills' : undefined"
        :aria-activedescendant="activeId"
        rows="2"
        placeholder="输入行动或对白，输入 / 选择 Skill…"
        :disabled="props.disabled"
        @keydown="handleKeydown"
        @input="updateMenu"
        @blur="closeMenu"
        @click="closeMenu"
        @select="closeMenu"
      />
      <button
        id="chat-submit-signal"
        type="submit"
        class="mg-btn mg-btn--primary mg-glow-pink"
        :disabled="props.disabled"
      >
        发送
      </button>
    </form>
  </section>
</template>

<style scoped>
.chat-input-box__form { position: relative; }
.chat-input-box__textarea { min-width: 0; }
.skill-menu {
  position: absolute;
  z-index: var(--mg-z-content);
  inset-inline: 0;
  bottom: calc(100% + 6px);
  max-width: 32rem;
  border: var(--mg-border-width) solid var(--mg-border);
  border-radius: var(--mg-radius);
  background: var(--mg-bg-card);
  color: var(--mg-text);
  box-shadow: var(--mg-shadow-card);
  overflow: hidden;
}
.skill-menu__heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--mg-border-light);
}
.skill-menu__heading span, .skill-menu li span, .skill-menu p {
  color: var(--mg-text-secondary);
  font-size: 0.875rem;
}
.skill-menu ul {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: min(16rem, 32dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.skill-menu li {
  display: grid;
  gap: 2px;
  padding: 8px 12px;
  border-inline-start: 3px solid transparent;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.skill-menu li:hover, .skill-menu li[aria-selected="true"] {
  background: var(--mg-surface-pink);
}
.skill-menu li[aria-selected="true"] { border-color: var(--mg-accent); }
.skill-menu p { margin: 0; padding: 12px; }
</style>
