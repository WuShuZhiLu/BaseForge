import type { ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  BookOpen,
  Info,
  KeyRound,
  Link2,
  Server,
  ShieldCheck,
  Waypoints,
} from "lucide-react";

/* 客户端最小配置：packages/baseforge-mcp/README.md · docs/tutorials/mcp.md */
const MINIMAL_CONFIG = `{
  "mcpServers": {
    "baseforge": {
      "command": "node",
      "args": ["/absolute/path/to/baseforge-mcp.mjs"],
      "env": {
        "BASEFORGE_URL": "http://192.168.1.20:3001",
        "BASEFORGE_API_TOKEN": "nkn_xxx"
      }
    }
  }
}`;

const BUILD_COMMANDS = `cd packages/baseforge-mcp
npm install
npm run build`;

const QUICK_CHECK = `node ./dist/baseforge-mcp.mjs`;

/* 环境变量：packages/baseforge-mcp/README.md · docs/tutorials/mcp.md「环境变量」 */
const ENV_VARS: Array<[string, string, string]> = [
  ["BASEFORGE_URL", "mcpUi.env.baseforgeUrl", "http://localhost:3001"],
  ["BASEFORGE_API_TOKEN", "mcpUi.env.apiToken", "—"],
];

/* 可用工具：docs/tutorials/mcp.md「可用工具」与 packages/baseforge-mcp/src/index.ts */
const TOOL_GROUPS: Array<{ labelKey: string; tools: string[] }> = [
  { labelKey: "mcpUi.toolGroup.notebooks", tools: ["baseforge_list_notebooks", "baseforge_create_notebook"] },
  {
    labelKey: "mcpUi.toolGroup.notesSearch",
    tools: [
      "baseforge_list_notes",
      "baseforge_read_note",
      "baseforge_create_note",
      "baseforge_update_note",
      "baseforge_delete_note",
      "baseforge_search",
    ],
  },
  {
    labelKey: "mcpUi.toolGroup.attachmentsTags",
    tools: [
      "baseforge_upload_attachment",
      "baseforge_list_attachments",
      "baseforge_attach_to_note",
      "baseforge_list_tags",
      "baseforge_manage_tags",
    ],
  },
  {
    labelKey: "mcpUi.toolGroup.remoteFiles",
    tools: [
      "baseforge_list_remote_sources",
      "baseforge_manage_remote_source",
      "baseforge_list_remote_files",
      "baseforge_read_remote_file",
      "baseforge_write_remote_file",
      "baseforge_manage_remote_file",
      "baseforge_list_remote_links",
      "baseforge_manage_remote_link",
    ],
  },
  {
    labelKey: "mcpUi.toolGroup.exportShare",
    tools: [
      "baseforge_export_notes",
      "baseforge_list_shares",
      "baseforge_create_share",
      "baseforge_update_share",
      "baseforge_delete_share",
    ],
  },
  {
    labelKey: "mcpUi.toolGroup.blocksBacklinks",
    tools: [
      "baseforge_get_block",
      "baseforge_search_blocks",
      "baseforge_get_backlinks",
      "baseforge_resolve_link",
    ],
  },
  {
    labelKey: "mcpUi.toolGroup.systemOps",
    tools: [
      "baseforge_list_plugins",
      "baseforge_execute_plugin",
      "baseforge_list_webhooks",
      "baseforge_create_webhook",
      "baseforge_audit_stats",
      "baseforge_list_backups",
      "baseforge_create_backup",
    ],
  },
];

