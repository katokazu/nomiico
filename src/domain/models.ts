/**
 * ドメイン型定義。
 *
 * 参照元:
 * - docs/api/api-design.md (Repository契約の型)
 * - docs/database/schema.md (永続化スキーマ)
 * - docs/domain-models/*.md
 *
 * TS層はcamelCase、DB層(snake_case)との変換はdata/sqlite層の境界で行う
 * (docs/standards/coding.md)。
 */

export type SourceType =
  "instagram" | "googlemap" | "tabelog" | "line" | "web" | "screenshot" | "manual";

// MVP: gacha/swipe/roulette + 単一端末回し決め vote/ranking。draft/tournamentは将来
// (docs/adr/0005-decision-engine-scope.md)。
export type DecisionMode =
  "gacha" | "swipe" | "roulette" | "vote" | "ranking" | "draft" | "tournament";

export type SessionStatus = "active" | "completed" | "cancelled";
export type SwipeResult = "kept" | "rejected" | "pending";
export type Revisit = "yes" | "meh" | "no"; // また行きたい / うーん / もういい
export type NotifPermission = "unasked" | "granted" | "denied" | "deferred";
export type TagCategory = "situation" | "custom"; // situation=シーン(プリセット)、custom=ユーザー作成

export interface Tag {
  id: string;
  name: string;
  category: TagCategory;
  icon?: string; // Ioniconsのアイコン名(プリセット選択)
  color?: string; // 表示色(HEX)。プリセットパレットから選択
  isSystem: boolean;
}

/** ジャンルマスタ。店舗とは restaurant_genres で多対多に結ぶ。 */
export interface Genre {
  id: string;
  name: string;
  icon?: string; // Ioniconsのアイコン名(タグと同じプリセット)
  color?: string; // 表示色(HEX)
  isSystem: boolean;
}

/**
 * リスト(docs/specs/lists.md)。店の属性ではなく「いまどの文脈で決めているか」を表す。
 * 店舗とは restaurant_lists で多対多に結ぶ。
 */
export interface RestaurantList {
  id: string;
  name: string;
  icon?: string; // Ioniconsのアイコン名(ラベルと同じプリセット)
  color?: string; // 表示色(HEX)
}

/** エリアマスタ。タグ/ジャンルと同じくマスタ+多対多で店舗に紐づく。 */
export interface Area {
  id: string;
  name: string;
  icon?: string; // Ioniconsのアイコン名(タグと同じプリセット)
  color?: string; // 表示色(HEX)
  isSystem: boolean;
}

/** 本人が付ける営業状態。閉業・休業の店は候補・通知・ウィジェットに出さない。 */
export type BusinessStatus = "closed" | "suspended";

export interface Restaurant {
  id: string;
  name: string;
  sourceUrl?: string;
  extraUrls?: string[]; // 2件目以降のURL。1件目はsourceUrl(重複判定・連携元の代表)
  sourceType: SourceType;
  normalizedUrl?: string;
  thumbnailUrl?: string;
  nearestStation?: string;
  address?: string;
  priceRange?: string; // 固定選択の上限値文字列(domain/priceRange.ts)。取り込みデータは自由文字列もありうる
  memo?: string; // 店舗メモ(訪問記録のメモとは別。行く前に見返す自由記述)
  phone?: string; // 電話番号(入力した表記のまま)
  businessStatus?: BusinessStatus; // 未設定=営業中または未確認
  pinnedAt?: string; // ピン留めした日時(UTC)。未設定=未ピン
  desireLevel: number; // 1..5
  favorite: boolean; // お気に入り(好きな店。殿堂入りとは独立)
  personalRating: number; // 0..5 (0=未評価。星マークの「個人的評価」)
  hallOfFame: boolean; // 殿堂入り
  visited: boolean;
  visitCount: number;
  archived: boolean;
  genres: Genre[];
  areas: Area[];
  /** 所属するリスト(docs/specs/lists.md)。属性ではなく「文脈」で、絞り込みはアクティブなリストで効く。 */
  lists: RestaurantList[];
  tags: Tag[];
  createdAt: string; // UTC ISO8601
  updatedAt: string;
  lastSuggestedAt?: string;
  lastVisitedAt?: string;
}

