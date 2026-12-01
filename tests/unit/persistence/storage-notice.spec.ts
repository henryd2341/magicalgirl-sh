import { render, screen } from "@testing-library/vue";
import { describe, expect, it } from "vitest";
import App from "@/App.vue";

const global = { stubs: { RouterView: { template: '<div>game-content</div>' }, GameDialog: true } };
describe("storage startup state", () => {
  it("keeps an export warning visible while allowing temporary play", () => {
    render(App, { props: { persistenceMode: "memory" }, global });
    expect(screen.getByRole("alert").textContent).toContain("导出完整备份");
    expect(screen.getByText("game-content")).toBeTruthy();
  });
  it("does not mount an empty game after a database opening failure", () => {
    render(App, { props: { persistenceMode: "failed" }, global });
    expect(screen.getByRole("alert").textContent).toContain("不要清除");
    expect(screen.queryByText("game-content")).toBeNull();
    expect(screen.getByRole("button", { name: "重新打开" })).toBeTruthy();
  });
});
