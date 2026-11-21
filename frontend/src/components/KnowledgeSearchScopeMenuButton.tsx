import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";

import KnowledgeTreeDropdownMenu from "@/components/KnowledgeTreeDropdownMenu";
import type { KnowledgeSearchScope } from "@/components/KnowledgeSearchScopeSwitch";

export default function KnowledgeSearchScopeMenuButton({
  scope,
  onChange,
}: {
  scope: KnowledgeSearchScope;
  onChange: (scope: KnowledgeSearchScope) => void;
}) {
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const scopeLabel = scope === "tree" ? t("treeUi.scopeTree") : t("treeUi.scopeContent");

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex !h-6 !min-h-6 !max-h-6 self-center shrink-0 items-center gap-0.5 rounded-md bg-app-hover px-1.5 text-[10px] font-medium leading-none text-tx-secondary hover:bg-app-active hover:text-tx-primary"
        data-knowledge-search-scope-button="true"
        aria-label={t("treeUi.scopeAriaCurrent", { scope: scopeLabel })}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span>{scopeLabel}</span>
        <ChevronDown size={10} aria-hidden="true" />
      </button>
      <KnowledgeTreeDropdownMenu
        open={open}
        anchor={buttonRef.current}
        ariaLabel={t("treeUi.scopeAria")}
        items={[
          { value: "tree", label: t("treeUi.scopeTreeDetail"), checked: scope === "tree" },
          { value: "content", label: t("treeUi.scopeContentDetail"), checked: scope === "content" },
        ]}
        onSelect={(value) => {
          setOpen(false);
          if (value === "tree" || value === "content") onChange(value);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
