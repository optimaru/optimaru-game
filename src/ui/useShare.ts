// Sending a result: through the system's share sheet where there is one, by copying elsewhere, and as a
// picture. The words are made in src/lib/share.ts and the picture in sharePicture.ts; this file is the part that
// needs the browser.
import { useState } from 'react';
import type { ShareTools, ShareWay } from '@/lib/share';
import { copyText, sendText } from '@/lib/share';

/** For a page without the clipboard API: an old browser, or an address that is not https. */
function legacyCopy(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

function browserTools(): ShareTools {
  const tools: ShareTools = { legacyCopy };
  if (canShare()) tools.share = (data) => navigator.share(data);
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    tools.writeText = (text) => navigator.clipboard.writeText(text);
  }
  return tools;
}

function canShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** A finger gets the share sheet for a picture; with a mouse a picture is a file to save. */
async function sendPicture(file: File, text: string): Promise<ShareWay | 'saved'> {
  const data = { files: [file], text };
  if (window.matchMedia('(pointer: coarse)').matches && canShare() && navigator.canShare?.(data)) {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'dismissed';
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}

/** What the last attempt to send something came to; null before the first. */
export type Sent = ShareWay | 'saved' | null;

export interface Sharing {
  /** Whether this browser has a share sheet. Without one, copying is the main way. */
  canShare: boolean;
  sent: Sent;
  share(): void;
  copy(): void;
  /** Makes the picture and sends it. */
  picture(make: () => Promise<File>): void;
}

export function useShare(text: string): Sharing {
  const [sent, setSent] = useState<Sent>(null);
  return {
    canShare: canShare(),
    sent,
    share: () => void sendText(text, browserTools()).then(setSent),
    copy: () => void copyText(text, browserTools()).then(setSent),
    picture: (make) =>
      void make()
        .then((file) => sendPicture(file, text))
        .then(setSent, () => setSent('failed')),
  };
}
