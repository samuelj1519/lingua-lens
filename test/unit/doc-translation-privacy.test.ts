import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import type { ConfigService } from '../../src/config/ConfigService';
import type { TranslateConfig } from '../../src/config/types';
import type { PreviewContentProvider } from '../../src/document/PreviewContentProvider';
import { defaultMarkdownSegmentConfig } from '../../src/document/markdownSegmentConfig';
import type { BlockReason, PrivacyGuard } from '../../src/privacy/PrivacyGuard';
import type { TranslationService } from '../../src/translation/TranslationService';

const hoisted = vi.hoisted(() => {
  class FakeCancellationTokenSource {
    readonly token = {
      isCancellationRequested: false,
      onCancellationRequested: vi.fn(),
    };
    cancel = vi.fn();
  }

  class FakeUri {
    constructor(
      public readonly scheme: string,
      public readonly path: string,
      public readonly fsPath: string,
    ) {}

    toString(): string {
      return `${this.scheme}://${this.path}`;
    }

    static parse(value: string): FakeUri {
      const idx = value.indexOf('://');
      const scheme = idx >= 0 ? value.slice(0, idx) : 'lingualens';
      const rest = idx >= 0 ? value.slice(idx + 3) : value;
      return new FakeUri(scheme, rest, rest);
    }
  }

  const showWarningMessage = vi.fn();
  const showTextDocument = vi.fn(async () => undefined);
  const setStatusBarMessage = vi.fn();
  const openTextDocument = vi.fn();
  const withProgress = vi.fn(
    async (
      _opts: unknown,
      task: (
        progress: { report: (value: unknown) => void },
        token: { isCancellationRequested: boolean; onCancellationRequested: () => void },
      ) => Promise<unknown>,
    ) =>
      task(
        { report: vi.fn() },
        { isCancellationRequested: false, onCancellationRequested: vi.fn() },
      ),
  );

  return {
    FakeCancellationTokenSource,
    FakeUri,
    showWarningMessage,
    showTextDocument,
    setStatusBarMessage,
    openTextDocument,
    withProgress,
  };
});

vi.mock('vscode', () => ({
  Uri: hoisted.FakeUri,
  ViewColumn: { Beside: 2 },
  ProgressLocation: { Notification: 15 },
  CancellationTokenSource: hoisted.FakeCancellationTokenSource,
  window: {
    showWarningMessage: hoisted.showWarningMessage,
    showTextDocument: hoisted.showTextDocument,
    setStatusBarMessage: hoisted.setStatusBarMessage,
    withProgress: hoisted.withProgress,
  },
  workspace: {
    openTextDocument: hoisted.openTextDocument,
  },
}));

import { DocTranslationService } from '../../src/document/DocTranslationService';

function makeConfig(): TranslateConfig {
  const seg = defaultMarkdownSegmentConfig();
  return {
    ...seg,
    enabled: true,
    hover: {} as TranslateConfig['hover'],
    llm: {} as TranslateConfig['llm'],
    document: {
      batchSize: 8,
      maxBatchChars: 4000,
      sideFileNamePattern: '{name}.{lang}{ext}',
      sideFileContent: 'translated',
      autoRefresh: false,
      previewStyle: 'interleaved',
      codeLens: true,
      forceTranslate: true,
    },
    cache: {} as TranslateConfig['cache'],
    glossary: {} as TranslateConfig['glossary'],
    selection: {} as TranslateConfig['selection'],
    parser: {} as TranslateConfig['parser'],
    statusBar: {} as TranslateConfig['statusBar'],
    log: {} as TranslateConfig['log'],
  } as TranslateConfig;
}

function makeDoc(path = '/repo/README.md', scheme = 'file'): vscode.TextDocument {
  const text = '# Hello\n\nThis is a sample English paragraph for testing.\n';
  return {
    uri: new hoisted.FakeUri(scheme, path, path) as unknown as vscode.Uri,
    languageId: 'markdown',
    fileName: path,
    version: 1,
    getText: () => text,
  } as unknown as vscode.TextDocument;
}

function createHarness(
  checkResult: BlockReason | null = null,
  ackResult = false,
) {
  const cfg = makeConfig();
  const config = { get: vi.fn(() => cfg) } as unknown as ConfigService;
  const guard = {
    check: vi.fn(() => checkResult),
    ensureAcknowledged: vi.fn(async () => ackResult),
  } as unknown as PrivacyGuard;
  const translation = {
    peekDocumentBatchCache: vi.fn(async () => undefined),
    translateBatch: vi.fn(
      async (items: Array<{ id: string; text: string }>) =>
        new Map(items.map((item) => [item.id, { text: `[zh] ${item.text}` }])),
    ),
    invalidateDocumentSegmentCaches: vi.fn(async () => undefined),
  } as unknown as TranslationService;
  const preview = {
    registerSession: vi.fn(),
    notify: vi.fn(),
  } as unknown as PreviewContentProvider;

  const service = new DocTranslationService(config, guard, translation, preview);
  const writeSpy = vi.spyOn(service.sideWriter, 'write').mockResolvedValue(undefined);

  return { service, guard, translation, preview, writeSpy };
}

