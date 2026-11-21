/**
 * public/ 下静态资源的地址。
 *
 * 为什么不能直接写 `./xxx.svg`：Web 端相对路径按当前地址解析，深链接
 * （/kb/admin/abc123/notes/def456）下会请求 /kb/admin/abc123/notes/xxx.svg → 404 裂图；
 * 而桌面端（file://）与移动端（capacitor:）又必须用相对路径，绝对路径会指向磁盘根。
 * 这里按协议统一：file/capacitor 用 `./`，http(s) 用站点根路径。
 */
export function publicAssetUrl(file: string): string {
  const name = file.replace(/^\/+/, "");
  if (typeof window !== "undefined") {
    const protocol = window.location.protocol;
    if (protocol === "file:" || protocol === "capacitor:") return `./${name}`;
  }
  const base = import.meta.env.BASE_URL || "/";
  if (base === "./" || base === "") return `/${name}`;
  return `${base.endsWith("/") ? base : `${base}/`}${name}`;
}
