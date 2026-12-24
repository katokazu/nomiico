import { Ionicons } from "@expo/vector-icons";
import { useMemo, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { RECENT_VISIT_DAY_OPTIONS } from "@/domain/candidateFilterCriteria";
import { listCriteriaParts, type AnyCriteria } from "@/domain/criteriaParts";
import { NORMAL_PIN_ID } from "@/domain/pins";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { pinColor, pinIcon } from "@/ui/pinColors";
import { RatingRangeFields } from "@/ui/RatingRangeFields";
import { TagChip } from "@/ui/TagChip";
import { colors, radii, themedStyles } from "@/ui/theme";
import { UnknownBudgetSwitch } from "@/ui/UnknownBudgetSwitch";

const SCENE_TAG_ORDER = ["商談", "デート", "友人", "家族", "記念日", "宴会", "一人で"];

function sceneOrder(name: string): number {
  const index = SCENE_TAG_ORDER.indexOf(name);
  return index === -1 ? SCENE_TAG_ORDER.length : index;
}

const without = (ids: string[] | undefined, id: string) => {
  const rest = (ids ?? []).filter((other) => other !== id);
  return rest.length > 0 ? rest : undefined;
};

/**
 * 探すと決定モードで共通の条件入力 (docs/specs/follow-up/registration-and-search.md UX05・UX06)。
 * ジャンルとタグは、押すたびに 未指定 → 含む → 除外 と切り替わる。
 */
export function CriteriaFields({
  mode,
  recentVisits = mode === "decision",
  value,
  onChange,
}: {
  mode: "search" | "decision";
  /** 「最近行った店を除く」を出すか。 */
  recentVisits?: boolean;
  value: AnyCriteria;
  onChange: (value: AnyCriteria) => void;
}) {
  const lookups = useCriteriaLookups();
  const { genres = [], areas = [], pins = [] } = lookups;
  const patch = (next: AnyCriteria) => onChange({ ...value, ...next });
  const [sceneTags, generalTags] = useMemo(() => {
    const tags = lookups.tags ?? [];
    return [
      tags
        .filter((tag) => tag.category === "situation")
        .sort((a, b) => sceneOrder(a.name) - sceneOrder(b.name)),
      tags
        .filter((tag) => tag.category !== "situation")
        .sort((a, b) => a.name.localeCompare(b.name, "ja")),
    ];
  }, [lookups.tags]);

  const triState = (
    item: React.ComponentProps<typeof TagChip>["tag"] & { id: string },
    includeKey: "genreIds" | "tagIds",
    excludeKey: "excludeGenreIds" | "excludeTagIds",
  ) => {
    const included = !!value[includeKey]?.includes(item.id);
    const excluded = !!value[excludeKey]?.includes(item.id);
    return (
      <TagChip
        key={item.id}
        tag={item}
        selected={included}
        excluded={excluded}
        onPress={() =>
          patch({
            [includeKey]: included
              ? without(value[includeKey], item.id)
              : excluded
                ? value[includeKey]
                : [...(value[includeKey] ?? []), item.id],
            [excludeKey]: included
              ? [...(value[excludeKey] ?? []), item.id]
              : without(value[excludeKey], item.id),
          })
        }
      />
    );
  };
  const hallKey = mode === "search" ? "hallOfFameOnly" : "hallOfFame";
  const missing = listCriteriaParts(value, lookups).filter((part) => part.missing);

  return (
    <>
      {missing.length > 0 && (
        <View style={styles.issue}>
          <Text style={styles.issueText}>
            要修正: 削除したラベルが条件に残っています。外すと、残りの条件で探せます。
          </Text>
          <View style={styles.chips}>
            {missing.map((part) => (
              <CriteriaChip
                key={part.key}
                label={`${part.label}を外す`}
                selected={false}
                onPress={() => onChange(part.removed)}
              />
            ))}
          </View>
        </View>
      )}
      {(genres.length > 0 || sceneTags.length + generalTags.length > 0) && (
        <Text style={styles.hint}>ジャンルとタグは、もう一度押すと「除外」になります。</Text>
      )}
      {areas.length > 0 && (
        <CriteriaSection label="エリア">
          {areas.map((area) => {
            const selected = !!value.areaIds?.includes(area.id);
            return (
              <TagChip
                key={area.id}
                tag={area}
                selected={selected}
                onPress={() =>
                  patch({
                    areaIds: selected
                      ? without(value.areaIds, area.id)
                      : [...(value.areaIds ?? []), area.id],
                  })
                }
              />
            );
          })}
        </CriteriaSection>
      )}
      {genres.length > 0 && (
        <CriteriaSection label="ジャンル">
          {genres.map((genre) => triState(genre, "genreIds", "excludeGenreIds"))}
        </CriteriaSection>
      )}
      {sceneTags.length > 0 && (
        <CriteriaSection label="シーン">
          {sceneTags.map((tag) => triState(tag, "tagIds", "excludeTagIds"))}
        </CriteriaSection>
      )}
      {generalTags.length > 0 && (
        <CriteriaSection label="タグ">
          {generalTags.map((tag) => triState(tag, "tagIds", "excludeTagIds"))}
        </CriteriaSection>
      )}
      {(value.tagIds?.length ?? 0) > 1 && (
        <CriteriaSection label="選んだシーン・タグの合わせ方">
          <CriteriaChip
            label="いずれか一致"
            role="radio"
            selected={value.tagMatch !== "all"}
            onPress={() => patch({ tagMatch: undefined })}
          />
          <CriteriaChip
            label="すべて一致"
            role="radio"
            selected={value.tagMatch === "all"}
            onPress={() => patch({ tagMatch: "all" })}
          />
        </CriteriaSection>
      )}
      <CriteriaSection label="ピン">
        {[undefined, ...pins].map((type) => {
          const id = type?.id ?? NORMAL_PIN_ID;
          const selected = !!value.pinIds?.includes(id);
          return (
            <CriteriaChip
              key={id}
              label={type?.name ?? "通常ピン"}
              icon={<Ionicons name={pinIcon(type)} size={14} color={pinColor(type?.color)} />}
              selected={selected}
              onPress={() =>
                patch({
                  pinIds: selected ? without(value.pinIds, id) : [...(value.pinIds ?? []), id],
                })
              }
            />
          );
        })}
      </CriteriaSection>
      <CriteriaSection label="予算">
        {BUDGET_FILTER_OPTIONS.map((option) => (
          <CriteriaChip
            key={option.max}
            label={option.label}
            selected={value.budgetMax === option.max}
            onPress={() =>
              patch({ budgetMax: value.budgetMax === option.max ? undefined : option.max })
            }
          />
        ))}
        {value.budgetMax !== undefined && (
          <UnknownBudgetSwitch
            excluded={!!value.excludeUnknownBudget}
            onChange={(excludeUnknownBudget) => patch({ excludeUnknownBudget })}
          />
        )}
      </CriteriaSection>
      <CriteriaSection label="評価で絞る">
        <RatingRangeFields value={value} onChange={patch} />
      </CriteriaSection>
      <CriteriaSection label="その他">
        <CriteriaChip
          label="訪問済みを除く"
          selected={!!value.excludeVisited}
          onPress={() =>
            patch({
              excludeVisited: value.excludeVisited ? undefined : true,
              visitedOnly: undefined,
              recentVisitDays: undefined,
            })
          }
        />
        <CriteriaChip
          label="訪問済みのみ"
          selected={!!value.visitedOnly}
          onPress={() =>
            patch({ visitedOnly: value.visitedOnly ? undefined : true, excludeVisited: undefined })
          }
        />
        <CriteriaChip
          label="殿堂入りのみ"
          selected={!!value[hallKey]}
          onPress={() => patch({ [hallKey]: value[hallKey] ? undefined : true })}
        />
        <CriteriaChip
          label="お気に入りのみ"
          selected={!!value.favoriteOnly}
          onPress={() => patch({ favoriteOnly: value.favoriteOnly ? undefined : true })}
        />
      </CriteriaSection>
      {/* 「訪問済みを除く」を選んでいるときは、すでに含まれるので出さない。 */}
      {recentVisits && !value.excludeVisited && (
        <CriteriaSection label="最近行った店を除く">
          {RECENT_VISIT_DAY_OPTIONS.map((days) => (
            <CriteriaChip
              key={days}
              label={`${days}日以内`}
              selected={value.recentVisitDays === days}
              onPress={() =>
                patch({ recentVisitDays: value.recentVisitDays === days ? undefined : days })
              }
            />
          ))}
        </CriteriaSection>
      )}
    </>
  );
}

export function CriteriaSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{label}</Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

/** 隣のチップとの間(8)を半分ずつ使い、重ならない範囲で押しやすくする (VIEW08)。 */
const CHIP_HIT_SLOP = 4;

export function CriteriaChip({
  label,
  icon,
  role = "checkbox",
  selected,
  onPress,
}: {
  label: string;
  icon?: ReactNode;
  role?: "checkbox" | "radio";
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={CHIP_HIT_SLOP}
      style={[styles.chip, selected && styles.chipSelected]}
      accessibilityRole={role}
      accessibilityState={{ checked: selected }}
    >
      {selected && <Ionicons name="checkmark" size={14} color={colors.primaryDark} />}
      {icon}
      <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    issue: { gap: 8, padding: 12, borderRadius: radii.md, backgroundColor: c.goldSoft },
    issueText: { fontSize: 13, lineHeight: 19, color: c.ink },
    hint: { fontSize: 12, color: c.sub },
    section: { gap: 8 },
    sectionLabel: { fontSize: 13, fontWeight: "700", color: c.body },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 40,
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    chipSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    chipLabel: { fontSize: 13, fontWeight: "600", color: c.body },
    chipLabelSelected: { color: c.primaryDark },
  }),
);
