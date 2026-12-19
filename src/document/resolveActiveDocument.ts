import * as vscode from 'vscode';
import { PREVIEW_SCHEME } from '../constants/previewScheme';

const MARKDOWN_EXT_RE = /\.(md|markdown)$/i;
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*$/;
const MD_READER_ACTIVE_DOC_COMMAND = 'mdReader.getActiveDocumentUri';

function isValidUriInstance(value: unknown): value is vscode.Uri {
  return (
    typeof vscode.Uri === 'function' &&
    value instanceof vscode.Uri &&
    typeof value.scheme === 'string' &&
    URI_SCHEME_RE.test(value.scheme) &&
    typeof value.path === 'string'
  );
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function toRuntimeUri(value: unknown): vscode.Uri | undefined {
  if (typeof vscode.Uri !== 'function') {
    return undefined;
  }
  if (isValidUriInstance(value)) {
    return value;
  }
  if (
    typeof vscode.Uri.from !== 'function' ||
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return undefined;
  }
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.scheme !== 'string' ||
    !URI_SCHEME_RE.test(candidate.scheme) ||
    typeof candidate.path !== 'string' ||
    candidate.path.length === 0 ||
    !isOptionalString(candidate.authority) ||
    !isOptionalString(candidate.query) ||
    !isOptionalString(candidate.fragment)
  ) {
    return undefined;
  }
  try {
    const reconstructed = vscode.Uri.from({
      scheme: candidate.scheme,
      authority: candidate.authority,
      path: candidate.path,
      query: candidate.query,
      fragment: candidate.fragment,
    });
    return isValidUriInstance(reconstructed) ? reconstructed : undefined;
  } catch {
    return undefined;
  }
}

function toSupportedMarkdownUri(value: unknown): vscode.Uri | undefined {
  const uri = toRuntimeUri(value);
  if (!uri || uri.scheme === PREVIEW_SCHEME || !MARKDOWN_EXT_RE.test(uri.path)) {
    return undefined;
  }
  return uri;
}

async function queryMdReaderActiveUri(): Promise<vscode.Uri | undefined> {
  try {
    const raw: unknown = await vscode.commands.executeCommand<unknown>(
      MD_READER_ACTIVE_DOC_COMMAND,
    );
    return toSupportedMarkdownUri(raw);
  } catch {
    return undefined;
  }
}

/**
 * Resolves the active Markdown target document from the active text editor,
 * falling back to an active custom editor tab or the optional MD Reader query
 * command when it points to a `.md` or `.markdown` file outside the preview scheme.
 */
export async function resolveActiveTargetDocument(): Promise<vscode.TextDocument | undefined> {
  const activeDoc = vscode.window.activeTextEditor?.document;
  if (activeDoc) {
    return activeDoc;
  }
  const input = vscode.window.tabGroups?.activeTabGroup?.activeTab?.input;
  let targetUri: vscode.Uri | undefined;
  if (input instanceof vscode.TabInputCustom) {
    targetUri = toSupportedMarkdownUri(input.uri);
  } else {
    targetUri = await queryMdReaderActiveUri();
  }
  if (!targetUri) {
    return undefined;
  }
  try {
    return await vscode.workspace.openTextDocument(targetUri);
  } catch {
    return undefined;
  }
}
