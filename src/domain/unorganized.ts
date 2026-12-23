import type { Restaurant } from "./models";

/**
 * 未整理のお店 (docs/specs/save-and-browse.md A9)。
 * 以前の共有保存が付けた仮名や、エリア・ジャンルのない店を見つけて直せるようにする。
 */
export type UnorganizedReason = "name" | "area" | "genre";

export const UNORGANIZED_LABELS: Record<UnorganizedReason, string> = {
  name: "店名が仮のまま",
  area: "エリアなし",
  genre: "ジャンルなし",
};

const PROVISIONAL_NAMES = new Set(["名称未設定", "スクリーンショットの店", "保存した店"]);

/** 旧版の共有保存が自動で付けた店名か。「example.com の店」はホスト名から作っていた。 */
export function isProvisionalName(name: string): boolean {
  const trimmed = name.trim();
  return (
    trimmed === "" ||
    PROVISIONAL_NAMES.has(trimmed) ||
    /^(?:[a-z0-9-]+\.)+[a-z]{2,} の店$/i.test(trimmed)
  );
}

export function unorganizedReasons(
  restaurant: Pick<Restaurant, "name" | "areas" | "genres">,
): UnorganizedReason[] {
  const reasons: UnorganizedReason[] = [];
  if (isProvisionalName(restaurant.name)) reasons.push("name");
  if (restaurant.areas.length === 0) reasons.push("area");
  if (restaurant.genres.length === 0) reasons.push("genre");
  return reasons;
}
