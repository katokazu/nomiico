import type { SmartCriteria, SmartList } from "@/domain/smartList";
import type { AnnualReviewSource } from "@/domain/annualReview";
import type { BulkChange } from "@/domain/bulkEdit";
import type { LabelKind } from "@/domain/criteriaParts";
import type {
  LabelMergePreview,
  LabelMergeResolutions,
  MergeableLabelKind,
} from "@/domain/labelMerge";
import type { PinChange, PinColor, PinCounts, PinType } from "@/domain/pins";
import type { ScheduledReminder } from "@/domain/resurfacingPlan";
import type { BackupBundle } from "@/services/backup/bundle";

import type {
  AddVisitInput,
  AppPreferences,
  Area,
  CandidateFilter,
  CandidateQueryOptions,
  DataCounts,
  DecisionHistoryEntry,
  DecisionMode,
  DecisionSession,
  Draft,
  Genre,
  ImageReference,
  ImportPreview,
  ImportResult,
  LabelVisitCount,
  ListQuery,
  MemoryHighlight,
  MonthlyVisitCount,
  NotifPermission,
  ParsedRow,
  RecentVisitsQuery,
  Restaurant,
  RestaurantList,
  RestaurantSearchCriteria,
  RestaurantSearchSort,
  SaveDraftInput,
  SavedSearch,
  SaveRestaurantInput,
  StartSessionOptions,
  StatsSummary,
  SwipeResult,
  Tag,
  TagCategory,
  TrashedRestaurant,
  TrashedVisit,
  UserSettings,
  ViewHistoryEntry,
  Visit,
  VisitPage,
  UndoDecisionResult,
} from "@/domain/models";

/**
 * Repositoryインターフェース (docs/api/api-design.md)。
 *
 * MVPはサーバーを持たないため、これがアプリ層と永続化層の唯一の境界であり、
 * 将来のリモート同期(Supabase)を差し込む同期シームでもある
 * (docs/adr/0002-local-first-with-sync-seam.md)。
 *
 * 全メソッドは呼出側が暗黙に持つ現在のowner_idスコープ内で動作する。
 * 実装はLocalSqliteRepository(同期SQLite)でも、インターフェースは将来のリモート実装と
 * 一致させるためPromiseで統一する。
 */

export interface RestaurantRepository {
  create(input: SaveRestaurantInput): Promise<Restaurant>;
  findById(id: string): Promise<Restaurant | null>;
  /**
   * 複数店舗をまとめて引く。findByIdはタグ/ジャンル/エリアの解決で1件あたり4クエリ出るため、
   * 一覧から参照店舗をまとめて解決する用途では必ずこちらを使う(N+1回避)。
   * 見つからないIDは結果に含まれない。順序は保証しない。
   */
  findByIds(ids: string[]): Promise<Restaurant[]>;
  /** 主URL・追加URLのどちらかが一致する店。主URLの一致を優先する。 */
  findByNormalizedUrl(normalizedUrl: string): Promise<Restaurant | null>;
  /** 正規化した店名が一致する店(重複候補の提示用。アーカイブ済み・別リストも含む)。 */
  findByName(name: string): Promise<Restaurant[]>;
  list(query: ListQuery): Promise<Restaurant[]>;
  update(id: string, patch: Partial<Restaurant>): Promise<Restaurant>;
  setArchived(id: string, archived: boolean): Promise<void>;
  /** 全リストのアーカイブ済みの店を、更新の新しい順に。 */
  listArchived(): Promise<Restaurant[]>;
  /** お気に入りだけを切り替える。更新日時は変えない(一覧の並びを動かさない)。 */
  setFavorite(id: string, favorite: boolean): Promise<void>;
  /**
   * いまのリストで有効なピンが付いた店を、新しく付けた順に。1店1行。
   * pinIds を渡すと、そのいずれかが付いた店だけ(通常ピンは NORMAL_PIN_ID)。
   */
  /** いま選んでいるリストの条件に合い、一覧に出る店か。「すべて」なら true。 */
  isInActiveList(id: string): Promise<boolean>;
  /** ホームの「最近登録した店」「最近行った店」。いま選んでいるリストの中だけ。 */
  listForHome(kind: HomeRestaurantKind, limit: number): Promise<Restaurant[]>;
  listPinned(pinIds?: string[]): Promise<Restaurant[]>;
  countPinned(): Promise<PinCounts>;
  /** 登録の状況。バックアップの案内の目安に使う。since より後に登録した店も数える。 */
  getRegistrationStats(since?: string): Promise<{ firstCreatedAt?: string; createdSince: number }>;
  /** 完全に消す。登録の取り消し用で、画面からの削除は TrashRepository を使う。 */
  delete(id: string): Promise<void>;
  /** 決定用の候補集合。archived除外が既定。訪問済みは既定で含み、excludeVisited/visitedOnlyで絞る。 */
  pickCandidates(filter: CandidateFilter, options?: CandidateQueryOptions): Promise<Restaurant[]>;
  /** 決定用候補の件数。条件フォームの件数表示や緩和提案で全行ロードを避ける。 */
  countCandidates(
    filter: CandidateFilter,
    options?: Pick<CandidateQueryOptions, "restaurantIds" | "excludeIds">,
  ): Promise<number>;
  /** search と同じ条件・いまのリストでの件数。 */
  countSearch(criteria: RestaurantSearchCriteria): Promise<number>;
  /**
   * 探すタブの検索。未アーカイブ全店舗(訪問済み含む)からAND条件で絞る。
   * sort省略時は更新日時の降順。予算/最終訪問日の未設定行は昇降順に関わらず末尾。
   */
  search(
    criteria: RestaurantSearchCriteria,
    sort?: RestaurantSearchSort,
    /** ignoreActiveList: いま選んでいるリストで絞らず、全リストから探す(追記先・統合先の選択用)。 */
    options?: { ignoreActiveList?: boolean },
  ): Promise<Restaurant[]>;
}

