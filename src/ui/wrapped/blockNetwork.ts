/**
 * ストーリーズの WebView から外部へ通信できないようにする
 * (docs/adr/0013-annual-review-dom-components.md)。
 * 店名や訪問の記録を扱うため、使っているライブラリが将来外部へ読みに行くようになっても
 * 端末の外へ出ないようにしておく。開発中は Metro との通信が要るので掛けない。
 */
const POLICY = [
  "default-src 'self' file: data: blob: 'unsafe-inline' 'unsafe-eval'",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "object-src 'none'",
].join("; ");

export function blockNetwork(): void {
  if (process.env.NODE_ENV === "development") return;
  if (document.querySelector("meta[data-wrapped-csp]")) return;
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = POLICY;
  meta.dataset.wrappedCsp = "";
  document.head.appendChild(meta);
}
