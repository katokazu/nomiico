import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { localSqliteRepository } from "@/data/sqlite";
import { usePinTypes } from "@/state/pins";

/** 条件の表示と選択に使う、いまのラベル一覧。読み込み前の項目は undefined のままにする。 */
export function useCriteriaLookups() {
  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });
  const { data: genres } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areas } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });
  const pins = usePinTypes();
  return useMemo(() => ({ tags, genres, areas, pins }), [tags, genres, areas, pins]);
}
