import { buildExternalMapUrl } from "./externalMap";

describe("buildExternalMapUrl", () => {
  it("opens the source url as-is when it is a Google Maps link", () => {
    const url = "https://maps.app.goo.gl/abc123";
    expect(buildExternalMapUrl({ name: "ことぶき", areas: [], sourceUrl: url })).toBe(url);
  });

  it("falls back to a map search url for non-map sources", () => {
    const result = buildExternalMapUrl({
      name: "大衆酒場 ことぶき",
      areas: [{ id: "area-1", name: "渋谷", isSystem: false }],
      sourceUrl: "https://www.instagram.com/p/xyz/",
    });
    expect(result).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("大衆酒場 ことぶき 渋谷")}`,
    );
  });

  it("finds a Google Maps link among extra urls", () => {
    const mapUrl = "https://maps.app.goo.gl/xyz789";
    const result = buildExternalMapUrl({
      name: "ことぶき",
      areas: [],
      sourceUrl: "https://www.instagram.com/p/xyz/",
      extraUrls: [mapUrl],
    });
    expect(result).toBe(mapUrl);
  });

  it("ignores non-http(s) source urls", () => {
    const result = buildExternalMapUrl({
      name: "ことぶき",
      areas: [],
      sourceUrl: "javascript:alert(1)",
    });
    expect(result.startsWith("https://www.google.com/maps/search/")).toBe(true);
  });

  it("builds a search url from name only when no metadata exists", () => {
    const result = buildExternalMapUrl({ name: "ことぶき", areas: [] });
    expect(result).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("ことぶき")}`,
    );
  });
});
