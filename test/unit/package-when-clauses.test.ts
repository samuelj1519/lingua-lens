import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

function collectWhenClauses(pkg: {
  contributes?: { menus?: Record<string, { when?: string }[]>; keybindings?: { when?: string }[] };
}): string[] {
  const out: string[] = [];
  const menus = pkg.contributes?.menus ?? {};
  for (const items of Object.values(menus)) {
    for (const item of items ?? []) {
      if (item.when) out.push(item.when);
    }
  }
  for (const kb of pkg.contributes?.keybindings ?? []) {
    if (kb.when) out.push(kb.when);
  }
  return out;
}

describe('package.json menu when clauses', () => {
  it('does not use regex (=~) in when expressions', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      contributes?: { menus?: Record<string, { when?: string }[]>; keybindings?: { when?: string }[] };
    };
    const whens = collectWhenClauses(pkg);
    expect(whens.length).toBeGreaterThan(0);
    for (const w of whens) {
      expect(w).not.toMatch(/=~/);
    }
  });

  it('enables editor/title translate and side-file actions for MD Reader views and markdown extensions without global context key', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      contributes?: { menus?: { 'editor/title'?: { command?: string; when?: string }[] } };
    };
    const editorTitle = pkg.contributes?.menus?.['editor/title'] ?? [];
    for (const commandId of ['linguaLens.translateDocument', 'linguaLens.generateSideFile']) {
      const item = editorTitle.find((entry) => entry.command === commandId);
      expect(item, `${commandId} must exist in editor/title`).toBeDefined();
      const when = item?.when ?? '';
      expect(when).toContain("activeCustomEditorId == 'mdReader.readingView'");
      expect(when).toContain("activeWebviewPanelId == 'mdReader.reusableReadingView'");
      expect(when).toContain('.md');
      expect(when).toContain('.markdown');
      expect(when).toContain('.MD');
      expect(when).toContain('.MARKDOWN');
      expect(when).not.toContain('mdReader.reusableReadingViewActive');
    }
  });
});
