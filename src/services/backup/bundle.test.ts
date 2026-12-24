import {
  BUNDLE_APP,
  BUNDLE_TYPE,
  BUNDLE_VERSION,
  isBundleText,
  parseBundle,
  serializeBundle,
  type BackupBundle,
} from "./bundle";

function sampleBundle(): BackupBundle {
  return {
    app: BUNDLE_APP,
    type: BUNDLE_TYPE,
    version: BUNDLE_VERSION,
    exportedAt: "2026-07-08T00:00:00.000Z",
    restaurants: [
      {
        ref: "r1",
        name: "焼鳥や",
        extraUrls: [],
        genres: ["焼鳥"],
        areas: [],
        lists: [],
        tags: [],
        pins: [
          {
            name: "今週行く",
            color: "red",
            icon: "pin",
            pinnedAt: "2026-07-01T00:00:00.000Z",
            release: { kind: "week", expiresAt: "2026-07-08T00:00:00.000Z" },
          },
        ],
        desireLevel: 3,
        favorite: false,
        personalRating: 0,
        hallOfFame: false,
        visited: false,
        visitCount: 0,
        archived: false,
      },
    ],
    visits: [],
    drafts: [],
    pinTypes: [{ id: "p1", name: "今週行く", color: "red", icon: "pin" }],
    missingImages: 0,
    images: {},
  };
}

describe("bundle serialize/parse", () => {
  it("round-trips", () => {
    const bundle = sampleBundle();
    const parsed = parseBundle(serializeBundle(bundle));
    expect(parsed).toEqual(bundle);
  });

  it("下書きの無い旧形式は0件として読み、壊れた下書きの行だけを除く", () => {
    const { drafts: _drafts, missingImages: _missing, ...old } = sampleBundle();
    expect(parseBundle(JSON.stringify({ ...old, version: 1 }))?.drafts).toEqual([]);
    const draft = { ref: "d1", urls: [], memo: "渋谷の焼肉屋", createdAt: "2026-07-01T00:00:00.000Z" };
    const parsed = parseBundle(JSON.stringify({ ...old, drafts: [draft, { memo: "IDなし" }, null] }));
    expect(parsed?.drafts).toEqual([draft]);
  });

  it("detects bundle text", () => {
    expect(isBundleText(serializeBundle(sampleBundle()))).toBe(true);
    expect(isBundleText("name,url\na,b")).toBe(false);
  });

  it("rejects invalid input", () => {
    expect(parseBundle("not json")).toBeNull();
    expect(parseBundle(JSON.stringify({ app: "other", type: BUNDLE_TYPE }))).toBeNull();
    expect(parseBundle(JSON.stringify({ app: BUNDLE_APP, type: BUNDLE_TYPE }))).toBeNull();
    expect(
      parseBundle(
        JSON.stringify({ app: BUNDLE_APP, type: BUNDLE_TYPE, restaurants: [], visits: [] }),
      ),
    ).toBeNull(); // images 欠落
  });
});
