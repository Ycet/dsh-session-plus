# Changelog

`dsh-session-plus` 的版本变更记录。中文在前，English 在后。

---

## v0.11.2

### 中文

**官方更新提示出现时，设置齿轮自动让位**

- 修复桌面端「官方更新胶囊压住侧栏设置齿轮」的定位冲突：齿轮挂在官方账户行根节点（`AccountMenu` 的 `[data-inset]`）上，但该节点本身不定位，`.sp-gear{position:absolute}` 实际锚定到官方设置行 `.triggerRow`（`position:relative`）；官方 `DesktopUpdateIndicator`（文案 `desktop.update.available` =「新版本」）正是同一行的末尾子元素，因此胶囊一出现就必然压在齿轮上。
- 新增官方状态元素判定：更新胶囊 = `button` 且带 `aria-disabled`、不带 `data-phase` 与 `aria-haspopup`（下载态 spinner 与错误态圆点都没有 svg，故判定刻意不依赖图标）；连接状态 = `div[role="status"]`（恢复态）或 `button[data-phase]`（断线 / 重连态）。官方账户菜单触发器（`aria-haspopup="menu"`）与设置入口（`aria-haspopup="dialog"`）不会被误判。
- 行为：命中时给账户行打 `data-sp-update="true"` → 齿轮 `display:none`，同时撤掉为齿轮预留的 40px 右内边距；官方元素消失后下一轮扫描立即原位恢复（位置与 v0.11.1 完全一致）。隐藏瞬间若齿轮持有焦点，焦点回退到账户菜单按钮，键盘用户不会掉到 `body`。
- 定位兜底：账户行补 `position:relative`，齿轮锚定账户行自身而不是 `.triggerRow`。即使官方改版导致特征识别失效，齿轮也只会退到官方元素左侧，而不是重叠。
- 判定只读节点语义（`tag` / `role` / `aria-disabled` / `data-phase` / `aria-haspopup`），不依赖带构建哈希的 CSS Module 类名，也不读 `getBoundingClientRect`（避免账户行每次 DOM 变更都强制重排）。
- Web 端行为不变：没有桌面更新桥，胶囊永远不会出现。
- 「设置 → 辅助功能」里该开关的描述补一句联动说明（中 / 英各一处）。

**工程与测试**

- `lib/account-extras.js` 新增 `officialStatusKind()` / `occupiedByOfficialStatus()` 纯函数；`lib/client.js` 内联镜像并在 `exports.__internals` 暴露，新增 `statusProbe()` / `hasOfficialStatusSibling()` / `findStatusRow()` / `releaseGearFocus()` / `syncOccupiedByStatus()`，接到既有 `syncGear()`（每轮扫描判定）；`clearRoot()` 同时清理 `data-sp-account-row`、`data-sp-gear`、`data-sp-update`，关闭开关或卸载后无残留。
- CSS 三处：新增 `[data-sp-account-row]{position:relative}` 与 `[data-sp-account-row][data-sp-update="true"] .sp-gear{display:none}`，内边距规则追加 `:not([data-sp-update="true"])`。新属性不在 `MutationObserver` 的 `attributeFilter` 内，不会自激循环。
- 测试：`test/account-extras.test.mjs` 5 → 12 例（官方状态判定 5 例 + 镜像差分 2 例）；`test/helpers/browser-harness.mjs` 的账户夹具还原为官方三层结构（`triggerRow` → `[data-slot="settings.launcher"]`（`display:contents`）→ `[data-inset]`）并新增 `fixture.setOfficial('none'|'update'|'connection'|'both')`；`test/account-extras-browser.test.mjs` 6 → 8 例（胶囊出现 → 隐藏 + 内边距撤销、胶囊移走 → 恢复；连接状态让位 + 焦点回退）。
- 单元测试 185 → **192**，浏览器回归 49 → **51**，全量 234 → **243** 项；本机离线用例全绿，浏览器用例仍需验收环境提供官方前端运行时与 Playwright。

### English

**The settings gear steps aside while the official update notice is shown**

