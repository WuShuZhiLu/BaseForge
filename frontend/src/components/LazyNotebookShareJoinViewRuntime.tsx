import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";

const LazyNotebookShareJoinView = React.lazy(() => import("./NotebookShareJoinView"));

interface LazyNotebookShareJoinViewRuntimeProps {
  token: string;
}

export default function LazyNotebookShareJoinViewRuntime({ token }: LazyNotebookShareJoinViewRuntimeProps) {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingSharedNotebook")} />}>
      <LazyNotebookShareJoinView token={token} />
    </Suspense>
  );
}
