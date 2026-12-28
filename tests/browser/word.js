import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

// The text of a downloaded Word file, one entry per paragraph.
export async function wordText(download) {
  const zip = await JSZip.loadAsync(readFileSync(await download.path()));
  const xml = await zip.file('word/document.xml').async('string');
  return [...xml.matchAll(/<w:p>.*?<\/w:p>|<w:p\/>/gs)].map(([text]) => text.replace(/<[^>]+>/g, ''));
}
