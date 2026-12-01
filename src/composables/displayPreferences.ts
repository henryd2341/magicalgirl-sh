import { ref, watch } from "vue";

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Session-only preference. */ }
}

export const themes = [
  { id: "e-girl", label: "E-girl / E-boy", icon: "fa-heart" },
  { id: "kidcore", label: "Kidcore", icon: "fa-star" },
  { id: "pastel-brutalism", label: "Pastel Brutalism", icon: "fa-square" },
] as const;

const savedTheme = read("mg-theme");
export const theme = ref(themes.find((entry) => entry.id === savedTheme)?.id ?? "e-girl");
export const pixiEnabled = ref(read("mg-pixi-enabled") !== "false");
export const pixiBlur = ref(read("mg-pixi-blur") !== "false");

document.documentElement.dataset.theme = theme.value;
watch(theme, (id) => {
  document.documentElement.dataset.theme = id;
  save("mg-theme", id);
});
watch(pixiEnabled, (on) => save("mg-pixi-enabled", String(on)));
watch(pixiBlur, (on) => save("mg-pixi-blur", String(on)));
