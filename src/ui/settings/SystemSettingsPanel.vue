<script setup lang="ts">
import { fontSize, applyFontSize } from "@/composables/useFontSize";
import { sceneVolume, battleVolume, masterVolume } from "@/composables/useAudio";
import { setBattleEffects, useBattleEffects } from "@/composables/useBattleEffects";
import { pixiEnabled, pixiBlur, theme, themes } from "@/composables/displayPreferences";
const { preference, effectiveMode } = useBattleEffects();

function onFontSizeChange(e: Event) {
  const val = parseInt((e.target as HTMLInputElement).value, 10);
  if (!isNaN(val)) applyFontSize(val);
}

function onSceneVolChange(e: Event) {
  const val = parseFloat((e.target as HTMLInputElement).value);
  if (!isNaN(val)) sceneVolume.value = val;
}

function onBattleVolChange(e: Event) {
  const val = parseFloat((e.target as HTMLInputElement).value);
  if (!isNaN(val)) battleVolume.value = val;
}

function onMasterVolChange(e: Event) {
  const val = parseFloat((e.target as HTMLInputElement).value);
  if (!isNaN(val)) masterVolume.value = val;
}
</script>

<template>
  <div class="mg-system-settings-panel">
    <div class="mg-sys-section">
      <h3>主题切换</h3>
      <div class="mg-theme-options">
        <button v-for="option in themes" :key="option.id" class="mg-theme-btn"
          :class="{ 'mg-theme-btn--active': theme === option.id }" :aria-pressed="theme === option.id" @click="theme = option.id">
          <i :class="`fas ${option.icon}`"></i> {{ option.label }}
        </button>
      </div>
    </div>
    <div class="mg-sys-section">
      <h3><i class="fas fa-bolt"></i> 性能设置</h3>
      <p class="mg-sys-section__hint">关闭背景特效可减少图形资源占用。</p>
      <label class="mg-toggle">
        <input v-model="pixiEnabled" type="checkbox" />
        <span class="mg-toggle__slider"></span>
        <span class="mg-toggle__label">PixiJS 背景特效</span>
      </label>
      <label class="mg-toggle" :class="{ 'mg-toggle--disabled': !pixiEnabled }">
        <input v-model="pixiBlur" type="checkbox" :disabled="!pixiEnabled" />
        <span class="mg-toggle__slider"></span>
        <span class="mg-toggle__label">背景模糊动效</span>
      </label>
    </div>
    <div class="mg-sys-section">
      <h3 class="mg-sys-section__title"><label for="battle-effects-mode">战斗演出</label></h3>
      <select id="battle-effects-mode" :value="preference" @change="setBattleEffects(($event.target as HTMLSelectElement).value)">
        <option value="standard">标准 · 魔法特效</option>
        <option value="reduced">精简 · 局部反馈</option>
        <option value="off">关闭 · 即时结果</option>
      </select>
      <p v-if="preference === 'standard' && effectiveMode === 'reduced'">已遵循系统的减少动态效果设置。</p>
    </div>
    <!-- Font Size -->
    <div class="mg-sys-section">
      <h3 class="mg-sys-section__title">
        <i class="fas fa-font"></i> 字号调整
      </h3>
      <div class="mg-sys-slider">
        <span class="mg-sys-slider__label">12px</span>
        <input
          type="range"
          class="mg-sys-slider__input"
          min="12"
          max="24"
          step="1"
          :value="fontSize"
          @input="onFontSizeChange"
        />
        <span class="mg-sys-slider__label">24px</span>
        <span class="mg-sys-slider__value">{{ fontSize }}px</span>
      </div>
    </div>

    <!-- Volume Controls -->
    <div class="mg-sys-section">
      <h3 class="mg-sys-section__title">
        <i class="fas fa-volume-up"></i> 音量控制
      </h3>

      <div class="mg-sys-slider">
        <span class="mg-sys-slider__icon"><i class="fas fa-music"></i></span>
        <span class="mg-sys-slider__name">场景音量</span>
        <input
          type="range"
          class="mg-sys-slider__input mg-sys-slider__input--wide"
          min="0"
          max="1"
          step="0.05"
          :value="sceneVolume"
          @input="onSceneVolChange"
        />
        <span class="mg-sys-slider__value">{{ Math.round(sceneVolume * 100) }}%</span>
      </div>

      <div class="mg-sys-slider">
        <span class="mg-sys-slider__icon"><i class="fas fa-crosshairs"></i></span>
        <span class="mg-sys-slider__name">战斗音量</span>
        <input
          type="range"
          class="mg-sys-slider__input mg-sys-slider__input--wide"
          min="0"
          max="1"
          step="0.05"
          :value="battleVolume"
          @input="onBattleVolChange"
        />
        <span class="mg-sys-slider__value">{{ Math.round(battleVolume * 100) }}%</span>
      </div>

      <div class="mg-sys-slider">
        <span class="mg-sys-slider__icon"><i class="fas fa-volume-down"></i></span>
        <span class="mg-sys-slider__name">总音量</span>
        <input
          type="range"
          class="mg-sys-slider__input mg-sys-slider__input--wide"
          min="0"
          max="1"
          step="0.05"
          :value="masterVolume"
          @input="onMasterVolChange"
        />
        <span class="mg-sys-slider__value">{{ Math.round(masterVolume * 100) }}%</span>
      </div>
    </div>
  </div>
</template>
