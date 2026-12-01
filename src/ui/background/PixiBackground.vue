<template>
  <div ref="canvasHost" class="mg-pixi-bg" aria-hidden="true"></div>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { pixiEnabled, pixiBlur, theme } from "@/composables/displayPreferences";
import type { PixiEffects } from "./pixiEffects";

const canvasHost = ref<HTMLDivElement>();

watch([canvasHost, pixiEnabled, pixiBlur, theme], async ([host, enabled, blur, colorScheme], _, onCleanup) => {
  if (!host || !enabled) return;
  let cancelled = false;
  let effects: PixiEffects | undefined;
  onCleanup(() => {
    cancelled = true;
    effects?.destroy();
  });
  try {
    const { PixiEffects } = await import("./pixiEffects");
    if (cancelled) return;
    effects = new PixiEffects();
    await effects.init({ container: host, colorScheme, blur });
  } catch (error) {
    effects?.destroy();
    console.warn("背景特效无法启动。", error);
  }
}, { flush: "post" });
</script>

<style lang="scss" scoped>
.mg-pixi-bg {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;

  canvas {
    display: block;
  }
}
</style>
