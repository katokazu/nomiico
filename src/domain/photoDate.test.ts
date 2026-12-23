import { photoTakenDate } from "./photoDate";

describe("photoTakenDate (V2)", () => {
  const now = new Date(2026, 0, 10, 12);
  it("撮影日だけを返し、不明・壊れた値・未来日は使わない", () => {
    expect(photoTakenDate({ DateTimeOriginal: "2025:12:20 18:30:11", GPSLatitude: 35 }, now)).toBe("2025-12-20");
    expect(photoTakenDate({ DateTimeDigitized: "2026:01:10 23:59:59" }, now)).toBe("2026-01-10");
    for (const raw of [undefined, "", "0000:00:00 00:00:00", "2025:13:40 00:00:00", "2026:01:11 00:00:00", 5]) {
      expect(photoTakenDate({ DateTimeOriginal: raw }, now)).toBeUndefined();
    }
    expect(photoTakenDate(null, now)).toBeUndefined();
  });
});
