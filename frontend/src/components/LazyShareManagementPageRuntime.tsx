import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";

const LazyShareManagementPage = React.lazy(() => import("./ShareManagementPage"));

export default function LazyShareManagementPageRuntime() {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingShareCenter")} />}>
      <LazyShareManagementPage />
    </Suspense>
  );
}
