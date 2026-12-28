// Turns documents into one Word file.
// parts: [{ title, body }], in reading order. heading: the project's name, or null for one document.

// Characters that are not allowed in a Word file.
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

export async function toWord(heading, parts, { letterPaper = true } = {}) {
  const { Document, HeadingLevel, Packer, Paragraph } = await import('docx');
  const children = [];
  if (heading) children.push(new Paragraph({ text: heading.replace(FORBIDDEN, ''), heading: HeadingLevel.TITLE }));
  parts.forEach((part, index) => {
    children.push(
      new Paragraph({
        text: part.title.replace(FORBIDDEN, ''),
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: index > 0,
      }),
    );
    for (const line of part.body.trimEnd().split('\n')) {
      children.push(new Paragraph({ text: line.replace(FORBIDDEN, '') }));
    }
  });

  const font = 'Times New Roman';
  const black = '000000';
  const file = new Document({
    title: heading ?? parts[0].title,
    creator: '',
    styles: {
      default: {
        document: { run: { font, size: 24 }, paragraph: { spacing: { line: 360 } } },
        title: { run: { font, size: 48, bold: true, color: black }, paragraph: { spacing: { after: 360 } } },
        heading1: { run: { font, size: 32, bold: true, color: black }, paragraph: { spacing: { after: 240 } } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: letterPaper ? { width: 12240, height: 15840 } : { width: 11906, height: 16838 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        children,
      },
    ],
  });
  return Packer.toBlob(file);
}

export const fileName = (name) =>
  `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '').trim() || 'Untitled'}.docx`;
