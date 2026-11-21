import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";

const LazySharedNoteView = React.lazy(() => import("./SharedNoteCommentDisplayRuntime"));

interface LazySharedNoteViewRuntimeProps {
  shareToken: string;
}

export default function LazySharedNoteViewRuntime({ shareToken }: LazySharedNoteViewRuntimeProps) {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingSharedContent")} />}>
      <LazySharedNoteView shareToken={shareToken} />
    </Suspense>
  );
}
