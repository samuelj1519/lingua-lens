# Changelog

## 0.8.4

- **MD Reader integration**: whole-document translate, refresh, and generate-side-file commands resolve the Markdown document shown in an active MD Reader reading view (in-place Custom Editor or reusable reading tab) through the optional `mdReader.getActiveDocumentUri` command. The returned value is validated as a URI pointing to a `.md` or `.markdown` file outside the LinguaLens preview scheme; if MD Reader is not installed or returns an invalid value, the commands fall back silently.
- **Title bar**: the `editor/title` actions for `linguaLens.translateDocument` and `linguaLens.generateSideFile` are shown while an MD Reader reading view is active (`activeCustomEditorId == 'mdReader.readingView'` or `activeWebviewPanelId == 'mdReader.reusableReadingView'`), and also match `.md` / `.markdown` extensions including uppercase variants.
- **Privacy**: preview, refresh, and side-file generation share one `PrivacyGuard` check, so excluded files and disabled document translation are refused consistently, including when refreshing an existing preview.

### 0.8.4（中文）

- **MD Reader 联动**：全文翻译、刷新和生成译文文件命令，可通过 MD Reader 提供的可选命令 `mdReader.getActiveDocumentUri` 找到当前阅读视图（原位 Custom Editor 或共享阅读 Tab）中显示的 Markdown 文档。返回值会校验为指向 `.md` 或 `.markdown` 文件、且不在 LinguaLens 预览 scheme 下的 URI；未安装 MD Reader 或返回值无效时静默回退。
- **标题栏**：MD Reader 阅读视图激活时（`activeCustomEditorId == 'mdReader.readingView'` 或 `activeWebviewPanelId == 'mdReader.reusableReadingView'`），`editor/title` 中的 `linguaLens.translateDocument` 和 `linguaLens.generateSideFile` 会显示；同时匹配 `.md` / `.markdown` 扩展名及其大写形式。
- **隐私**：预览、刷新和生成译文文件共用同一处 `PrivacyGuard` 检查，被排除的文件和已关闭的文档翻译会被一致拒绝，刷新已有预览时也一样。

## 0.8.3

- **Cache**: document batches match glossary terms per segment for both the prompt and the cache key, so an unchanged segment reuses the stored translation instead of calling the model again.
- **Cache**: hover, selection, and preview refresh load the glossary before computing a key, so a cold glossary does not miss an entry written after the glossary loads.
- **Cache**: displayable batch translations that equal the source are stored. Use Refresh Preview to bypass the cache and request them again.

### 0.8.3（中文）

- **缓存**：文档批量按单段匹配术语表，提示词和缓存键使用同一份列表。内容未变的段落再次打开时复用译文，不再请求模型。
- **缓存**：悬停、选区和刷新预览会在计算缓存键之前加载术语表，避免术语表尚未加载时未命中。
- **缓存**：与源文相同的可展示译文也会写入。需要重新请求时使用刷新预览。

## 0.8.2

- **Document CodeLens**: show translate / side-file / refresh CodeLens at the top of **JSON, JSONC, YAML, TOML, XML**, and extension-matched `.yml` / `.plist` files (same coverage as editor title actions), not only Markdown/plain text. Structured files use the same whole-document translation path as before.
- **Eligibility**: shared `isWholeDocumentTranslationSupported` for commands, CodeLens, and menus (TOML/YAML/JSON/XML/plist by language or extension); config-hover no longer blocks structured whole-document translation.
- **Cursor**: document title-bar translate button may be hidden by default in Cursor 3.23+; pin `linguaLens.translateDocument` via `cursor.general.pinnedTitleActions` or the editor title context menu (see README).

### 0.8.2（中文）

- **全文 CodeLens**：在 **JSON、JSONC、YAML、TOML、XML** 及 `.yml`、`.plist` 等匹配扩展名的文件顶部显示翻译 / 生成译文 / 刷新 CodeLens（与标题栏按钮范围一致），不再仅限 Markdown/纯文本。
- **资格判断**：统一 `isWholeDocumentTranslationSupported`（命令/CodeLens/菜单一致）；TOML 等结构化文件不再误报「不支持整篇翻译」。
- **Cursor**：3.23+ 默认可能隐藏扩展的标题栏翻译按钮；可通过 `cursor.general.pinnedTitleActions` 或标题栏右键固定（见 README）。

## 0.8.1

- **YAML block scalars**: preserve leading whitespace in translated values—add an explicit indentation indicator (e.g. `|2`, `>2-`) when the translation starts with spaces or lines have uneven indent, and use strip chomp when needed so parsed values match the translation exactly (no spurious trailing newline). Avoids breaking sibling keys and fixes `|2` double-indent on write-back.

### 0.8.1（中文）