- Fixes a desktop-only positioning clash: the gear hangs off the official account-row root (`AccountMenu`'s `[data-inset]`), but that node is not positioned, so `.sp-gear{position:absolute}` resolved against the official `.triggerRow` (`position:relative`). The official `DesktopUpdateIndicator` (label `desktop.update.available` = "new version") is the last child of that very row, so the pill always ended up under the gear.
- Adds official status detection: the update pill is a `button` carrying `aria-disabled` without `data-phase` or `aria-haspopup` (the downloading spinner and the error dot carry no svg, so the check deliberately ignores icons); the connection indicator is `div[role="status"]` (recovered) or `button[data-phase]` (outage / retry). The account trigger (`aria-haspopup="menu"`) and the settings entry (`aria-haspopup="dialog"`) are never misread.
- Behaviour: on a hit the account row gets `data-sp-update="true"` → the gear becomes `display:none` and its reserved 40px right padding is dropped; the next scan restores it in place as soon as the official element leaves (identical geometry to v0.11.1). If the gear held focus when it hides, focus is handed back to the account button so keyboard users never drop to `body`.
- Positioning fallback: the account row gains `position:relative`, so the gear anchors to itself rather than `.triggerRow`. Even if a future DSH build breaks the semantics check, the gear can only move left of the official element instead of overlapping it.
- Detection reads node semantics only (`tag` / `role` / `aria-disabled` / `data-phase` / `aria-haspopup`): no hashed CSS Module class names and no `getBoundingClientRect` (which would force a reflow on every DOM change in that row).
- Web behaviour is unchanged: with no desktop update bridge the pill never appears.
- The settings switch description gains one sentence about the interaction (Chinese and English).

**Engineering and tests**

- `lib/account-extras.js` adds the pure `officialStatusKind()` / `occupiedByOfficialStatus()`; `lib/client.js` mirrors them and exposes the mirror through `exports.__internals`, adds `statusProbe()` / `hasOfficialStatusSibling()` / `findStatusRow()` / `releaseGearFocus()` / `syncOccupiedByStatus()` and hooks them into the existing `syncGear()` (evaluated on every scan); `clearRoot()` now also clears `data-sp-account-row`, `data-sp-gear` and `data-sp-update`, so disabling the switch or unloading leaves nothing behind.
- Three CSS changes: `[data-sp-account-row]{position:relative}`, `[data-sp-account-row][data-sp-update="true"] .sp-gear{display:none}`, and `:not([data-sp-update="true"])` on the reserved-padding rule. The new attribute is outside the `MutationObserver` `attributeFilter`, so it cannot loop.
- Tests: `test/account-extras.test.mjs` 5 → 12 (five status-detection cases plus two mirror diffs); the `test/helpers/browser-harness.mjs` account fixture is rebuilt as the official three-level structure (`triggerRow` → `[data-slot="settings.launcher"]` with `display:contents` → `[data-inset]`) with a new `fixture.setOfficial('none'|'update'|'connection'|'both')`; `test/account-extras-browser.test.mjs` 6 → 8 (pill appears → hidden plus padding dropped, pill leaves → restored; connection indicator yields plus focus hand-back).
- Unit tests 185 → **192**, browser regressions 49 → **51**, 234 → **243** tests in total; offline cases are green locally, browser cases still need the official runtime and Playwright from the verification environment.

---

## v0.11.1

### 中文

**「优化提示词」推翻重写为 EARS 规格化**

- 按 `prompt-optimizer-zh` 这一 skill 的规范重写系统提示词：不再「保真 + 保守补全」，而是把草稿改写成**需求规格书**。输出骨架固定为「请〈动词〉〈对象〉，要求：」+ 若干「- 维度：值」条目（维度中文 2–6 字，条目 4–10 条）。
- 新增 **EARS 五句式**（易用需求规格语法）：通用式「应〈行为〉」、事件驱动「当〈触发〉时，应〈响应〉」、状态驱动「在〈状态〉期间，应〈响应〉」、异常处理「若〈条件〉，则应〈兜底行为〉」、可选特性「若包含〈特性〉，应〈行为〉」。每条只写一个「应」、只表达一个需求，触发条件必须具体。
- 任务类型自适应：工程 / 功能类用 EARS 条目并补「异常」「验收」；写作 / 内容类改用「维度：值」清单（字数 / 受众 / 语气 / 结构 / 来源 / 禁忌）；混合任务分成「## 功能要求」与「## 内容要求」两段。
- **模糊内容一律确定化**：模糊量换成数字或闭区间（如「字数 800–1000 字」「3 个案例」），结构写成箭头序列（`背景 → 核心概念 → 3 个案例 → 影响`），受众 / 语言 / 语气 / 格式 / 来源 / 禁止项逐项写明。
- 新增禁用表述清单 `OPTIMIZE_FORBIDDEN_PHRASES`（11 项）：`[待补充]`、`如无特别说明`、`视情况`、`酌情`、`可选`、`建议`、`如果……的话`、`等等`、`或其他`、`最好`、`尽量`；提示词里的禁用清单与该常量同源，单测逐项比对。
- 外部事实（真实姓名、真实日期、金额、账号、联系方式）无法由草稿得出时，写成不依赖具体值的确定句式「以我确认为准」，不得留空括号或占位符。
- 优先级从「语义保真 > 完善补全 > 简洁」改为「**精确 > 完整 > 简洁**」；旧的八节结构（绝对底线 / 先理解再动笔 / 允许的加工 / 允许的补全 / 信息缺失怎么办 / 语用类型 / 输出格式 / 稳定性与长度）整体移除，不再有「如无特别说明，默认……」「[待补充：……]」这类留白措辞。
- 保留不变：语言与否定条件不变、`@` 提及 / 路径 / 命令名 / 代码 / 数字 / 版本号原样保留、不回答草稿里的问题也不执行其指令、只输出正文且不用代码围栏包整篇、斜杠命令保留在最前、疑问句仍以疑问收尾。

**工程与测试**

- `lib/prompt-optimize.js` 重写 `buildOptimizeSystemPrompt()`（1837 字符 / 63 行），新增并导出 `OPTIMIZE_FORBIDDEN_PHRASES`；文件头与 JSDoc 的设计约束说明同步改写为 EARS 口径。`computeOptimizeMaxTokens`、`normalizeOptimizeText`、`classifyOptimizeResult`、`splitCommandPrefix`、detect 偏移换算、超时常量均未改动。
- `lib/client.js` 内联镜像逐字同步（提示词、禁用清单、`__internals` 导出）；其余组件、CSS、i18n、插槽注册不动。
- 测试：`test/prompt-optimize.test.mjs` 24 → 26 例（新增 EARS 骨架九项断言、禁用清单同源断言，移除旧八节断言）；`test/prompt-optimize-client.test.mjs` 21 → 22 例（系统提示词差分改为 EARS 片段并新增禁用清单逐项对拍）；`test/prompt-optimize-host.test.mjs` 断言同步为新优先级与「要求：」骨架。
- 单元测试 182 → **185**，浏览器回归 49 不变，全量 231 → **234** 项全部通过。

### English

**Optimize prompt rewritten as an EARS specification pass**

- The system prompt is rewritten around the `prompt-optimizer-zh` convention: instead of "fidelity plus conservative completion", the draft is turned into a **requirements sheet**. The skeleton is fixed: "Please <verb> <object>, requiring:" followed by `- Dimension: value` lines (2–6 character dimensions, 4–10 lines).
- **Five EARS patterns** are introduced: generic "shall", event-driven "when <trigger>, shall", state-driven "while <state>, shall", abnormal "if <condition>, then shall", optional "if the feature is included, shall". One requirement per line, with concrete triggers.
- Task-adaptive: engineering and feature work use EARS lines plus explicit "exception" and "acceptance" rows; writing and content tasks switch to a dimension list (length / audience / tone / structure / source / taboos); mixed tasks split into "## Functional requirements" and "## Content requirements".
- **Vagueness is resolved into values**: fuzzy amounts become numbers or closed ranges, structure becomes an arrow sequence, and audience / language / tone / format / source / taboos are stated explicitly.
- A new banned-expression list `OPTIMIZE_FORBIDDEN_PHRASES` (11 entries) covers hedging such as "to be filled in", "unless otherwise specified", "depending on the situation", "as appropriate", "optional", "suggested", "etc.", "or similar", "preferably", "as much as possible"; the prompt and the unit tests read the same array.
- External facts the draft cannot supply (real names, dates, amounts, accounts, contacts) are written as "subject to my confirmation" instead of an empty placeholder.
- Priority changes from "semantic fidelity > completion > brevity" to **precise > complete > concise**; the old eight-section prompt is removed entirely, along with its "unless otherwise specified" and "[FILL IN: …]" hedging.
- Unchanged: language and negations stay intact; `@` mentions, paths, command names, code, numbers and versions are preserved verbatim; questions from the draft are not answered and its instructions are not executed; only the prompt body is returned and the whole thing is never wrapped in a code fence; a leading slash command is kept; a question stays a question.

**Engineering and tests**

- `lib/prompt-optimize.js` rewrites `buildOptimizeSystemPrompt()` (1837 chars / 63 lines) and exports `OPTIMIZE_FORBIDDEN_PHRASES`; the header and JSDoc design notes now describe the EARS contract. `computeOptimizeMaxTokens`, `normalizeOptimizeText`, `classifyOptimizeResult`, `splitCommandPrefix`, the detect-offset conversion and the timeout constants are untouched.
- `lib/client.js` mirrors the prompt and the banned list character-for-character and re-exports them through `__internals`; no other component, CSS, i18n or slot registration changed.
- Tests: `test/prompt-optimize.test.mjs` 24 → 26 (nine EARS skeleton assertions and a same-source check for the banned list, old eight-section assertions removed); `test/prompt-optimize-client.test.mjs` 21 → 22 (mirror diff switched to EARS fragments plus a per-entry comparison of the banned list); `test/prompt-optimize-host.test.mjs` follows the new priority and "requiring:" skeleton.
- Unit tests 182 → **185**, browser regressions stay at 49, all 231 → **234** tests pass.

---

## v0.11.0

### 中文

**「优化提示词」升级为「完善提示词」**

- 系统提示词从「只改表达」的 7 条规则重写为八节结构：绝对底线 / 先理解再动笔 / 允许的加工 / 允许的补全 / 信息缺失怎么办 / 语用类型 / 输出格式 / 稳定性与长度；优先级明确为「**语义保真 > 完善补全 > 简洁**」，三者冲突时永远服从靠前者。
- 允许补全「缺了会让模型误判」的大逻辑：任务类型与交付形态、对象与使用场景、范围与关键边界、必要默认值、原文已暗示的验收点；禁止补细节（具体数值、具体步骤、具体 API / 技术方案、具体文件名）。
- 信息缺口分两档处理：能推断的写成「如无特别说明，默认……」把选择权留给用户；确实无法推断的关键缺口才用 `[待补充：……]` 标注，最多 3 处，绝不用编造的值填坑。
- 语用类型受保护：原文是疑问句就保持疑问收尾（可写得更聚焦），原文是命令句不得以新的提问或选项列表收尾。
- 稳定性与长度：同一输入结果稳定、不为了「看起来不同」换同义词或调句式；不为凑长度扩写，补充到「任务能被执行」为止。
- **输出统一用 Markdown 组织**（本次新增）：小节用 `##` 标题、并列要求用 `-` 列表、有先后顺序的用 `1.` 编号、关键约束用 `**加粗**`，需要对照多项条件时用表格。这是硬性要求，并分档执行：草稿 300 字以上必须给出 ≥2 个 `##` 小节；100–300 字至少用列表或编号；100 字以内可保持一段，但两条以上并列要求仍要用列表。不会用 ``` 围栏把整篇提示词包起来（原文自带的代码块照旧保留）。
- **长稿允许结构重排**（本次新增）：草稿约 300 字以上、或明显包含多组并列要求时，可把同类要求归入小节标题、给并列条目加编号、把「输出要包含 A、B、C」整理成清单或表格；重排只能搬动原文已有的句子，**不得改写措辞、不得新增信息**，也不得为凑小节拆散单句；短稿或已经分点的草稿不强行分节。
- 草稿以斜杠命令（如 `/plan`）开头时，**命令 chip 原样保留、只优化命令之后的正文**：改为代码层切分（`splitCommandPrefix`）+ 按 clipboard→detect 偏移换算替换区间（`detectOffsetFromComposer`），不再依赖模型自觉；提示词里的软约束保留作双保险。
- 加载中再点一次按钮即**取消**：abort 在途请求、静默放弃、保留原草稿、不弹错误提示；按钮加载态改为可点击的「取消」并在 `aria-label` / `title` 上说明。
- 思考等级不再跟随会话：优化请求固定压到模型支持的最低档（支持 `off` 就用 `off`，否则取最低档；模型没有推理元数据时不传）。「优化」是格式化元任务，高档推理只会把首字节推迟几十秒——此前跟随 `Max` 时正文还没吐出一个 token 就被墙钟超时误杀，界面显示「优化超时」。
- 超时改为「空闲超时 + 总上限」：宿主连续 **120 秒**没有任何流事件（思考输出也算进展）才中止，另设 **300 秒**总上限兜底；客户端 **310 秒**，比宿主多 10 秒，保证用户看到的是宿主返回的确定失败。
- 提示方式改为右下角 **toast**：与 `dsh-awesome-hud` 的报错 toast 同款（fixed 右下、纵向堆叠、错误红边红字、成功绿边绿字、4 秒自动消失），不再在输入框下方插入行内提示条；toast 用纯 DOM 渲染，组件卸载后也能显示完，且不受 composer 的 `overflow` 裁切。
- 其余不变：替换仍走 `inputActions.insertText()`（一次 Ctrl / ⌘ + Z 精确回退）、空结果与「无变化」仍保护原文、请求仍只调 `llm.stream()` 且不向会话追加任何事件。

**功能开关迁到「设置 → 辅助功能」独立页**

- 九行功能开关不再塞进官方「通用」页，改为自建「**辅助功能**」设置页（`settings.section`，id `accessibility`、order 5），排在官方「通用」（0）之后、「模型」（10）之前；页面内纵向堆叠九行开关，行样式仍复用官方设置行（`.sp-set-row`，与官方同款 16px 内距 + 0.5px 分隔线）。
- 页面按用户要求保持极简：不写页面标题、不写说明；九行开关按模块分成 **4 张卡片**（输入框与模型 / 账户菜单 / 窗口与会话 / 内容与渲染），卡内行的间距与分隔线沿用官方设置行，整组功能都隐藏时整卡不渲染。
- 兼容处理：注册前先检查 `settings.section` 里是否已有同 id 页面，命中则不重复注册（将来官方若自带「辅助功能」页不会冲突）；旧运行时（无 `settings.section` 或 `slots.entries`）会静默跳过，不影响其余功能。

**工程与测试**

- `lib/prompt-optimize.js` 重写：新增 `OPTIMIZE_NOTICE_MS`、`OPTIMIZE_IDLE_TIMEOUT_MS`、`splitCommandPrefix()`、`detectOffsetFromComposer()`、`resolveOptimizeEffort()`，detect 测量重构为「渲染单元」（文本逐字符、chip/quote 按 textContent 长度计 clipboard 偏移且 detect 只占 1、BR 占 1、根下 block 之间 1 个换行）。
- `lib/client.js` 同步内联镜像（系统提示词、切分与偏移换算、思考档位选择逐条一致），请求体不再携带 `reasoningEffort`（改由宿主按模型能力决定），按钮加载态可取消，`__internals` 增出 `splitCommandPrefix` / `detectOffsetFromComposer` / `resolveOptimizeEffort`。
- 测试：`test/prompt-optimize.test.mjs` 17 → 24 例（新增超时常量、思考档位、斜杠切分、clipboard→detect 偏移），`test/prompt-optimize-client.test.mjs` 17 → 21 例（新增切分与偏移对拍、思考档位对拍、可取消的静态契约、提示走 toast 的静态契约），`test/prompt-optimize-host.test.mjs` 24 → 28 例（新增外部取消、连接关闭、思考档位压最低档与空闲超时四条链路），`test/client.test.mjs` 词典键 100 → 101。
- 设置页迁移：`lib/client.js` 用 `ACCESSIBILITY_SECTION_ID = "accessibility"` / `ACCESSIBILITY_SECTION_ORDER = 5` 取代原来的 `FEATURE_ROW_ORDER = 90.5` / `FEATURE_ROW_STEP = 0.5`，新增 `AccessibilitySettingsSection` 页面组件与 `accessibilityCss()`，词典新增导航名 `accNav`（中英），`__internals` 同步导出。
- 单元测试 166 → **182**，浏览器回归 49 不变，全量 215 → **231** 项全部通过。

### English

**Optimize prompt now completes/refines the draft instead of only polishing it**

- The system prompt moved from seven "expression-only" rules to eight sections (hard limits / understand first / allowed rework / allowed completion / what to do with gaps / pragmatic type / output format / stability and length) with the explicit priority **semantic fidelity > completion > brevity**.
- It may fill in the big logic an executable prompt needs (task type and deliverable, scope and boundaries, necessary defaults, acceptance points the draft already implies) but never details such as concrete numbers, steps, APIs or file names.
- Gaps are handled in two tiers: inferable values become "unless otherwise specified" defaults, while truly unknowable gaps are marked `[FILL IN: …]` at most three times per draft — never filled with invented values.
- Pragmatic type is preserved: a question stays a question, and a command never ends in a new list of follow-up questions.
- Stability and length: identical input yields a stable result, synonyms and sentence patterns are not swapped just to look different, and the output stops once the task is executable.
- **Output is now Markdown** (new): `##` sub-headings, `-` lists, `1.` numbered steps, `**bold**` for key constraints and tables when several conditions must be compared. This is mandatory and tiered: 300+ characters require at least two `##` sections; 100–300 characters need a list or numbered steps; 100 characters or less may stay one paragraph, but two or more parallel requirements still become a list. The whole prompt is never wrapped in a ``` fence (code blocks that already exist are kept).
- **Structural tidy-up for long drafts** (new): when a draft is roughly 300+ characters or clearly carries several groups of requirements, related requirements may be grouped under sub-headings, parallel items numbered, and "the output must contain A, B, C" turned into a list or table; the tidy-up may only move sentences that already exist — **no rewording, no new information, and no splitting a single sentence just to fill a section**; short or already-structured drafts are left alone.
- Drafts that start with a slash command (e.g. `/plan`) keep that command verbatim and only the text after it is optimized — split in code via `splitCommandPrefix()` plus a clipboard-to-detect offset conversion (`detectOffsetFromComposer()`) instead of trusting the model.
- A second click while loading **cancels** the request silently (the draft is kept and no error notice appears); the button becomes a cancel control and says so in `aria-label` / `title`.
- Reasoning effort no longer follows the session: the request is pinned to the model's lowest supported effort (`off` when available, otherwise the lowest one; omitted when the model exposes no reasoning metadata). Optimization is a formatting meta-task, so high effort only delays the first byte — with `Max` the old wall-clock budget expired before a single output token existed and surfaced as "optimize timed out".
- Timeouts became an idle budget plus a hard cap: the host aborts only after **120 s** without any stream event (reasoning output counts as progress), with a **300 s** total cap, and the client waits **310 s** so the host's deterministic failure arrives first.
- Notices now render as a **bottom-right toast** matching the one in `dsh-awesome-hud` (fixed bottom-right stack, red border/text for errors, green for success, auto-dismiss after four seconds) instead of a one-line strip under the composer card. Toasts are plain DOM, so they survive the button unmounting and are never clipped by the composer's `overflow`.
- Unchanged: replacement still goes through `inputActions.insertText()` (one Ctrl / ⌘ + Z), empty or identical replies still keep the original, and the request still only calls `llm.stream()` with nothing appended to the session.

**Feature switches moved to a dedicated Settings → Accessibility page**

- The nine switches are no longer appended to the official General page. They now live on a plugin-owned **Accessibility** page (`settings.section`, id `accessibility`, order 5) between the official General (0) and Models (10) pages, stacked vertically and still reusing the official row styling (`.sp-set-row`, same 16px padding and 0.5px dividers).
- The page is deliberately minimal: no page heading or description; the nine rows are grouped into **four cards** (composer & model / account menu / window & session / content & rendering) that keep the official row spacing and dividers, and a card is skipped entirely when all of its features are hidden.
- Compatibility: registration first checks whether a `settings.section` with the same id already exists and skips if so (an official Accessibility page in a later DSH release cannot collide), and older runtimes without that slot or `slots.entries` simply skip it without affecting other features.

**Engineering and tests**

- `lib/prompt-optimize.js` rewritten: added `OPTIMIZE_NOTICE_MS`, `OPTIMIZE_IDLE_TIMEOUT_MS`, `splitCommandPrefix()`, `detectOffsetFromComposer()` and `resolveOptimizeEffort()`; detect measurement now models render units (text per character, chip/quote counted as their content length in the clipboard projection but one character in detect, BR as one, one newline between blocks).
- `lib/client.js` mirrors are in sync (system prompt, splitting, offset conversion and effort selection), the request body no longer carries `reasoningEffort` (the host decides from model capabilities), the loading state is cancelable, and `__internals` exposes `splitCommandPrefix` / `detectOffsetFromComposer` / `resolveOptimizeEffort`.
- Tests: `test/prompt-optimize.test.mjs` 17 → 24 (timeout constants, effort selection, slash splitting, clipboard-to-detect offsets), `test/prompt-optimize-client.test.mjs` 17 → 21 (splitting/offset and effort parity, cancelable contract, toast-only notifications), `test/prompt-optimize-host.test.mjs` 24 → 28 (external cancel, connection close, lowest-effort pinning, idle timeout), `test/client.test.mjs` locale keys 100 → 101.
- Settings page: `lib/client.js` replaces `FEATURE_ROW_ORDER = 90.5` / `FEATURE_ROW_STEP = 0.5` with `ACCESSIBILITY_SECTION_ID = "accessibility"` / `ACCESSIBILITY_SECTION_ORDER = 5`, adds the `AccessibilitySettingsSection` component and `accessibilityCss()`, adds the `accNav` navigation label in both languages and exports the new pieces through `__internals`.
- Unit tests 166 → **182**, browser regressions stay at 49, all 215 → **231** tests pass.

---

## v0.10.0

### 中文

**新增：关闭半透明侧边栏（仅 macOS 桌面端）**

- 背景：macOS 桌面应用用 Electron 原生毛玻璃（`vibrancy: "sidebar"`）让侧栏透出桌面，官方再用 `--dsw-specific-sidebar-tint`（半透明着色）叠加四层 `--dsw-specific-sidebar-wash-*` 渐变做出通透质感；不少用户希望侧栏是实心的。
- 「设置 → 通用」新增**「关闭半透明侧边栏」**开关，默认**开启**：开启后侧栏换成官方实心底色 `--dsw-specific-sidebar-fill`，不再透出桌面内容。
- 实现只走官方 `ctx.theme.overrideTokens()`：叠一层 token 覆盖（tint → `var(--dsw-specific-sidebar-fill)`，四层 wash → `transparent`），**不注入全局 CSS、不改 DOM、不替换官方样式表**；覆盖值是引用而非具体色值，切浅 / 深色由官方填充色解析，无需重新应用、没有重绘开销。
- 关闭开关立即释放该层覆盖，侧栏完整还原官方半透明外观（含渐变 wash）。
- **仅在 macOS 桌面应用出现**：依据官方预加载脚本写入的 `document.documentElement.dataset.platform === "darwin"`；Windows / Linux 桌面与浏览器版 dsh web 上整行隐藏。运行时主题服务没有 `overrideTokens()` 的旧版 DSH 同样隐藏该行，且**不注入任何兜底 CSS**（避免在 Web 端误伤）。
- 只覆盖常规侧栏的列背景：`新会话` 等控件自身的玻璃质感、侧栏收起态与右侧面板保持官方样式。
- 开关行由 7 行增为 8 行（order 90.5–94，仍在官方「更新渠道」行之上）。

**新增：输入框提示词优化按钮**

- 输入框内、模型胶囊左侧新增「优化提示词」按钮（官方 `conversation.input.right` 席位，order 60），会话页与新建会话页表现一致。
- 草稿为空、请求进行中或当前会话没有可选模型时按钮置灰；悬停提示说明置灰原因。
- 点击后用**当前模型与思考等级**把整段草稿就地改写：保持原语言、原意图、原详细度，只让表达更清晰、结构更顺，不新增原文没有的信息。
- 替换走 `inputActions.insertText()`，一次 Ctrl / ⌘ + Z 精确回到优化前；不使用 `setDraft`，因为那条路径会把本次改动并入上一条历史，撤销时会连带吞掉用户此前的输入。
- 空结果或与原文一致都视为「未产生变化」：保留原文并轻提示，绝不会用空串覆盖草稿。
- 成功 / 无变化 / 失败 / 超时都在输入框下方给一行行内提示，4 秒自动消失，不改动输入内容。
- 请求由宿主半区 `POST /session-plus/api/prompt-optimize` 处理，内部只调 `llm.stream()`，**不向会话追加任何事件**，优化动作不会在对话里留下消息、事件或日志。
- 客户端 30 秒、宿主 25 秒超时；请求体上限 400 000 字符（仅资源保护，非产品上限），输出 token 预算随原文长度折算。
- 路由带信任围栏：只接受本机 / 受信主机请求，拒绝跨站与非回环 Origin；模型服务或 `llm` 服务缺失、路由不可用时降级为提示。
- 开关行由 8 行增为 9 行（order 90.5–94.5，仍在官方「更新渠道」行之上）。

**工程与测试**

- 新增 `lib/sidebar-opaque.js` 纯逻辑镜像（`SIDEBAR_OPAQUE_SOURCE`、`SIDEBAR_OPAQUE_TOKENS`、`readHostPlatform()`、`sidebarOpaqueSupported()`）与 `test/sidebar-opaque.test.mjs` 6 例。
- 新增 `lib/prompt-optimize.js`（系统提示词、token 预算、归一化、结果分类、模型路由、detect 长度）与 `lib/trust.js`（回环 / 绑定主机 / 连接放行 / 同源四层校验），宿主半区 `lib/index.js` 由空 apply 变为一条 `POST` 路由。
- 新增 `test/prompt-optimize.test.mjs` 17 例、`test/prompt-optimize-host.test.mjs` 24 例（含「优化请求不向会话追加任何事件」断言）、`test/prompt-optimize-client.test.mjs` 17 例（把 `lib/client.js` 内联镜像与 `lib/prompt-optimize.js` 逐条对拍，并静态核对替换通道必须是 `insertText`）；`test/index.test.mjs` 重写为 4 例。
- `test/feature-flags.test.mjs`、`test/client.test.mjs` 同步到 9 个开关 / 9 行注册 / 100 个词典键；`test/helpers/browser-harness.mjs` 新增第五套夹具（可配平台与是否具备 `overrideTokens`），新增 `test/sidebar-opaque-browser.test.mjs` 4 例（macOS 生效并写入 body 内联变量、切主题沿用同一引用、关开关释放并清空、重开再叠一层、Windows/Web 不覆盖且隐藏、无 `overrideTokens` 隐藏）。
- 单元测试 101 → 166、浏览器回归 45 → 49，全量 215 项通过。

### English

**New: disable the translucent sidebar (macOS desktop only)**

- Background: on macOS the Electron window uses native vibrancy (`vibrancy: "sidebar"`) so the sidebar reveals the desktop, and DSH tints that column with a half-transparent `--dsw-specific-sidebar-tint` plus four `--dsw-specific-sidebar-wash-*` gradient layers.
- A new **"Disable translucent sidebar"** switch in Settings → General, **on by default**: the column switches to the official solid `--dsw-specific-sidebar-fill` and no longer reveals the desktop.
- Implemented purely through the official `ctx.theme.overrideTokens()`: one token layer (tint → `var(--dsw-specific-sidebar-fill)`, the four washes → `transparent`), **no global CSS injection, no DOM edits, no stylesheet replacement**. The override references the official fill colour, so light / dark switches need no re-apply and cost no repaint.
- Turning the switch off disposes that layer and restores the official translucent look exactly, gradient included.
- **macOS desktop only**: guarded by `document.documentElement.dataset.platform === "darwin"` written by the official preload script; the row is hidden on Windows / Linux desktops and in the browser build of dsh web, as well as on older DSH runtimes whose theme service lacks `overrideTokens()` (and no fallback CSS is injected there either).
- Only the regular sidebar column is overridden; the glass styling of controls such as the "New session" button, the collapsed sidebar and the right panel stay official.
- The switch group grows from seven to eight rows (orders 90.5–94, still above the official "Update channel" row).

**New: optimize-prompt button in the composer**

- A new **"Optimize prompt"** button sits left of the model chip inside the composer (the official `conversation.input.right` seat, order 60) and behaves the same on the session page and the new-session page.
- It stays greyed out while the draft is empty, while a request is in flight, or when the session has no routable model, and the tooltip explains why.
- One click rewrites the whole draft in place with the conversation's **current model and reasoning effort**: same language, same intent, same level of detail, only clearer wording and light structure — no new information.
- The replacement goes through `inputActions.insertText()`, so one Ctrl / ⌘ + Z restores the exact pre-optimization draft; `setDraft` is deliberately not used because that path merges into the previous history entry and would swallow the user's earlier input on undo.
- An empty or identical reply counts as "no change": the original text stays and a short notice explains it, so a bad response can never wipe the draft.
- Success, no-change, failure and timeout all surface as a one-line notice just below the composer card that auto-dismisses after four seconds without touching the draft.
- The request is served by the host half at `POST /session-plus/api/prompt-optimize`, which only calls `llm.stream()` and **appends nothing to the session**, so optimizing leaves no message, event or log line behind.
- Client gives up after 30 seconds and the host after 25; the body cap is 400 000 characters (resource protection, not a product limit) and the output-token budget scales with the source length.
- The route is gated: loopback / trusted hosts only, cross-site and non-loopback origins rejected; a missing model service, a missing `llm` service or an unroutable session degrades to a notice.
- The switch group grows from eight to nine rows (orders 90.5–94.5, still above the official "Update channel" row).

**Engineering and tests**

- Adds the `lib/sidebar-opaque.js` pure-logic mirror (`SIDEBAR_OPAQUE_SOURCE`, `SIDEBAR_OPAQUE_TOKENS`, `readHostPlatform()`, `sidebarOpaqueSupported()`) with six unit tests.
- Adds `lib/prompt-optimize.js` (system prompt, token budget, normalising, result classification, model routing, detect-length maths) and `lib/trust.js` (loopback / bound host / connection admission / same-origin checks); the host half's `lib/index.js` grows from an empty apply into a single `POST` route.
- Adds `test/prompt-optimize.test.mjs` (17 cases), `test/prompt-optimize-host.test.mjs` (24 cases, including an assertion that an optimize request appends nothing to the session) and `test/prompt-optimize-client.test.mjs` (17 cases that differentially re-check the inlined mirror against `lib/prompt-optimize.js` and statically assert the replacement path must use `insertText`); `test/index.test.mjs` is rewritten with four cases.
- `test/feature-flags.test.mjs` and `test/client.test.mjs` now cover nine switches, nine registered rows and one hundred locale keys; `test/helpers/browser-harness.mjs` gains a fifth fixture (configurable platform and `overrideTokens` availability) plus `test/sidebar-opaque-browser.test.mjs` with four cases (applied once on macOS as inline body variables, theme switch keeps the same reference, turning it off releases and clears, turning it back on layers again, Windows / web never override and hide the row, missing `overrideTokens` hides the row).
- Unit tests 101 → 166, browser regressions 45 → 49, all 215 tests pass.

---

## v0.9.1

### 中文

**改动：mermaid 图表放大浮层改为卡片式**

- 放大预览从整屏深色浮层改为**居中卡片**：90% × 86%（最小 320 × 240，最大 96%），`border-radius` 取 `--dsw-radius-xl`，配 `--dsw-elevation-prominent` 阴影，背景用 `--dsw-alias-bg-mask-1` 半透明遮罩并加 2px 背景模糊。
- 工具条移到卡片右上角，改为**图标 + 百分比**：缩小 / 比例 / 放大 / 适应窗口 / 关闭；官方图标精灵优先（`close-outline`、`refresh-outline` 走 `<use>`），精灵里没有的放大镜 ± 用插件自绘，悬停时整条加深。
- 关闭方式仍是 `✕` / Esc / 点卡片外遮罩；拖拽结束不会误触关闭，关闭后焦点回到图表。

**新增：Ctrl / ⌘ + 滚轮（或触控板捏合）缩放**

- 放大后**按住 Ctrl / ⌘** 滚动鼠标滚轮，或直接用触控板捏合手势缩放（触控板捏合在浏览器里就是 `ctrlKey` 的 wheel 事件），范围 10%–800%，**以指针位置为锚点**（指针下的内容保持不动），指数步进；普通滚轮恢复为正常滚动；键盘 `+` / `-` 仍是 25% 台阶。
- 修复高倍缩放时锚点失效：mermaid 给 `<svg>` 写了内联 `style="max-width:…"`，放大到一定倍数后图形被这层上限卡住，锚点因此失准；现在打开浮层时清掉该内联上限（`max-width:none`、`width:100%`、`height:auto`），锚点改为按「图形内的相对位置」计算后再补偿滚动，缩放中心始终跟着指针。
- 新增左键拖拽平移（4px 阈值，拖拽时 `grabbing` 光标并禁用文本选中），滚动条保留；方向键平移 40px（Shift 120px）；`0` 复原到适应窗口。**双击不再做任何操作**：上一版用它切换 100% ↔ 200%，实际使用中容易与拖拽 / 选中手势冲突，按产品要求去掉（缩放仍可用 Ctrl/⌘ + 滚轮、触控板捏合、工具条按钮与键盘 `+` `-` `0`）。
- 每次打开都重新测量容器、回到适应窗口，不记忆上次比例；窗口尺寸变化时按新容器重算基础宽度并保持当前比例。
- 修复**浮层缩放整体失效**：`measure()` 拿不到初始宽度时 `base` 为 0，旧实现会直接跳过缩放，按钮 / 滚轮同样没反应；现在用实际渲染宽度反推基准，缩放始终可用。
- 浅色主题下把形状底色从「与卡片同白」改为**浅灰**（`--dsw-static-neutral-bluish-75`，缺失时回落 `#F1F3F5`），描边 / 连线 / 集群底色各自独立取色（深色主题对应 `#2C2C2E` 一带），节点在白色卡片和深色卡片上都能看清。

**修复：切换主题时 mermaid 图表区域卡顿**

- 原因：`theme/change` 回调同步清空缓存并通知所有图重绘，图层先切回 `loading`（渲染出几十行源码块）再串行跑 `mermaid.render`，主题动画与这波重排撞在同一帧；且 `loading` 分支会顺手关掉放大浮层。
- **修复：图表形状整块变黑。** 上一版把渲染后的色值替换成 `var(--sp-mmd-*)`，在真实 DSH 页面里 `fill` 上的变量解析不到（文字色却正常），节点/边框回退成纯黑，下载的 SVG 同样异常；已改回**颜色字面量**方案。
- 现在切主题时按两套调色板的差异**就地替换 SVG 内的字面量**，**不重新渲染 mermaid、不闪回代码块、不产生布局跳变**；只有字体族变化才在 400ms 防抖后静默重绘（保持旧图可见，不切 loading）。派生色补齐 16 个（节点、边框、连线、集群、边标签、注释、错误块等），替换覆盖 3/4/6/8 位 hex 与 `rgb()` 写法。
- 放大的浮层也不再因为主题变化被关闭。

**其它修复**

- 账户菜单定位改为「上/下沿附近 + 水平对得上」再取最近，不再假定菜单一定开在某一侧：官方菜单在窗口贴边时会自动翻转，旧算法会误判成「不是账户菜单」而放弃注入（齿轮 / 语言行 / 主题条同时失效）。
- 浏览器夹具补齐 `--no-sandbox` 等启动参数与 `@ycet/dsh-session-plus` 模块 id，回归用例首次能在真实 Chrome 上跑通。

**工程与测试**

- `lib/mermaid.js` 新增 `normalizeColorToken` / `paletteColorPairs` / `recolorSvg` / `fontKeyFromPalette` / `clampScale` / `fitWidth` / `scaleFromWheel` / `isZoomGesture` / `anchorDelta` 纯函数（与 bundle 同步），`paletteFromTokens` 补齐派生色。
- 单元测试 96 → 101（新增 5 例：颜色归一、换色表去重、换色幂等、字体指纹、缩放与手势数学），浏览器回归 40 → 45（Ctrl/⌘ 滚轮与捏合、高倍缩放锚点、拖拽/方向键、卡片结构、换色不重绘、字体变化重绘），全量 146 项通过；其中 35 项浏览器用例在真实 Chrome 上实跑通过。v0.6 / v0.7 时期的 `test/desktop-browser.test.mjs` 因官方 `ModelSelect` 导出方式变化暂不兼容，改用 `SESSION_PLUS_TEST_DESKTOP_BROWSER=1` 单独开启。
- 文档同步 `README.md` / `README_en.md`（徽章、安装命令、当前版本、Release 链接、8️⃣ 章节、使用说明、支持范围与测试计数），版本号 0.9.1。

### English

**Changed: the mermaid enlarge view is now a card**

- The enlarged preview is a **centred card** instead of a full-screen dark overlay: 90% × 86% (min 320 × 240, max 96%), `--dsw-radius-xl` corners, `--dsw-elevation-prominent` shadow, a `--dsw-alias-bg-mask-1` translucent backdrop and a 2px backdrop blur.
- The toolbar moved to the card's top-right corner and became **icons + percentage**: zoom-out / ratio / zoom-in / fit-to-window / close. Official sprite icons are used when available (`close-outline`, `refresh-outline` via `<use>`), the magnifier ± glyphs are drawn by the plugin, and the whole bar darkens on hover.
- Closing still works with `✕`, Esc or a click on the backdrop outside the card; finishing a drag never closes it, and focus returns to the diagram.

**Added: Ctrl / ⌘ + wheel (or trackpad pinch) zoom**

- After opening, **holding Ctrl / ⌘** while rolling the wheel, or a trackpad pinch (a `ctrlKey` wheel event in browsers), zooms between 10% and 800%, **anchored at the pointer** (content under the pointer stays put), exponentially; a plain wheel scrolls again; `+` / `-` keep the 25% keyboard steps.
- Fixed the anchor drifting off at high zoom: mermaid writes an inline `style="max-width:…"` on its `<svg>`, so past a certain ratio the diagram stopped growing and the anchor lost its reference. The overlay now clears that cap (`max-width:none`, `width:100%`, `height:auto`) and the anchor is stored as a relative position inside the diagram, then applied by adjusting scroll, so the zoom centre always follows the pointer.
- Left-button drag pans (4px threshold, `grabbing` cursor, text selection disabled) while scrollbars keep working; arrow keys pan 40px (Shift 120px); `0` fits to the window again. **Double-click no longer does anything**: the previous build used it to toggle 100% ↔ 200%, which in practice fought the drag / selection gestures, so it is gone by product decision (Ctrl / ⌘ + wheel, trackpad pinch, the toolbar buttons and the `+` `-` `0` keys all still zoom).
- Every opening re-measures the frame and starts fitted, never restoring a previous ratio; resizing the window recomputes the base width at the current ratio.
- Fixed **zoom being dead inside the overlay**: when `measure()` could not read the initial width, `base` stayed 0 and the old guard skipped every zoom, so the buttons and the wheel were dead too. The base now falls back to the measured rendered width.
- In light themes the shape fill moved from "same white as the card" to **light grey** (`--dsw-static-neutral-bluish-75`, falling back to `#F1F3F5`), with separate border / edge / cluster colours (the dark theme uses the `#2C2C2E` range), so nodes stay legible on both white and dark cards.

**Fixed: stutter in the mermaid area when switching themes**

- Cause: the `theme/change` handler cleared the cache synchronously and told every diagram to re-render; layers first fell back to `loading` (painting dozens of code lines) and then ran `mermaid.render` serially, so the theme animation collided with that reflow. The `loading` branch also closed the enlarge overlay.
- **Fixed: diagram shapes rendered solid black.** The previous build rewrote rendered colours as `var(--sp-mmd-*)`; on real DSH pages the variable failed to resolve inside `fill` attributes (text colour still worked), so nodes and borders fell back to pure black and downloaded SVGs were equally broken. The implementation is back to **literal colours**.
- Switching a theme now rewrites those literals in place using the difference between the two palettes: **no mermaid re-render, no flash back to code blocks, no layout jump**. Only a font-family change triggers one silent redraw after a 400 ms debounce (the old chart stays visible, no `loading` state). Sixteen derived colours are filled in (nodes, borders, edges, clusters, edge labels, notes, error blocks and more) and rewriting handles 3/4/6/8-digit hex plus `rgb()`.
- The enlarge overlay is no longer closed by a theme change.

**Other fixes**

- Account-menu detection now matches "near the trigger's top or bottom edge plus horizontal alignment" and picks the closest candidate; it no longer assumes one side. The official menu flips sides near window edges, and the old maths would reject it, so the gear, language row and theme segment all failed to inject.
- The browser fixture gained the `--no-sandbox` style launch args and the `@ycet/dsh-session-plus` module id, so the regression suite runs on real Chrome for the first time.

**Engineering and tests**

- `lib/mermaid.js` gains `normalizeColorToken` / `paletteColorPairs` / `recolorSvg` / `fontKeyFromPalette` / `clampScale` / `fitWidth` / `scaleFromWheel` / `isZoomGesture` / `anchorDelta` (mirrored by the bundle) and `paletteFromTokens` now fills in the derived colours.
- Unit tests 96 → 101 (five new cases: colour normalisation, recolour-pair de-duplication, idempotent recolouring, font fingerprint, zoom and gesture maths), browser regressions 40 → 45 (Ctrl/⌘ wheel and pinch, high-zoom anchor, drag / arrow keys, card structure, recolour without re-render, font-change redraw); all 146 tests pass, with 35 of the browser cases executed on real Chrome. The v0.6 / v0.7-era `test/desktop-browser.test.mjs` is temporarily gated behind `SESSION_PLUS_TEST_DESKTOP_BROWSER=1` because the official `ModelSelect` no longer exports the way that fixture expects.
- Docs updated in `README.md` / `README_en.md` (badges, install commands, current version, release links, the 8️⃣ section, usage notes, support matrix and test counts); version 0.9.1.

---

## v0.9.0

### 中文

**新增：侧栏账户行设置齿轮**

- 侧栏底部账户行（头像 + 用户名）右侧常驻一个设置齿轮，直接复用 DSH 内置设置图标（图标精灵 `dsw-icon-settings-outline-medium`），点击一步直达「设置 → 通用」。
- 打开面板走三级兜底：先调用官方设置外壳的内部 store 句柄（`settings.launcher` 席位的 `store.create().actions.openSection('general')`）；内部字段不可用时自动降级为「展开账户菜单 → 点设置项 → 点通用设置」；仍然失败只把悬停提示改成「无法打开设置面板」，不改动任何状态。
- 齿轮常驻显示、命中区 32×32；侧栏收起（`data-collapsed="true"`）时隐藏并撤掉账户行让位内边距；未登录时照常可用。

**新增：账户菜单语言切换**

- 账户菜单里紧贴官方「设置」项的**上方**新增语言行：左侧官方地球图标、中间「语言」、右侧当前语言原生名。
- 点开是在该行旁展开的二级浮层（当前项带勾选）；语言列表与名称直接读官方 locale 快照，当前 8 种（中文 / English / 日本語 / Español / Français / Deutsch / Русский / Português），官方以后新增会自动出现。
- 选中后只收起浮层、账户菜单保持打开，界面语言立即切换；`Enter` / `Space` / `→` 展开，`↑` / `↓` 移动，`Esc` 收起并回焦到语言行；浮层贴边时自动翻边，菜单卡片裁剪时降级为行内展开。

**改动：账户菜单主题三态条改用官方图标**

- `跟随系统 / 浅色 / 深色` 三个文字段换成官方太阳 / 月亮 / 显示器图标（`followsystem-outline` / `light-outline` / `dark-outline`，16px），轨道 32px、槽 26px 与选中态不变，无障碍名称通过 `aria-label` 保留。
- 图标优先用官方图标精灵的 `<use>`；运行时没有该精灵时退回本插件自绘的同形 SVG。

**新增：回复内 mermaid 流程图自动渲染**

- 聊天流里语言标记为 `mermaid` 的围栏代码块（助手回复、用户消息、推理块统一处理）在消息结束后就地渲染为 SVG，走官方 `conversation.chat.markdown.fence` hoc 席位按语言分派，未替换官方 Markdown 渲染器。
- mermaid `11.17.2`（MIT）以独立 chunk 懒加载：首次出现图时才下载，之后同页面复用；渲染串行排队，主题变化时缓存失效并按新 token 重绘。
- 悬停工具条提供 `源码`（切回代码块）/ `复制 mermaid 源码` / `下载 SVG`；流式输出期间保留官方代码块，语法错误或 chunk 不可用时回落代码块并显示一行提示。
- 安全配置：`securityLevel: "strict"`、`suppressErrorRendering: true`、`maxTextSize: 50000`，并对渲染出的 SVG 再做一次清洗（去 `<script>`、`on*` 事件属性与 `javascript:` 协议）。
- 图表可**点击放大**：全屏浮层内提供 `−` / 比例 / `+` / `✕`，支持 Esc 关闭、`+` `-` 缩放、`0` 复原，点浮层外空白也关闭；焦点可回到原图表。
- `下载 SVG` 的产物保证是**合法 XML**：mermaid 在 `foreignObject` 里输出的裸空元素（如 `<br>`）补成自闭合、HTML 实体（`&nbsp;` 等）转数字实体、裸 `&` 转义；否则用浏览器或设计工具直接打开会报 `Opening and ending tag mismatch: br … and p`。

**改动：「设置 → 通用」开关行由 4 行增为 7 行**

- 新增「侧栏账户行设置按钮」「账户菜单语言切换」「mermaid 流程图」三行，默认开启。
- 顺序改为从 `order = 90.5` 起步、步长 `0.5`（90.5 / 91 / 91.5 / 92 / 92.5 / 93 / 93.5），整组排在官方「更新渠道」行（order 95）**上方**，并给后续新增开关留出插入位。

**工程与测试**

- 新增 `lib/account-extras.js`：语言快照清洗、语言名查找、导航下标稳定排序、收起态判定的纯逻辑镜像。
- 新增 `test/account-extras.test.mjs`（5 项）与 `test/account-extras-browser.test.mjs`（6 项，覆盖齿轮常驻 / store 句柄直达 / 降级为菜单项 / 收起态、语言行位置与浮层、开关即时生效、主题图标化）。
- 新增 `lib/mermaid.js`（门控真值表 / 主题 token 映射 / SVG 清洗 / 缓存裁剪 / 文件名 / 错误摘要的纯逻辑镜像）、`lib/client.mermaid-11.17.2.js`（mermaid 11.17.2 懒加载 chunk）与 `scripts/build-mermaid-chunk.mjs`（从 npm 包重建 chunk，含 sha256 校验与 MIT 头注释）。
- 新增 `test/mermaid.test.mjs`（10 项离线用例：门控、主题映射、缓存裁剪、文件名、错误摘要，以及裸空元素 / HTML 实体 / 裸 `&` 的 XML 修复）与 `test/mermaid-browser.test.mjs`（8 项真实 DOM 用例：流式透出代码块、结束后换图、chunk 单例、源码切换、点击放大浮层、复制、语法失败与 chunk 失败回落、主题重绘、关开关降级）。
- 词典键 62 → 85；单元测试 81 → 96、浏览器回归 26 → 40，全量 136 项通过（浏览器用例需官方运行时与 Playwright，未提供时跳过）。
- README / README_en / NOTICE 同步：版本徽章、安装命令、Release 链接、支持范围（DSH `0.2.2-rc.5`）、覆盖清单与结构树。

### English

**Added: settings gear in the sidebar account row**

- A settings gear now sits at the right end of the account row (avatar + name) at the sidebar foot, reusing DSH's built-in settings icon (`dsw-icon-settings-outline-medium` from the icon sprite); one click opens Settings → General.
- Three-step open fallback: first the shell's internal store handle (`store.create().actions.openSection('general')` off the `settings.launcher` seat); when that internal field is unavailable it degrades to opening the account menu and clicking its Settings item, then to the General nav item; if everything fails only the tooltip changes to "Could not open the settings panel".
- Always visible with a 32×32 hit area; hidden while the sidebar is collapsed (`data-collapsed="true"`) and the reserved padding is dropped with it; works signed out as well.

**Added: language picker in the account menu**

- A language row now sits directly above the official Settings item: official globe icon, "Language", and the current language's native name.
- Clicking it expands a checked flyout beside the row; the list and names come straight from the official locale snapshot (currently eight: 中文 / English / 日本語 / Español / Français / Deutsch / Русский / Português), so a language DSH adds later appears automatically.
- A pick only closes the flyout and keeps the account menu open, switching the UI language immediately; `Enter` / `Space` / `→` expand, `↑` / `↓` move, `Esc` collapses and returns focus; the flyout flips sides when short on space and degrades to an inline expansion when the menu card would clip it.

**Changed: account-menu theme strip now uses the official icons**

- The three text labels (`System` / `Light` / `Dark`) become the official sun / moon / monitor icons (`followsystem-outline` / `light-outline` / `dark-outline`, 16px); the 32px track, 26px slots and selected state are unchanged, and accessible names are preserved through `aria-label`.
- Icons prefer the official sprite's `<use>` reference; when the sprite is missing at runtime the plugin's own matching SVG is used.

**Added: inline mermaid diagrams in replies**

- Chat-stream fences tagged `mermaid` (assistant replies, user messages and reasoning blocks alike) are rendered to SVG in place once the message settles, through the official `conversation.chat.markdown.fence` hoc seat keyed by fence language; the official Markdown renderer itself is not replaced.
- mermaid `11.17.2` (MIT) is lazily loaded as its own chunk: fetched the first time a diagram appears and reused afterwards; renders are queued serially, and a theme change invalidates the cache and redraws with the new tokens.
- The hover toolbar offers `Source` (back to the code block), `Copy mermaid source` and `Download SVG`; while streaming, the official code block stays, and a syntax error or an unavailable chunk falls back to it with a one-line hint.
- Safety: `securityLevel: "strict"`, `suppressErrorRendering: true`, `maxTextSize: 50000`, plus a second sanitising pass on the produced SVG (no `<script>`, no `on*` handlers, no `javascript:` URLs).
- Diagrams can be **enlarged**: a full-screen overlay offers `−` / ratio / `+` / `✕`, closes on Esc or a backdrop click, zooms with `+` `-` and resets with `0`, and restores focus to the diagram.
- `Download SVG` now saves **well-formed XML**: bare void tags such as `<br>` that mermaid emits inside `foreignObject` become self-closing, HTML entities (`&nbsp;` and friends) become numeric ones and bare `&` is escaped; without this, opening the file in a browser or design tool fails with `Opening and ending tag mismatch: br … and p`.

**Changed: Settings → General switch rows grow from four to seven**

- Adds "Settings button in the sidebar account row", "Language switch in the account menu" and "Mermaid diagram rendering in replies", all on by default.
- Ordering now starts at `order = 90.5` in `0.5` steps (90.5 / 91 / 91.5 / 92 / 92.5 / 93 / 93.5), putting the whole group **above** the official "Update channel" row (order 95) while still leaving slots for later switches.

**Engineering and tests**

- New `lib/account-extras.js`: a pure-logic mirror for locale-snapshot cleaning, native-name lookup, stable nav-index sorting and collapsed-state detection.
- New `test/account-extras.test.mjs` (5 cases) and `test/account-extras-browser.test.mjs` (6 cases covering the always-on gear / store-handle path / menu-item fallback / collapsed state, the language row and its flyout, instant switch effect and the icon-ised theme strip).
- New `lib/mermaid.js` (pure-logic mirror for the gating truth table / theme-token mapping / SVG sanitising / cache trimming / file name / error summary), `lib/client.mermaid-11.17.2.js` (the lazy mermaid 11.17.2 chunk) and `scripts/build-mermaid-chunk.mjs` (rebuilds the chunk from the npm package with a sha256 check and the MIT header).
- New `test/mermaid.test.mjs` (10 offline cases: gating, theme mapping, cache trimming, file name, error summary, and the XML repairs for bare void tags / HTML entities / bare `&`) and `test/mermaid-browser.test.mjs` (8 real-DOM cases: code block while streaming, swap after settling, chunk singleton, source toggle, enlarge overlay, copy, syntax and chunk failures, theme redraw, switch-off fallback).
- Locale keys 62 → 85; unit tests 81 → 96, browser regressions 26 → 40; all 136 tests pass (browser cases are skipped without the official runtime and Playwright).
- README / README_en / NOTICE updated: version badge, install commands, release links, supported scope (DSH `0.2.2-rc.5`), coverage checklist and file tree.

---

## v0.8.0

### 中文

**移除：选中文本 → 添加至对话**

- 按产品决定下线 v0.3.0 起提供的「选中文本加入对话」能力：在聊天消息区 / 官方与 better-sidebar 右侧预览中选中文字后，不再弹出浮动「添加至对话」按钮，也不再向输入框开头插入代码块。
- 同步删除：`conversation.input.overlay` 的 `selection-add` 注册与 `SelectionAdd` 组件、`lib/insert.js`（`codeFence` / `prependCodeBlock`）及其单测、`.sp-add-btn` 样式、`featureFlags` 的 `selection-add` 项与「设置 → 通用」对应设置行、`addToConversation` / `featSelectionTitle` / `featSelectionDesc` 中英文案键。
- 设置行由 5 行变为 4 行（`order` 91–94）：提供商头部 / 账户菜单主题切换 / 推理等级滑条 / 新建会话页按钮；其余能力与开关行为不变。
- 兼容：旧 `localStorage` 里的 `selection-add` 键会被忽略（开关仓库只读取已知功能 id），升级后无需手动清理。

**工程与测试**

- 测试基线按 v0.7.2 之后计：单元测试 87 → 81（删除 `test/insert.test.mjs` 7 项，新增 1 项「下线功能不得复活」注册面守护），浏览器回归 31 → 26（删除 5 项选文相关用例）；全量 107 项通过。
- README / README_en / NOTICE 的功能编号与结构树同步（原「功能 2」及其后编号整体前移），并补记 v0.7.2 条目。

### English

**Removed: Selected Text → Add to Conversation**

- The "add selected text to the conversation" capability introduced in v0.3.0 is retired on product decision: selecting text in the chat message area (or the official / better-sidebar right-side preview) no longer shows the floating "Add to conversation" pill, and nothing is inserted into the composer.
- Deleted together with it: the `selection-add` registration on `conversation.input.overlay` and the `SelectionAdd` component, `lib/insert.js` (`codeFence` / `prependCodeBlock`) and its tests, the `.sp-add-btn` styles, the `selection-add` feature flag and its Settings → General row, and the `addToConversation` / `featSelectionTitle` / `featSelectionDesc` bilingual copy keys.
- The switch panel now has four rows (orders 91–94): provider header / account-menu theme switch / effort slider / new-session button. Everything else behaves as before.
- Compatibility: a leftover `selection-add` key in `localStorage` is ignored (the flag store only reads known feature ids), so no manual cleanup is required after upgrading.

**Engineering and tests**

- Baseline after v0.7.2: unit tests 87 → 81 (7 `test/insert.test.mjs` cases removed, 1 registration-surface guard added that the retired feature can never come back), browser regressions 31 → 26 (5 selection cases removed); all 107 tests pass.
- README / README_en / NOTICE feature numbering and file trees updated (the former "Feature 2" and everything after it shifts up), and the missing v0.7.2 entry is backfilled.

---

## v0.7.2

### 中文

**修复：推理等级行定位不再依赖「根面板恰好两个 menuitem」**

- 官方根面板仍是「模型 / 推理等级」两行，但行数不是契约；多出第三行时旧实现会静默不注入滑条。
- 改为优先按文案识别推理等级行，认不出时按官方固定顺序取第 2 行；只有一行（模型无推理档位）时才返回空。同时补上 `engines.dsh: >=0.2.1-rc.2`。
- 单元测试 85 → 87（新增 2 项）。

### English

**Fix: effort-row detection no longer assumes exactly two menuitems**

- The official root panel still renders "model / reasoning effort", but the row count is not a contract; a third row used to make the slider silently not inject.
- The row is now identified by its label first, falling back to the official fixed order (second row); only a single row (model has no effort levels) yields nothing. Also adds `engines.dsh: >=0.2.1-rc.2`.
- Unit tests 85 → 87 (2 new cases).

---

## v0.7.1

### 中文

**修复 1：通用设置开关样式与官方对齐**

- 现象：「设置 → 通用」里本插件 5 个开关是深色胶囊 + 略带方角的白色滑块，与官方「在使用官方模型 API 时上传 Session Log」行的开关（正圆滑块）观感不一致。
- 根因：DSH 0.2.1-rc.3 的主题层全局设置了 `corner-shape: superellipse(1.5)`（`:root{--dsw-corner-shape:…}` 加 `*,:before,:after{corner-shape:var(--dsw-corner-shape)}`）。官方 `Switch` 组件显式写了 `corner-shape:round` 抵消它，而 v0.7.0 的自绘开关没有写，于是圆角/胶囊被画成「超椭圆」。
- 修复：开关本体改为直接复用官方 `@deepseek-ai/dsh-client-ui-primitives` 的 `Switch` 组件（与官方行同一组件、同一份 CSS）；旧运行时没有该原语时退回自绘开关，CSS 逐条镜像官方（含 `corner-shape:round`、`--dsw-alias-label-primary-foreground` 滑块底色、未选中态的 `--dsw-alias-switch-thumb` 覆盖与 focus ring 变量）。
- 验证：浏览器夹具增加一个官方 `Switch` 参照件，逐项比较宽度 / 高度 / 内边距 / 圆角 / 背景色 / `corner-shape` / 滑块尺寸与位移等计算样式，全部一致。

**修复 2：新建会话页「在应用中打开」按钮重新定位**

- 现象：新建会话页标题栏右侧那排按钮里，本插件按钮夹在 `dsh-better-sidebar` 与 `dsh-awesome-hud` 的浮动按钮之间；两个插件各自按官方锚点测量位置，本插件插在流内会挤占它们的测量空间，导致两个插件按钮互相叠压。
- 修复：宿主节点改为 `document.body` 上的 `position:fixed` 节点，不再塞进标题栏角落容器：以官方「展开右侧面板」按钮所在行为锚点，收集同一行可见按钮（官方按钮、`[data-dsh-dock-fallback]`、`[data-hud-float]`、角落容器里的其它按钮）的矩形，落在整簇按钮最左侧并保持 8px 间距；垂直方向与官方 28px 按钮居中对齐；落位前隐藏，落位后显示。
- 随动：`MutationObserver` + `resize` + 500ms 兜底轮询重新测量（与这一排其它插件同一节奏），邻居按钮出现/消失、窗口缩放、侧栏开合都能跟上；右侧面板展开时仍整体隐藏。
- 测试：`test/open-in-app.test.mjs` 新增 6 项落点几何用例；`test/session-plus-v070-browser.test.mjs` 扩充为 8 项（含 better-sidebar / awesome-hud 站位块不重叠、邻居消失后重新贴齐、官方 `Switch` 计算样式比对）。单元测试 79 → 85，浏览器回归 29 → 31。

**工程**

- `lib/client.js`：新增官方 primitives 的 `Switch` 复用与自绘兜底；功能 5 的 portal 落点从「角落容器首位」改为「body 固定定位 + 整簇最左」；新增 `placeClusterButton` 纯函数与按钮簇选择器常量，并挂到 `__internals` 供离线测试。
- `lib/index.js`、`cordis.patch.yml`、`package.json` 的 `dsh.client.inject` 未改动；`NOTICE.md` 增补官方 `@deepseek-ai/dsh-client-ui-primitives` 的 MIT 运行时依赖说明。

### English

**Fix 1: Settings switches now match the official style**

- Symptom: the five Settings → General switches were dark capsules with a slightly squared white thumb, unlike the official switch on the "Upload Session Log…" row (perfectly round thumb).
- Root cause: DSH 0.2.1-rc.3's theme layer sets a global `corner-shape: superellipse(1.5)` (`:root{--dsw-corner-shape:…}` plus `*,:before,:after{corner-shape:var(--dsw-corner-shape)}`). The official `Switch` explicitly sets `corner-shape:round` to cancel it; the v0.7.0 self-drawn switch did not, so its capsule and thumb were painted as superellipses.
- Fix: render the official `@deepseek-ai/dsh-client-ui-primitives` `Switch` directly (same component and CSS as the official rows); on older runtimes fall back to a self-drawn switch whose CSS mirrors the official rules one by one (`corner-shape:round`, `--dsw-alias-label-primary-foreground` thumb, `--dsw-alias-switch-thumb` override for the unchecked state, focus-ring variables).
- Verification: the browser fixture renders an official `Switch` reference and compares computed width / height / padding / radius / background / `corner-shape` / thumb size and translation — all equal.

**Fix 2: repositioned the new-session "Open in app" button**

- Symptom: on the new-session page the plugin button sat between the floating buttons of `dsh-better-sidebar` and `dsh-awesome-hud`. Both plugins measure their own position from the official anchor; an in-flow node inserted by this plugin consumed their measuring space and made those two overlap each other.
- Fix: the host node is now a `position:fixed` node on `document.body` instead of a corner-container child. It anchors to the row of the official "expand right panel" button, gathers the rects of visible buttons on that row (official button, `[data-dsh-dock-fallback]`, `[data-hud-float]`, other corner-container buttons), and lands 8px left of the leftmost one; vertically centred on the official 28px button; hidden until placed.
- Tracking: `MutationObserver` + `resize` + a 500ms fallback poll re-measure (same cadence as the other plugins in that row), so neighbour buttons appearing/disappearing, window resizes and sidebar toggles are followed; the button still hides entirely while the right panel is expanded.
- Tests: `test/open-in-app.test.mjs` gains 6 placement-geometry cases; `test/session-plus-v070-browser.test.mjs` grows to 8 (including no-overlap against the better-sidebar / awesome-hud stand-ins, re-alignment after neighbours disappear, and the official-`Switch` computed-style comparison). Unit tests 79 → 85, browser regressions 29 → 31.

**Engineering**

- `lib/client.js`: reuse the official primitives `Switch` (with fallback); feature 5's portal target changed from "first child of the corner container" to "fixed on body, leftmost of the whole cluster"; new `placeClusterButton` pure helper and cluster-selector constants exposed via `__internals` for offline tests.
- `lib/index.js`, `cordis.patch.yml` and `dsh.client.inject` are unchanged; `NOTICE.md` now documents the MIT runtime dependency on `@deepseek-ai/dsh-client-ui-primitives`.

---

## v0.7.0

### 中文

**新增 1：新建会话页的「在应用中打开」分体按钮**

- 补齐官方缺口：官方只把 Open In… 分体按钮放在已有对话的会话页头部；新建会话页（已选工作区、尚未发消息）那一行工具区在空会话下不渲染，本插件在那里补一个同款按钮。
- 位置：以官方「展开右侧面板」按钮所在的那组按钮为基准，插在整组**最左侧**（其它插件如 `dsh-better-sidebar` 的按钮排在它右侧），左侧留出固定间距。
- 行为一致：左格=当前默认应用图标，点击用该应用打开当前会话工作区；右格箭头弹出已安装应用列表，选择后记住并立即打开；悬停提示带官方快捷键（默认 ⌥⌘O）。
- 偏好共享：首次从官方 `dsh.open-in-app.choice` **只读**继承；本插件用 `dsh.session-plus.open-in-app.v1` 记录自己的选择，绝不改写官方状态。
- 自动让位与面板互斥：发出第一条消息后本插件按钮立即卸载（只剩官方那一个）；右侧面板展开时隐藏、收起后立即恢复。
- 复用官方宿主路由（`GET /open-in-app/apps`、`GET /open-in-app/icon/<id>`、`POST /open-in-app/open`），未复制官方代码；图标加载失败回退为上箭头字形；打开失败提示「打开失败，请重试」并在 3 秒后自动消失。
- 安全降级：官方应用目录不可用或返回空列表、会话没有工作区目录时整颗按钮不渲染；其余功能不受影响。

**新增 2：「设置 → 通用」里的 5 个功能开关**

- 位置：紧接官方「在使用官方模型 API 时上传 Session Log」行（`order: 90`）下方、「当前版本」行（`order: 100`）上方，占 `order: 91–95`。
- 粒度：提供商头部 / 选中文本加入对话 / 账户菜单主题切换 / 推理等级滑条 / 新建会话页按钮，各一个独立开关，互不影响；默认全开，升级后行为不变。
- 即时生效：关闭即移除对应 UI 与注入（定时器、`MutationObserver`、`resize` / `pointerdown` 监听、DOM 节点、样式一并回收），重新打开立即回来，无需刷新或重启。
- 原生回退：关闭「推理等级滑条」后，官方「推理等级」行的行高、折行、内边距逐项还原。
- 外观：与官方开关同一套几何与 token（36×20 轨道、16px 圆形滑块、选中色 `--dsw-alias-brand-primary`、`.12s` 位移、`role="switch"` + `aria-checked`）。
- 持久化与容错：偏好存浏览器 `localStorage`（键 `dsh.session-plus.features.v1`）；`localStorage` 不可用或内容损坏时退回「全开」并在内存生效，不报错。

**工程**

- `lib/client.js` 新增功能开关仓库（含 `useFeatureFlag`，优先 `useSyncExternalStore`）、五条 `settings.general.item` 注册与新会话按钮的 portal 落点逻辑；`lib/index.js`、`cordis.patch.yml`、`package.json` 的 `dsh.client.inject` 均未改动。
- 修掉两个自查发现的缺陷：① 面板展开时官方锚点消失导致插入点退化为自身、观察回调自激成死循环（改为显式识别并加 rAF 节流）；② 主题切换条被关掉后重新开启时，菜单高度已变导致几何反查失配（改为记住原菜单并在其仍可见时直接复用）。
- 测试：新增 `test/feature-flags.test.mjs`（11 项）、`test/open-in-app.test.mjs`（15 项）与 `test/session-plus-v070-browser.test.mjs`（6 项浏览器用例）；既有套件补 4 项开关门控用例。单元测试 51 → 79 项，浏览器回归 19 → 29 项，合计 108 项全绿。
- `NOTICE.md` 增补官方 `@deepseek-ai/dsh-client-ui-open-in-app` 的 MIT 来源说明（仅镜像视觉参数与文案、复用宿主路由契约）。

### English

**New 1: an "Open in app" split button on the new-session page**

- Fills an official gap: the official Open In… split button only exists in the header of a session that already has messages; the new-session page does not render that utilities row, so this plugin renders the same split button there.
- Placement: anchored to the group holding the official "expand right panel" button and inserted as that group's **leftmost** control, with a fixed gap on the left.
- Same behaviour: the left cell shows the current default app and opens the workspace in it; the chevron lists installed apps, remembers the pick and opens immediately; the tooltip shows the official shortcut (⌥⌘O by default).
- Shared preference: read-only inheritance from `dsh.open-in-app.choice` on first use; the plugin records its own choice under `dsh.session-plus.open-in-app.v1` and never rewrites the official value.
- Steps aside and excludes the panel: the plugin button unmounts once the first message is sent; it hides while the right panel is expanded and returns on collapse.
- Reuses the official host routes (`GET /open-in-app/apps`, `GET /open-in-app/icon/<id>`, `POST /open-in-app/open`) without copying official code; a failed icon falls back to an arrow glyph; a refused open shows "Could not open. Try again." for 3 seconds.

**New 2: five per-feature switches in Settings → General**

- Position: directly below the official "Upload Session Log when using the official model API" row (`order: 90`) and above the version row (`order: 100`), occupying `order: 91–95`.
- Granularity: provider header / selected-text insertion / account-menu theme switch / effort slider / new-session button — one independent switch each; all on by default, so upgrading changes nothing.
- Instant: turning one off removes its UI and injections (timers, `MutationObserver`, `resize` / `pointerdown` listeners, DOM nodes and styles are all released); turning it on restores it without a reload or restart.
- Native fallback: switching the effort slider off restores the official `Reasoning effort` row's height, wrapping and padding item by item.
- Appearance: the same geometry and tokens as the official switch (36×20 track, 16px round thumb, `--dsw-alias-brand-primary` when on, `.12s` transition, `role="switch"` + `aria-checked`).
- Persistence and tolerance: browser `localStorage` (`dsh.session-plus.features.v1`); unavailable or corrupt storage falls back to "everything on" in memory without throwing.

**Engineering**

- `lib/client.js` gains a feature-flag store (`useFeatureFlag`, `useSyncExternalStore` first), five `settings.general.item` registrations and the portal placement for the new-session button; `lib/index.js`, `cordis.patch.yml` and `dsh.client.inject` are untouched.
- Two self-found defects fixed: (1) with the panel expanded the official anchor disappears and the insertion point degrades to our own node, making the observer self-trigger in a loop (explicit identity check plus rAF throttling); (2) after switching the theme strip off and on again the menu height changed, breaking the geometric lookup (the bridge now remembers the menu and reuses it while still visible).
- Tests: new `test/feature-flags.test.mjs` (11), `test/open-in-app.test.mjs` (15) and `test/session-plus-v070-browser.test.mjs` (6 browser cases), plus 4 switch-gating cases in the existing suites. Unit tests 51 → 79, browser regressions 19 → 29, 108 in total, all green.
- `NOTICE.md` records the MIT provenance of `@deepseek-ai/dsh-client-ui-open-in-app` (visual parameters and copy mirrored, host route contract reused).

---

## v0.6.0

### 中文

**新增：官方模型菜单「推理等级」行的 Codex 风格滑条（迁自 `dsh-codex-effort-slider@1.1.3`）**

- 不新增入口：直接改造官方模型菜单里的「推理等级」那一行——加高、允许折行，滑条作为第二行铺满整行，官方 label / value / chevron 一个不动。
- 连续跟手：拖动中即时切换档位，松手按指针速度做落点外推与吸附；档位数随模型自适应（2 / 4 / 6 档均可）。
- 一档一色：填充从蓝渐变到紫罗兰，最高档亮起紫色能量层、扫光与 22 颗星尘粒子并描边；输入框模型席的档位文字与菜单行数值同步着色，`Off` 保持官方灰。
- 写回可靠：`directory.select({ provider, model, reasoningEffort })`，同档去重 + 在途合并 + 120 ms 降频 + 10 s 超时回滚，失败时行内提示而不假装成功。
- 动画口径：固定上游「完整」动画，**不受系统「减少动态效果」影响**；刻度点固定「亮白显示已到达档位」。
- 安全降级：找不到官方那一行、模型无推理档位、目录未就绪时什么都不做，官方菜单保持原样。
- 无设置面板：本插件不提供设置面板，右键 / 长按 / 菜单键都不弹浮层；并在 window 捕获阶段截住这些事件、清理旧版本残留的 document 级监听，避免历史面板重新弹出。
- 迁移范围按既定决策裁剪：**不迁移**右键设置面板、浏览器本地存储设置、三档动画切换与逐帧诊断。

**工程**

- 客户端单 bundle 内新增 vendor 段落（上游核心按「迁移改造」注释标注改动点）；文案改走本插件 zh/en 词典（新增 6 个键），样式并入既有 `<style>` 标签而不再单独挂载。
- `exports.inject` 保持不变；滑条用 `ctx.inject(["modelDirectories"])` 单独装配，服务缺失时其余三项功能不受影响。
- 新增离线测试台 `test/helpers/effort-harness.mjs`（假 DOM + 带状态 React 桩 + 假宿主）与 10 项关键行为断言；浏览器夹具补齐 `reasoning.efforts` 与 `select()` 记录，新增 6 项真实 `ModelSelect` 用例（含键盘 End / ArrowLeft 写回、右键不弹面板）。
- 单元测试 39 → 51 项，浏览器回归 13 → 19 项；新增 `NOTICE.md` 保留上游 MIT 声明。

### English

**Added: Codex-style slider for the official "Reasoning effort" row (ported from `dsh-codex-effort-slider@1.1.3`)**

- No new entry point: reworks the official row in place — taller, wrapping, slider filling a second line; the official label / value / chevron stay untouched.
- Continuous drag: levels change while dragging; release projects pointer velocity and snaps to the nearest level; level count adapts per model (2 / 4 / 6).
- One colour per level, from blue to violet; the top level lights a violet energy layer, sweep, and 22 starfield particles with a row outline. The composer's effort text and the row value are tinted per level; `Off` keeps the official grey.
- Reliable writes via `directory.select({ provider, model, reasoningEffort })` with same-level dedupe, in-flight merge, 120 ms throttling, and a 10 s timeout rollback; failures show an inline message.
- Motion fixed to upstream's "full" profile and **unaffected by the OS reduce-motion setting**; ticks fixed to "highlight reached levels".
- Safe fallback: missing row, no effort levels, or an unready directory means nothing happens and the official menu is untouched.
- No settings panel: the plugin ships none, so right-click, long-press, and the context-menu key never open a popup; a window-capture guard also clears document-level listeners left behind by the previous version.
- Scope trimmed as agreed: the right-click settings panel, browser-local settings, the three motion profiles, and the per-frame diagnostics are **not** ported.

**Engineering**

- New vendor segment inside the single client bundle (every change marked "迁移改造"); copy now resolves through this plugin's zh/en dictionary (6 new keys) and styles are merged into the existing `<style>` tag instead of a separate one.
- `exports.inject` is unchanged; the slider assembles through its own `ctx.inject(["modelDirectories"])`, so the other three features keep working when the service is missing.
- New offline harness `test/helpers/effort-harness.mjs` (fake DOM + stateful React stub + fake host) with 10 key behaviour assertions; the browser fixture now carries `reasoning.efforts` and records `select()`, with 6 new cases against the real `ModelSelect` (including keyboard End / ArrowLeft write-back and right-click opening no panel).
- Unit tests 39 → 51, browser regressions 13 → 19; `NOTICE.md` preserves the upstream MIT notice.

---

## v0.5.0

### 中文

**新增：账户菜单顶部「主题快捷切换」（Rubber Segment）**

- 在左下角账户菜单（`设置` / `意见反馈` / `退出登录`）弹层最上方注入三态切换条：`跟随系统` / `浅色` / `深色`。
- 动效移植 react-bits 的 RubberSegment：滑块跨段拉伸、落位挤压回弹、按住拖拽时的边缘橡皮筋与甩动惯量；`prefers-reduced-motion` 下直接落位。
- 主题读写走客户端 `theme` 服务，与 DSH 自带「设置 → 通用 → 外观」共用同一条偏好，任一处修改另一处即时同步。
- 切换条不使用 `button` 元素，菜单原有的 autofocus 与方向键序列保持不变；点击或拖拽切换后菜单保持打开，便于连续比较。
- 仅识别官方 `settings.launcher` 席位；席位或菜单结构不匹配时静默不注入，既有两项功能不受影响。

**工程**

- 新增 `lib/rubber.js`（橡皮筋/投影/最近段/拉伸挤压/缓动等纯数学）与 `lib/account-menu.js`（弹层落点几何识别），均配 `node --test` 单测；`lib/client.js` 内有对应镜像实现并注明必须同步修改。
- 浏览器夹具适配当前桌面构建：官方前端入口标记改为语义化动态解析、加载官方样式表（Menu 的 `position: fixed` 与主题 token 都来自它）、补齐模型菜单夹具所需的新参数；夹具体渲染失败时先关闭浏览器再抛出，避免残留进程拖住测试。
- 单元测试 21 → 39 项，浏览器回归 6 → 13 项（新增 7 项主题切换用例，全部在解包的桌面运行时上真实跑通）。

### English

**Added: three-state theme shortcut at the top of the account menu (Rubber Segment)**

- Injects a `System / Light / Dark` switch at the top of the account menu (`Settings` / `Feedback` / `Sign out`) popup.
- Ports react-bits RubberSegment motion: the thumb stretches across slots, squashes on landing, and drag gives edge rubber banding plus flick momentum; `prefers-reduced-motion` lands instantly.
- Reads and writes the client `theme` service, sharing one preference with DSH's own **Settings → General → Appearance**; changing either place updates the other immediately.
- The switch uses no `button` elements, so the menu's autofocus and arrow-key order stay unchanged; the menu stays open after click or drag so themes can be compared back to back.
- Recognizes only the official `settings.launcher` seat; when the seat or menu structure does not match, it silently skips and the existing two features keep working.

**Engineering**

- New `lib/rubber.js` (rubber band, velocity projection, nearest slot, stretch/squash, easing) and `lib/account-menu.js` (popup anchoring geometry), both covered by `node --test`; `lib/client.js` keeps mirrored implementations with a sync-must note.
- Browser fixtures now adapt to the current desktop build: semantic detection of the official frontend entry markers, loading the official stylesheets (Menu's `position: fixed` and theme tokens come from them), and the newer model-menu fixture props; a failing fixture now closes the browser before rethrowing so no stray process keeps the runner alive.
- Unit tests 21 → 39, browser regressions 6 → 13 (7 new theme-switch cases, all executed against the extracted desktop runtime).

---

## 更早版本 / Earlier versions

早期版本以 Git 标签与提交历史为准，汇总如下（提交标题保持原文）：

| 版本 / Version | 提交 / Commit | 说明 |
|---|---|---|
| v0.4.2 | `fix(session): adapt to desktop model menus` | 适配桌面端分层模型菜单与富文本输入框，DOM 操作限定到所属会话 |
| v0.4.0 | `refactor!: remove redundant workspace opener` | 移除「打开工作区」（DSH 已内置 Open In…），保留提供商头部与选文插入 |
| v0.3.1 | `fix: 修复 Windows 下打开工作区无响应（PowerShell 可靠拉起 + 回退链）` | Windows 拉起重试与回退链 |
| v0.3.0 | `fix: 限定「添加至对话」仅聊天页与 better-sidebar 右侧边栏触发，插入结果末尾补空行，重写双语 README` | 触发范围收敛、末尾空行、双语文档 |
| v0.1.2 | `feat: 新增会话头部「打开工作区」按钮插件` | 首个版本：会话头部「打开工作区」按钮 |
