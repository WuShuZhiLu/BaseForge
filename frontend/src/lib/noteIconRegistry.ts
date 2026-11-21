export interface NoteIconGroup {
  id: string;
  /** i18n key（taskMiscUi.iconGroupXxx），展示时由调用方 t(labelKey) */
  labelKey: string;
  keywords: string[];
  icons: string[];
}

export const NOTE_ICON_GROUPS: NoteIconGroup[] = [
  { id: "writing", labelKey: "taskMiscUi.iconGroupWriting", keywords: ["note", "writing", "笔记", "写作", "学习", "记录", "文档"], icons: ["📝","📌","📍","📎","📚","📖","📕","📗","📘","📙","📓","📔","📒","📑","🔖","✏️","✍️","🖊️","🖋️","📋","📄","📃","🗒️","🗂️"] },
  { id: "ideas", labelKey: "taskMiscUi.iconGroupIdeas", keywords: ["idea", "goal", "灵感", "目标", "计划"], icons: ["💡","🎯","⭐","🌟","✨","🔥","🚀","🧠","🧩","🪄","🔭","🧭","🏆","🥇","📈","💎","🔑","✅","☑️","💯"] },
  { id: "work", labelKey: "taskMiscUi.iconGroupWork", keywords: ["work", "office", "工作", "办公", "效率"], icons: ["💼","📊","📉","📅","🗓️","⏰","⏱️","⌛","📦","🗃️","🗄️","📁","📂","🧾","💰","💳","🤝","📣","📢","☎️"] },
  { id: "tech", labelKey: "taskMiscUi.iconGroupTech", keywords: ["tech", "code", "dev", "开发", "代码", "科技"], icons: ["💻","🖥️","⌨️","🖱️","📱","🧑‍💻","👨‍💻","👩‍💻","⚙️","🛠️","🔧","🔨","🧰","🧪","🔬","🤖","💾","💿","📡","🔌","🔋","🌐","🔗","🛰️"] },
  { id: "communication", labelKey: "taskMiscUi.iconGroupCommunication", keywords: ["chat", "social", "沟通", "社交", "消息"], icons: ["💬","🗨️","🗯️","💭","📨","📩","✉️","📧","📮","🔔","📞","🎙️","🎤","👥","🫂","🙋","🤝","❤️","💜","💙"] },
  { id: "life", labelKey: "taskMiscUi.iconGroupLife", keywords: ["life", "home", "生活", "家庭", "日常"], icons: ["🏠","🏡","🛋️","🛏️","🚿","🧹","🧺","🛒","🛍️","☕","🍵","🥤","🍽️","🍳","🥗","🍜","🍕","🍰","🎂","🌞","🌙","☔","❄️","🌈"] },
  { id: "health", labelKey: "taskMiscUi.iconGroupHealth", keywords: ["health", "sport", "健康", "运动", "健身"], icons: ["🏃","🚶","🏋️","🚴","🏊","🧘","⚽","🏀","🏸","🎾","🏓","🥊","🏅","💪","❤️‍🔥","🫀","🩺","💊","🥦","🍎"] },
  { id: "travel", labelKey: "taskMiscUi.iconGroupTravel", keywords: ["travel", "place", "旅行", "地点", "交通"], icons: ["🌍","🌎","🌏","🗺️","🏔️","⛰️","🏕️","🏖️","🏝️","🏙️","🌆","✈️","🚄","🚗","🚲","🚢","🧳","📷","🗼","🏛️"] },
  { id: "nature", labelKey: "taskMiscUi.iconGroupNature", keywords: ["nature", "自然", "植物", "动物"], icons: ["🌱","🌿","🍀","🌵","🌲","🌳","🌴","🌷","🌸","🌻","🌹","🍁","🍂","🐱","🐶","🐼","🦊","🦁","🐳","🦋","🐝","🐦","🐟","🐢"] },
  { id: "creative", labelKey: "taskMiscUi.iconGroupCreative", keywords: ["creative", "music", "art", "创作", "娱乐", "音乐"], icons: ["🎨","🖌️","🖼️","🎵","🎶","🎧","🎹","🎸","🎻","🥁","🎬","🎞️","📺","🎮","🕹️","🎲","♟️","📸","🎭","🎪"] },
  { id: "status", labelKey: "taskMiscUi.iconGroupStatus", keywords: ["status", "flag", "状态", "标记", "优先级"], icons: ["🔴","🟠","🟡","🟢","🔵","🟣","⚪","⚫","❗","❓","⚠️","🚫","⛔","✔️","❌","➕","➖","⬆️","⬇️","➡️","🔒","🔓","📌","🚩"] },
  { id: "symbols", labelKey: "taskMiscUi.iconGroupSymbols", keywords: ["symbol", "符号", "分类"], icons: ["♻️","∞","©️","™️","➰","➿","〽️","✳️","✴️","❇️","🔆","🔅","💠","🔷","🔶","🔹","🔸","▪️","▫️","◾","◽","🔳","🔲","🆕"] },
];

export const ALL_NOTE_ICONS = Array.from(
  new Set(NOTE_ICON_GROUPS.flatMap((group) => group.icons)),
);

export function searchNoteIcons(query: string, labelOf: (labelKey: string) => string = (labelKey) => labelKey): string[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return ALL_NOTE_ICONS;
  const matchedGroups = NOTE_ICON_GROUPS.filter((group) => (
    labelOf(group.labelKey).toLocaleLowerCase().includes(normalized)
    || group.id.includes(normalized)
    || group.keywords.some((keyword) => keyword.toLocaleLowerCase().includes(normalized))
  ));
  const direct = ALL_NOTE_ICONS.filter((icon) => icon.includes(normalized));
  return Array.from(new Set([...direct, ...matchedGroups.flatMap((group) => group.icons)]));
}

export interface VirtualIconRows {
  startRow: number;
  endRow: number;
  totalRows: number;
}

export function getVirtualIconRows(
  totalIcons: number,
  scrollTop: number,
  viewportHeight: number,
  columns = 8,
  rowHeight = 44,
  overscan = 2,
): VirtualIconRows {
  const safeColumns = Math.max(1, Math.trunc(columns));
  const safeRowHeight = Math.max(1, rowHeight);
  const totalRows = Math.ceil(Math.max(0, totalIcons) / safeColumns);
  const first = Math.floor(Math.max(0, scrollTop) / safeRowHeight);
  const visibleRows = Math.ceil(Math.max(1, viewportHeight) / safeRowHeight);
  return {
    startRow: Math.max(0, first - overscan),
    endRow: Math.min(totalRows, first + visibleRows + overscan),
    totalRows,
  };
}