/** 保存時の入力。メタデータ欠損を通常ケースとして扱う (docs/specs/save-flow.md)。 */
export interface SaveRestaurantInput {
  name?: string; // URLありは暫定名を生成できるため任意、手動保存は必須(呼出側で検証)
  sourceUrl?: string;
  sourceType: SourceType;
  thumbnailUrl?: string;
  desireLevel?: number; // 既定3
  createdAt?: string; // 下書きからの登録では、下書きを最初に保存した日時を引き継ぐ
}

/** 下書きが引き継ぐ、入力途中のフォームのラベル。復元先では名前で照合する。 */
export interface DraftLabel {
  id: string;
  name: string;
}

/** 下書きに残す入力途中のフォーム (docs/specs/drafts.md D8)。メモ・画像・URLは下書き本体が持つ。 */
export interface DraftForm {
  version: 1;
  name?: string;
  address?: string;
  phone?: string;
  priceRange?: string;
  desireLevel?: number;
  personalRating?: number;
  favorite?: boolean;
  hallOfFame?: boolean;
  visited?: boolean;
  genres?: DraftLabel[];
  areas?: DraftLabel[];
  tags?: DraftLabel[];
  lists?: DraftLabel[];
}

/** とりあえず保存した下書き (docs/specs/drafts.md)。決定モード `draft` とは別の概念。 */
export interface Draft {
  id: string;
  memo?: string;
  imageUri?: string;
  urls: string[];
  sourceType: SourceType;
  listId?: string; // 保存時に選んでいたリスト
  listName?: string; // 上のリストの現在の名前。消えていれば undefined
  form?: DraftForm;
  createdAt: string;
  updatedAt: string;
}

export interface SaveDraftInput {
  memo?: string;
  imageUri?: string;
  urls?: string[];
  sourceType?: SourceType;
  listId?: string;
  form?: DraftForm;
}

/** 一覧の表示形式 (docs/specs/save-and-browse.md B5)。 */
export type RestaurantViewMode = "compact" | "normal" | "photo";

export type GachaDrawMode = "single" | "triple";

/** 書き出しについて端末が確かめられた事実だけを残す。外部への保存が終わったかは分からない。 */
export interface ExportRecord {
  generatedAt: string; // ファイルを作れた日時
  sheetOpenedAt?: string; // 共有シートを開いた日時
}

/** 端末内の表示設定。未設定のキーは既定の動きをする。 */
export interface AppPreferences {
  searchSort?: RestaurantSearchSort;
  viewMode?: RestaurantViewMode;
  recentTagIds?: string[];
  reduceMotion?: boolean;
  csvExport?: ExportRecord;
  fullExport?: ExportRecord;
  lastGacha?: { filter: CandidateFilter; drawMode: GachaDrawMode };
  /** 直前に受け取った共有。OSが同じ共有を配り直しても二重に作らないために使う。 */
  lastShare?: { key: string; at: string; kind: "draft" | "restaurant"; id: string };
  searchKeyVersion?: number;
}

export interface ListQuery {
  includeArchived?: boolean; // 既定false
  includeVisited?: boolean; // 既定false
  /**
   * true のとき、いま選んでいるリストに関係なく全店舗を返す(書き出し・バックアップ用)。
   * 既定 false = アクティブなリストの店だけ(docs/specs/lists.md)。
   */
  ignoreActiveList?: boolean;
  tagIds?: string[];
  sortBy?: "createdAt" | "desireLevel" | "lastVisitedAt";
}

/**
 * 記録タブのタイムライン取得条件 (docs/specs/home-and-decision-ux.md #記録タブ思い出)。
 * 並び順はDB側で決める。ページングと両立させるため、JS側での反転はしない。
 */
export interface RecentVisitsQuery {
  /** 取得件数。省略時は全件(書き出し/バックアップ用途)。 */
  limit?: number;
  /** 読み飛ばす件数。limit指定時のみ意味を持つ。 */
  offset?: number;
  /** 行った日の並び順。既定は新しい順(desc)。 */
  direction?: "asc" | "desc";
}

/** 記録タブのタイムライン1ページ。hasMoreは実際に次の記録が存在するかどうか。 */
export interface VisitPage {
  visits: Visit[];
  hasMore: boolean;
}

