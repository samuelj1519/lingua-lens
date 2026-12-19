import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_SCHEME } from '../../src/constants/previewScheme';

const hoisted = vi.hoisted(() => {
  class FakeUri {
    readonly fsPath: string;
    readonly authority: string;
    readonly query: string;
    readonly fragment: string;
    static fromImpl: (components: {
      scheme: string;
      authority?: string;
      path?: string;
      query?: string;
      fragment?: string;
    }) => FakeUri = (components) =>
      new FakeUri(
        components.scheme,
        components.path ?? '',
        undefined,
        components.authority ?? '',
        components.query ?? '',
        components.fragment ?? '',
      );

    static from(components: {
      scheme: string;
      authority?: string;
      path?: string;
      query?: string;
      fragment?: string;
    }): FakeUri {
      return FakeUri.fromImpl(components);
    }

    constructor(
      public readonly scheme: string,
      public readonly path: string,
      fsPath?: string,
      authority = '',
      query = '',
      fragment = '',
    ) {
      this.fsPath = fsPath ?? path;
      this.authority = authority;
      this.query = query;
      this.fragment = fragment;
    }
    toString(): string {
      return `${this.scheme}://${this.path}`;
    }
  }

  class FakeTabInputCustom {
    constructor(
      public readonly uri: FakeUri,
      public readonly viewType: string,
    ) {}
  }

  class FakeTabInputText {
    constructor(public readonly uri: FakeUri) {}
  }

  const state: {
    activeTextEditor: { document: unknown } | undefined;
    activeTabInput: unknown;
  } = {
    activeTextEditor: undefined,
    activeTabInput: undefined,
  };

  const openTextDocument = vi.fn(async (uri: { scheme: string; path: string }) => ({
    uri,
    languageId: 'markdown',
    fileName: uri.path,
  }));

  const executeCommand = vi.fn(async (_command: string): Promise<unknown> => undefined);

  return { FakeUri, FakeTabInputCustom, FakeTabInputText, state, openTextDocument, executeCommand };
});

vi.mock('vscode', () => ({
  Uri: hoisted.FakeUri,
  TabInputCustom: hoisted.FakeTabInputCustom,
  TabInputText: hoisted.FakeTabInputText,
  commands: {
    executeCommand: hoisted.executeCommand,
  },
  window: {
    get activeTextEditor() {
      return hoisted.state.activeTextEditor;
    },
    tabGroups: {
      get activeTabGroup() {
        return {
          activeTab: hoisted.state.activeTabInput
            ? { input: hoisted.state.activeTabInput }
            : undefined,
        };
      },
    },
  },
  workspace: {
    openTextDocument: hoisted.openTextDocument,
  },
}));

import { resolveActiveTargetDocument } from '../../src/document/resolveActiveDocument';

