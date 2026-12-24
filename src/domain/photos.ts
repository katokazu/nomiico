/**
 * 店舗写真 (docs/specs/follow-up/registration-and-search.md UX10・QUICK04)。
 * 並びの先頭が表紙。表示位置は画像上の中心を縦横 0〜1 で持ち、切り抜いて見せるときだけ使う。
 */
export interface RestaurantPhoto {
  uri: string;
  focusX: number;
  focusY: number;
}

export const CENTER = 0.5;

export function toPhoto(
  uri: string,
  focusX: number = CENTER,
  focusY: number = CENTER,
): RestaurantPhoto {
  return { uri, focusX: clampFocus(focusX), focusY: clampFocus(focusY) };
}

export function clampFocus(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : CENTER;
}

/** 同じ画像を重ねず、まだ無いものだけを後ろに足す。 */
export function addPhotos(photos: RestaurantPhoto[], uris: string[]): RestaurantPhoto[] {
  const known = new Set(photos.map((photo) => photo.uri));
  const added = uris.filter((uri) => !known.has(uri) && known.add(uri));
  return [...photos, ...added.map((uri) => toPhoto(uri))];
}

/** 表紙だけを差し替える。未指定なら表紙を外し、残りの先頭が次の表紙になる。 */
export function replaceCover(
  photos: RestaurantPhoto[],
  uri: string | undefined,
): RestaurantPhoto[] {
  if (uri && photos[0]?.uri === uri) return photos;
  const rest = photos.slice(1).filter((photo) => photo.uri !== uri);
  return uri ? [toPhoto(uri), ...rest] : rest;
}

export function movePhoto(photos: RestaurantPhoto[], from: number, to: number): RestaurantPhoto[] {
  if (to < 0 || to >= photos.length) return photos;
  const next = [...photos];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * 切り抜いて見せるときのずらし量。画像の focus の点を、枠の中央にできるだけ近づける。
 * 枠に余白が出ないところで止める。
 */
export function coverLayout(
  frame: { width: number; height: number },
  image: { width: number; height: number },
  focus: Pick<RestaurantPhoto, "focusX" | "focusY">,
): { width: number; height: number; left: number; top: number } {
  const scale = Math.max(frame.width / image.width, frame.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const offset = (size: number, room: number, at: number) =>
    Math.min(0, Math.max(room - size, room / 2 - size * at)) || 0;
  return {
    width,
    height,
    left: offset(width, frame.width, focus.focusX),
    top: offset(height, frame.height, focus.focusY),
  };
}

/** 2つの並びをつなぐ。前にある画像は重ねない。 */
export function mergePhotos(
  first: RestaurantPhoto[],
  second: RestaurantPhoto[],
): RestaurantPhoto[] {
  const known = new Set(first.map((photo) => photo.uri));
  return [...first, ...second.filter((photo) => !known.has(photo.uri))];
}

/** 並びの中の1枚を表紙(先頭)にする。無ければそのまま。 */
export function coverFirst(photos: RestaurantPhoto[], uri: string | undefined): RestaurantPhoto[] {
  const index = photos.findIndex((photo) => photo.uri === uri);
  return index > 0 ? movePhoto(photos, index, 0) : photos;
}

export function parsePhotos(value: unknown): RestaurantPhoto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { uri, focusX, focusY } = item as Record<string, unknown>;
    return typeof uri === "string" && uri
      ? [toPhoto(uri, clampFocus(focusX), clampFocus(focusY))]
      : [];
  });
}
