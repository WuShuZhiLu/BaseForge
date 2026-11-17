/**
 * 编辑器 schema 补丁的统一安装点。
 *
 * 这些补丁必须在任何 Tiptap schema 被创建之前生效，但**不应该**出现在启动入口：
 * 它们会静态拉入 `@tiptap/core`、`@tiptap/extension-image` 和 `turndown`，
 * 而登录页并不需要编辑器。把安装点下沉到每个编辑器入口，启动包就能省掉
 * vendor-tiptap / vendor-markdown 两块。
 *
 * 所有 install 函数都是幂等的，重复导入安全。
 */
import "./imageNodeTransformBootstrap";
import { installNodeViewMutationGuard } from "./nodeViewMutationGuard";

installNodeViewMutationGuard();