beforeEach(() => {
  hoisted.showWarningMessage.mockReset();
  hoisted.showTextDocument.mockReset();
  hoisted.setStatusBarMessage.mockReset();
  hoisted.openTextDocument.mockReset();
  hoisted.withProgress.mockClear();
});

describe('DocTranslationService privacy enforcement', () => {
  it.each<[BlockReason, string | undefined]>([
    ['scheme', undefined],
    ['untrusted', undefined],
    ['excluded', 'This file is excluded.'],
    ['disabled', 'LinguaLens is disabled.'],
    ['workspaceDisabled', 'LinguaLens is disabled.'],
  ])('blocks openPreview, refreshDocumentTranslation, and generateSideFile when reason is %s', async (reason, expectedWarning) => {
    const doc = makeDoc();
    const { service, guard, translation, preview, writeSpy } = createHarness(reason);

    await service.openPreview(doc);
    await service.refreshDocumentTranslation(doc);
    await service.generateSideFile(doc);

    expect(guard.check).toHaveBeenCalledTimes(3);
    expect(guard.ensureAcknowledged).not.toHaveBeenCalled();
    expect(preview.registerSession).not.toHaveBeenCalled();
    expect(translation.translateBatch).not.toHaveBeenCalled();
    expect(translation.invalidateDocumentSegmentCaches).not.toHaveBeenCalled();
    expect(writeSpy).not.toHaveBeenCalled();
    expect(hoisted.showTextDocument).not.toHaveBeenCalled();

    if (expectedWarning) {
      expect(hoisted.showWarningMessage).toHaveBeenCalledTimes(3);
      expect(hoisted.showWarningMessage).toHaveBeenCalledWith(expectedWarning);
    } else {
      expect(hoisted.showWarningMessage).not.toHaveBeenCalled();
    }
  });

  it('blocks an existing session refresh when privacy check later rejects', async () => {
    const doc = makeDoc();
    hoisted.openTextDocument.mockResolvedValue(doc);
    const { service, guard, translation, preview } = createHarness(null);

    await service.openPreview(doc);
    expect(preview.registerSession).toHaveBeenCalledTimes(1);
    (translation.translateBatch as ReturnType<typeof vi.fn>).mockClear();

    (guard.check as ReturnType<typeof vi.fn>).mockReturnValue('untrusted');
    await service.refreshDocumentTranslation(doc);

    expect(translation.invalidateDocumentSegmentCaches).not.toHaveBeenCalled();
    expect(translation.translateBatch).not.toHaveBeenCalled();
  });

  it('prompts acknowledgement once for noAck and respects user choice across all three entry points', async () => {
    const doc = makeDoc();
    const denied = createHarness('noAck', false);

    await denied.service.openPreview(doc);
    await denied.service.refreshDocumentTranslation(doc);
    await denied.service.generateSideFile(doc);

    expect(denied.guard.ensureAcknowledged).toHaveBeenCalledTimes(3);
    expect(denied.guard.ensureAcknowledged).toHaveBeenCalledWith(true);
    expect(denied.preview.registerSession).not.toHaveBeenCalled();
    expect(denied.writeSpy).not.toHaveBeenCalled();

    const accepted = createHarness('noAck', true);
    await accepted.service.refreshDocumentTranslation(doc);
    expect(accepted.guard.ensureAcknowledged).toHaveBeenCalledTimes(1);
    expect(accepted.preview.registerSession).toHaveBeenCalledTimes(1);
    expect(hoisted.showTextDocument).toHaveBeenCalledTimes(1);
  });

  it('allows normal markdown documents when privacy check returns null', async () => {
    const doc = makeDoc();
    hoisted.openTextDocument.mockResolvedValue(doc);
    const { service, guard, translation, preview, writeSpy } = createHarness(null);

    await service.openPreview(doc);
    expect(preview.registerSession).toHaveBeenCalledTimes(1);
    expect(hoisted.showTextDocument).toHaveBeenCalledTimes(1);

    await service.refreshDocumentTranslation(doc);
    expect(translation.invalidateDocumentSegmentCaches).toHaveBeenCalledTimes(1);

    await service.generateSideFile(doc);
    expect(writeSpy).toHaveBeenCalledTimes(1);

    expect(guard.check).toHaveBeenCalledTimes(3);
    expect(hoisted.showWarningMessage).not.toHaveBeenCalled();
  });
});
