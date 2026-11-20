import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";

const LazyFileManager = React.lazy(() => import("./FileManager"));

export default function LazyFileManagerRuntime() {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingFileManager")} />}>
      <LazyFileManager />
    </Suspense>
  );
}
