import {
  applyPreset,
  DEFAULT_FORM_LAYOUT,
  diffPreset,
  presetFromForm,
  resolveFormLayout,
  type FormPreset,
} from "./formPresets";
import { emptyFormValues } from "./restaurantForm";

const labels = {
  genres: [{ id: "g1", name: "ラーメン" }],
  areas: [{ id: "a1", name: "新橋" }],
  tags: [
    { id: "t1", name: "一人で" },
    { id: "t2", name: "静か" },
  ],
  lists: [],
};
const lunch: FormPreset = {
  priceRange: "2000",
  areas: [{ id: "a1", name: "新橋" }],
  tags: [
    { id: "t1", name: "一人で" },
    { id: "gone", name: "消したタグ" },
  ],
};

describe("登録テンプレート (UX02)", () => {
  it("空欄だけを埋め、入力済みの項目は選んだときだけ置き換える", () => {
    const values = emptyFormValues({ name: "店", urls: ["https://a.example"], tagIds: ["t2"] });
    const { diffs, missing } = diffPreset(values, lunch, labels);
    expect(missing).toEqual(["消したタグ"]);
    expect(diffs.map(({ key, conflict }) => [key, conflict])).toEqual([
      ["priceRange", false],
      ["areas", false],
      ["tags", true],
    ]);
    expect(applyPreset(values, diffs)).toEqual({ ...values, priceRange: "2000", areaIds: ["a1"] });
    expect(applyPreset(values, diffs, new Set(["tags"])).tagIds).toEqual(["t1"]);
  });

  it("本人が消した値を自動で復活させない", () => {
    const { diffs } = diffPreset(emptyFormValues(), lunch, labels, new Set(["priceRange"]));
    expect(applyPreset(emptyFormValues(), diffs).priceRange).toBe("");
  });

  it("入力中の内容から作る値に、店固有のものを含めない", () => {
    const preset = presetFromForm(
      emptyFormValues({
        name: "店",
        address: "住所",
        urls: ["https://a.example"],
        genreIds: ["g1"],
        desireLevel: 5,
      }),
      labels,
    );
    expect(preset).toMatchObject({ desireLevel: 5, genres: [{ id: "g1", name: "ラーメン" }] });
    expect(JSON.stringify(preset)).not.toMatch(/a\.example|住所|店/);
  });
});

describe("登録フォームの並び (UX01)", () => {
  it("未設定なら標準。保存後に増えた項目を補い、店名は隠せない", () => {
    expect(resolveFormLayout(undefined)).toBe(DEFAULT_FORM_LAYOUT);
    const layout = resolveFormLayout([
      { id: "memo", mode: "open" },
      { id: "name", mode: "hidden" },
      { id: "removed" as "memo", mode: "open" },
    ]);
    expect(layout).toHaveLength(DEFAULT_FORM_LAYOUT.length);
    expect(new Set(layout.map(({ id }) => id)).size).toBe(DEFAULT_FORM_LAYOUT.length);
    expect(layout.find(({ id }) => id === "name")?.mode).toBe("open");
    const ids = layout.map(({ id }) => id);
    expect(ids.indexOf("memo")).toBeLessThan(ids.indexOf("name"));
  });
});