function InlineCode({ children }: { children?: ReactNode }) {
  return (
    <code className="rounded bg-app-bg px-1 py-0.5 font-mono text-[11px] text-tx-primary">
      {children}
    </code>
  );
}

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-app-border bg-app-bg p-3 font-mono text-xs leading-5 text-tx-secondary">
      <code>{children}</code>
    </pre>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-app-border bg-app-surface p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-tx-primary">
        <span className="text-accent-primary">{icon}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export default function McpSettings() {
  const { t } = useTranslation();
  return (
    // 作为「AI 配置」面板的下半部分渲染，用上边框与模型配置区分开。
    <div className="space-y-5 border-t border-app-border pt-5">
      <header>
        <div className="flex items-center gap-2">
          <Link2 size={18} className="text-accent-primary" />
          <h2 className="text-lg font-bold text-tx-primary">{t("mcpUi.title")}</h2>
        </div>
        <p className="mt-1.5 text-sm leading-6 text-tx-tertiary">
          <Trans i18nKey="mcpUi.intro" components={{ code: <InlineCode /> }} />
        </p>
      </header>

      <div className="flex items-start gap-2 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-xs leading-5 text-sky-700 dark:text-sky-300">
        <Info size={14} className="mt-0.5 shrink-0" />
        <span>
          {t("mcpUi.statusNote")}
        </span>
      </div>

      <Section icon={<Server size={16} />} title={t("mcpUi.section.howItWorks")}>
        <ul className="list-disc space-y-1.5 pl-5 text-xs leading-6 text-tx-secondary">
          <li>
            <Trans i18nKey="mcpUi.how.singleFile" components={{ code: <InlineCode /> }} />
          </li>
          <li>
            {t("mcpUi.how.stdio")}
          </li>
          <li>
            <Trans i18nKey="mcpUi.how.buildHint" components={{ code: <InlineCode /> }} />
          </li>
        </ul>
        <CodeBlock>{BUILD_COMMANDS}</CodeBlock>
        <p className="text-xs leading-6 text-tx-secondary">
          {t("mcpUi.how.quickCheckBefore")}{" "}
          <CodeBlock>{QUICK_CHECK}</CodeBlock>
          <Trans i18nKey="mcpUi.how.quickCheckAfter" components={{ code: <InlineCode /> }} />
        </p>
        <p className="text-xs leading-6 text-tx-secondary">
          <Trans i18nKey="mcpUi.how.permissions" components={{ code: <InlineCode /> }} />
        </p>
      </Section>

      <Section icon={<Waypoints size={16} />} title={t("mcpUi.section.clientConfig")}>
        <p className="text-xs leading-6 text-tx-secondary">
          <Trans i18nKey="mcpUi.client.intro" components={{ code: <InlineCode /> }} />
        </p>
        <CodeBlock>{MINIMAL_CONFIG}</CodeBlock>
        <p className="text-xs leading-6 text-tx-secondary">
          <Trans i18nKey="mcpUi.client.paths" components={{ code: <InlineCode /> }} />
        </p>
        <div>
          <p className="mb-2 text-xs font-medium text-tx-secondary">{t("mcpUi.env.title")}</p>
          <dl className="grid gap-2 sm:grid-cols-2">
            {ENV_VARS.map(([name, descriptionKey, defaultValue]) => (
              <div key={name} className="rounded-lg border border-app-border bg-app-bg/40 px-2.5 py-2">
                <dt><InlineCode>{name}</InlineCode></dt>
                <dd className="mt-1 text-[11px] leading-5 text-tx-tertiary">
                  {t(descriptionKey)} · {t("mcpUi.env.defaultValue")} <InlineCode>{defaultValue}</InlineCode>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>

      <Section icon={<KeyRound size={16} />} title={t("mcpUi.section.accessToken")}>
        <p className="text-xs leading-6 text-tx-secondary">{t("mcpUi.token.createHint")}</p>
        <ul className="list-disc space-y-1.5 pl-5 text-xs leading-6 text-tx-secondary">
          <li>
            <Trans i18nKey="mcpUi.token.perClient" components={{ code: <InlineCode /> }} />
          </li>
          <li>
            <Trans i18nKey="mcpUi.token.scope" components={{ code: <InlineCode /> }} />
          </li>
          <li>
            <Trans i18nKey="mcpUi.token.plaintext" components={{ code: <InlineCode /> }} />
          </li>
          <li>
            <Trans i18nKey="mcpUi.token.scopes" components={{ code: <InlineCode /> }} />
          </li>
          <li>
            <Trans i18nKey="mcpUi.token.failClosed" components={{ code: <InlineCode /> }} />
          </li>
        </ul>
      </Section>

      <Section icon={<BookOpen size={16} />} title={t("mcpUi.section.tools")}>
        <p className="text-xs leading-6 text-tx-secondary">
          <Trans i18nKey="mcpUi.tools.intro" components={{ code: <InlineCode /> }} />
        </p>
        <dl className="space-y-2">
          {TOOL_GROUPS.map((group) => (
            <div key={group.labelKey} className="rounded-lg border border-app-border bg-app-bg/40 px-2.5 py-2">
              <dt className="text-[11px] font-medium text-tx-secondary">{t(group.labelKey)}</dt>
              <dd className="mt-1.5 flex flex-wrap gap-1.5">
                {group.tools.map((tool) => <InlineCode key={tool}>{tool}</InlineCode>)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs leading-6 text-amber-700 dark:text-amber-300">
          <Trans i18nKey="mcpUi.tools.deprecated" components={{ code: <InlineCode /> }} />
        </p>
        <p className="text-xs leading-6 text-tx-secondary">
          <Trans i18nKey="mcpUi.tools.search" components={{ code: <InlineCode /> }} />
        </p>
      </Section>

      <Section icon={<ShieldCheck size={16} />} title={t("mcpUi.section.security")}>
        <ul className="list-disc space-y-1.5 pl-5 text-xs leading-6 text-tx-secondary">
          <li>{t("mcpUi.security.perClient")}</li>
          <li>
            <Trans i18nKey="mcpUi.security.noCommit" components={{ code: <InlineCode /> }} />
          </li>
          <li><Trans i18nKey="mcpUi.security.nasUrl" components={{ code: <InlineCode /> }} /></li>
          <li>
            {t("mcpUi.security.statusCodes")}
          </li>
        </ul>
      </Section>
    </div>
  );
}
