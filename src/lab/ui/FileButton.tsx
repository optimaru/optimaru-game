// A button that opens the browser's file dialog. The input itself lies under the label, so the keyboard and a screen
// reader meet a plain file field.
import type { Lang } from '@/i18n';
import { words } from './words';

export interface FileButtonProps {
  lang: Lang;
  onFiles: (files: FileList) => void;
  /** What the button says; "Choose files" without. */
  text?: string;
  className?: string;
}

/** The kinds the Lab reads. A phone greys out what is not on the list, so plain text is on it too. */
const KINDS = '.vrp,.vrptw,.txt,.sol,.js,.mjs,.py,text/plain,application/octet-stream';

export default function FileButton({ lang, onFiles, text, className = 'btn btn--ghost' }: FileButtonProps) {
  return (
    <label className={`lab-file ${className}`}>
      <input
        type="file"
        multiple
        accept={KINDS}
        onChange={(event) => {
          const { files } = event.target;
          if (files && files.length > 0) onFiles(files);
          // The same file can be chosen twice in a row.
          event.target.value = '';
        }}
      />
      {text ?? words[lang].chooseFile}
    </label>
  );
}
