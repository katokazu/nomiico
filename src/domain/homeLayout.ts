/** ホームの並びと表示 (docs/specs/follow-up/pins-and-personalization.md PLUS02)。 */
export const HOME_SECTIONS = [
  { id: "today", label: "今日の一店" },
  { id: "shortcuts", label: "ショートカット" },
  { id: "modes", label: "気分で選ぶ（ガチャ・スワイプ・みんなで）" },
  { id: "register", label: "お店を登録するボタン" },
  { id: "pinned", label: "ピン留め中のお店" },
  { id: "recentlySaved", label: "最近登録したお店" },
  { id: "drafts", label: "あとで整理" },
  { id: "recentlyVisited", label: "最近行ったお店" },
] as const;

export type HomeSectionId = (typeof HOME_SECTIONS)[number]["id"];
export interface HomeSection {
  id: HomeSectionId;
  visible: boolean;
}

const DEFAULT_VISIBLE: readonly HomeSectionId[] = ["today", "shortcuts", "modes"];
/** 決めるための入口。すべては隠せない。ショートカットは空のことがあるので数えない。 */
const DECISION_SECTIONS: readonly HomeSectionId[] = ["today", "modes"];

export const DEFAULT_HOME_LAYOUT: HomeSection[] = HOME_SECTIONS.map(({ id }) => ({
  id,
  visible: DEFAULT_VISIBLE.includes(id),
}));

export function homeSectionLabel(id: HomeSectionId): string {
  return HOME_SECTIONS.find((section) => section.id === id)!.label;
}

/** 保存した並びを、いまの項目に合わせる。増えた項目は標準の位置に入れ、消えた項目は捨てる。 */
export function resolveHomeLayout(saved: unknown): HomeSection[] {
  if (!Array.isArray(saved)) return DEFAULT_HOME_LAYOUT;
  const seen = new Set<string>();
  const layout = saved.flatMap((item: Partial<HomeSection> | null): HomeSection[] => {
    const id = HOME_SECTIONS.find((section) => section.id === item?.id)?.id;
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [{ id, visible: item!.visible === true }];
  });
  DEFAULT_HOME_LAYOUT.forEach((section, index) => {
    if (!seen.has(section.id)) layout.splice(Math.min(index, layout.length), 0, section);
  });
  if (layout.some(({ id, visible }) => visible && DECISION_SECTIONS.includes(id))) return layout;
  return layout.map((section) => (section.id === "modes" ? { ...section, visible: true } : section));
}

/** 最後に残った決定の入口は隠せない。 */
export function canHideHomeSection(layout: HomeSection[], id: HomeSectionId): boolean {
  if (!DECISION_SECTIONS.includes(id)) return true;
  return layout.some(
    (section) => section.id !== id && section.visible && DECISION_SECTIONS.includes(section.id),
  );
}