- **YAML 块标量**：译文中的前导空白与多行 uneven 缩进会按块头缩进指示符（如 `|2`、`>2-`）写回；必要时改用 strip chomp，使解析结果与译文严格一致，避免吞掉兄弟键或 `|2` 重复加缩进。

## 0.8.0

- **Structured documents**: whole-document preview, side-file generation, and CodeLens for JSON/JSONC, YAML, TOML, XML, and INI/`.properties` (plus `.plist` as XML). Only **string values** are translated; keys, numbers, booleans, and syntax stay byte-identical via offset-based replacement (no parse-and-reserialize).
- **Preview**: structured files reuse the same translation session as side files; the virtual document shows a **valid translated copy** of the source format (no Markdown bilingual wrapper, so JSON/YAML stay parseable while translating).
- **Skip heuristics**: URLs, paths, semver, hex colors, UUIDs, numeric strings, and identifier-like tokens are not sent to the model. XML translates text nodes and selective attributes; **comments are not translated** (metadata, often English-only tooling).
- **Dependencies**: `jsonc-parser`, `yaml` (for YAML pair values with source ranges).
- **Fixes (0.8.0)**: bundle `jsonc-parser` ESM (`mainFields`); JSON property values only; YAML block/plain quoting; TOML value-side strings with correct escapes; XML PI/plist-key/entity handling and attribute allowlist; drop INI/`.properties` until a safe offset model exists; anchor `resourceLangId` `when` clauses; packaged `dist/extension.js` load test.

## 0.7.11

- **Publisher / extension ID**: marketplace publisher is now **`samuelj1519`** (extension ID **`samuelj1519.lingua-lens`**) so Open VSX namespace matches the GitHub account for namespace verification. SecretStorage and `globalState` are tied to the extension ID — after upgrading, uninstall the old **`samuel-j.lingua-lens`** build if present and run **`LinguaLens: Set API Key`** again (no automatic migration).
- **Tooling**: `scripts/generate-marketplace-icon.py` uses `.woff2` font cache filenames and optional `--preview-dir` instead of a hard-coded artifacts path.

## 0.7.10

- **Icon**: 256×256 marketplace icon on `#1e3a5f` — centered magnifying glass, Noto Sans SC Bold **中** (white) and Inter Bold **En** (`#7ec8e3`) balanced inside the glass (1024px → LANCZOS); `scripts/generate-marketplace-icon.py` downloads OFL fonts and prints layout metrics.
- **Keywords**: remove `copilot` and `chatgpt` (trademark risk); keep `openai` and `cursor`.
- **Publish tooling**: bump `@vscode/vsce` to 4.x; add `ovsx` and `publish:vsce` / `publish:ovsx` scripts (tokens via `VSCE_PAT` / `OVSX_PAT`).

## 0.7.9

- **Marketplace metadata**: public GitHub repo URLs (`samuelj1519/lingua-lens`), `bugs` and `homepage`, PNG icon, gallery banner, expanded keywords; README quick start and privacy section for store listing; standard MIT license line.
- **Legacy SecretStorage**: per-origin configured/absent-probe flags when `keys()` is unavailable; re-sync when `linguaLens.llm.baseUrl` changes so switching origins shows the correct key status without reading unrelated origins.

## 0.7.8

- **SecretStorage compatibility**: `syncConfiguredFlagsFromStorage` uses `secrets.keys()` only when the runtime provides it (VS Code 1.97+). On older editors (`engines.vscode` remains `^1.85.0`), activation runs a one-time fallback: if no configured-origin flags exist yet, a single `get()` for the current `llm.baseUrl` sets the flag without retaining the value. Migration errors are swallowed so activation continues.
- **Tooling**: pin `@types/vscode` to `1.85.0` so new VS Code APIs are not assumed at compile time.

## 0.7.7

- **API key reads**: “configured” state for the status bar and settings panel uses `globalState` flags per LLM origin, synced on set/clear and reconciled at activation via `SecretStorage.keys()` (no secret values read). `get()` is only used when issuing an LLM request.
- **Redaction**: removed bulk `getAllStoredValues()`; LLM errors are redacted with the request-scoped key before `LlmError` is thrown. Logs, toasts, and hovers use pattern-only redaction (`Bearer`, `Authorization`, credential assignments) without reading SecretStorage.
- **Logging**: output-channel logging is synchronous again (no per-line async SecretStorage access).

## 0.7.6

- **API keys**: stored only in VS Code `SecretStorage`. LinguaLens reads a key only when you set or clear it (commands and settings panel) and when issuing an LLM request (`Authorization` header). Request headers and bodies are not written to logs.
- **Safe output**: toasts, hovers, the output channel, connection-test results, and LLM error text run through redaction so stored key values (including URL-encoded forms), `Bearer`/`Authorization` values, and common `key=value` patterns are not shown.
- **No content secret scanning**: comments, selections, and documents are translated without heuristic “looks like a key” checks; there is no `linguaLens.privacy.blockSecrets` setting. Use `linguaLens.privacy.exclude` for sensitive paths (`.env`, keys, etc.).

