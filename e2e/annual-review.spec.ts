import { expect, test, type Page } from "@playwright/test";

const story = (page: Page) => page.locator(".wr-root");
const next = (page: Page) => page.getByRole("button", { name: "次へ" });
const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls: string[] }).calls);

async function goTo(page: Page, id: string) {
  for (let i = 0; i < 12; i += 1) {
    if ((await story(page).getAttribute("data-story")) === id) return;
    const before = await story(page).getAttribute("data-story");
    await next(page).click();
    await expect(story(page)).not.toHaveAttribute("data-story", before ?? "");
  }
  throw new Error(`story not found: ${id}`);
}

/** 表示中のカードの中身が、画面の外へはみ出したり上下のボタンに重なったりしていないか。 */
async function overflowing(page: Page) {
  return page.evaluate(() => {
    const slide = document.querySelector(".wr-slide:not([inert])") as HTMLElement;
    const top = document.querySelector(".wr-progress")!.getBoundingClientRect().bottom;
    const bottom = document.querySelector(".wr-nav")!.getBoundingClientRect().top;
    return [
      ...slide.querySelectorAll("h1,h2,h3,p,button,svg,.wr-strip,.wr-tag,.wr-legend,.wr-rows > *"),
    ]
      .filter((element) => !element.closest(".wr-noren"))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return (
          box.left < -1 ||
          box.right > innerWidth + 1 ||
          box.top < top - 1 ||
          box.bottom > bottom + 1
        );
      })
      .map(
        (element) => `${element.tagName}.${element.getAttribute("class")}: ${element.textContent}`,
      );
  });
}

test("最初から最後まで見て、今日の一店へ戻れる", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("favicon"))
      errors.push(message.text());
  });
  await page.goto("/?data=full");
  await page.getByRole("button", { name: "自動送りを止める" }).click();

  const visited: (string | null)[] = [];
  for (;;) {
    const id = await story(page).getAttribute("data-story");
    visited.push(id);
    if (id === "ending") break;
    await next(page).click();
    await expect(story(page)).not.toHaveAttribute("data-story", id ?? "");
  }
  expect(visited).toEqual([
    "opening",
    "summary",
    "dormant",
    "calendar",
    "streak",
    "months",
    "labels",
    "regular",
    "decisions",
    "achievements",
    "ending",
  ]);
  await page.getByRole("button", { name: "今日の一店を見る" }).click();
  expect(await calls(page)).toEqual(["ready", "home"]);
  expect(errors.filter((text) => !text.includes("404"))).toEqual([]);
});

test("スワイプとタップで前後に動く", async ({ page }) => {
  await page.goto("/?data=full&paused=1");
  await page.mouse.move(320, 400);
  await page.mouse.down();
  await page.mouse.move(60, 405, { steps: 8 });
  await page.mouse.up();
  await expect(story(page)).toHaveAttribute("data-story", "summary");
  await page.touchscreen.tap(330, 150);
  await expect(story(page)).toHaveAttribute("data-story", "dormant");
  await page.touchscreen.tap(20, 150);
  await expect(story(page)).toHaveAttribute("data-story", "summary");
});

test("自動で次へ進み、止めている間は進まない", async ({ page }) => {
  await page.clock.install();
  await page.goto("/?data=full");
  const bar = page.locator(".wr-progress i[data-current]");
  const finish = () =>
    bar.evaluate((element) => element.getAnimations().forEach((animation) => animation.finish()));
  await expect(bar).toHaveCSS("animation-play-state", "running");
  await page.getByRole("button", { name: "自動送りを止める" }).click();
  await expect(bar).toHaveCSS("animation-play-state", "paused");
  await page.getByRole("button", { name: "自動送りを再開" }).click();
  await expect(bar).toHaveCSS("animation-play-state", "running");
  await finish();
  await page.clock.runFor(1500);
  await expect(story(page)).toHaveAttribute("data-story", "summary");
});

