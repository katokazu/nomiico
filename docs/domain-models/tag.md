# Tag

## Meaning

候補の絞り込み・文脈一致に使う分類ラベル。システム定義のプリセットとユーザー定義の混在（[database/schema.md](../database/schema.md)）。

## Categories

| category     | 例                                                   |
| ------------ | ---------------------------------------------------- |
| `situation`  | 商談 / デート / 友人 / 家族 / 記念日 / 宴会 / 一人で |
| `atmosphere` | 静か / カジュアル / 高級 / にぎやか                  |
| `feature`    | 個室 / 駅近 / 禁煙 / 深夜営業                        |
| `food`       | 焼鳥 / 焼肉 / 寿司 / ラーメン / イタリアン           |
| `season`     | 春 / 夏 / 秋 / 冬                                    |
| `custom`     | ユーザーが登録フォームで自由追加したタグ             |

## Fields

[database/schema.md](../database/schema.md) `tags` / `restaurant_tags`。`id`, `owner_id`, `name`, `category`, `icon`, `color`, `is_system`。

## Notes

- プリセットは初回起動でシード（`is_system = 1`）。
- ユーザー追加タグは `(owner_id, category, name)` で一意。
- `icon` は Ionicons のアイコン名（プリセット約20種から選択、`src/ui/tagIcons.ts`）。旧データの絵文字等はテキスト表示にフォールバックする。`color` は表示色（HEX、プリセットパレット）。シーンのシステムタグには既定アイコン・色を持たせ、再シードで既存行へ反映する。
- タグの検索と追加はフォームの同一入力で行う（検索一致が無ければその場で作成）。
- タグ付けは任意。保存をブロックしない（[product-overview](../domain/product-overview.md) §3）。
- `season` / `situation` は [scoring](../specs/scoring.md) の文脈一致に使う。