## 0.7.2

- **Document preview URI**: `DocTranslationService.previewUriFor` now uses the `lingualens:` scheme (via `PREVIEW_SCHEME`), matching the registered `TextDocumentContentProvider` — fixes “Unable to resolve resource” when opening Translate document preview
- **Preview eligibility**: preview virtual documents are excluded from whole-document translation using the same scheme constant
- **Cleanup**: rename integration-test env vars to `LINGUALENS_INTEGRATION_TEST` / `LINGUALENS_MOCK_PORT`; LinguaLens naming for quick-pick and hover marker helpers; legacy `aitranslate` references removed outside CHANGELOG

## 0.7.1

- **Reasoning / token budget errors**: detect empty `content` with `reasoning_content` or `finish_reason: length` (streaming and non-streaming) and surface a localized `reasoningBudget` error with actions to open `linguaLens.llm.extraBody` or apply the DeepSeek disable-thinking preset
- **Interactive completion floor**: hover/selection requests use at least 1024 completion tokens when thinking is not explicitly disabled in `extraBody`, still bounded by `linguaLens.llm.maxTokens`
- **LLM failure logging**: structured lines in the LinguaLens output channel (feature, model, host, HTTP status, `finish_reason`, token usage, error kind) without prompts or secrets
- **DeepSeek hint**: one-time suggestion when `baseUrl` host is `api.deepseek.com` and `extraBody` has no `thinking` key, with Apply / Don't ask again (`globalState`)

## 0.7.0

- Renamed from **cursor-ai-translate** / **AI Translate** to **LinguaLens** (`lingua-lens`, extension ID later **`samuelj1519.lingua-lens`**); settings and commands use **`linguaLens.*`** (preview scheme completed in **0.7.2**)

## 0.6.1

- Packaging: exclude `README.zh-CN.md`, `CONTRIBUTING*.md`, and `SECURITY*.md` from the VSIX (root `README.md`, `CHANGELOG.md`, and `LICENSE` still ship)
- Tests: extend `vsix-contents` to assert the above inclusion and exclusion rules

## 0.6.0

- **English-first codebase**: comments, logs, errors, and tests in `src/`, `scripts/`, and `test/` use English; user-facing runtime UI remains in `l10n/` and `package.nls.*`
- **Documentation**: full Diátaxis bilingual docs under `docs/en/` and `docs/zh-CN/` (substantive tutorials, how-to, explanation, and reference pages); legacy `DESIGN.md` / `DECISIONS.md` folded into explanation + ADR `decisions.md`
- **Generated reference**: settings (`generate-settings-reference.mjs`) and commands (`generate-commands-reference.mjs`) with sync tests; README landing pages in EN and zh-CN
- **Quality**: CJK guards for `src/`, `scripts/`, and `test/`; docs parity, link resolution, and minimum page length tests

## 0.5.3

- Packaging: VSIX excludes `dist/**/*.map`, `contributes/`, and `out/`; settings panel counts keys from merged `package.json`
- Tests: extended `vsix-contents` assertions

## 0.5.2

- Settings panel language dropdown syncs with `aiTranslate.targetLanguage`; extension-owned UI uses `t()` + `l10n/bundle.l10n.*`
- Bootstrap `targetLanguage` from `vscode.env.language` when unset
- Skip opening preview/side file when no segments need translation (`doc.alreadyTarget` status message)

## 0.5.1

- Reorganized i18n sources under `i18n/`; runtime bundles in `l10n/`
- VSIX content validation test; `opencc-js` devDependency

## 0.5.0

- Broad `package.nls` locales; settings webview (`aiTranslate.openSettingsPanel`)

## 0.4.6

- Document translation uses the same language detection as hover; `aiTranslate.document.forceTranslate`
- Segment-based progress notifications

## 0.4.5

- Grouped settings UI; `contributes/configuration.json` source + nls tests

## 0.4.4

- Markdown frontmatter field translation; `aiTranslate.markdown.frontmatterFields`

## 0.4.3

- Hover refresh actions; cache key improvements; SSE `delta.text` support

## 0.4.2

- List/table/blockquote container translation; structure validation

## 0.4.1

- Git blame hover; `extraBody` / `stream`; document preview assembly fixes

## 0.4.0

- Notebook Markdown cells; HTML/Vue/JSX attribute hovers; variable naming helper

## 0.3.0

- Git commit/SCM translation; `generateLocaleFile`

## 0.2.0

- Diagnostic and symbol-doc hover blocks; clipboard/terminal translation

## 0.1.1

- Hover selector fix; config-file hovers; document paragraph hovers

## 0.1.0

- Initial release: hover, selection, document preview, glossary, cache, privacy
