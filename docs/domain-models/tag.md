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

[database/schema.md](../database/schema.md) `tags` / `restaurant_tags`。`id`, `owner_id`, `name`, `category`, `icon`, `is_system`。

## Notes

- プリセットは初回起動でシード（`is_system = 1`）。
- ユーザー追加タグは `(owner_id, category, name)` で一意。
- `icon` は任意の短い文字列。シーンのシステムタグには既定アイコンを持たせる。
- タグ付けは任意。保存をブロックしない（[product-overview](../domain/product-overview.md) §3）。
- `season` / `situation` は [scoring](../specs/scoring.md) の文脈一致に使う。
