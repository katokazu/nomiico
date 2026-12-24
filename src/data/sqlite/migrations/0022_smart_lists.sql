-- スマートリスト (docs/specs/follow-up/pins-and-personalization.md PLUS01)。
-- 条件(版付きのJSON)。NULL は、これまでどおり手で店を入れる固定リスト。
ALTER TABLE `lists` ADD `rule` text;
