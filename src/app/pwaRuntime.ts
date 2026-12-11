import { ref } from "vue";

export const offlinePreparation = ref<"idle" | "preparing" | "ready" | "failed" | "unsupported">("idle");

export async function registerPwa() {
  if (!import.meta.env.PROD) return;
  if (!("serviceWorker" in navigator)) {
    offlinePreparation.value = "unsupported";
    return;
  }

  offlinePreparation.value = "preparing";
  try {
    const registration = await navigator.serviceWorker.register("/sw.js");
    const watchInstallation = () => {
      const worker = registration.installing;
      if (!worker) return;
      const updateState = () => {
        if (["installed", "activating", "activated"].includes(worker.state)) {
          offlinePreparation.value = "ready";
        } else if (worker.state === "redundant" && !registration.active) {
          offlinePreparation.value = "failed";
        }
      };
      worker.addEventListener("statechange", updateState);
      updateState();
    };
    registration.addEventListener("updatefound", watchInstallation);
    if (registration.active || registration.waiting) {
      offlinePreparation.value = "ready";
    }
    watchInstallation();
  } catch (error) {
    offlinePreparation.value = "failed";
    console.warn("Offline preparation failed", error);
  }
}
