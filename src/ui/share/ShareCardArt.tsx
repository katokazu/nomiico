import type { ShareCard } from "@/domain/shareCard";
import { lightColors as c } from "@/ui/theme";

import type { ShareFormat } from "./shareFormat";

/**
 * シェア画像の絵柄。Satori が SVG に変換するため、使える CSS は限られる
 * (子が 2 つ以上ある要素は display: flex が必須。class・アニメーション・grid は使えない)。
 * 色はストーリーズの「眠っていたのに行けた」カードの夜の場面に合わせる。
 */
const NIGHT = "#1d1412";
const CREAM = "#fbeee2";
const MUTED = "#cbb5a4";
const AMBER = "#ffc861";
const ROD = "#4a3228";

const row = { display: "flex", flexDirection: "row" } as const;
const column = { display: "flex", flexDirection: "column" } as const;

function Lantern({ width, lit }: { width: number; lit: boolean }) {
  const cap = lit ? "#6b4a3c" : "#4a3a33";
  return (
    <svg width={width} height={width * 1.2} viewBox="0 0 100 120">
      <path d="M34 13C6 24 6 92 34 105H66C94 92 94 24 66 13Z" fill={lit ? "#ff9d4a" : "#33251f"} />
      <path
        d="M21 30H79M14 45H86M12 60H88M14 75H86M21 90H79"
        stroke={lit ? "#d9742a" : "#4a3a33"}
        strokeWidth="3"
        fill="none"
      />
      <rect x="32" y="4" width="36" height="10" fill={cap} />
      <rect x="32" y="105" width="36" height="10" fill={cap} />
    </svg>
  );
}

function Noren({ year, height, fontSize }: { year: number; height: number; fontSize: number }) {
  return (
    <div style={{ ...column, width: "100%" }}>
      <div style={{ display: "flex", height: 22, backgroundColor: ROD }} />
      <div style={{ ...row, height, padding: "0 40px", justifyContent: "space-between" }}>
        {[...String(year), "年"].map((char, index) => (
          <div
            key={index}
            style={{
              display: "flex",
              boxSizing: "border-box",
              width: 196,
              height: "100%",
              alignItems: "flex-end",
              justifyContent: "center",
              paddingBottom: height * 0.14,
              backgroundColor: c.primary,
              color: "#fff",
              fontSize,
              lineHeight: 1,
            }}
          >
            {char}
          </div>
        ))}
      </div>
    </div>
  );
}

function Months({ lit, perRow, size }: { lit: boolean[]; perRow: number; size: number }) {
  const rows = [];
  for (let start = 0; start < lit.length; start += perRow) rows.push(start);
  return (
    <div style={{ ...column, width: "100%" }}>
      {rows.map((start) => (
        <div
          key={start}
          style={{ ...row, justifyContent: "space-between", marginTop: start === 0 ? 0 : 24 }}
        >
          {lit.slice(start, start + perRow).map((isLit, index) => (
            <div key={index} style={{ ...column, alignItems: "center" }}>
              <Lantern width={size} lit={isLit} />
              <div
                style={{
                  display: "flex",
                  fontSize: 24,
                  marginTop: 4,
                  color: isLit ? CREAM : MUTED,
                }}
              >
                {`${start + index + 1}月`}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** 桁が多くても 1 行に収まる大きさにする。 */
function heroSize(value: number, base: number): number {
  const digits = String(value).length;
  return digits <= 3 ? base : Math.round((base * 3) / digits);
}

export function ShareCardArt({ card, format }: { card: ShareCard; format: ShareFormat }) {
  const tall = format === "story";
  return (
    <div
      style={{
        ...column,
        width: "100%",
        height: "100%",
        backgroundColor: NIGHT,
        color: CREAM,
        fontFamily: "NotoSerifJP",
      }}
    >
      <Noren year={card.year} height={tall ? 340 : 170} fontSize={tall ? 150 : 100} />

      <div
        style={{
          ...column,
          flexGrow: 1,
          justifyContent: "space-between",
          padding: tall ? "64px 80px 72px" : "32px 72px 36px",
        }}
      >
        <div style={{ ...column }}>
          <div style={{ display: "flex", fontSize: tall ? 42 : 34 }}>{card.hero.lead}</div>
          {card.hero.name && (
            <div
              style={{
                display: "block",
                marginTop: tall ? 20 : 8,
                fontSize: tall ? 62 : 46,
                lineHeight: 1.3,
                lineClamp: tall ? 2 : 1,
              }}
            >
              {card.hero.name}
            </div>
          )}
          <div style={{ ...row, alignItems: "flex-end", color: AMBER }}>
            <div
              style={{
                display: "flex",
                fontSize: heroSize(card.hero.value, tall ? 260 : 170),
                lineHeight: 1.15,
              }}
            >
              {card.hero.value.toLocaleString("ja-JP")}
            </div>
            <div
              style={{
                display: "flex",
                fontSize: tall ? 72 : 52,
                marginLeft: 16,
                marginBottom: tall ? 44 : 28,
                lineHeight: 1,
              }}
            >
              {card.hero.unit}
            </div>
          </div>
        </div>

        <Months lit={card.litMonths} perRow={tall ? 6 : 12} size={tall ? 92 : 62} />

        <div style={{ ...row, justifyContent: "space-between" }}>
          {card.stats.map((stat) => (
            <div key={stat.label} style={{ ...column }}>
              <div style={{ display: "flex", fontSize: tall ? 30 : 26, color: MUTED }}>
                {stat.label}
              </div>
              <div style={{ ...row, alignItems: "flex-end" }}>
                <div style={{ display: "flex", fontSize: tall ? 84 : 62, lineHeight: 1.2 }}>
                  {stat.value.toLocaleString("ja-JP")}
                </div>
                <div style={{ display: "flex", fontSize: 32, marginLeft: 6, marginBottom: 12 }}>
                  {stat.unit}
                </div>
              </div>
            </div>
          ))}
        </div>

        {tall && card.lines.length > 0 && (
          <div style={{ ...column }}>
            {card.lines.map((line) => (
              <div
                key={line.label}
                style={{
                  ...row,
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "18px 0",
                  borderTop: `2px solid ${ROD}`,
                }}
              >
                <div style={{ display: "flex", fontSize: 30, color: MUTED }}>{line.label}</div>
                <div
                  style={{
                    display: "block",
                    maxWidth: 590,
                    fontSize: 36,
                    textAlign: "right",
                    lineClamp: 1,
                  }}
                >
                  {line.value}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ ...row, justifyContent: "space-between", fontSize: 26, color: MUTED }}>
          <div style={{ display: "flex" }}>{card.periodLabel}</div>
          <div style={{ display: "flex" }}>nomiico</div>
        </div>
      </div>
    </div>
  );
}
