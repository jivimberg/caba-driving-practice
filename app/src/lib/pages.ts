import type { BankSource } from './bank-types';

type PageRef = Pick<BankSource, 'page' | 'pageEnd'> & Partial<Pick<BankSource, 'printedPage' | 'printedPageEnd'>>;

/** Page reference as it is printed in the manual or guía; falls back to the PDF page when the page has no number. */
export function pageLabel(s: PageRef): string {
  if (s.pageEnd === null || s.pageEnd === undefined) return s.printedPage ? `pág. ${s.printedPage}` : `pág. ${s.page} del PDF`;
  if (s.printedPage && s.printedPageEnd) return `págs. ${s.printedPage}-${s.printedPageEnd}`;
  return `págs. ${s.page}-${s.pageEnd} del PDF`;
}
