import { useQuery } from "@tanstack/react-query";

import { localSqliteRepository } from "@/data/sqlite";
import type { RestaurantList } from "@/domain/models";

const selectFixed = (lists: RestaurantList[]) => lists.filter((list) => !list.smart);

/** ジャンル・エリア・タグ・リストのマスタ。フォームと追記の確認で共用する。 */
export function useFormLabels() {
  const genres = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const areas = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });
  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });
  const lists = useQuery({
    queryKey: ["lists", "all"],
    queryFn: () => localSqliteRepository.lists.listLists(),
    // 店を手で入れられるのは固定リストだけ。
    select: selectFixed,
  });
  return {
    genres: genres.data ?? [],
    areas: areas.data ?? [],
    tags: tags.data ?? [],
    lists: lists.data ?? [],
    isReady: !!genres.data && !!areas.data && !!tags.data && !!lists.data,
  };
}
