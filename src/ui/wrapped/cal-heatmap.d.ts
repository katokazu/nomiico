/**
 * cal-heatmap は exports に型を公開していないため、使う範囲だけを宣言する。
 */
declare module "cal-heatmap" {
  export default class CalHeatmap {
    paint(options: Record<string, unknown>): Promise<unknown>;
    destroy(): Promise<unknown>;
  }
}

declare module "*.css";

/** 副作用(selection への transition の追加)のためだけに読み込む。 */
declare module "d3-transition";