/**
 * とりあえず保存した下書き (docs/specs/drafts.md、docs/adr/0014-drafts.md)。
 * 全リスト分をまとめて扱い、いま選んでいるリストでは絞らない。
 */
export interface DraftRepository {
  create(input: SaveDraftInput): Promise<Draft>;
  findById(id: string): Promise<Draft | null>;
  /** 新しい順(作成日時の降順、同時刻はID順)。 */
  list(): Promise<Draft[]>;
  count(): Promise<number>;
  /**
   * キーが渡された項目だけを上書きする(undefinedは空に戻す)。
   * expectedUpdatedAtが現在の値と違えばDraftConflictErrorで止め、古い画面からの上書きを防ぐ。
   */
  update(id: string, patch: SaveDraftInput, expectedUpdatedAt?: string): Promise<Draft>;
  delete(id: string): Promise<void>;
  /**
   * 正式登録・追記の確定で下書きを消し込む。対象が無い・更新済みならDraftConflictError。
   * 店舗の書き込みと同じトランザクションの中で呼ぶ。
   */
  consume(id: string, expectedUpdatedAt: string): Promise<void>;
  /** 消した下書きを同じID・日時で戻す(登録の取り消し用)。 */
  restore(draft: Draft): Promise<void>;
  /** 正規化したURLが一致する下書き。 */
  findByNormalizedUrl(normalizedUrl: string): Promise<Draft | null>;
}

/** ラベルを参照している保存済みの条件。 */
export interface ConditionUsage {
  place: "favorite" | "lastGacha" | "smartList" | "shortcut";
  name: string;
}

export interface ConditionRepository {
  /** そのラベルを使っている条件。消す・まとめる前に影響を示すために使う。 */
  listUsages(kind: LabelKind, id: string): Promise<ConditionUsage[]>;
  /** 統合で変わる店・条件・下書き・テンプレートを数える。何も書き換えない。 */
  previewLabelMerge(
    kind: MergeableLabelKind,
    fromId: string,
    toId: string,
  ): Promise<LabelMergePreview>;
  /**
   * 参照をすべて付け替えてから統合元を消す。過去の決定結果は変えない。必ず transaction に包む。
   * 含むと除外が衝突する条件が決まっていなければ LabelMergeConflictError で止める。
   */
  mergeLabels(
    kind: MergeableLabelKind,
    fromId: string,
    toId: string,
    resolutions?: LabelMergeResolutions,
  ): Promise<void>;
}