describe('resolveActiveTargetDocument', () => {
  beforeEach(() => {
    hoisted.state.activeTextEditor = undefined;
    hoisted.state.activeTabInput = undefined;
    hoisted.openTextDocument.mockReset();
    hoisted.openTextDocument.mockImplementation(async (uri: { scheme: string; path: string }) => ({
      uri,
      languageId: 'markdown',
      fileName: uri.path,
    }));
    hoisted.executeCommand.mockReset();
    hoisted.executeCommand.mockResolvedValue(undefined);
    hoisted.FakeUri.fromImpl = (components) =>
      new hoisted.FakeUri(
        components.scheme,
        components.path ?? '',
        undefined,
        components.authority ?? '',
        components.query ?? '',
        components.fragment ?? '',
      );
  });

  it('returns activeTextEditor.document directly without calling openTextDocument or mdReader command', async () => {
    const doc = { uri: { scheme: 'file', path: '/repo/README.md' }, languageId: 'markdown' };
    hoisted.state.activeTextEditor = { document: doc };

    const resolved = await resolveActiveTargetDocument();
    expect(resolved).toBe(doc);
    expect(hoisted.openTextDocument).not.toHaveBeenCalled();
    expect(hoisted.executeCommand).not.toHaveBeenCalled();
  });

  it('falls back to TabInputCustom for .md, .markdown, and .MD URIs without querying mdReader', async () => {
    for (const path of ['/repo/a.md', '/repo/b.markdown', '/repo/C.MD']) {
      const uri = new hoisted.FakeUri('file', path);
      hoisted.state.activeTabInput = new hoisted.FakeTabInputCustom(uri, 'mdReader.readingView');

      const resolved = await resolveActiveTargetDocument();
      expect(resolved?.uri).toBe(uri);
    }
    expect(hoisted.openTextDocument).toHaveBeenCalledTimes(3);
    expect(hoisted.executeCommand).not.toHaveBeenCalled();
  });

  it('queries mdReader.getActiveDocumentUri when no activeTextEditor or valid custom tab exists', async () => {
    const uri = new hoisted.FakeUri('file', '/repo/reusable.md');
    hoisted.executeCommand.mockResolvedValueOnce(uri);

    const resolved = await resolveActiveTargetDocument();
    expect(hoisted.executeCommand).toHaveBeenCalledWith('mdReader.getActiveDocumentUri');
    expect(resolved?.uri).toBe(uri);
    expect(hoisted.openTextDocument).toHaveBeenCalledWith(uri);
  });

  it('reconstructs serialized URI components via vscode.Uri.from instead of accepting a plain object', async () => {
    const serialized = {
      scheme: 'file',
      path: '/repo/serialized.md',
      authority: '',
      query: '',
      fragment: '',
    };
    hoisted.executeCommand.mockResolvedValueOnce(serialized);

    const resolved = await resolveActiveTargetDocument();
    expect(resolved?.uri).toBeInstanceOf(hoisted.FakeUri);
    expect(resolved?.uri).not.toBe(serialized);
    expect(resolved?.uri.path).toBe('/repo/serialized.md');
    expect(hoisted.openTextDocument).toHaveBeenCalledWith(expect.any(hoisted.FakeUri));
  });

  it('rejects plain URI-like objects when vscode.Uri.from throws', async () => {
    hoisted.FakeUri.fromImpl = () => {
      throw new Error('cannot construct uri');
    };
    hoisted.executeCommand.mockResolvedValueOnce({
      scheme: 'file',
      path: '/repo/plain.md',
      fsPath: '/repo/plain.md',
      toString: () => 'file:///repo/plain.md',
    });

    expect(await resolveActiveTargetDocument()).toBeUndefined();
    expect(hoisted.openTextDocument).not.toHaveBeenCalled();
  });

  it('silently returns undefined when mdReader.getActiveDocumentUri command is missing or throws', async () => {
    hoisted.executeCommand.mockRejectedValueOnce(
      new Error("command 'mdReader.getActiveDocumentUri' not found"),
    );

    expect(await resolveActiveTargetDocument()).toBeUndefined();
    expect(hoisted.openTextDocument).not.toHaveBeenCalled();
  });

  it('rejects malformed values, plain path-only objects, invalid fields, non-Markdown, or preview-scheme URIs', async () => {
    const invalidValues: unknown[] = [
      undefined,
      null,
      'file:///repo/a.md',
      ['/repo/a.md'],
      { path: '/repo/a.md' },
      { scheme: 'file', path: '' },
      { scheme: 'file', path: '/repo/a.md', authority: 123 },
      { scheme: 'file', path: '/repo/a.md', query: {} },
      { scheme: 'file', path: '/repo/a.md', fragment: false },
      { scheme: '', path: '/repo/a.md' },
      { scheme: '123', path: '/repo/a.md' },
      new hoisted.FakeUri('file', '/repo/notes.txt'),
      new hoisted.FakeUri(PREVIEW_SCHEME, '/repo/a.md'),
    ];

    for (const value of invalidValues) {
      hoisted.executeCommand.mockResolvedValueOnce(value);
      expect(await resolveActiveTargetDocument()).toBeUndefined();
    }

    expect(hoisted.openTextDocument).not.toHaveBeenCalled();
  });

  it('returns undefined for non-Markdown custom tabs, preview scheme, non-custom tabs, or missing input', async () => {
    const cases: unknown[] = [
      undefined,
      new hoisted.FakeTabInputText(new hoisted.FakeUri('file', '/repo/a.md')),
      new hoisted.FakeTabInputCustom(
        new hoisted.FakeUri('file', '/repo/image.png'),
        'imagePreview.previewEditor',
      ),
      new hoisted.FakeTabInputCustom(
        new hoisted.FakeUri(PREVIEW_SCHEME, '/repo/a.md'),
        'mdReader.readingView',
      ),
    ];

    for (const input of cases) {
      hoisted.state.activeTabInput = input;
      expect(await resolveActiveTargetDocument()).toBeUndefined();
    }
    expect(hoisted.openTextDocument).not.toHaveBeenCalled();
  });

  it('returns undefined when workspace.openTextDocument throws', async () => {
    hoisted.state.activeTabInput = new hoisted.FakeTabInputCustom(
      new hoisted.FakeUri('file', '/repo/missing.md'),
      'mdReader.readingView',
    );
    hoisted.openTextDocument.mockRejectedValueOnce(new Error('File not found'));

    expect(await resolveActiveTargetDocument()).toBeUndefined();
  });
});
