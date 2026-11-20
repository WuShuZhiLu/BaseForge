import React, { Suspense } from "react";
import { useTranslation } from "react-i18next";
import LazyWorkspaceFallback from "./LazyWorkspaceFallback";

const LazySidebar = React.lazy(() => import("./SidebarMobile"));

interface LazySidebarRuntimeProps {
  variant?: "desktop" | "mobile";
}

export default function LazySidebarRuntime(props: LazySidebarRuntimeProps = {}) {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<LazyWorkspaceFallback label={t("lazyRuntimeUi.loadingSidebar")} />}>
      <LazySidebar {...props} />
    </Suspense>
  );
}
