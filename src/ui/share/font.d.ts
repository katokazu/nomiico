/** 中身は babel.config.js の inline-import で文字列として埋め込まれる。 */
declare module "*.b64" {
  const base64: string;
  export default base64;
}
