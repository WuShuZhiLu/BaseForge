/**
 * 图片变换属性的纯函数工具。
 *
 * 这里**不能**引入 `@tiptap/*` 或 `turndown`：启动路径上的组件（图片查看器、
 * 布局计算等）只需要这几个归一化函数，一旦从 `imageNodeTransformBootstrap`
 * 导入就会把整套编辑器 schema 和 markdown 转换器拖进首屏包。
 */

export type ImageRotation = 0 | 90 | 180 | 270;

export function normalizeImageRotation(value: unknown): ImageRotation {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return ((((Math.round(numeric / 90) * 90) % 360) + 360) % 360) as ImageRotation;
}

export function normalizeImageFlipX(value: unknown): boolean {
  if (value === true || value === 1 || value === "1") return true;
  return typeof value === "string" && value.toLowerCase() === "true";
}

export function getPersistentImageTransform(rotationValue: unknown, flipValue: unknown): string {
  const rotation = normalizeImageRotation(rotationValue);
  const flipX = normalizeImageFlipX(flipValue);
  const transforms: string[] = [];
  if (rotation !== 0) transforms.push(`rotate(${rotation}deg)`);
  if (flipX) transforms.push("scaleX(-1)");
  return transforms.join(" ");
}

export function parseImageRotationAttribute(element: HTMLElement): ImageRotation {
  const dataValue = element.getAttribute("data-image-rotation");
  if (dataValue != null) return normalizeImageRotation(dataValue);
  const match = (element.style.transform || "").match(/rotate\((-?\d+(?:\.\d+)?)deg\)/i);
  return normalizeImageRotation(match?.[1]);
}

export function parseImageFlipXAttribute(element: HTMLElement): boolean {
  const dataValue = element.getAttribute("data-image-flip-x");
  if (dataValue != null) return normalizeImageFlipX(dataValue);
  return /scaleX\(\s*-1\s*\)/i.test(element.style.transform || "");
}
