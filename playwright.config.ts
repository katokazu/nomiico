import { defineConfig } from "@playwright/test";

/**
 * 年間振り返りのストーリーズの操作テスト (docs/testing/strategy.md)。
 * ネイティブアプリは Playwright で動かせないため、DOM コンポーネントだけを
 * 固定データで表示する検証ページ(e2e/harness)を開いて確かめる。
 * ブラウザは端末に入っている Chrome を使う。無い環境では PW_CHANNEL で切り替える。
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: "http://127.0.0.1:4319",
    channel: process.env.PW_CHANNEL ?? "chrome",
    viewport: { width: 375, height: 720 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
  },
  webServer: {
    command: "node e2e/harness/serve.mjs",
    url: "http://127.0.0.1:4319",
    reuseExistingServer: !process.env.CI,
  },
});