test("眠っていたお店と、行った日のカレンダーが実データどおりに出る", async ({ page }) => {
  await page.goto("/?data=full&paused=1");
  await goTo(page, "dormant");
  await page.getByRole("button", { name: /ひなたぼっこ/ }).click();
  expect(await calls(page)).toContain("restaurant:sakana");

  await goTo(page, "calendar");
  const colored = await page
    .locator(".wr-calendar-row .ch-subdomain-bg")
    .evaluateAll(
      (cells) =>
        cells.filter((cell) => (cell as SVGElement).style.fill || cell.getAttribute("fill")).length,
    );
  // 16 回の訪問のうち 5/22 は 2 回なので、色の付く日は 15 日。
  expect(colored).toBe(15);
  // 2026 年は 365 日(年末年始も含む)。月の抜けや重複があると数が変わる。
  await expect(page.locator(".wr-calendar-row .ch-subdomain-bg")).toHaveCount(365);
});

test("年末年始に行った日もカレンダーから消えない", async ({ page }) => {
  await page.goto("/?data=weekly&paused=1");
  await goTo(page, "calendar");
  await expect(page.locator(".wr-calendar-row .ch-subdomain-bg")).toHaveCount(365);
  // 1/1 から 12/31 まで毎週 1 回、53 日ぶんがすべて色付く。
  const colored = await page
    .locator(".wr-calendar-row .ch-subdomain-bg")
    .evaluateAll(
      (cells) =>
        cells.filter((cell) => (cell as SVGElement).style.fill || cell.getAttribute("fill")).length,
    );
  expect(colored).toBe(53);
});

test("記録が少ない年は短いストーリーになる", async ({ page }) => {
  await page.goto("/?data=light&paused=1");
  await expect(page.locator(".wr-slide")).toHaveCount(4);
  await goTo(page, "ending");
  await page.getByRole("button", { name: "画像にしてシェア" }).click();
  expect(await calls(page)).toContain("share");
});

test("記録がない年は、実績を作らずに今日の一店へ案内する", async ({ page }) => {
  await page.goto("/?data=empty&paused=1");
  await goTo(page, "empty");
  await expect(page.getByText("この年はまだ記録がありません")).toBeVisible();
  await expect(page.locator(".wr-slide")).toHaveCount(2);
});

test("未購入では続きがロックされ、店名などの中身は渡らない", async ({ page }) => {
  await page.goto("/?data=full&pro=0&paused=1");
  await goTo(page, "locked");
  await expect(page.locator("body")).not.toContainText("ひなたぼっこ");
  await page.getByRole("button", { name: "nomiico Pro を見る" }).click();
  expect(await calls(page)).toContain("upsell");
});

test("モーション低減では自動で送らない", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?data=full");
  await expect(page.locator(".wr-progress i[data-current]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "自動送りを止める" })).toHaveCount(0);
  await goTo(page, "ending");
});

test("外部へ通信しない", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (!/^(http:\/\/127\.0\.0\.1:4319|data:|blob:)/.test(request.url()))
      external.push(request.url());
  });
  await page.goto("/?data=full&paused=1");
  await goTo(page, "ending");
  expect(external).toEqual([]);
  // ポリシーが実際に効いて、読みに行こうとしても止まることを確かめる。
  const blocked = await page.evaluate(() =>
    fetch("/main.css").then(
      () => false,
      () => true,
    ),
  );
  expect(blocked).toBe(true);
});

for (const [name, viewport] of [
  ["小さい端末", { width: 320, height: 520 }],
  ["標準の端末", { width: 375, height: 700 }],
  ["大きい端末", { width: 430, height: 840 }],
] as const) {
  for (const data of ["full", "weekly"]) {
    test(`${name}で中身がはみ出さない (${data})`, async ({ page }, info) => {
      await page.setViewportSize(viewport);
      // 演出の途中を測らないよう、動きを止めた状態で見る。
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`/?data=${data}`);
      const problems: Record<string, string[]> = {};
      for (;;) {
        const id = (await story(page).getAttribute("data-story")) ?? "";
        await page.waitForTimeout(250);
        await page.screenshot({ path: info.outputPath(`${id}.png`) });
        const found = await overflowing(page);
        if (found.length > 0) problems[id] = found;
        if (id === "ending") break;
        await next(page).click();
        await expect(story(page)).not.toHaveAttribute("data-story", id);
      }
      expect(problems).toEqual({});
    });
  }
}
