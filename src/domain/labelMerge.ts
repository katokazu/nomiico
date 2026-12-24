/** ラベルの統合 (docs/specs/follow-up/registration-and-search.md UX07)。 */
export type MergeableLabelKind = "genre" | "area" | "tag";

export interface LabelMergePreview {
  /** 統合元が付いている店の数。 */
  restaurantCount: number;
  /** そのうち、残すラベルも付いている店の数。重ねずに1つにする。 */
  alreadyBoth: number;
  usages: { name: string }[];
  /** 含むと除外が同じラベルになってしまう条件。どちらを残すか決めるまで確定できない。 */
  conflicts: { key: string; name: string }[];
  /** 成り立たなくなるので消える検索履歴の数。 */
  droppedHistory: number;
  draftCount: number;
  templateNames: string[];
}

/** 衝突した条件ごとに、含むと除外のどちらを残すか。 */
export type LabelMergeResolutions = Record<string, "include" | "exclude" | undefined>;

export class LabelMergeConflictError extends Error {
  constructor(readonly conditionName: string) {
    super("label merge conflict");
    this.name = "LabelMergeConflictError";
  }
}
