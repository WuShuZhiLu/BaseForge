import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";
import type { MindMapCenterProps } from "./MindMapEditor";

const LazyMindMapEditor = React.lazy(() => import("./MindMapEditor"));

export default function LazyMindMapEditorRuntime(props: MindMapCenterProps) {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingMindMap")} />}>
      <LazyMindMapEditor {...props} />
    </Suspense>
  );
}
