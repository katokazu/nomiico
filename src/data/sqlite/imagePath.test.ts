import { resolveImagePath, toStoredImagePath } from "./imagePath";

const IOS_BASE = "file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/";
const ANDROID_BASE = "file:///data/user/0/com.katokazu.nomiico/files/";

describe("toStoredImagePath", () => {
  it("stores app images as a relative path", () => {
    expect(toStoredImagePath(`${IOS_BASE}images/a.jpg`, IOS_BASE)).toBe("images/a.jpg");
    expect(toStoredImagePath(`${ANDROID_BASE}images/b.png`, ANDROID_BASE)).toBe("images/b.png");
  });

  it("keeps other URIs as they are", () => {
    expect(toStoredImagePath("file:///data/user/0/x/cache/share/c.jpg", ANDROID_BASE)).toBe(
      "file:///data/user/0/x/cache/share/c.jpg",
    );
    expect(toStoredImagePath("https://example.com/a.jpg", IOS_BASE)).toBe(
      "https://example.com/a.jpg",
    );
    expect(toStoredImagePath(undefined, IOS_BASE)).toBeUndefined();
  });
});

describe("resolveImagePath", () => {
  it("prefixes the current app directory to a relative path", () => {
    expect(resolveImagePath("images/a.jpg", IOS_BASE)).toBe(`${IOS_BASE}images/a.jpg`);
  });

  it("keeps other URIs and missing values", () => {
    expect(resolveImagePath("file:///tmp/x.jpg", IOS_BASE)).toBe("file:///tmp/x.jpg");
    expect(resolveImagePath(undefined, IOS_BASE)).toBeUndefined();
    expect(resolveImagePath("images/a.jpg", null)).toBe("images/a.jpg");
  });
});
