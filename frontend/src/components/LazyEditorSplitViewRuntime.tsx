import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";

const LazyEditorSplitView = React.lazy(() => import("./EditorSplitView"));

export default function LazyEditorSplitViewRuntime() {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingSplitEditor")} />}>
      <LazyEditorSplitView />
    </Suspense>
  );
}
