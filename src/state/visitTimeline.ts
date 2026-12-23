import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant, Visit } from "@/domain/models";

export interface VisitWithRestaurant {
  visit: Visit;
  restaurant: Restaurant | null;
}

/** 訪問へ店舗を結び付ける。店舗はまとめて1回で引く(1件ずつだとN+1になる)。 */
export async function withRestaurants(visits: Visit[]): Promise<VisitWithRestaurant[]> {
  const ids = [...new Set(visits.map((visit) => visit.restaurantId))];
  const restaurants = await localSqliteRepository.restaurants.findByIds(ids);
  const byId = new Map(restaurants.map((restaurant) => [restaurant.id, restaurant]));
  return visits.map((visit) => ({ visit, restaurant: byId.get(visit.restaurantId) ?? null }));
}