/** 選んだ店の一括編集 (docs/specs/follow-up/registration-and-search.md UX08)。 */
export interface BulkEditRepository {
  /**
   * 変更前がいまの内容と同じかを確かめてから書く。違う店・消えた店があれば、
   * 何も書かずに BulkEditStaleError で止める。必ず transaction に包む。
   */
  apply(changes: BulkChange[]): Promise<void>;
}

/** 色付きピンの種類と、店への付け外し (docs/specs/follow-up/pins-and-personalization.md)。 */
export interface PinRepository {
  listTypes(): Promise<PinType[]>;
  createType(input: { name: string; color: PinColor; icon: string }): Promise<PinType>;
  updateType(id: string, patch: Partial<Pick<PinType, "name" | "color" | "icon">>): Promise<void>;
  reorderTypes(ids: string[]): Promise<void>;
  /** 種類を消す。店からはその種類だけが外れ、店・通常ピン・ほかの色は残る。 */
  deleteType(id: string): Promise<void>;
  /** その種類が付いた店の数(アーカイブ・期限切れを含む。ゴミ箱は除く)。 */
  countUsage(id: string): Promise<number>;
  /** 次に期限が来る日時。画面を開いたまま期限を過ぎたときの読み直しに使う。 */
  nextExpiry(): Promise<string | null>;
  /** 渡したピンだけを変える。店の更新日時は変えない。複数文になるので transaction に包む。 */
  setPins(restaurantId: string, changes: PinChange[]): Promise<void>;
}

/** 探すタブの検索履歴/お気に入り条件 (docs/specs/search-tab.md)。 */
export interface SavedSearchRepository {
  /** 検索履歴。新しい順に最大件数(既定10)まで。 */
  listHistory(): Promise<SavedSearch[]>;
  /** 履歴に追加。空条件は無視、同一条件は時刻更新、上限超過分の古い履歴は削除する。 */
  addHistory(criteria: RestaurantSearchCriteria): Promise<void>;
  /** お気に入り条件セット。新しい順。 */
  listFavorites(): Promise<SavedSearch[]>;
  addFavorite(name: string, criteria: RestaurantSearchCriteria): Promise<SavedSearch>;
  /** 決定モード共通フォームの条件履歴。検索条件とは分離して保持する。 */
  listDecisionHistory(): Promise<SavedSearch<CandidateFilter>[]>;
  addDecisionHistory(criteria: CandidateFilter): Promise<void>;
  /** 決定モード共通フォームのお気に入り条件。 */
  listDecisionFavorites(): Promise<SavedSearch<CandidateFilter>[]>;
  addDecisionFavorite(name: string, criteria: CandidateFilter): Promise<SavedSearch<CandidateFilter>>;
  deleteFavorite(id: string): Promise<void>;
}

/** 店舗の閲覧履歴。詳細/プレビューを開いたときに記録し、見返しから決定へつなげる。 */
export interface ViewHistoryRepository {
  /** 閲覧を記録。同じ店は時刻更新で集約し、上限(100件)超過分の古い履歴は削除する。 */
  record(restaurantId: string): Promise<void>;
  /** 新しい閲覧順。店舗情報を含めて返す。 */
  listRecent(): Promise<ViewHistoryEntry[]>;
  /** 履歴1件を削除する(店舗自体は消えない)。 */
  remove(id: string): Promise<void>;
  /** 履歴を全削除する。 */
  clear(): Promise<void>;
}

