// The code editor, CodeMirror 6 with what a program of a hundred lines needs: line numbers, highlighting, an indenting
// Tab key, brackets, search, undo, and one marked line. This module is loaded when the code tab opens for the first
// time, never before (Editor.tsx). Colours come from the tokens, so it follows the theme like the rest of the page.
//
// Tab indents in here. Escape followed by Tab leaves the editor, which CodeMirror does by itself; the tab says so.
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import type { CodeLanguage } from '../run/types.ts';

export interface EditorHands {
  /** Shows the program of a language. One that was here before comes back with its history and its cursor. */
  show(language: CodeLanguage, text: string): void;
  /** Marks the line of an error, or none. Typing takes the mark away. */
  mark(line: number | null): void;
  /** Puts the cursor there and the keyboard into the editor. */
  goTo(line: number, column?: number): void;
  destroy(): void;
}

export interface EditorOptions {
  language: CodeLanguage;
  text: string;
  /** What a screen reader calls the editor. */
  labels: Record<CodeLanguage, string>;
  /** The id of the element that says how to leave. */
  describedBy: string;
  onChange(language: CodeLanguage, text: string): void;
}

const setMark = StateEffect.define<number | null>();

const marked = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(before, transaction) {
    let set = transaction.docChanged ? Decoration.none : before;
    for (const effect of transaction.effects) {
      if (!effect.is(setMark)) continue;
      const { doc } = transaction.state;
      set =
        effect.value === null || effect.value < 1 || effect.value > doc.lines
          ? Decoration.none
          : Decoration.set([Decoration.line({ class: 'lab-cm-marked' }).range(doc.line(effect.value).from)]);
    }
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const colours = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.keyword, tags.operatorKeyword, tags.modifier, tags.controlKeyword], color: 'var(--series-4)' },
    { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--go-ink)' },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: 'var(--series-1)' },
    { tag: [tags.comment, tags.docComment], color: 'var(--muted)' },
    { tag: [tags.function(tags.definition(tags.variableName)), tags.definition(tags.className)], fontWeight: '600' },
    { tag: tags.invalid, color: 'var(--danger)' },
  ])
);

const look = EditorView.theme({
  '&': { height: '100%', color: 'var(--ink)', backgroundColor: 'var(--surface)', fontSize: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.55', overscrollBehavior: 'contain' },
  '.cm-content': { padding: 'var(--space-8) 0', caretColor: 'var(--ink)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ink)' },
  '.cm-gutters': { color: 'var(--muted)', backgroundColor: 'var(--surface)', border: '0' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 var(--space-8) 0 var(--space-12)' },
  '.cm-activeLine, .cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--ink) 5%, transparent)',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--go) 28%, transparent)',
  },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--wait) 22%, transparent)' },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'color-mix(in srgb, var(--go) 24%, transparent)',
    color: 'inherit',
  },
  '.cm-panels': { color: 'var(--ink)', backgroundColor: 'var(--paper)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--line-strong)' },
});

export function openEditor(parent: HTMLElement, options: EditorOptions): EditorHands {
  const { labels, describedBy, onChange } = options;
  let language = options.language;
  /** True while the page itself changes the text. */
  let silent = false;

  const extensions = (of: CodeLanguage): Extension => [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    EditorState.tabSize.of(of === 'python' ? 4 : 2),
    indentUnit.of(of === 'python' ? '    ' : '  '),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search(),
    marked,
    colours,
    look,
    of === 'python' ? python() : javascript(),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
    EditorView.contentAttributes.of({
      'aria-label': labels[of],
      'aria-describedby': describedBy,
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
    }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged && !silent) onChange(language, update.state.doc.toString());
    }),
  ];
  const fresh = (of: CodeLanguage, text: string): EditorState =>
    EditorState.create({ doc: text, extensions: extensions(of) });

  const states = new Map<CodeLanguage, EditorState>();
  const view = new EditorView({ state: fresh(language, options.text), parent });

  return {
    show(next, text) {
      if (next !== language) {
        states.set(language, view.state);
        const before = states.get(next);
        language = next;
        view.setState(before ?? fresh(next, text));
      }
      const { doc } = view.state;
      if (doc.toString() === text) return;
      // One step of the history: undo brings the text before it back.
      silent = true;
      view.dispatch({ changes: { from: 0, to: doc.length, insert: text }, selection: { anchor: 0 } });
      silent = false;
      view.scrollDOM.scrollTop = 0;
    },
    mark(line) {
      view.dispatch({
        effects: [
          setMark.of(line),
          ...(line !== null && line >= 1 && line <= view.state.doc.lines
            ? [EditorView.scrollIntoView(view.state.doc.line(line).from, { y: 'center' })]
            : []),
        ],
      });
    },
    goTo(line, column = 1) {
      const { doc } = view.state;
      const at = doc.line(Math.min(Math.max(1, line), doc.lines));
      const anchor = Math.min(at.from + Math.max(0, column - 1), at.to);
      view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
      view.focus();
    },
    destroy: () => view.destroy(),
  };
}