export interface CandidateQueryOptions {
  /** DB側で返す候補数を制限する。決定モードの事前候補プールに使う。 */
  limit?: number;
  /** JSスコアリング前の概算優先順。高評価・未提案・古い保存を上に寄せる。 */
  orderBy?: "decisionPrefilter";
  /**
   * この集合の中だけから選ぶ(検索結果からのガチャ、docs/adr/0016-search-to-decision.md)。
   * 空配列は候補なし。渡した集合より広がることはない。
   */
  restaurantIds?: string[];
  /** 今回だけ外す店(除外・満席)。 */
  excludeIds?: string[];
}

/** 評価レンジ(0..5、両端含む)。未指定の側は制限なし。0は未評価も含む。 */
export interface RatingRangeCriteria {
  desireLevelMin?: number;
  desireLevelMax?: number;
  personalRatingMin?: number;
  personalRatingMax?: number;
}

export interface CandidateFilter extends RatingRangeCriteria {
  areaIds?: string[];
  genreIds?: string[];
  people?: number;
  scene?: string;
  budgetMax?: number;
  tagIds?: string[];
  excludeVisited?: boolean; // trueで訪問済みを除外。既定はすべて含む
  visitedOnly?: boolean; // trueで訪問済みのみ。excludeVisitedとは排他
  hallOfFame?: boolean; // trueで殿堂入りのみ。訪問済み除外は適用しない
  favoriteOnly?: boolean; // trueでお気に入りのみ
  excludeUnknownBudget?: boolean; // 予算上限の指定時、予算未設定の店を除く。既定は含む
  recentVisitDays?: number; // 直近N暦日(今日を含む)に行った店を除く
}

/**
 * 探すタブの検索条件 (docs/specs/search-tab.md)。
 * 決定モードのCandidateFilterと違い、訪問済み・殿堂入りを既定で含む全保存店舗が母集合。
 */
export interface RestaurantSearchCriteria extends RatingRangeCriteria {
  nameQuery?: string; // キーワード。既定は店名の部分一致
  searchScope?: "all"; // 店名に加えて住所・メモ・ラベルも探す。未指定は店名のみ
  areaIds?: string[];
  genreIds?: string[];
  budgetMax?: number;
  tagIds?: string[]; // シーン等のタグ(いずれかを持つ)
  excludeVisited?: boolean;
  visitedOnly?: boolean;
  hallOfFameOnly?: boolean;
  favoriteOnly?: boolean;
  excludeUnknownBudget?: boolean; // 予算上限の指定時、予算未設定の店を除く。既定は含む
}

/** 探すタブのソートキー。budgetはprice_rangeの数値解釈、日付系はISO文字列比較。 */
export type RestaurantSearchSortKey =
  | "createdAt"
  | "updatedAt"
  | "desireLevel"
  | "personalRating"
  | "budget"
  | "lastVisitedAt";

/** 探すタブのソート指定。検索条件(履歴保存対象)とは独立して扱う。 */
export interface RestaurantSearchSort {
  key: RestaurantSearchSortKey;
  direction: "asc" | "desc";
}

export type SavedSearchKind = "history" | "favorite";
export type SavedConditionCriteria = RestaurantSearchCriteria | CandidateFilter;

/** 検索履歴/お気に入り条件セット (docs/database/schema.md `saved_searches`)。 */
export interface SavedSearch<TCriteria extends SavedConditionCriteria = RestaurantSearchCriteria> {
  id: string;
  kind: SavedSearchKind;
  name?: string; // favoriteのみ
  criteria: TCriteria;
  createdAt: string;
  updatedAt: string; // 履歴は再利用時に更新して新しい順を保つ
}

/**
 * 店舗の閲覧履歴1件。同じ店は最新閲覧に集約され、店舗削除で履歴も消える。
 * 上限(100件)を超えた古い履歴は自動削除される。
 */
export interface ViewHistoryEntry {
  id: string;
  restaurant: Restaurant;
  viewedAt: string; // UTC ISO8601
}

