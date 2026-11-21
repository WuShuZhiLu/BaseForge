import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";

const LazyTaskWorkspace = React.lazy(() => import("./TaskWorkspace"));

export default function LazyTaskWorkspaceRuntime(props: { hideSidebar?: boolean } = {}) {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingTaskWorkspace")} />}>
      <LazyTaskWorkspace {...props} />
    </Suspense>
  );
}
