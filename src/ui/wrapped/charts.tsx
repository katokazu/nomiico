import CalHeatmap from "cal-heatmap";
import "cal-heatmap/cal-heatmap.css";
// cal-heatmap は selection.transition() を使うのに自分では読み込まないため、ここで足す。
import "d3-transition";
import { BarChart } from "echarts/charts";
import { GridComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import { useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";

import type { LabelVisitCount } from "@/domain/models";
import type { WrappedDailyVisit } from "@/domain/wrapped";
import { lightColors as c } from "@/ui/theme";

/** ストーリーズのグラフ(ECharts)と年間カレンダー(Cal-Heatmap)。DOM コンポーネントの中だけで使う。 */

echarts.use([BarChart, GridComponent, SVGRenderer]);

type ChartOption = Parameters<echarts.ECharts["setOption"]>[0];

function Chart({ option, height, label }: { option: ChartOption; height: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: "svg" });
    chart.setOption({ ...(option as object), animation: !reduced });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [option, reduced]);
  return <div ref={ref} role="img" aria-label={label} style={{ width: "100%", height }} />;
}

export function MonthsChart({ visits }: { visits: number[] }) {
  const max = Math.max(...visits);
  return (
    <Chart
      height={260}
      label={visits.map((count, index) => `${index + 1}月 ${count}回`).join("、")}
      option={{
        grid: { left: 0, right: 0, top: 28, bottom: 26 },
        xAxis: {
          type: "category",
          data: visits.map((_, index) => String(index + 1)),
          axisLine: { lineStyle: { color: c.ink } },
          axisTick: { show: false },
          axisLabel: { color: c.sub, fontSize: 12, interval: 0 },
        },
        yAxis: { type: "value", show: false, max },
        series: [
          {
            type: "bar",
            silent: true,
            barCategoryGap: "28%",
            animationDuration: 700,
            animationDelay: (index: number) => index * 60,
            data: visits.map((count) => ({
              value: count,
              itemStyle: { color: count === max ? c.primary : c.primaryBorder },
              label: { show: count > 0 },
            })),
            label: { position: "top", color: c.ink, fontSize: 13, fontWeight: 700 },
          },
        ],
      }}
    />
  );
}

export function LabelsChart({ title, items }: { title: string; items: LabelVisitCount[] }) {
  return (
    <Chart
      height={items.length * 46}
      label={`${title}：${items.map((item) => `${item.name} ${item.count}回`).join("、")}`}
      option={{
        grid: { left: 112, right: 44, top: 0, bottom: 0 },
        xAxis: { type: "value", show: false, min: 0 },
        yAxis: {
          type: "category",
          inverse: true,
          data: items.map((item) => item.name),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            color: c.ink,
            fontSize: 15,
            fontWeight: 700,
            align: "left",
            margin: 112,
            width: 100,
            overflow: "truncate",
          },
        },
        series: [
          {
            type: "bar",
            silent: true,
            barWidth: 18,
            animationDuration: 800,
            animationDelay: (index: number) => index * 120,
            data: items.map((item, index) => ({
              value: item.count,
              itemStyle: { color: index === 0 ? c.primary : c.primaryBorder },
            })),
            label: {
              show: true,
              position: "right",
              formatter: "{c}回",
              color: c.ink,
              fontSize: 13,
              fontWeight: 700,
            },
          },
        ],
      }}
    />
  );
}

const CELL_GAP = 2;
const MONTH_GAP = 4;
/** 1 段に並べる月の数。4 か月 x 3 段で、スマホの幅でも 1 日ずつ見分けられる大きさにする。 */
const MONTHS_PER_ROW = 4;

/** その段の週の列数。月ごとに月曜始まりで並べるため、月の境目の週は両方の月に列を取る。 */
function weekColumns(year: number, startMonth: number): number {
  let columns = 0;
  for (let month = startMonth; month < startMonth + MONTHS_PER_ROW; month += 1) {
    const firstWeekday = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    columns += Math.ceil((firstWeekday + days) / 7);
  }
  return columns;
}

function CalendarRow({
  year,
  startMonth,
  visits,
}: {
  year: number;
  startMonth: number;
  visits: WrappedDailyVisit[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const inner = element.clientWidth - MONTH_GAP * (MONTHS_PER_ROW - 1);
    const cell = Math.max(6, Math.floor(inner / weekColumns(year, startMonth)) - CELL_GAP);
    const calendar = new CalHeatmap();
    void calendar.paint({
      itemSelector: element,
      range: MONTHS_PER_ROW,
      animationDuration: 0,
      // date は集計済みのローカル日付("YYYY-MM-DD")。UTC の日付として読み、UTC のまま並べることで、
      // もう一度タイムゾーンを掛けて日がずれるのを防ぐ。
      // locale を名前で渡すと CDN へ読みに行くため、必要な値だけをオブジェクトで渡す。
      date: {
        start: new Date(Date.UTC(year, startMonth, 1)),
        timezone: "UTC",
        locale: { weekStart: 1 },
      },
      domain: {
        type: "month",
        gutter: MONTH_GAP,
        label: {
          position: "top",
          textAlign: "start",
          height: 20,
          text: (timestamp: number) => `${new Date(timestamp).getUTCMonth() + 1}月`,
        },
      },
      // GitHub 風の ghDay は年末年始の数日が前後の年の週に入って消えるため、
      // その月の日だけを過不足なく並べる day を使う。
      subDomain: { type: "day", width: cell, height: cell, gutter: CELL_GAP, radius: 2 },
      data: { source: visits, type: "json", x: "date", y: "count", groupY: "sum" },
      scale: {
        color: {
          type: "threshold",
          domain: [2, 3],
          range: ["#EE9C85", c.primary, c.primaryDark],
        },
      },
    });
    return () => {
      void calendar.destroy();
      element.replaceChildren();
    };
  }, [year, startMonth, visits]);
  return <div ref={ref} className="wr-calendar-row" />;
}

export function YearCalendar({ year, visits }: { year: number; visits: WrappedDailyVisit[] }) {
  return (
    <div
      className="wr-calendar"
      role="img"
      aria-label={`${year}年のカレンダー。${visits.length}日に行った記録があります`}
    >
      {[0, 4, 8].map((startMonth) => (
        <CalendarRow key={startMonth} year={year} startMonth={startMonth} visits={visits} />
      ))}
      <div className="wr-legend" aria-hidden>
        <i style={{ background: "#EE9C85" }} />
        1回
        <i style={{ background: c.primary }} />
        2回
        <i style={{ background: c.primaryDark }} />
        3回以上
      </div>
    </div>
  );
}