export interface Visit {
  id: string;
  restaurantId: string;
  decisionSessionId?: string; // 決定セッションから記録した場合
  visitedAt: string; // UTC ISO8601
  rating?: number; // 1..5
  memo?: string;
  companion?: string;
  revisit?: Revisit;
  photoUri?: string; // ローカル写真URI(MVP 1枚)
  createdAt: string;
}

export interface AddVisitInput {
  restaurantId: string;
  decisionSessionId?: string;
  visitedAt?: string; // 省略時は現在時刻
  rating?: number;
  memo?: string;
  companion?: string;
  revisit?: Revisit;
  photoUri?: string;
}

/**
 * 振り返りダッシュボードのサマリー (docs/specs/stats-dashboard.md #1-サマリー)。
 * 件数はいずれもアーカイブ済みを除いた母集合で数える。
 */
export interface StatsSummary {
  /** 保存総数(未アーカイブ)。 */
  savedCount: number;
  /** 行った店の数(visited=1)。同じ店に何度行っても1と数える。 */
  visitedRestaurantCount: number;
  /** 未訪問数(= 行きたいの在庫)。 */
  unvisitedCount: number;
  /** 総訪問回数(visits件数)。同じ店への再訪もそれぞれ数える。 */
  totalVisitCount: number;
  /** 殿堂入り数。 */
  hallOfFameCount: number;
}

/** 月別の訪問回数。monthはローカル時刻基準の "YYYY-MM"(記録タブの月見出しと同じ区切り)。 */
export interface MonthlyVisitCount {
  month: string;
  count: number;
}

/** ジャンル/エリア別の訪問回数。1店舗に複数付く前提で重複カウントを許容する。 */
export interface LabelVisitCount {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  count: number;
}

/** 思い出ハイライト1件(写真付きの訪問記録)。指標より写真・店名を主役にする。 */
export interface MemoryHighlight {
  visitId: string;
  restaurantId: string;
  restaurantName: string;
  photoUri: string;
  visitedAt: string; // UTC ISO8601
  hallOfFame: boolean;
}

export interface UserSettings {
  notificationsEnabled: boolean;
  notifyTimes?: string[]; // 例 ["11:00","17:00"]
  notifyMaxPerDay: number; // 既定1
  resurfaceAfterDays: number; // 既定90
  notifPermissionStatus: NotifPermission;
  // Pro課金の有効状態 (docs/adr/0009-billing-and-entitlement.md)。
  // RevenueCat未接続の現状は設定画面のトグルで切り替える。
  proEntitlement: boolean;
}

export interface DecisionCandidate {
  id: string;
  sessionId: string;
  restaurantId: string;
  score?: number; // 「今行くべき」スコア (docs/specs/scoring.md)
  rank?: number;
  swipeResult?: SwipeResult;
  tally: number; // vote/rankingの集計値
}

export interface DecisionSession {
  id: string;
  mode: DecisionMode;
  status: SessionStatus;
  filters?: CandidateFilter;
  participantCount?: number; // vote/rankingのみ
  decidedRestaurantId?: string;
  recordPromptDismissedAt?: string;
  createdAt: string;
  completedAt?: string;
  candidates: DecisionCandidate[];
}

export interface StartSessionOptions {
  participantCount?: number; // vote/ranking用
  candidateLimit?: number; // vote/rankingなど、セッション候補数を明示的に絞る場合
  restaurantIds?: string[]; // 検索結果など、この集合の中だけを候補にする
  excludeIds?: string[]; // 今回だけ外す店
}

export interface ImportBatch {
  id: string;
  sourceLabel?: string;
  fileName?: string;
  createdCount: number;
  skippedCount: number;
  createdAt: string;
}

export interface ParsedRow {
  raw: Record<string, string>;
}

export interface ImportResult {
  batchId: string;
  created: number;
  skipped: number;
  failed: number;
  /** 下書きの件数。店舗とは分けて数える(docs/specs/drafts.md D4)。 */
  drafts?: { created: number; skipped: number; conflicts: number };
  /** 復元できなかった写真の枚数(書き出し時・展開時の欠落を含む)。 */
  missingImages?: number;
  /** Google Takeout の取り込みで、新しい店を入れたリスト名(docs/specs/lists.md #新規保存時)。 */
  addedToList?: string;
}
