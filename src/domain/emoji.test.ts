import { lastEmoji } from "./emoji";

it("最後に入れた絵文字を1つだけ残し、文字は受け付けない (QUICK01)", () => {
  expect(lastEmoji("🍜🍣")).toBe("🍣");
  expect(lastEmoji("👨‍👩‍👧")).toBe("👨‍👩‍👧");
  expect(lastEmoji("👍🏽")).toBe("👍🏽");
  expect(lastEmoji("🇯🇵")).toBe("🇯🇵");
  expect(lastEmoji("ラーメン")).toBe("");
  expect(lastEmoji("")).toBe("");
});
