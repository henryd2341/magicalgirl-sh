import { computed } from "vue";
import { theme } from "./displayPreferences";

type ThemeDeco = {
  statusEmoji: string;
  chatKaomoji: string;
  splashKaomoji: string[];
};

const E_GIRL: ThemeDeco = {
  statusEmoji: "(>_<)",
  chatKaomoji: "(>_<)",
  splashKaomoji: ["★", "(>_<)", "♡", "✧", "(^_^)", "♡", "☆", "(/_\\ )", "♡"],
};

const KIDCORE: ThemeDeco = {
  statusEmoji: "",
  chatKaomoji: "",
  splashKaomoji: [],
};

const PASTEL: ThemeDeco = {
  statusEmoji: "",
  chatKaomoji: "",
  splashKaomoji: [],
};

const THEME_MAP: Record<string, ThemeDeco> = {
  "e-girl": E_GIRL,
  kidcore: KIDCORE,
  "pastel-brutalism": PASTEL,
};

const deco = computed(() => THEME_MAP[theme.value]);

export function useThemeDeco() {
  return { deco, E_GIRL, KIDCORE, PASTEL };
}
