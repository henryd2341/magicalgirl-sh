import { expect, test, type Page } from "@playwright/test";

async function enterTitle(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "点击开始" }).click();
}

test("title and game share live background preferences; settings stay in the current view", async ({ page }) => {
  test.setTimeout(60_000); // Two database starts and the full new-game wizard.
  await enterTitle(page);
  await page.getByRole("button", { name: "系统设置", exact: true }).click();
  const canvas = page.locator(".mg-pixi-bg canvas");
  await expect(canvas).toHaveCount(1);
  await page.getByText("背景模糊动效", { exact: true }).click();
  const effects = page.getByLabel("PixiJS 背景特效");
  await effects.focus();
  await effects.press("Space");
  await expect(canvas).toHaveCount(0);
  await expect(page.getByLabel("背景模糊动效")).toBeDisabled();
  await page.getByRole("button", { name: "Kidcore" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "kidcore");

  await enterTitle(page);
  await expect(canvas).toHaveCount(0);
  await page.getByRole("button", { name: "开始新游戏" }).click();
  await page.getByLabel("角色姓名").fill("审查测试");
  await page.getByRole("button", { name: "下一步" }).click();
  await page.getByRole("button", { name: "下一步" }).click();
  await page.getByRole("button", { name: "确认并开始游戏" }).click();
  await expect(page.getByRole("textbox", { name: "故事输入框" })).toBeVisible();
  await page.getByRole("button", { name: "系统", exact: true }).click();
  await expect(effects).not.toBeChecked();
  await page.getByText("PixiJS 背景特效", { exact: true }).click();
  await expect(canvas).toHaveCount(1);
  await expect(page.getByLabel("背景模糊动效")).not.toBeChecked();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("button", { name: "存档", exact: true }).click();
  await expect(page.getByRole("button", { name: "导出完整备份" })).toBeEnabled();
});

test("Enter on Cancel preserves a saved slot; renamed slots survive reopening", async ({ page }) => {
  await enterTitle(page);
  await page.getByRole("button", { name: "载入存档" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出完整备份" }).click();
  const exported = await (await download).path();
  if (!exported) throw new Error("Backup was not downloaded");
  await page.locator("#save-import-file").setInputFiles(exported);
  await page.locator("#save-import-full-backup").click();
  const slot = page.locator(".save-export-view__slot");
  await expect(slot).toHaveCount(1);

  await enterTitle(page);
  await page.getByRole("button", { name: "载入存档" }).click();
  await slot.getByRole("button", { name: "重命名" }).click();
  await slot.getByRole("textbox").fill("我的测试槽");
  await slot.getByRole("button", { name: "确认" }).click();
  await expect(slot.getByRole("heading")).toContainText("我的测试槽");
  const del = slot.getByRole("button", { name: /删除/ });
  await del.click();
  const confirm = page.getByRole("dialog", { name: "确认" });
  const cancel = confirm.getByRole("button", { name: "取消" });
  await expect(cancel).toBeFocused();
  await cancel.press("Enter");
  await expect(confirm).toHaveCount(0);
  await expect(del).toBeFocused();
  await enterTitle(page);
  await page.getByRole("button", { name: "载入存档" }).click();
  await expect(slot.getByRole("heading")).toContainText("我的测试槽");

  // A failed DB startup must not replace the persisted slot with an empty session.
  await page.route(/\/db\.worker[.-]/, (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("heading", { name: "无法打开本地存档" })).toBeVisible();
  await expect(page.getByRole("button", { name: "点击开始" })).toHaveCount(0);
  await page.unroute(/\/db\.worker[.-]/);
  await enterTitle(page);
  await page.getByRole("button", { name: "载入存档" }).click();
  await expect(slot.getByRole("heading")).toContainText("我的测试槽");
});

test("storage without browser isolation shows the temporary-mode notice and allows export", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/\/$/, async (route) => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers["cross-origin-embedder-policy"];
    delete headers["cross-origin-opener-policy"];
    await route.fulfill({ response, headers });
  });
  await enterTitle(page);
  await expect(page.getByRole("alert").filter({ hasText: "临时存储模式" })).toBeVisible();
  await page.getByRole("button", { name: "系统设置", exact: true }).click();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await page.getByRole("button", { name: "载入存档" }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出完整备份" }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/\.json$/);
});
