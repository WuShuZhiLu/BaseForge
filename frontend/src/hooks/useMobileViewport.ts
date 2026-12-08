import { useEffect, useState } from "react";

const MOBILE_VIEWPORT_QUERY = "(max-width: 767px)";

function readMatches(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
}

/**
 * 与 Tailwind `md:` 断点严格一致的移动端判定（< 768px）。
 *
 * 现有移动端代码混用了两套判定：CSS 的 `md:hidden` 与
 * `MobileDrawerUxBridge` 的 `width < 768`。底部 Tab 属于整屏级布局，
 * 必须与 CSS 断点同源，否则会出现「Tab 已切换但桌面栏还露着」的错位。
 */
export function useMobileViewport(): boolean {
  const [mobile, setMobile] = useState(readMatches);

  useEffect(() => {
    const media = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return mobile;
}
