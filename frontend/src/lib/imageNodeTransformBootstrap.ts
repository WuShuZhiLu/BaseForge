import Image from "@tiptap/extension-image";
import TurndownService from "turndown";
import {
  getPersistentImageTransform,
  normalizeImageFlipX,
  normalizeImageRotation,
  parseImageFlipXAttribute,
  parseImageRotationAttribute,
  type ImageRotation,
} from "./imageTransformAttrs";

// 纯函数统一由 imageTransformAttrs 提供，这里只做 re-export 保持旧引用可用。
export {
  getPersistentImageTransform,
  normalizeImageFlipX,
  normalizeImageRotation,
  type ImageRotation,
};

const INSTALL_KEY = "__BASEFORGE_IMAGE_TRANSFORM_ATTRS_V1__";
const TURNDOWN_INSTALL_KEY = "__BASEFORGE_IMAGE_TRANSFORM_TURNDOWN_V1__";

/**
 * Install persistent, non-destructive image transform attributes on Tiptap's shared Image
 * extension before any editor/import/export schema is created. Existing Image.extend()
 * callers inherit these attributes through `this.parent?.()`.
 */
export function installPersistentImageTransformAttributes(): void {
  const extension = Image as any;
  if (extension[INSTALL_KEY]) return;

  const config = extension.config as {
    addAttributes?: (...args: any[]) => Record<string, any>;
  };
  const originalAddAttributes = config.addAttributes;
  config.addAttributes = function patchedImageAttributes(this: any) {
    const inherited = originalAddAttributes?.call(this) || {};
    return {
      ...inherited,
      rotation: {
        default: 0,
        parseHTML: parseImageRotationAttribute,
        renderHTML: (attributes: Record<string, unknown>) => {
          const rotation = normalizeImageRotation(attributes.rotation);
          const flipX = normalizeImageFlipX(attributes.flipX);
          const transform = getPersistentImageTransform(rotation, flipX);
          return {
            ...(rotation === 0 ? {} : { "data-image-rotation": String(rotation) }),
            ...(transform ? { style: `transform:${transform};transform-origin:center center;` } : {}),
          };
        },
      },
      flipX: {
        default: false,
        parseHTML: parseImageFlipXAttribute,
        renderHTML: (attributes: Record<string, unknown>) =>
          normalizeImageFlipX(attributes.flipX)
            ? { "data-image-flip-x": "true" }
            : {},
      },
    };
  };
  extension[INSTALL_KEY] = true;
}

/** Preserve transformed images as CommonMark-compatible raw HTML islands. */
export function installImageTransformTurndownGuard(): void {
  const prototype = TurndownService.prototype as any;
  if (prototype[TURNDOWN_INSTALL_KEY]) return;

  const originalTurndown = prototype.turndown;
  prototype.turndown = function guardedTurndown(input: unknown): string {
    if (typeof input !== "string" || !/data-image-(?:rotation|flip-x)\s*=/i.test(input)) {
      return originalTurndown.call(this, input);
    }
    const preserved: string[] = [];
    const prepared = input.replace(/<img\b[^>]*>/gi, (tag) => {
      if (!/data-image-(?:rotation|flip-x)\s*=/i.test(tag)) return tag;
      const token = `BASEFORGEIMAGETRANSFORM${preserved.length}TOKEN`;
      preserved.push(tag);
      return token;
    });
    let markdown = String(originalTurndown.call(this, prepared));
    preserved.forEach((tag, index) => {
      markdown = markdown.split(`BASEFORGEIMAGETRANSFORM${index}TOKEN`).join(tag);
    });
    return markdown;
  };
  prototype[TURNDOWN_INSTALL_KEY] = true;
}

/**
 * 编辑器 schema 补丁的幂等安装入口。
 * 任何会创建 Tiptap schema 的模块都应在创建之前调用它。
 */
export function installImageTransformPatches(): void {
  installPersistentImageTransformAttributes();
  installImageTransformTurndownGuard();
}

// 保持「导入即安装」的既有语义：任何 import 本模块的编辑器 chunk 都会在
// schema 创建前完成 patch。启动入口仍会显式安装一次作为兜底。
installImageTransformPatches();
