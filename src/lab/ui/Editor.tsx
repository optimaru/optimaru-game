// The editor in the page. CodeMirror is loaded when this component appears for the first time; until it is there, and
// where it cannot be loaded, a plain text field holds the same program and works.
import { useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import type { Ref } from 'react';
import type { Lang } from '@/i18n';
import type { CodeLanguage } from '../run/types.ts';
import type { EditorHands } from './codemirror';
import { words } from './words';

export const languageNames: Record<CodeLanguage, string> = { javascript: 'JavaScript', python: 'Python' };

/** What the tab may ask of the editor. */
export interface EditorHandle {
  goTo(line: number, column?: number): void;
}

export interface EditorProps {
  lang: Lang;
  language: CodeLanguage;
  text: string;
  onChange: (language: CodeLanguage, text: string) => void;
  /** The line to mark: where the last run failed. A new object marks it once more. */
  mark: { line: number } | null;
  ref?: Ref<EditorHandle>;
}

export default function Editor({ lang, language, text, onChange, mark, ref }: EditorProps) {
  const t = words[lang];
  const keys = useId();
  const box = useRef<HTMLDivElement>(null);
  const plain = useRef<HTMLTextAreaElement>(null);
  const hands = useRef<EditorHands | null>(null);
  const change = useRef(onChange);
  /** What the editor is opened with: the text as it stands when CodeMirror has arrived. */
  const latest = useRef({ language, text });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    change.current = onChange;
    latest.current = { language, text };
  });

  useEffect(() => {
    let gone = false;
    import('./codemirror').then(
      ({ openEditor }) => {
        if (gone || !box.current) return;
        const had = document.activeElement === plain.current;
        hands.current = openEditor(box.current, {
          ...latest.current,
          labels: {
            javascript: words[lang].editor(languageNames.javascript),
            python: words[lang].editor(languageNames.python),
          },
          describedBy: keys,
          onChange: (...args) => change.current(...args),
        });
        setReady(true);
        if (had) hands.current.goTo(1);
      },
      () => {
        // The plain field stays: a program can be written and run without highlighting.
      }
    );
    return () => {
      gone = true;
      hands.current?.destroy();
      hands.current = null;
    };
  }, [lang, keys]);

  useEffect(() => {
    if (ready) hands.current?.show(language, text);
  }, [ready, language, text]);

  useEffect(() => {
    if (ready) hands.current?.mark(mark?.line ?? null);
  }, [ready, mark]);

  useImperativeHandle(ref, () => ({
    goTo(line, column) {
      if (hands.current) {
        hands.current.goTo(line, column);
        return;
      }
      const field = plain.current;
      if (!field) return;
      const before = text.split('\n').slice(0, line - 1);
      const at = before.reduce((sum, each) => sum + each.length + 1, 0) + Math.max(0, (column ?? 1) - 1);
      field.focus();
      field.setSelectionRange(at, at);
    },
  }));

  return (
    <div className="lab-editor">
      <div className="lab-editor-box" ref={box} data-testid="editor">
        {!ready && (
          <textarea
            ref={plain}
            aria-label={t.editor(languageNames[language])}
            value={text}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(event) => onChange(language, event.target.value)}
          />
        )}
      </div>
      {/* The keys are those of CodeMirror; the plain field has none of its own. */}
      <p className="fineprint" id={keys} style={ready ? undefined : { visibility: 'hidden' }}>
        {t.editorKeys}
      </p>
    </div>
  );
}