/** ジャンルマスタ。restaurants.genreの名前に対する見た目(アイコン/色)と選択肢を提供する。 */
export interface GenreRepository {
  listGenres(): Promise<Genre[]>;
  listGenresWithCounts(): Promise<(Genre & { restaurantCount: number })[]>;
  createGenre(name: string, icon?: string, color?: string): Promise<Genre>;
  updateGenre(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Genre>;
  /** マスタ削除。restaurant_genresはCASCADEで外れる。 */
  deleteGenre(id: string): Promise<void>;
  setRestaurantGenres(restaurantId: string, genreIds: string[]): Promise<void>;
  seedSystemGenres(): Promise<void>;
}

/**
 * リスト(docs/specs/lists.md、docs/adr/0011-lists-as-context.md)。
 * マスタ + 多対多に、いま選んでいるリスト(user_settings.active_list_id)を足したもの。
 * 候補抽出・一覧・検索への絞り込みは RestaurantRepository 側で効かせる。
 */
export type HomeRestaurantKind = "recentlySaved" | "recentlyVisited";

export interface ListRepository {
  /** 並び順(sort_order → 作成順)。 */
  listLists(): Promise<RestaurantList[]>;
  /** 各リストの店舗数(アーカイブ済みは数えない)付き。 */
  listListsWithCounts(): Promise<(RestaurantList & { restaurantCount: number })[]>;
  /** criteria を渡すと、条件で店が決まるスマートリストになる。 */
  createList(
    name: string,
    icon?: string,
    color?: string,
    criteria?: SmartCriteria,
  ): Promise<RestaurantList>;
  /** 条件に合う店の数(アーカイブ済みは数えない)。保存する前の確認にも使う。 */
  countSmartMatches(smart: SmartList): Promise<number>;
  updateList(
    id: string,
    patch: { name?: string; icon?: string; color?: string; criteria?: SmartCriteria },
  ): Promise<RestaurantList>;
  /** リストを消す。所属(restaurant_lists)は CASCADE で外れ、店は消えない。選んでいたら「すべて」に戻す。 */
  deleteList(id: string): Promise<void>;
  /** 店舗の所属リストを置き換える。 */
  setRestaurantLists(restaurantId: string, listIds: string[]): Promise<void>;
  /** 店舗をリストに入れる(既に入っていれば何もしない)。 */
  addRestaurantsToList(listId: string, restaurantIds: string[]): Promise<void>;
  /** いま選んでいるリストの id。null = 「すべて」。消えたリストを指していたら null。 */
  getActiveListId(): Promise<string | null>;
  /** いま選んでいるリスト。null = 「すべて」。 */
  getActiveList(): Promise<RestaurantList | null>;
  /** 新しく保存した店を入れる先。スマートリストの店は条件で決まるので null。 */
  getAutoAddList(): Promise<RestaurantList | null>;
  setActiveListId(listId: string | null): Promise<void>;
}

/** エリアマスタ。タグ/ジャンルと同じくマスタ+多対多。 */
export interface AreaRepository {
  listAreas(): Promise<Area[]>;
  listAreasWithCounts(): Promise<(Area & { restaurantCount: number })[]>;
  createArea(name: string, icon?: string, color?: string): Promise<Area>;
  updateArea(id: string, patch: { name?: string; icon?: string; color?: string }): Promise<Area>;
  deleteArea(id: string): Promise<void>;
  setRestaurantAreas(restaurantId: string, areaIds: string[]): Promise<void>;
}

export interface TagRepository {
  listTags(): Promise<Tag[]>;
  listTagsWithCounts(): Promise<(Tag & { restaurantCount: number })[]>;
  createTag(name: string, category: TagCategory, icon?: string, color?: string): Promise<Tag>;
  updateTag(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Tag>;
  /** マスタ削除。restaurant_tagsはCASCADEで外れる。 */
  deleteTag(id: string): Promise<void>;
  setRestaurantTags(restaurantId: string, tagIds: string[]): Promise<void>;
  seedSystemTags(): Promise<void>;
}

export interface VisitRepository {
  /** restaurants.visited/visit_count/last_visited_atも合わせて更新する。 */
  addVisit(input: AddVisitInput): Promise<Visit>;
  findById(id: string): Promise<Visit | null>;
  /**
   * 記録タブ用。既定は新しい訪問順。limit/offsetでページングでき、
   * 省略時は全件を返す(書き出し/バックアップ用途)。
   */
  listRecent(query?: RecentVisitsQuery): Promise<Visit[]>;
  /**
   * 記録タブの「もっと見る」用の1ページ。次ページの有無(hasMore)も返す。
   * 件数がlimitちょうどかで判定すると、総数がlimitの倍数のときに終端でも
   * 続きがあるように見えてしまうため、実データで判定する。
   */
  listRecentPage(query: RecentVisitsQuery & { limit: number }): Promise<VisitPage>;
  listByRestaurant(restaurantId: string): Promise<Visit[]>;
  /** 任意項目はキーが渡されたら上書きし、undefinedはNULLへ戻す(記録編集でのクリア用)。 */
  updateVisit(id: string, patch: Partial<Visit>): Promise<Visit>;
  /** 記録を完全に消し、店の訪問集計を引き直す。画面からの削除は TrashRepository を使う。 */
  deleteVisit(id: string): Promise<void>;
  /**
   * ワンタップ記録の取り消し。記録を消し、店の訪問回数・最終訪問日・訪問済みを記録前に戻す。
   * CSV から復元した店は履歴より回数が多いことがあり、deleteVisit の再集計ではその分を失う。
   */
  undoRecordedVisit(
    id: string,
    before: Pick<Restaurant, "visited" | "visitCount" | "lastVisitedAt">,
  ): Promise<void>;
  /** その決定から付けた記録。二重に作らず編集へ進むために使う。 */
  findBySession(sessionId: string): Promise<Visit | null>;
  /**
   * 「行った！」のワンタップ記録 (V10)。決定した店・決定 ID・決定した日だけの記録を作る。
   * 同じ決定の記録がすでにあれば作らず、それを返す。複数文になるので transaction に包む。
   */
  recordDecidedVisit(sessionId: string): Promise<{ visit: Visit; created: boolean }>;
  /** 店名・メモ・同行者から記録を探す。まだ画面に出していない過去の記録も含む (V7)。 */
  searchVisits(query: string): Promise<Visit[]>;
  /** 期間内(from以上to未満のUTC ISO)の記録。新しい順 (V8)。 */
  listBetween(from: string, to: string): Promise<Visit[]>;
  /** 決定済みで未記録のセッション(記録うながしバナー用)。 */
  findPendingRecordPrompt(): Promise<DecisionSession | null>;
}

/**
 * 振り返り・統計ダッシュボードの集計 (docs/specs/stats-dashboard.md)。
 *
 * 全て読み取り専用で、新規テーブルを持たず既存テーブルの集計だけで完結する。
 * UIに生SQLを持たせないための境界であり、将来のリモート実装でも同じ形にする
 * (docs/adr/0002-local-first-with-sync-seam.md)。
 * どのメソッドもアーカイブ済み店舗を母集合から除外する(決定候補の扱いと整合)。
 */
export interface StatsRepository {
  /** KPIカード用の件数。保存0件でもゼロ除算しないよう、割合は算出側に委ねて件数だけ返す。 */
  getSummary(): Promise<StatsSummary>;
  /** 眠っている行きたい: 未訪問を保存が古い順に。振り返りを次の決定へ戻す主眼のセクション。 */
  listDormantWants(limit: number): Promise<Restaurant[]>;
  /** 月別の訪問回数を古い順に。訪問0件の月も0で埋め、直近Nか月ぶんを必ず返す。 */
  listMonthlyVisits(months: number): Promise<MonthlyVisitCount[]>;
  /** 訪問回数の多いジャンル上位。同数はジャンル名の昇順で安定させる。 */
  listTopGenres(limit: number): Promise<LabelVisitCount[]>;
  /** 訪問回数の多いエリア上位。同数はエリア名の昇順で安定させる。 */
  listTopAreas(limit: number): Promise<LabelVisitCount[]>;
  /** 思い出ハイライト: 写真付きの訪問を新しい順に。 */
  listMemoryHighlights(limit: number): Promise<MemoryHighlight[]>;
  /**
   * 年間振り返りで選べる年(最初の保存・訪問があった年から今年まで)を新しい順に
   * (docs/specs/annual-review.md)。
   */
  listReviewYears(): Promise<number[]>;
  /** ある年(ローカル時刻)の年間振り返りの元データ。指標の組み立ては buildAnnualReview。 */
  getAnnualReviewSource(year: number, topLabelsLimit: number): Promise<AnnualReviewSource>;
}

export interface SettingsRepository {
  /** 取得。初回は既定値をシードする。 */
  getSettings(): Promise<UserSettings>;
  updateSettings(patch: Partial<UserSettings>): Promise<UserSettings>;
  setNotifPermission(status: NotifPermission): Promise<void>;
  /** プリセット(システムタグ/ジャンル)を既にシード済みか。初回起動判定に使う。 */
  hasSeededPresets(): Promise<boolean>;
  /** プリセットのシード完了を記録する(以降は再シードしない)。 */
  markPresetsSeeded(): Promise<void>;
  /** 先行スケジュール済みのリサーフェシング通知(docs/specs/resurfacing.md)。未保存なら空配列。 */
  getResurfacingPlan(): Promise<ScheduledReminder[]>;
  setResurfacingPlan(plan: ScheduledReminder[]): Promise<void>;
  /** 端末内の表示設定(並び順・表示形式など)。 */
  getPreferences(): Promise<AppPreferences>;
  /** 1項目だけを書き換える。undefinedで未設定に戻す。ほかの項目には触れない。 */
  setPreference<K extends keyof AppPreferences>(key: K, value: AppPreferences[K]): Promise<void>;
}

export interface ImportRepository {
  parseCsv(fileContent: string): Promise<ParsedRow[]>;
  /** Google Takeout 形式(店名/URL/メモのみ)の取り込み。 */
  importBatch(rows: ParsedRow[], mapping: Record<string, string>): Promise<ImportResult>;
  /** 復元の予定。復元と同じ判定で数え、何も書き込まない。 */
  previewBackup(rows: ParsedRow[]): Promise<ImportPreview>;
  previewFullBackup(bundle: BackupBundle): Promise<ImportPreview>;
  /**
   * 本アプリの書き出しCSV(全項目)からの復元。評価/殿堂入り/訪問フラグ/店舗メモや
   * ジャンル/エリア/タグ(名前で解決、無ければ作成)まで戻す。非破壊の追加。
   */
  importBackup(rows: ParsedRow[]): Promise<ImportResult>;
  /**
   * フルバックアップ(画像込みJSONバンドル)からの復元。店舗・ラベルに加えて訪問記録も戻す。
   * resolveImage は画像idを端末内へ展開済みのローカルURIへ解決する(services/backup/fullBackup.ts)。
   */
  importFullBackup(
    bundle: BackupBundle,
    resolveImage: (imageId: string) => string | undefined,
  ): Promise<ImportResult>;
  /** バッチで新規作成した行のみ削除する。既存重複は削除しない。 */
  undoBatch(batchId: string): Promise<void>;
}

export interface DecisionRepository {
  /** セッション開始(候補をスナップショット保存)。vote/rankingはopts.participantCountを渡す。 */
  startSession(
    mode: DecisionMode,
    filter: CandidateFilter,
    opts?: StartSessionOptions,
  ): Promise<DecisionSession>;
  getSession(id: string): Promise<DecisionSession>;
  recordSwipe(sessionId: string, restaurantId: string, result: SwipeResult): Promise<void>;
  /** swipeで残った最終候補集合。 */
  keptCandidates(sessionId: string): Promise<Restaurant[]>;
  /** みんなで・投票制: 1票を加算(候補のtally++)。 */
  castVote(sessionId: string, restaurantId: string): Promise<void>;
  /** みんなで・順位制: 並べた順に加点をtallyへ加算。 */
  castRanking(sessionId: string, ranked: string[]): Promise<void>;
  dismissRecordPrompt(sessionId: string): Promise<void>;
  /**
   * 確定し、決定を記録したセッションの ID を返す。決め直しなら元の決定を差し替え済みにする。
   * 取り消した決定から決め直したときは、新しいセッションになる。複数文なので transaction に包む。
   */
  complete(sessionId: string, decidedRestaurantId: string): Promise<string>;
  /** 決めた日時の新しい順。抽選しただけ・中断したものは含めない。 */
  listHistory(query: { limit: number; offset?: number }): Promise<DecisionHistoryEntry[]>;
  /**
   * 最新の確定を1回だけ取り消す (docs/specs/follow-up/decision.md PICK07)。訪問の記録は変えない。
   * 複数文になるので、呼び出し側で transaction に包む。
   */
  undo(sessionId: string): Promise<UndoDecisionResult>;
  /**
   * 決めた店に行けなかったとき、残りの候補から決め直す (docs/specs/choice-and-visit.md G8)。
   * 元の決定は差し替え済みとして履歴に残し、新しい決定を作ってその ID を返す。
   * 複数文になるので、呼び出し側で transaction に包む。
   */
  decideAlternative(sessionId: string, restaurantId: string): Promise<string>;
  cancel(sessionId: string): Promise<void>;
}

/**
 * 店舗と訪問記録のゴミ箱 (docs/specs/follow-up/data-protection.md SAFE01)。
 * どの書き込みも複数文になるので、呼び出し側で transaction に包む。
 */
export interface TrashRepository {
  /** 店と、いま残っている訪問をまとめてゴミ箱へ移す。戻り値は取り消しに使う削除の ID。 */
  trashRestaurants(ids: string[]): Promise<string>;
  /** 訪問だけをゴミ箱へ移し、店の訪問回数・最終訪問日を引き直す。 */
  trashVisits(ids: string[]): Promise<string>;
  /** 店と一緒にゴミ箱へ移る訪問の件数。削除の確認で見せる。 */
  countVisits(restaurantIds: string[]): Promise<number>;
  list(): Promise<{ restaurants: TrashedRestaurant[]; visits: TrashedVisit[] }>;
  /** 店と、一緒に消した訪問だけを戻す。先に単独で消した記録は戻さない。 */
  restoreRestaurants(ids: string[]): Promise<number>;
  /** 店がゴミ箱にある記録は戻さない。 */
  restoreVisits(ids: string[]): Promise<number>;
  /** 1回の削除操作をまるごと取り消す。 */
  restoreDeletion(deletionId: string): Promise<number>;
  /** 完全に消す。ゴミ箱に無いものには触れない。画像は「使っていない画像の整理」に任せる。 */
  purgeRestaurants(ids: string[]): Promise<number>;
  purgeVisits(ids: string[]): Promise<number>;
  /** 期限を過ぎたものだけを完全に消す(config/trash.ts で止めている間は呼ばない)。 */
  purgeExpired(): Promise<{ restaurants: number; visits: number }>;
}

/** ある店を参照している記録の件数。 */
export interface MergeReferences {
  visits: number;
  decisions: number;
}

/** 店舗同士の統合で動かす参照 (docs/specs/save-and-browse.md A3)。 */
export interface RestaurantMergeRepository {
  getReferences(restaurantId: string): Promise<MergeReferences>;
  /** どちらかの店が候補に入っている、途中の抽選。 */
  findActiveSessionIds(restaurantIds: string[]): Promise<string[]>;
  /**
   * dropId を参照するすべての記録を keepId へ付け替え、dropId の行だけを消す。
   * 付け替えられない参照が残れば例外にする。必ず transaction の中で呼ぶこと。
   */
  absorb(keepId: string, dropId: string, unrecordedVisits: number): Promise<void>;
}

/** 端末に保存した画像の参照 (docs/specs/choice-and-visit.md U7)。 */
export interface ImageReferenceRepository {
  /** 店舗・訪問・下書きが使っている画像。保存されている形(相対パスなど)のまま返す。 */
  listAll(): Promise<string[]>;
  /** 写真を参照している自分の記録。欠けた写真を探して、該当する記録を開くために使う。 */
  listReferences(): Promise<ImageReference[]>;
  /** 写真を差し替える(undefined なら参照だけを外す)。別の写真に変わっていたら何もせず false。 */
  replaceReference(reference: ImageReference, uri: string | undefined): Promise<boolean>;
}

/** アプリ内診断 (docs/specs/follow-up/data-protection.md SAFE06)。店名などの中身は返さない。 */
export interface DiagnosticsRepository {
  /** 適用済みの更新の数。 */
  schemaVersion(): Promise<number>;
  isHealthy(): Promise<boolean>;
  counts(): Promise<DataCounts>;
}
