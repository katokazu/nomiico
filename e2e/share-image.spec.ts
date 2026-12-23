import { expect, test, type Page } from "@playwright/test";

interface Harness {
  calls: string[];
  images: Record<string, string>;
  card: { hero: { name: string | null } };
  show: (format: "story" | "square") => void;
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as Harness).calls);

/** できた PNG の大きさと、暖簾・夜の背景の色が出ているか。 */
function inspect(page: Page, key: string) {
  return page.evaluate(async (name) => {
    const image = new Image();
    image.src = `data:image/png;base64,${(window as unknown as Harness).images[name]}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
    return {
      size: [image.width, image.height],
      noren: pixel(60, 40),
      night: pixel(4, image.height - 4),
    };
  }, key);
}

for (const [format, height] of [
  ["story", 1920],
  ["square", 1080],
] as const) {
  test(`${format} の PNG を通信なしで作れる`, async ({ page }) => {
    const errors: string[] = [];
    const requests: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => requests.push(request.url()));
    await page.goto(`/?view=share&format=${format}&names=1`);
    await expect.poll(() => calls(page), { timeout: 15_000 }).toEqual([`rendered:${format}`]);
    await expect(page.getByRole("img")).toBeVisible();
    const box = (await page.getByRole("img").boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.abs(box.x * 2 + box.width - viewport.width)).toBeLessThan(2);
    expect(box.height).toBeLessThanOrEqual(viewport.height);
    expect(await inspect(page, format)).toEqual({
      size: [1080, height],
      noren: [217, 72, 43, 255],
      night: [29, 20, 18, 255],
    });
    expect(errors).toEqual([]);
    expect(
      requests.filter((url) => !/^(data|blob):|^http:\/\/127\.0\.0\.1:4319\//.test(url)),
    ).toEqual([]);
  });
}

test("同梱フォントに無い文字があっても作れる", async ({ page }) => {
  await page.goto("/?view=share&names=1&rare=1");
  await expect.poll(() => calls(page), { timeout: 15_000 }).toEqual(["rendered:story"]);
});

test("店名を載せない設定では、描画側に店名が渡らない", async ({ page }) => {
  await page.goto("/?view=share&names=0");
  const card = await page.evaluate(() => JSON.stringify((window as unknown as Harness).card));
  expect(card).not.toContain("ひなたぼっこ");
  expect(card).not.toContain("麺や");
});

test("続けて切り替えると、最後に選んだ形だけが届く", async ({ page }) => {
  await page.goto("/?view=share&format=story");
  await expect.poll(() => calls(page), { timeout: 15_000 }).toEqual(["rendered:story"]);
  await page.evaluate(async () => {
    const { show } = window as unknown as Harness;
    const frame = () => new Promise((resolve) => setTimeout(resolve, 0));
    show("square");
    await frame();
    show("story");
    await frame();
    show("square");
  });
  await expect
    .poll(() => calls(page), { timeout: 15_000 })
    .toEqual(["rendered:story", "rendered:square"]);
});
