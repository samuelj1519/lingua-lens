import * as vscode from 'vscode';
import { CacheService } from './cache/CacheService';
import { ConfigService } from './config/ConfigService';
import { DocTranslationService } from './document/DocTranslationService';
import { PreviewContentProvider } from './document/PreviewContentProvider';
import { resolveActiveTargetDocument } from './document/resolveActiveDocument';
import { createHoverProvider } from './hover/TranslateHoverProvider';
import { createSelectionHoverProvider } from './hover/SelectionHoverProvider';
import { registerDocumentCodeLens } from './document/DocumentCodeLensProvider';
import { showLinguaLensQuickPick } from './commands/quickPickMenu';
import { PREVIEW_SCHEME } from './constants/previewScheme';
import { SelectionTranslateCodeActionProvider } from './commands/selectionCodeAction';
import { translateSelectionPopup } from './commands/selectionPopup';
import { HoverActionRegistry } from './hover/HoverActionRegistry';
import { GlossaryService } from './glossary/GlossaryService';
import { LlmClient } from './llm/LlmClient';
import { CombinedExtractor } from './parsing/CombinedExtractor';
import { ParserService } from './parsing/ParserService';
import { getSpec } from './parsing/languages/specs';
import { PrivacyGuard } from './privacy/PrivacyGuard';
import { ApiKeyStore } from './secrets/ApiKeyStore';
import { StatsService } from './stats/StatsService';
import { TranslationService } from './translation/TranslationService';
import { StatusBarController } from './ui/StatusBarController';
import { Logger } from './util/logger';
import { translateClipboardOrSelection } from './commands/clipboardTranslate';
import { translateInsertBelow, translateReplaceSelection } from './commands/selectionReplace';
import { translateGitCommitAtLine, translateScmInput } from './commands/gitTranslate';
import { generateLocaleFile } from './locale/LocaleFileGenerator';
import { suggestVariableNames } from './commands/variableNaming';
import { refreshHoverTranslation } from './commands/refreshHover';
import { SettingsPanelController } from './settingsPanel/SettingsPanelController';
import { countConfigurationProperties } from './settingsPanel/countSettings';
import { applyTargetLanguageCursorUiBootstrap } from './l10n/targetLanguageBootstrap';
import { applyDeepSeekThinkingDisabledPreset, openExtraBodySettings } from './llm/extraBodyActions';
import { maybeShowDeepSeekThinkingHint } from './llm/deepSeekHint';
import { handleCommandLlmError } from './llm/handleCommandError';
import { initUiL10n, resetUiL10nCache, t } from './l10n/uiL10n';
import { EXTENSION_SETTINGS_FILTER } from './constants/extensionId';
import { redactForUserFacingText } from './secrets/redactBinding';
import { wrapRedactingLogger } from './util/redactingLogger';
let parserService: ParserService | undefined;
let cacheService: CacheService | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const config = new ConfigService();
  initUiL10n(context.extensionPath, () => config.getRawTargetLanguage());
  await applyTargetLanguageCursorUiBootstrap(context);
  const baseLogger = new Logger(() => config.get().log.level);
  const stats = new StatsService();
  const apiKeys = new ApiKeyStore(context);
  await apiKeys.syncConfiguredFlagsFromStorage(config.get().llm.baseUrl);
  const logger = wrapRedactingLogger(baseLogger);
  const llm = new LlmClient(() => config.get(), apiKeys, logger);
  const cfg = config.get();
  if (process.env.LINGUALENS_INTEGRATION_TEST === '1') {
    const port = process.env.LINGUALENS_MOCK_PORT ?? '18765';
    const baseUrl = `http://127.0.0.1:${port}/v1`;
    await vscode.workspace
      .getConfiguration('linguaLens')
      .update('llm.baseUrl', baseUrl, vscode.ConfigurationTarget.Global);
    await vscode.workspace
      .getConfiguration('linguaLens')
      .update('llm.model', 'mock', vscode.ConfigurationTarget.Global);
    await vscode.workspace
      .getConfiguration('linguaLens')
      .update('hover.extraDelayMs', 0, vscode.ConfigurationTarget.Global);
    await apiKeys.set(baseUrl, 'integration-test-key');
    logger.info(`Integration test mode: LLM -> ${baseUrl}`);
  }
  cacheService = new CacheService(context, cfg.cache.memoryEntries, cfg.cache.maxDiskMB);
  await cacheService.initialize();

  const glossary = new GlossaryService(config, baseLogger);
  const translation = new TranslationService((uri) => config.get(uri), cacheService, llm, glossary, stats);
  const guard = new PrivacyGuard(config, context);
  const wasmDir = vscode.Uri.joinPath(context.extensionUri, 'dist', 'wasm').fsPath;
  parserService = new ParserService(wasmDir, cfg.parser.maxFileSizeKB, baseLogger);
  const extractor = new CombinedExtractor(parserService, baseLogger);
  const hoverRegistry = new HoverActionRegistry();
  const preview = new PreviewContentProvider();
  const docService = new DocTranslationService(config, guard, translation, preview);
  const settingsPanel = new SettingsPanelController(
    context,
    config,
    cacheService,
    apiKeys,
    llm,
    countConfigurationProperties(context.extensionPath),
  );

  const codeLensRegistration = registerDocumentCodeLens(config);
  const statusBar = new StatusBarController(config, stats, apiKeys);
  preview.setPreviewStyle(config.get().document.previewStyle);
  config.onDidChange((e) => {
    if (e.affectsConfiguration('linguaLens.targetLanguage')) {
      resetUiL10nCache();
      codeLensRegistration.provider.refresh();
      void statusBar.refresh();
      preview.refreshAll();
    }
  });
  context.subscriptions.push(
    baseLogger,
    config,
    glossary,
    statusBar,
    vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, preview),
    createHoverProvider(config, guard, extractor, translation, stats, hoverRegistry, logger),
    createSelectionHoverProvider(config, guard, translation, hoverRegistry),
    codeLensRegistration.disposable,
    vscode.languages.registerCodeActionsProvider('*', new SelectionTranslateCodeActionProvider(config), {
      providedCodeActionKinds: [vscode.CodeActionKind.RefactorRewrite],
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      parserService?.applyChanges(e.document.uri.toString(), e.contentChanges, e.document.version);
    }),
    vscode.workspace.onDidCloseTextDocument((d) => {
      parserService?.release(d.uri.toString());
      if (d.uri.scheme === PREVIEW_SCHEME) docService.onClosePreview(d.uri);
    }),
  );

  const reg = (id: string, fn: (...args: never[]) => unknown) => {
    context.subscriptions.push(
      vscode.commands.registerCommand(id, fn as (...args: unknown[]) => unknown),
    );
  };

  reg('linguaLens.toggle', async () => {
    const c = config.get();
    await config.setEnabled(!c.enabled);
    await statusBar.refresh();
  });

  reg('linguaLens.selectTargetLanguage', () => statusBar.pickLanguage());

  reg('linguaLens.setApiKey', async () => {
    const c = config.get();
    const origin = new URL(c.llm.baseUrl).origin;
    const key = await vscode.window.showInputBox({
      prompt: t('msg.apiKeyPrompt', origin),
      password: true,
      ignoreFocusOut: true,
    });
    if (key?.trim()) {
      await apiKeys.set(c.llm.baseUrl, key);
      translation.resetPause();
      await statusBar.refresh();
    }
  });

  reg('linguaLens.clearApiKey', async () => {
    const pick = await vscode.window.showQuickPick(
      [t('msg.clearApiKey.current'), t('msg.clearApiKey.all')],
      { title: t('msg.clearApiKey.title') },
    );
    if (!pick) return;
    const confirmLabel = t('msg.confirm');
    const confirm = await vscode.window.showWarningMessage(t('msg.clearApiKey.confirm'), { modal: true }, confirmLabel);
    if (confirm !== confirmLabel) return;
    if (pick === t('msg.clearApiKey.all')) await apiKeys.clearAll();
    else await apiKeys.clear(config.get().llm.baseUrl);
    await statusBar.refresh();
  });

  reg('linguaLens.testConnection', async () => {
    const r = await llm.testConnection();
    if (r.ok) void vscode.window.showInformationMessage(r.message);
    else void vscode.window.showErrorMessage(redactForUserFacingText(r.message));
  });

  reg('linguaLens.translateSelection', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) return;
    const doc = editor.document;
    const block = guard.check(doc);
    if (block === 'excluded') {
      void vscode.window.showWarningMessage(t('doc.fileExcluded'));
      return;
    }
    if (!(await guard.ensureAcknowledged(true))) return;
    const text = doc.getText(editor.selection);
    const c = config.get(doc.uri);
    const unit = {
      kind: 'string' as const,
      range: { start: doc.offsetAt(editor.selection.start), end: doc.offsetAt(editor.selection.end) },
      rawText: text,
      text,
      placeholders: [],
      languageId: doc.languageId,
      source: 'selection' as const,
    };
    try {
      const result = await translation.translate(unit, c.targetLanguage, { kind: 'selection', uri: doc.uri });
      const out = c.selection.output === 'auto' ? (result.text.length > 300 ? 'document' : 'notification') : c.selection.output;
      if (out === 'notification') {
        const copyLabel = t('msg.copy');
        const replaceLabel = t('msg.replaceSelection');
        const action = await vscode.window.showInformationMessage(result.text.slice(0, 500), copyLabel, replaceLabel);
        if (action === copyLabel) await vscode.env.clipboard.writeText(result.text);
        if (action === replaceLabel) {
          await editor.edit((eb) => eb.replace(editor.selection, result.text));
        }
      } else {
        const virt = await vscode.workspace.openTextDocument({
          language: 'markdown',
          content: result.text,
        });
        await vscode.window.showTextDocument(virt, { viewColumn: vscode.ViewColumn.Beside, preview: true });
      }
    } catch (e) {
      void handleCommandLlmError(e);
    }
  });

  reg('linguaLens.translateDocument', async () => {
    const doc = await resolveActiveTargetDocument();
    if (!doc) return;
    return docService.openPreview(doc);
  });

  reg('linguaLens.refreshPreview', () => {
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.uri.scheme === PREVIEW_SCHEME) {
      return docService.refresh(editor.document.uri, { bypassCache: true });
    }
  });

  reg('linguaLens.refreshDocumentTranslation', async () => {
    const doc = await resolveActiveTargetDocument();
    if (!doc) return;
    return docService.refreshDocumentTranslation(doc);
  });

  reg('linguaLens.generateSideFile', async () => {
    const doc = await resolveActiveTargetDocument();
    if (!doc) return;
    return docService.generateSideFile(doc);
  });

  reg('linguaLens.clearCache', async () => {
    const clearLabel = t('msg.clearCacheYes');
    const ok = await vscode.window.showWarningMessage(t('msg.clearCacheConfirm'), { modal: true }, clearLabel);
    if (ok === clearLabel) {
      await cacheService?.clear();
      void vscode.window.showInformationMessage(t('msg.cacheCleared'));
    }
  });

  reg('linguaLens.disableForWorkspace', async () => {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
    await config.setEnabled(false, folder);
    await statusBar.refresh();
  });

  reg('linguaLens.enableForWorkspace', async () => {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
    const cfgWs = vscode.workspace.getConfiguration('linguaLens', folder);
    await cfgWs.update('enabled', undefined, vscode.ConfigurationTarget.WorkspaceFolder);
    await statusBar.refresh();
  });

  reg('linguaLens.openGlossary', async () => {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!folder) return;
    const rel = config.get(folder).glossary.path;
    const uri = vscode.Uri.joinPath(folder, rel);
    try {
      await vscode.workspace.fs.stat(uri);
    } catch {
      const createLabel = t('msg.create');
      const create = await vscode.window.showInformationMessage(t('msg.glossaryCreate'), createLabel);
      if (create === createLabel) {
        const template = JSON.stringify({ version: 1, terms: [] }, null, 2);
        await vscode.workspace.fs.writeFile(uri, Buffer.from(template, 'utf8'));
      } else return;
    }
    await vscode.window.showTextDocument(uri);
  });

  reg('linguaLens.showLog', () => logger.show());
  reg('linguaLens.openSettings', () =>
    vscode.commands.executeCommand(
      'workbench.action.openSettings',
      EXTENSION_SETTINGS_FILTER,
    ),
  );

  reg('linguaLens.openSettingsPanel', () => settingsPanel.reveal());

  reg('linguaLens.translateClipboardOrSelection', () =>
    translateClipboardOrSelection(config, guard, translation),
  );

  reg('linguaLens.translateReplaceSelection', () =>
    translateReplaceSelection(config, guard, translation),
  );

  reg('linguaLens.translateInsertBelow', () => translateInsertBelow(config, guard, translation));

  reg('linguaLens.showQuickPick', () => showLinguaLensQuickPick(config, docService));
  reg('linguaLens.translateSelectionPopup', () => translateSelectionPopup(config, guard, translation));

  reg('linguaLens.selection.replace', async (...args: unknown[]) => {
    const id = args[0] as string;
    const action = hoverRegistry.get(id);
    if (!action) return;
    const editor = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === action.uri);
    if (!editor) return;
    const start = editor.document.positionAt(action.range.start);
    const end = editor.document.positionAt(action.range.end);
    await editor.edit((eb) => eb.replace(new vscode.Range(start, end), action.translation));
  });

  reg('linguaLens.selection.insertBelow', async (...args: unknown[]) => {
    const id = args[0] as string;
    const action = hoverRegistry.get(id);
    if (!action) return;
    const editor = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === action.uri);
    if (!editor) return;
    const end = editor.document.positionAt(action.range.end);
    const line = editor.document.lineAt(end.line);
    const insertLine = end.character >= line.text.length ? end.line + 1 : end.line + 1;
    const indent = editor.document.lineAt(Math.min(insertLine, editor.document.lineCount - 1)).text.match(/^\s*/)?.[0] ?? '';
    await editor.edit((eb) => eb.insert(new vscode.Position(insertLine, 0), indent + action.translation + '\n'));
  });

  reg('linguaLens.translateGitCommitAtLine', () =>
    translateGitCommitAtLine(config, guard, translation),
  );
  reg('linguaLens.translateScmInput', () => translateScmInput(config, guard, translation));
  reg('linguaLens.generateLocaleFile', async () => {
    const uri = vscode.window.activeTextEditor?.document.uri;
    if (!uri) return;
    return generateLocaleFile(uri, config, guard, translation);
  });
  reg('linguaLens.suggestVariableNames', () => suggestVariableNames(config, guard, llm));

  reg('linguaLens.acknowledgePrivacy', async () => {
    await guard.acknowledgeOrigin();
    void vscode.window.showInformationMessage(t('msg.privacyAcknowledged'));
  });

  reg('linguaLens.hover.copy', async (...args: unknown[]) => {
    const id = args[0] as string;
    const action = hoverRegistry.get(id);
    if (action) await vscode.env.clipboard.writeText(action.translation);
  });

  reg('linguaLens.hover.insertComment', async (...args: unknown[]) => {
    const id = args[0] as string;
    const action = hoverRegistry.get(id);
    if (!action) return;
    const editor = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === action.uri);
    if (!editor) {
      void vscode.window.showWarningMessage(t('msg.positionChanged'));
      return;
    }
    const spec = getSpec(action.languageId);
    const prefix = spec?.lineCommentPrefixForInsert ?? '//';
    const line = editor.document.positionAt(action.range.start).line;
    const indent = editor.document.lineAt(line).text.match(/^\s*/)?.[0] ?? '';
    const lines = action.translation.split('\n').map((l) => indent + prefix + ' ' + l);
    await editor.edit((eb) => {
      const pos = new vscode.Position(line, 0);
      eb.insert(pos, lines.join('\n') + '\n');
    });
  });

  reg('linguaLens.hover.refresh', async (...args: unknown[]) => {
    const id = args[0] as string;
    await refreshHoverTranslation(id, config, translation, hoverRegistry);
  });

  reg('linguaLens.hover.retranslate', async (...args: unknown[]) => {
    const id = args[0] as string;
    await refreshHoverTranslation(id, config, translation, hoverRegistry);
  });

  config.onDidChange((e) => {
    const c = config.get();
    baseLogger.setLevelProvider(() => c.log.level);
    cacheService?.configure(c.cache.enabled, c.cache.memoryEntries, c.cache.maxDiskMB);
    parserService?.setMaxFileSizeKB(c.parser.maxFileSizeKB);
    preview.setPreviewStyle(c.document.previewStyle);
    if (e.affectsConfiguration('linguaLens.llm.baseUrl')) {
      void apiKeys.syncConfiguredFlagsFromStorage(c.llm.baseUrl);
      void statusBar.refresh();
    }
  });

  apiKeys.onDidChange(() => {
    translation.resetPause();
    void statusBar.refresh();
  });

  reg('linguaLens.applyDeepSeekExtraBodyPreset', () => applyDeepSeekThinkingDisabledPreset());
  reg('linguaLens.openExtraBodySettings', () => openExtraBodySettings());

  void glossary.ensureLoaded();
  void maybeShowDeepSeekThinkingHint(context, config.get());
  logger.info(`LinguaLens activated (VS Code ${vscode.version})`);
}

export async function deactivate(): Promise<void> {
  await cacheService?.flush();
  parserService?.dispose();
}
