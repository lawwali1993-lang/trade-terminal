// CodeMirror 6 editor bundle for MQL5 / Pine (built with esbuild into www/js/vendor/editor.js)
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars } from '@codemirror/view';
import { EditorState, Compartment } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo, toggleComment } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, StreamLanguage, syntaxHighlighting, HighlightStyle, indentUnit } from '@codemirror/language';
import { linter, lintGutter, setDiagnostics } from '@codemirror/lint';
import { clike } from '@codemirror/legacy-modes/mode/clike';
import { tags as t } from '@lezer/highlight';

const words = (s) => { const o = {}; for (const w of s.split(' ')) o[w] = true; return o; };
const MQL_KW = 'if else for while do switch case default break continue return new delete this class struct interface enum union public private protected virtual static const input sinput extern template typename typedef operator override final sizeof true false NULL group';
const MQL_TYPES = 'void bool char uchar short ushort int uint long ulong float double string datetime color MqlTick MqlRates MqlDateTime MqlTradeRequest MqlTradeResult MqlTradeCheckResult MqlTradeTransaction MqlParam CTrade CPositionInfo COrderInfo CSymbolInfo CAccountInfo CDealInfo CHistoryOrderInfo CObject CArrayObj CArrayDouble CArrayInt CArrayString';

export function mqlMode(builtins) {
  return clike({
    name: 'mql5',
    keywords: words(MQL_KW),
    types: words(MQL_TYPES),
    blockKeywords: words('case do else for if switch while struct class enum'),
    defKeywords: words('class struct enum union interface'),
    typeFirstDefinitions: true,
    atoms: words('true false NULL EMPTY_VALUE'),
    builtin: words(builtins),
    hooks: {
      '#': (stream) => { stream.skipToEnd(); return 'meta'; },
    },
  });
}
export function pineMode() {
  return clike({
    name: 'pine',
    keywords: words('if else for while switch to by in var varip import export method type enum and or not true false na series simple const'),
    types: words('int float bool string color line label box table array matrix map'),
    atoms: words('true false na'),
    builtin: words('indicator strategy plot plotshape plotchar hline fill bgcolor barcolor input ta math str request color array'),
    hooks: { '/': (s) => { if (s.match('//')) { s.skipToEnd(); return 'comment'; } return false; } },
  });
}

const goldTheme = EditorView.theme({
  '&': { color: '#e6e8ef', backgroundColor: '#0d1117', height: '100%', fontSize: '13px' },
  '.cm-content': { caretColor: '#f5c542', fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', direction: 'ltr', textAlign: 'left' },
  '.cm-scroller': { fontFamily: '"JetBrains Mono", ui-monospace, monospace', lineHeight: '1.55' },
  '&.cm-focused .cm-cursor': { borderLeftColor: '#f5c542', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: '#2b3a55 !important' },
  '.cm-gutters': { backgroundColor: '#0b0f15', color: '#4b5568', border: 'none', borderRight: '1px solid #1b2230' },
  '.cm-activeLine': { backgroundColor: '#151b26' },
  '.cm-activeLineGutter': { backgroundColor: '#151b26', color: '#f5c542' },
  '.cm-tooltip': { backgroundColor: '#161c27', border: '1px solid #2a3446', color: '#e6e8ef' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#f5c54233', color: '#fff' },
  '.cm-panels': { backgroundColor: '#111723', color: '#e6e8ef' },
  '.cm-searchMatch': { backgroundColor: '#f5c54240', outline: '1px solid #f5c54280' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy #ff5c6c' },
  '.cm-diagnostic-error': { borderLeft: '4px solid #ff5c6c' },
  '.cm-foldGutter span': { color: '#556' },
}, { dark: true });
const goldHighlight = HighlightStyle.define([
  { tag: t.keyword, color: '#ff7ab2' },
  { tag: [t.typeName, t.className], color: '#5cd6ff' },
  { tag: [t.number, t.bool, t.atom], color: '#f5c542' },
  { tag: t.string, color: '#9be38a' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#5f6b80', fontStyle: 'italic' },
  { tag: t.meta, color: '#c792ea' },
  { tag: [t.standard(t.variableName), t.function(t.variableName)], color: '#ffb86c' },
  { tag: t.operator, color: '#c9d1e0' },
  { tag: t.definition(t.variableName), color: '#ffffff' },
]);

export function createEditor(parent, opts = {}) {
  const langC = new Compartment();
  const roC = new Compartment();
  const completions = opts.completions || [];
  const complete = (ctx) => {
    const w = ctx.matchBefore(/[A-Za-z_][\w]*/);
    if (!w || (w.from === w.to && !ctx.explicit)) return null;
    return { from: w.from, options: completions, validFor: /^[\w]*$/ };
  };
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: opts.doc || '',
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter(), drawSelection(), dropCursor(),
        EditorState.allowMultipleSelections.of(true), indentOnInput(), indentUnit.of('   '), bracketMatching(), closeBrackets(),
        autocompletion({ override: [complete], activateOnTyping: true, maxRenderedOptions: 40 }),
        rectangularSelection(), crosshairCursor(), highlightActiveLine(), highlightSelectionMatches(), lintGutter(),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
        langC.of(opts.lang === 'pine' ? StreamLanguage.define(pineMode()) : StreamLanguage.define(mqlMode(opts.builtins || ''))),
        roC.of(EditorState.readOnly.of(!!opts.readOnly)),
        syntaxHighlighting(goldHighlight), goldTheme,
        EditorView.lineWrapping,
        EditorView.updateListener.of((u) => { if (u.docChanged && opts.onChange) opts.onChange(u.state.doc.toString()); }),
        EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', translate: 'no' }),
      ],
    }),
  });
  const api = {
    view,
    get value() { return view.state.doc.toString(); },
    set value(s) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: s } }); },
    setLang(lang) { view.dispatch({ effects: langC.reconfigure(lang === 'pine' ? StreamLanguage.define(pineMode()) : StreamLanguage.define(mqlMode(opts.builtins || ''))) }); },
    setReadOnly(ro) { view.dispatch({ effects: roC.reconfigure(EditorState.readOnly.of(!!ro)) }); },
    goto(line, col = 1) {
      const doc = view.state.doc;
      const ln = doc.line(Math.max(1, Math.min(doc.lines, line)));
      const pos = Math.min(ln.to, ln.from + Math.max(0, col - 1));
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
      view.focus();
    },
    diagnostics(list) {
      const doc = view.state.doc;
      const ds = list.filter((d) => d.line >= 1 && d.line <= doc.lines).map((d) => {
        const ln = doc.line(d.line);
        const from = Math.min(ln.to, ln.from + Math.max(0, (d.col || 1) - 1));
        let to = from;
        while (to < ln.to && /[\w.]/.test(doc.sliceString(to, to + 1))) to++;
        if (to === from) to = Math.min(ln.to, from + 1);
        return { from, to: Math.max(to, from), severity: d.severity || 'error', message: d.msg };
      });
      view.dispatch(setDiagnostics(view.state, ds));
    },
    undo: () => undo(view), redo: () => redo(view), search: () => openSearchPanel(view), comment: () => toggleComment(view),
    insert(text) { const s = view.state.selection.main; view.dispatch({ changes: { from: s.from, to: s.to, insert: text }, selection: { anchor: s.from + text.length } }); view.focus(); },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
  return api;
}
void linter;
